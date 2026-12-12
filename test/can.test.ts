import { describe, expect, it } from "vitest";
import { simulateCan, terminationResistance, signalIntegrity, j1939Id, type CanNetwork, type CanNode } from "../src/core";

function node(id: string, sa: number, pos: number, extra: Partial<CanNode> = {}): CanNode {
  return {
    id,
    label: id,
    sourceAddress: sa,
    bitrate: 250000,
    internalTermination: false,
    wiringSwapped: false,
    positionM: pos,
    stubM: 0.3,
    name: 1000 + sa,
    messages: [
      { pgn: 0xf004 + sa, label: `${id} fast`, periodMs: 20, priority: 3, dlc: 8 },
      { pgn: 0xfef0 + (sa & 0xf), label: `${id} slow`, periodMs: 100, priority: 6, dlc: 8 },
    ],
    ...extra,
  };
}

function healthy(): CanNetwork {
  return {
    bitrate: 250000,
    trunkLengthM: 12,
    terminators: [
      { id: "t1", label: "Front", positionM: 0, ohms: 120, fitted: true },
      { id: "t2", label: "Rear", positionM: 12, ohms: 120, fitted: true },
    ],
    nodes: [node("ecm", 0x00, 1), node("tcm", 0x03, 4), node("vcu", 0x27, 8), node("display", 0x28, 11)],
  };
}

describe("CAN network", () => {
  it("measures 60 Ω with two terminators, 120 Ω with one, open with none", () => {
    const net = healthy();
    expect(terminationResistance(net)).toBeCloseTo(60);
    net.terminators[1]!.fitted = false;
    expect(terminationResistance(net)).toBeCloseTo(120);
    net.terminators[0]!.fitted = false;
    expect(terminationResistance(net)).toBe(Infinity);
    net.nodes[0]!.internalTermination = true;
    expect(terminationResistance(net)).toBeCloseTo(120);
  });

  it("builds J1939 identifiers", () => {
    expect(j1939Id(3, 0xf004, 0x00)).toBe(0x0cf00400);
    expect(j1939Id(6, 0xfeee, 0x27)).toBe(0x18feee27);
  });

  it("delivers every frame on a healthy bus", () => {
    const run = simulateCan(healthy(), { durationS: 5 });
    expect(run.errorFrames).toBe(0);
    for (const n of run.nodes) expect(n.delivery).toBeGreaterThan(0.99);
    // 4 nodes × (50 + 10) frames/s × ~148 bits at 250 kbit/s ≈ 14 %
    expect(run.busLoadPct).toBeGreaterThan(10);
    expect(run.busLoadPct).toBeLessThan(20);
  });

  it("produces errors with one terminator and many with none", () => {
    const one = healthy();
    one.terminators[1]!.fitted = false;
    const none = healthy();
    none.terminators.forEach((t) => (t.fitted = false));
    const r1 = simulateCan(one, { durationS: 5 });
    const r0 = simulateCan(none, { durationS: 5 });
    expect(r1.errorFrames).toBeGreaterThan(0);
    expect(r0.errorFramesPerSec).toBeGreaterThan(r1.errorFramesPerSec);
    expect(Math.min(...r0.nodes.map((n) => n.delivery))).toBeLessThan(0.5);
  });

  it("silences the node that loses a duplicate address claim", () => {
    const net = healthy();
    net.nodes[3]!.sourceAddress = 0x27; // display duplicates the VCU address
    net.nodes[3]!.name = 99999; // higher NAME loses
    const run = simulateCan(net, { durationS: 2 });
    expect(run.claim.cannotClaim).toEqual([{ node: "display", address: 0x27, lostTo: "vcu" }]);
    expect(run.nodes.find((n) => n.id === "display")!.delivery).toBe(0);
    expect(run.nodes.find((n) => n.id === "vcu")!.delivery).toBeGreaterThan(0.99);
  });

  it("a node on the wrong bit rate goes bus-off and disrupts everyone", () => {
    const net = healthy();
    net.nodes[2]!.bitrate = 500000;
    const run = simulateCan(net, { durationS: 5 });
    const vcu = run.nodes.find((n) => n.id === "vcu")!;
    expect(vcu.delivery).toBe(0);
    expect(vcu.busOffCount).toBeGreaterThan(0);
    expect(run.errorFrames).toBeGreaterThan(50);
  });

  it("swapped CAN_H/CAN_L behaves like an undecodable node", () => {
    const net = healthy();
    net.nodes[1]!.wiringSwapped = true;
    const run = simulateCan(net, { durationS: 2 });
    expect(run.nodes.find((n) => n.id === "tcm")!.delivery).toBe(0);
  });

  it("flags long stubs and terminators not at the ends", () => {
    const net = healthy();
    net.nodes[0]!.stubM = 3;
    net.terminators[1]!.positionM = 6;
    const si = signalIntegrity(net);
    expect(si.longStubs).toEqual(["ecm"]);
    expect(si.terminatedAtBothEnds).toBe(false);
    expect(si.severity).toBeGreaterThan(0.2);
  });

  it("is deterministic for a seed", () => {
    const one = healthy();
    one.terminators[1]!.fitted = false;
    expect(simulateCan(one, { seed: 7, durationS: 2 })).toEqual(simulateCan(one, { seed: 7, durationS: 2 }));
  });
});
