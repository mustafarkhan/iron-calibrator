/** Step-response metrics, computed the same way for every module. */

export interface Sample {
  t: number;
  y: number;
  r: number;
}

export interface StepMetrics {
  /** Overshoot past the new setpoint, % of step size. */
  overshootPct: number;
  /** 10–90 % rise time, s. NaN if the response never reached 90 %. */
  riseTime: number;
  /** Time after the step until the response stays inside the band, s. NaN if it never settles. */
  settlingTime: number;
  /** |r − y| averaged over the last 10 % of the window. */
  steadyStateError: number;
}

/**
 * Metrics for one step that happens at `tStep` and is observed until `tEnd`.
 * `bandFrac` is the settling band as a fraction of the step size (0.02 = 2 %),
 * with `bandAbs` as a floor in absolute units.
 */
export function stepMetrics(
  samples: Sample[],
  tStep: number,
  tEnd: number,
  from: number,
  to: number,
  bandFrac = 0.02,
  bandAbs = 0
): StepMetrics {
  const win = samples.filter((s) => s.t >= tStep && s.t <= tEnd);
  const size = to - from;
  const dir = Math.sign(size) || 1;
  const mag = Math.abs(size);
  const band = Math.max(bandFrac * mag, bandAbs);

  let peak = -Infinity;
  let t10 = NaN;
  let t90 = NaN;
  let lastOut = tStep;
  for (const s of win) {
    const progress = mag > 0 ? ((s.y - from) * dir) / mag : 1;
    peak = Math.max(peak, progress);
    if (isNaN(t10) && progress >= 0.1) t10 = s.t;
    if (isNaN(t90) && progress >= 0.9) t90 = s.t;
    if (Math.abs(s.y - to) > band) lastOut = s.t;
  }
  const tail = win.slice(Math.floor(win.length * 0.9));
  const sse = tail.length ? tail.reduce((a, s) => a + Math.abs(to - s.y), 0) / tail.length : NaN;
  const last = win[win.length - 1];
  const settled = last !== undefined && Math.abs(last.y - to) <= band;

  return {
    overshootPct: Math.max(0, (peak - 1) * 100),
    riseTime: isNaN(t10) || isNaN(t90) ? NaN : t90 - t10,
    settlingTime: settled ? lastOut - tStep : NaN,
    steadyStateError: sse,
  };
}

/** Integral of absolute error over the whole run. */
export function iae(samples: Sample[]): number {
  let sum = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    sum += Math.abs(b.r - b.y) * (b.t - a.t);
  }
  return sum;
}
