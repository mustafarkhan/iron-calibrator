/** Turns a simulation run into criterion checks, a pass/fail verdict and a 0–100 score. */
import { iae, stepMetrics, type Sample, type StepMetrics } from "./metrics";
import { simulateServo, type ServoGains, type ServoRun } from "./servo";
import { simulateHydraulic, type HydraulicRun, type HydraulicSettings } from "./hydraulics";
import { simulateCan, type CanNetwork, type CanRun } from "./can";
import type { CanScenario, Criterion, HydraulicScenario, Profile, ServoScenario } from "./index";

export interface MetricDef {
  label: string;
  unit: string;
  decimals: number;
}

export const METRICS: Record<string, MetricDef> = {
  overshootPct: { label: "Overshoot", unit: "%", decimals: 1 },
  settlingTime: { label: "Settling time", unit: "s", decimals: 2 },
  riseTime: { label: "Rise time (10–90 %)", unit: "s", decimals: 3 },
  steadyStateErrorDeg: { label: "Steady-state error", unit: "°", decimals: 2 },
  steadyStateErrorMm: { label: "Steady-state error", unit: "mm", decimals: 2 },
  iaeDegS: { label: "Integrated abs. error", unit: "°·s", decimals: 1 },
  iaeMmS: { label: "Integrated abs. error", unit: "mm·s", decimals: 1 },
  saturationPct: { label: "Drive saturated", unit: "% of time", decimals: 1 },
  peakSupplyBar: { label: "Peak supply pressure", unit: "bar", decimals: 0 },
  reliefLossPct: { label: "Pump energy lost over relief", unit: "%", decimals: 1 },
  endStopHits: { label: "End-stop hits", unit: "", decimals: 0 },
  minDeliveryPct: { label: "Worst node message delivery", unit: "%", decimals: 1 },
  errorFramesPerSec: { label: "Error frames", unit: "/s", decimals: 1 },
  resistanceOhms: { label: "CAN_H–CAN_L resistance (key off)", unit: "Ω", decimals: 0 },
  busLoadPct: { label: "Bus load", unit: "%", decimals: 1 },
  addressConflicts: { label: "Address-claim failures", unit: "", decimals: 0 },
  busOffEvents: { label: "Bus-off events", unit: "", decimals: 0 },
  unnecessaryRepairs: { label: "Unnecessary repairs ordered", unit: "", decimals: 0 },
  downtimeMin: { label: "Repair downtime", unit: "min", decimals: 0 },
};

export interface Check {
  metric: string;
  label: string;
  unit: string;
  value: number;
  max?: number;
  min?: number;
  pass: boolean;
  score: number;
}

export interface Assessment {
  pass: boolean;
  /** 0–100; 70 means every limit met exactly, higher means margin. */
  score: number;
  checks: Check[];
  metrics: Record<string, number>;
}

function scoreOne(value: number, c: Criterion): number {
  if (!isFinite(value)) return 0;
  const parts: number[] = [];
  if (c.max !== undefined) {
    if (c.max === 0) parts.push(value <= 0 ? 100 : 0);
    else {
      const r = value / c.max;
      parts.push(r <= 1 ? 70 + 30 * Math.min(1, (1 - r) / 0.5) : 70 * Math.max(0, 2 - r) * 0.5);
    }
  }
  if (c.min !== undefined) {
    if (c.min === 0) parts.push(value >= 0 ? 100 : 0);
    else {
      const r = value / c.min;
      parts.push(r >= 1 ? 70 + 30 * Math.min(1, (r - 1) / 0.5) : 70 * Math.max(0, r) * 0.5);
    }
  }
  return Math.min(...parts);
}

export function assess(metrics: Record<string, number>, criteria: Criterion[]): Assessment {
  const checks: Check[] = criteria.map((c) => {
    const def = METRICS[c.metric];
    const value = metrics[c.metric] ?? NaN;
    const pass =
      isFinite(value) && (c.max === undefined || value <= c.max + 1e-9) && (c.min === undefined || value >= c.min - 1e-9);
    return {
      metric: c.metric,
      label: def?.label ?? c.metric,
      unit: def?.unit ?? "",
      value,
      max: c.max,
      min: c.min,
      pass,
      score: scoreOne(value, c),
    };
  });
  const pass = checks.every((c) => c.pass);
  const mean = checks.reduce((a, c) => a + c.score, 0) / Math.max(1, checks.length);
  // A failed check caps the score below the pass line.
  const score = Math.round(pass ? mean : Math.min(mean, 69));
  return { pass, score, checks, metrics };
}

