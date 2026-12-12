import { describe, expect, it } from "vitest";
import { HydraulicSim, profileStepMetrics, simulateHydraulic, BAR, LPM, type HydraulicPlant } from "../src/core";

const plant: HydraulicPlant = {
  pump: { maxFlowLpm: 40, compensatorBandBar: 8, filterFlowFactor: 1, supplyVolumeL: 2, externalLeakLpm100: 0.2, reliefGradientLpmPerBar: 4 },
  valve: { ratedFlowLpm: 40, ratedDropBar: 35, bandwidthHz: 60 },
  cylinder: { areaCm2: 20, strokeMm: 300, volumeL: 0.8, internalLeakLpm100: 0.1 },
  load: { massKg: 400, viscousNsPerM: 3000, coulombN: 300, externalForceN: 2000 },
  bulkModulusBar: 14000,
  sampleRate: 1000,
};
const good = { compensatorBar: 160, reliefBar: 190, positionGain: 5, velocityGain: 0 };
const move = { duration: 4, steps: [{ t: 0, value: 50 }, { t: 0.5, value: 200 }, { t: 2.5, value: 100 }] };

describe("hydraulic axis", () => {
  it("holds supply at the compensator setting with no relief flow", () => {
    const sim = new HydraulicSim(plant, good);
    sim.reset(100, 0);
    for (let i = 0; i < 200; i++) sim.advance(100, 0.01);
    expect(sim.ps / BAR).toBeGreaterThan(150);
    expect(sim.ps / BAR).toBeLessThan(160);
    expect(sim.qRelief).toBe(0);
  });

  it("dumps pump flow over the relief when relief is set below the compensator", () => {
    const sim = new HydraulicSim(plant, { ...good, reliefBar: 120 });
    sim.reset(100, 0);
    for (let i = 0; i < 200; i++) sim.advance(100, 0.01);
    // Full pump flow passes at 40 / 4 = 10 bar over cracking pressure.
    expect(sim.ps / BAR).toBeCloseTo(130, -0.5);
    expect(sim.energyRelief / sim.energyPump).toBeGreaterThan(0.8);
  });

  it("holds a static load at F/A load pressure", () => {
    const sim = new HydraulicSim(plant, good);
    sim.reset(100);
    for (let i = 0; i < 200; i++) sim.advance(100, 0.01);
    expect(sim.pl / BAR).toBeCloseTo(2000 / 20e-4 / BAR, 0);
    expect(Math.abs(sim.x * 1000 - 100)).toBeLessThan(0.5);
  });

  it("is flow-limited by the pump on a long move", () => {
    // Early on the compressed supply oil adds flow; mid-stroke the pump sets the speed.
    const sim = new HydraulicSim(plant, { ...good, positionGain: 50 });
    sim.reset(20);
    let t100 = NaN;
    let t250 = NaN;
    for (let i = 0; i < 400 && isNaN(t250); i++) {
      sim.advance(295, 0.0025);
      if (isNaN(t100) && sim.x >= 0.1) t100 = sim.t;
      if (sim.x >= 0.25) t250 = sim.t;
    }
    const vAvg = 0.15 / (t250 - t100);
    const vPump = (40 * LPM) / 20e-4;
    expect(vAvg).toBeLessThan(vPump * 1.1);
    expect(vAvg).toBeGreaterThan(vPump * 0.8);
  });

  it("moves slower with a clogged filter", () => {
    const clogged = { ...plant, pump: { ...plant.pump, filterFlowFactor: 0.4 } };
    const a = profileStepMetrics(simulateHydraulic(plant, good, move).samples, move, 1);
    const b = profileStepMetrics(simulateHydraulic(clogged, good, move).samples, move, 1);
    expect(b.riseTime).toBeGreaterThan(a.riseTime * 2);
  });

  it("oscillates when the position gain is pushed past the hydraulic resonance, sooner with aerated oil", () => {
    const settles = (p: HydraulicPlant, kp: number) =>
      isFinite(profileStepMetrics(simulateHydraulic(p, { ...good, positionGain: kp }, move).samples, move, 1).settlingTime);
    expect(settles(plant, 5)).toBe(true);
    expect(settles(plant, 40)).toBe(false);
    const aerated = { ...plant, bulkModulusBar: 3000 };
    expect(settles(plant, 10)).toBe(true);
    expect(settles(aerated, 10)).toBe(false);
  });

  it("is deterministic", () => {
    expect(simulateHydraulic(plant, good, move)).toEqual(simulateHydraulic(plant, good, move));
  });
});
