/**
 * Valve-controlled hydraulic position axis.
 *
 * Supply: pressure-compensated variable pump with a relief valve and external leakage.
 *   Qp   = Qmax·k_filter·clamp((P_comp − Ps)/band, 0, 1)
 *   Qrel = K_rel·max(Ps − P_crack, 0)
 *   dPs/dt = β/Vs · (Qp − |QL| − Qrel − Cs·Ps)
 *
 * Actuator: critically lapped 4-way servo valve on a symmetric cylinder (load-pressure model).
 *   QL = Qr·xs·√(max(Ps − sgn(xs)·PL, 0) / (2·ΔPr))
 *   dPL/dt = 4β/Vt · (QL − A·v − Ci·PL)
 *   M·a = A·PL − Bv·v − Fc·tanh(v/v_s) − F_ext       (hard end stops at 0 and stroke)
 *
 * Controller: discrete P + velocity feedback on spool command, spool lag as a first-order
 * filter with the valve bandwidth. Everything is SI inside; settings use bar, mm and L/min.
 */
import { BAR, clamp, LPM, MM } from "./units";
import { Profile, profileValue } from "./profile";
import type { Sample } from "./metrics";

export interface HydraulicPlant {
  pump: {
    maxFlowLpm: number;
    /** Compensator regulation band, bar. */
    compensatorBandBar: number;
    /** 1 = clean; a clogged suction/pressure filter lowers the deliverable flow. */
    filterFlowFactor: number;
    /** Supply line + accumulator-free volume, L. */
    supplyVolumeL: number;
    /** External leakage at 100 bar, L/min. */
    externalLeakLpm100: number;
    /** Relief flow gradient: L/min per bar above cracking pressure. */
    reliefGradientLpmPerBar: number;
  };
  valve: {
    /** Rated flow per land at the rated drop, L/min. */
    ratedFlowLpm: number;
    ratedDropBar: number;
    bandwidthHz: number;
  };
  cylinder: {
    areaCm2: number;
    strokeMm: number;
    /** Total oil volume of both chambers and lines, L. */
    volumeL: number;
    /** Piston seal bypass at 100 bar, L/min. */
    internalLeakLpm100: number;
  };
  load: {
    massKg: number;
    viscousNsPerM: number;
    coulombN: number;
    /** Constant external force opposing extension, N (e.g. gravity on a vertical ram). */
    externalForceN: number;
  };
  /** Effective bulk modulus, bar (≈14 000 clean oil; entrained air lowers it). */
  bulkModulusBar: number;
  /** Controller sample rate, Hz. */
  sampleRate: number;
}

export interface HydraulicSettings {
  /** Pump compensator setpoint, bar. */
  compensatorBar: number;
  /** Relief valve cracking pressure, bar. */
  reliefBar: number;
  /** Position gain: % spool per mm of error. */
  positionGain: number;
  /** Velocity feedback: % spool per (mm/s). */
  velocityGain: number;
}

const V_STICK = 1e-3; // m/s, Coulomb smoothing
const P_MAX = 400 * BAR; // gauge limit for the model

export class HydraulicSim {
  t = 0;
  x = 0; // m
  v = 0; // m/s
  pl = 0; // Pa
  ps = 0; // Pa
  spool = 0; // −1…1
  /** Last instantaneous flows, m³/s. */
  qPump = 0;
  qRelief = 0;
  qLoad = 0;
  hitStop = false;
  /** Integrated hydraulic energy, J. */
  energyPump = 0;
  energyRelief = 0;
  private cmd = 0;
  private nextControl = 0;

  constructor(public plant: HydraulicPlant, public settings: HydraulicSettings) {}

  reset(xMm = 0, prechargeBar?: number) {
    this.t = 0;
    this.x = xMm * MM;
    this.v = 0;
    this.pl = this.plant.load.externalForceN / (this.plant.cylinder.areaCm2 * 1e-4);
    this.ps = (prechargeBar ?? Math.min(this.settings.compensatorBar, this.settings.reliefBar)) * BAR;
    this.spool = 0;
    this.cmd = 0;
    this.nextControl = 0;
    this.hitStop = false;
    this.energyPump = 0;
    this.energyRelief = 0;
  }

  private control(setpointM: number) {
    const s = this.settings;
    const eMm = (setpointM - this.x) / MM;
    const vMm = this.v / MM;
    this.cmd = clamp((s.positionGain * eMm - s.velocityGain * vMm) / 100, -1, 1);
  }

