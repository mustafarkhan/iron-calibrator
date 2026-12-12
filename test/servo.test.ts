import { describe, expect, it } from "vitest";
import { simulateServo, stepMetrics, type ServoPlant } from "../src/core";

const ideal: ServoPlant = {
  inertia: 0.5,
  viscous: 0.2,
  coulomb: 0,
  torqueLimit: 1e9,
  sampleRate: 10000,
  encoderCounts: 0,
  disturbance: { constantLoad: 0, vibrationAmplitude: 0, vibrationFreqHz: 1 },
};
const step = { duration: 4, steps: [{ t: 0, value: 0 }, { t: 0.1, value: 10 }] };

describe("servo plant", () => {
  it("matches the analytic second-order overshoot under PD control", () => {
    // Closed loop: J s² + (b + Kd) s + Kp  →  ζ = (b+Kd) / (2√(Kp J))
    for (const zeta of [0.2, 0.4, 0.6]) {
      const kp = 200;
      const kd = zeta * 2 * Math.sqrt(kp * ideal.inertia) - ideal.viscous;
      const run = simulateServo(ideal, { kp, ki: 0, kd, derivFilterHz: 2000 }, step, { recordHz: 5000 });
      const m = stepMetrics(run.samples, 0.1, 4, 0, 10);
      const expected = 100 * Math.exp((-zeta * Math.PI) / Math.sqrt(1 - zeta * zeta));
      expect(m.overshootPct).toBeCloseTo(expected, 0);
    }
  });

  it("matches the analytic natural frequency (peak time)", () => {
    const kp = 200;
    const zeta = 0.3;
    const kd = zeta * 2 * Math.sqrt(kp * ideal.inertia) - ideal.viscous;
    const run = simulateServo(ideal, { kp, ki: 0, kd, derivFilterHz: 2000 }, step, { recordHz: 5000 });
    const wn = Math.sqrt(kp / ideal.inertia);
    const tp = Math.PI / (wn * Math.sqrt(1 - zeta * zeta));
    const peak = run.samples.reduce((a, s) => (s.y > a.y ? s : a));
    expect(peak.t - 0.1).toBeCloseTo(tp, 2);
  });

  it("needs integral action to remove a constant-load offset", () => {
    const loaded = { ...ideal, disturbance: { ...ideal.disturbance, constantLoad: -20 } };
    const pd = simulateServo(loaded, { kp: 200, ki: 0, kd: 15, derivFilterHz: 500 }, step);
    const pid = simulateServo(loaded, { kp: 200, ki: 400, kd: 15, derivFilterHz: 500 }, step);
    const last = (r: typeof pd) => r.samples[r.samples.length - 1]!.y;
    // P-only offset = load / Kp = 20 / 200 rad ≈ 5.7°
    expect(10 - last(pd)).toBeCloseTo((20 / 200) * (180 / Math.PI), 1);
    expect(Math.abs(10 - last(pid))).toBeLessThan(0.05);
  });

  it("limits acceleration when the drive saturates and does not wind up", () => {
    const limited = { ...ideal, torqueLimit: 5 };
    const run = simulateServo(limited, { kp: 500, ki: 2000, kd: 30, derivFilterHz: 500 }, step);
    expect(run.saturationFrac).toBeGreaterThan(0.05);
    const m = stepMetrics(run.samples, 0.1, 4, 0, 10, 0, 0.2);
    expect(m.overshootPct).toBeLessThan(25);
    expect(m.settlingTime).toBeLessThan(3);
  });

  it("flags an unstable loop", () => {
    const run = simulateServo({ ...ideal, sampleRate: 200 }, { kp: 5000, ki: 0, kd: 200, derivFilterHz: 100 }, step);
    expect(run.unstable).toBe(true);
  });

  it("is deterministic", () => {
    const g = { kp: 100, ki: 10, kd: 5, derivFilterHz: 200 };
    const vib = { ...ideal, disturbance: { constantLoad: 0, vibrationAmplitude: 10, vibrationFreqHz: 2 } };
    expect(simulateServo(vib, g, step)).toEqual(simulateServo(vib, g, step));
  });
});
