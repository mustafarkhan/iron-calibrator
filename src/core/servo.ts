/**
 * Rotary servo axis: rigid inertia driven by a torque-limited drive, with viscous and
 * Coulomb friction and an external load torque.
 *
 *   J·θ̈ = u + d(t) − b·ω − Fc·tanh(ω/ω_s)
 *
 * The controller is a discrete PID running at `sampleRate` (zero-order hold on the drive
 * command). Derivative acts on the measurement through a first-order filter, so setpoint
 * steps do not kick the drive. Integrator clamping stops windup while the drive saturates.
 * Encoder quantization is applied to the measurement when `encoderCounts` is set.
 */
import { clamp, DEG, toDeg } from "./units";
import { Profile, profileValue } from "./profile";
import type { Sample } from "./metrics";

export interface ServoDisturbance {
  /** Constant load torque, N·m (gravity, cutting force…). */
  constantLoad: number;
  /** Peak of the deterministic multi-sine torque, N·m (vibration, terrain, process). */
  vibrationAmplitude: number;
  /** Base frequency of the multi-sine, Hz. */
  vibrationFreqHz: number;
}

export interface ServoPlant {
  /** Reflected inertia at the axis, kg·m². */
  inertia: number;
  /** Viscous friction, N·m·s/rad. */
  viscous: number;
  /** Coulomb friction, N·m. */
  coulomb: number;
  /** Drive torque limit, N·m. */
  torqueLimit: number;
  /** Controller sample rate, Hz. */
  sampleRate: number;
  /** Encoder counts per revolution, 0 = ideal measurement. */
  encoderCounts: number;
  disturbance: ServoDisturbance;
}

export interface ServoGains {
  /** N·m per rad of error. */
  kp: number;
  /** N·m per rad·s of integrated error. */
  ki: number;
  /** N·m per rad/s of measured velocity. */
  kd: number;
  /** Derivative filter cutoff, Hz. */
  derivFilterHz: number;
}

export function disturbanceTorque(d: ServoDisturbance, t: number): number {
  const w = 2 * Math.PI * d.vibrationFreqHz;
  const ms = Math.sin(w * t) + 0.6 * Math.sin(2.7 * w * t + 1.7) + 0.35 * Math.sin(4.85 * w * t + 0.4);
  return d.constantLoad + (d.vibrationAmplitude / 1.95) * ms;
}

export class ServoSim {
  t = 0;
  theta = 0;
  omega = 0;
  /** Last drive command, N·m. */
  u = 0;
  saturated = false;
  disturbanceOn = true;
  private integ = 0;
  private dState = 0;
  private prevMeas = 0;
  private nextControl = 0;

  constructor(public plant: ServoPlant, public gains: ServoGains) {}

  reset(thetaRad = 0) {
    this.t = 0;
    this.theta = thetaRad;
    this.omega = 0;
    this.u = 0;
    this.integ = 0;
    this.dState = 0;
    this.prevMeas = this.measure();
    this.nextControl = 0;
  }

  measure(): number {
    const n = this.plant.encoderCounts;
    if (!n) return this.theta;
    const q = (2 * Math.PI) / n;
    return Math.round(this.theta / q) * q;
  }

  private control(setpoint: number) {
    const p = this.plant;
    const g = this.gains;
    const Ts = 1 / p.sampleRate;
    const y = this.measure();
    const e = setpoint - y;
    // Filtered derivative of the measurement (backward Euler).
    const tf = 1 / (2 * Math.PI * Math.max(g.derivFilterHz, 1e-3));
    const rawD = (y - this.prevMeas) / Ts;
    this.dState += (Ts / (tf + Ts)) * (rawD - this.dState);
    this.prevMeas = y;

    const unsat = g.kp * e + g.ki * this.integ - g.kd * this.dState;
    const u = clamp(unsat, -p.torqueLimit, p.torqueLimit);
    this.saturated = u !== unsat;
    // Conditional integration: hold the integrator if it would push further into saturation.
    if (!this.saturated || Math.sign(e) !== Math.sign(unsat)) this.integ += e * Ts;
    this.u = u;
  }

  /** Advance by `dt` seconds toward `setpointRad`, integrating the plant in sub-steps. */
  advance(setpointRad: number, dt: number) {
    const p = this.plant;
    const h = Math.min(1 / (4 * p.sampleRate), 2.5e-4);
    const n = Math.max(1, Math.round(dt / h));
    const hs = dt / n;
    for (let i = 0; i < n; i++) {
      if (this.t >= this.nextControl - 1e-12) {
        this.control(setpointRad);
        this.nextControl += 1 / p.sampleRate;
      }
      const d = this.disturbanceOn ? disturbanceTorque(p.disturbance, this.t) : 0;
      const fric = p.viscous * this.omega + p.coulomb * Math.tanh(this.omega / 0.01);
      const alpha = (this.u + d - fric) / p.inertia;
      // Semi-implicit Euler.
      this.omega += alpha * hs;
      this.theta += this.omega * hs;
      this.t += hs;
    }
  }

  get unstable(): boolean {
    return !isFinite(this.theta) || Math.abs(this.theta) > 50 * Math.PI;
  }
}

export interface ServoRun {
  /** Samples in degrees. */
  samples: Sample[];
  /** Drive command as % of the torque limit, same time base as samples. */
  effortPct: number[];
  /** Fraction of time the drive was saturated, 0–1. */
  saturationFrac: number;
  unstable: boolean;
}

/** Run the axis through a profile given in degrees. */
export function simulateServo(
  plant: ServoPlant,
  gains: ServoGains,
  profile: Profile,
  opts: { recordHz?: number; disturbance?: boolean } = {}
): ServoRun {
  const sim = new ServoSim(plant, gains);
  sim.disturbanceOn = opts.disturbance ?? true;
  sim.reset((profile.steps[0]?.value ?? 0) * DEG);
  const rec = 1 / (opts.recordHz ?? 200);
  const samples: Sample[] = [];
  const effortPct: number[] = [];
  let sat = 0;
  let n = 0;
  let unstable = false;
  for (let t = 0; t <= profile.duration + 1e-9; t += rec) {
    const r = profileValue(profile, t);
    samples.push({ t, y: toDeg(sim.theta), r });
    effortPct.push((sim.u / plant.torqueLimit) * 100);
    sim.advance(r * DEG, rec);
    if (sim.saturated) sat++;
    n++;
    if (sim.unstable) {
      unstable = true;
      break;
    }
  }
  return { samples, effortPct, saturationFrac: n ? sat / n : 0, unstable };
}