  advance(setpointMm: number, dt: number) {
    const p = this.plant;
    const s = this.settings;
    const beta = p.bulkModulusBar * BAR;
    const A = p.cylinder.areaCm2 * 1e-4;
    const Vs = p.pump.supplyVolumeL * 1e-3;
    const Vt = p.cylinder.volumeL * 1e-3;
    const qMax = p.pump.maxFlowLpm * LPM * p.pump.filterFlowFactor;
    const band = Math.max(p.pump.compensatorBandBar, 0.5) * BAR;
    const kRel = (p.pump.reliefGradientLpmPerBar * LPM) / BAR;
    const cs = (p.pump.externalLeakLpm100 * LPM) / (100 * BAR);
    const ci = (p.cylinder.internalLeakLpm100 * LPM) / (100 * BAR);
    const qr = p.valve.ratedFlowLpm * LPM;
    const dpr = p.valve.ratedDropBar * BAR;
    const tauV = 1 / (2 * Math.PI * p.valve.bandwidthHz);
    const stroke = p.cylinder.strokeMm * MM;
    const setM = setpointMm * MM;

    const h = 5e-5;
    const n = Math.max(1, Math.round(dt / h));
    const hs = dt / n;
    for (let i = 0; i < n; i++) {
      if (this.t >= this.nextControl - 1e-12) {
        this.control(setM);
        this.nextControl += 1 / p.sampleRate;
      }
      // Spool lag (exact first-order discretisation).
      this.spool += (this.cmd - this.spool) * (1 - Math.exp(-hs / tauV));

      const xs = this.spool;
      const drop = Math.max(this.ps - Math.sign(xs) * this.pl, 0);
      const qL = qr * xs * Math.sqrt(drop / (2 * dpr));
      const qP = qMax * clamp((s.compensatorBar * BAR - this.ps) / band, 0, 1);
      const qRel = Math.max(this.ps - s.reliefBar * BAR, 0) * kRel;

      const dPs = (beta / Vs) * (qP - Math.abs(qL) - qRel - cs * this.ps);
      const dPl = ((4 * beta) / Vt) * (qL - A * this.v - ci * this.pl);
      this.ps = clamp(this.ps + dPs * hs, 0, P_MAX);
      this.pl = clamp(this.pl + dPl * hs, -P_MAX, P_MAX);

      const f =
        A * this.pl - p.load.viscousNsPerM * this.v - p.load.coulombN * Math.tanh(this.v / V_STICK) - p.load.externalForceN;
      this.v += (f / p.load.massKg) * hs;
      this.x += this.v * hs;
      if (this.x < 0) {
        this.x = 0;
        if (this.v < 0) this.v = 0;
        this.hitStop = true;
      } else if (this.x > stroke) {
        this.x = stroke;
        if (this.v > 0) this.v = 0;
        this.hitStop = true;
      }

      this.qPump = qP;
      this.qRelief = qRel;
      this.qLoad = qL;
      this.energyPump += qP * this.ps * hs;
      this.energyRelief += qRel * this.ps * hs;
      this.t += hs;
    }
  }

  get unstable(): boolean {
    return !isFinite(this.x) || !isFinite(this.ps);
  }
}

export interface HydraulicRun {
  /** Position samples in mm. */
  samples: Sample[];
  /** Supply pressure, bar, same time base. */
  supplyBar: number[];
  /** Load pressure, bar. */
  loadBar: number[];
  peakSupplyBar: number;
  /** Share of pump energy burnt across the relief valve, %. */
  reliefLossPct: number;
  hitStop: boolean;
  unstable: boolean;
}

/**
 * Run the axis through a profile in mm. The axis starts at the first setpoint with the
 * supply charged, so the run measures the motion, not the start-up.
 */
export function simulateHydraulic(
  plant: HydraulicPlant,
  settings: HydraulicSettings,
  profile: Profile,
  opts: { recordHz?: number } = {}
): HydraulicRun {
  const sim = new HydraulicSim(plant, settings);
  sim.reset(profile.steps[0]?.value ?? 0);
  const rec = 1 / (opts.recordHz ?? 200);
  const samples: Sample[] = [];
  const supplyBar: number[] = [];
  const loadBar: number[] = [];
  let peak = 0;
  let unstable = false;
  for (let t = 0; t <= profile.duration + 1e-9; t += rec) {
    const r = profileValue(profile, t);
    samples.push({ t, y: sim.x / MM, r });
    supplyBar.push(sim.ps / BAR);
    loadBar.push(sim.pl / BAR);
    sim.advance(r, rec);
    // Ignore the first 50 ms while the precharged supply settles onto the compensator.
    if (t > 0.05) peak = Math.max(peak, sim.ps / BAR);
    if (sim.unstable) {
      unstable = true;
      break;
    }
  }
  return {
    samples,
    supplyBar,
    loadBar,
    peakSupplyBar: peak,
    reliefLossPct: sim.energyPump > 0 ? (sim.energyRelief / sim.energyPump) * 100 : 0,
    hitStop: sim.hitStop,
    unstable,
  };
}