/** Worst-case step metrics across every setpoint change in the profile. */
export function profileStepMetrics(samples: Sample[], profile: Profile, bandAbs: number): StepMetrics {
  const worst: StepMetrics = { overshootPct: 0, riseTime: 0, settlingTime: 0, steadyStateError: 0 };
  const steps = profile.steps;
  for (let i = 1; i < steps.length; i++) {
    const s = steps[i]!;
    const prev = steps[i - 1]!;
    if (s.value === prev.value) continue;
    const end = steps[i + 1]?.t ?? profile.duration;
    const m = stepMetrics(samples, s.t, end, prev.value, s.value, 0, bandAbs);
    worst.overshootPct = Math.max(worst.overshootPct, m.overshootPct);
    worst.riseTime = Math.max(worst.riseTime, isNaN(m.riseTime) ? Infinity : m.riseTime);
    worst.settlingTime = Math.max(worst.settlingTime, isNaN(m.settlingTime) ? Infinity : m.settlingTime);
    worst.steadyStateError = Math.max(worst.steadyStateError, m.steadyStateError);
  }
  return worst;
}

export interface ServoResult extends Assessment {
  run: ServoRun;
}

export function assessServo(sc: ServoScenario, gains: ServoGains): ServoResult {
  const run = simulateServo(sc.plant, gains, sc.profile);
  const m = profileStepMetrics(run.samples, sc.profile, sc.settlingBandDeg);
  const metrics: Record<string, number> = run.unstable
    ? { overshootPct: Infinity, settlingTime: Infinity, riseTime: Infinity, steadyStateErrorDeg: Infinity, iaeDegS: Infinity, saturationPct: 100 }
    : {
        overshootPct: m.overshootPct,
        settlingTime: m.settlingTime,
        riseTime: m.riseTime,
        steadyStateErrorDeg: m.steadyStateError,
        iaeDegS: iae(run.samples),
        saturationPct: run.saturationFrac * 100,
      };
  return { ...assess(metrics, sc.criteria), run };
}

export interface HydraulicResult extends Assessment {
  run: HydraulicRun;
}

export function assessHydraulic(sc: HydraulicScenario, settings: HydraulicSettings): HydraulicResult {
  const run = simulateHydraulic(sc.plant, settings, sc.profile);
  const m = profileStepMetrics(run.samples, sc.profile, sc.settlingBandMm);
  const metrics: Record<string, number> = run.unstable
    ? { overshootPct: Infinity, settlingTime: Infinity, steadyStateErrorMm: Infinity, iaeMmS: Infinity, peakSupplyBar: Infinity, reliefLossPct: 100, endStopHits: 1 }
    : {
        overshootPct: m.overshootPct,
        settlingTime: m.settlingTime,
        riseTime: m.riseTime,
        steadyStateErrorMm: m.steadyStateError,
        iaeMmS: iae(run.samples),
        peakSupplyBar: run.peakSupplyBar,
        reliefLossPct: run.reliefLossPct,
        endStopHits: run.hitStop ? 1 : 0,
      };
  return { ...assess(metrics, sc.criteria), run };
}

export interface CanResult extends Assessment {
  run: CanRun;
}

export function assessCan(sc: CanScenario, net: CanNetwork): CanResult {
  const run = simulateCan(net, { durationS: sc.durationS, seed: sc.seed });
  const metrics: Record<string, number> = {
    minDeliveryPct: Math.min(...run.nodes.map((n) => n.delivery * 100)),
    errorFramesPerSec: run.errorFramesPerSec,
    resistanceOhms: run.resistanceOhms,
    busLoadPct: run.busLoadPct,
    addressConflicts: run.claim.cannotClaim.length + run.claim.invalid.length,
    busOffEvents: run.nodes.reduce((a, n) => a + n.busOffCount, 0),
  };
  return { ...assess(metrics, sc.criteria), run };
}
