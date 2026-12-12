/**
 * CAN / SAE J1939 network model for fault-finding practice.
 *
 * What it models, deterministically for a given seed:
 *  - Key-off resistance between CAN_H and CAN_L (the first thing a technician measures).
 *  - Signal integrity from termination count and placement, trunk length and stub length.
 *  - J1939 address claim: duplicate source addresses, the lower NAME keeps the address and
 *    the other node goes silent (Cannot Claim).
 *  - Bit-rate mismatch and swapped CAN_H/CAN_L: the node cannot decode the bus, destroys
 *    frames with active error flags until it turns error-passive, and goes bus-off when it
 *    tries to transmit.
 *  - ISO 11898-1 fault confinement: TEC/REC counters, error-active, error-passive, bus-off,
 *    with automatic bus-off recovery.
 *  - Bus arbitration on the 29-bit identifier, bus load, error frames and per-message delivery.
 */
import { createRng } from "./rng";

export interface CanMessage {
  pgn: number;
  label: string;
  periodMs: number;
  priority: number; // 0–7
  dlc: number; // 0–8
}

export interface CanNode {
  id: string;
  label: string;
  /** J1939 source address, 0–253. */
  sourceAddress: number;
  bitrate: number;
  /** Built-in 120 Ω terminator switched on. */
  internalTermination: boolean;
  /** CAN_H and CAN_L swapped at the connector. */
  wiringSwapped: boolean;
  /** Distance along the trunk, m. */
  positionM: number;
  /** Drop cable length from trunk to ECU, m. */
  stubM: number;
  /** 64-bit J1939 NAME, kept as a number; lower wins the address claim. */
  name: number;
  messages: CanMessage[];
}

export interface CanTerminator {
  id: string;
  label: string;
  positionM: number;
  ohms: number;
  fitted: boolean;
}

export interface CanNetwork {
  /** Bit rate the network is designed for, bit/s (J1939: 250 000 or 500 000). */
  bitrate: number;
  trunkLengthM: number;
  terminators: CanTerminator[];
  nodes: CanNode[];
}

/* ------------------------------------------------------------------ resistance */

export function terminationResistance(net: CanNetwork): number {
  let g = 0;
  for (const t of net.terminators) if (t.fitted) g += 1 / t.ohms;
  for (const n of net.nodes) if (n.internalTermination) g += 1 / 120;
  return g > 0 ? 1 / g : Infinity;
}

/* ------------------------------------------------------------ signal integrity */

export interface SignalIntegrity {
  terminationCount: number;
  terminatedAtBothEnds: boolean;
  trunkTooLong: boolean;
  longStubs: string[];
  /** 0 = clean, 1 = unusable. */
  severity: number;
  findings: string[];
}

export function signalIntegrity(net: CanNetwork): SignalIntegrity {
  const points: number[] = [];
  for (const t of net.terminators) if (t.fitted) points.push(t.positionM);
  for (const n of net.nodes) if (n.internalTermination) points.push(n.positionM);
  const count = points.length;
  const endTol = Math.max(0.5, net.trunkLengthM * 0.05);
  const nearStart = points.some((p) => p <= endTol);
  const nearEnd = points.some((p) => p >= net.trunkLengthM - endTol);
  const findings: string[] = [];

  let severity = 0;
  if (count === 0) {
    severity = 1;
    findings.push("No termination: the bus is open and reflections swamp every bit.");
  } else if (count === 1) {
    severity = 0.45;
    findings.push("Only one terminator: the far end reflects every edge.");
  } else if (count === 2 && !(nearStart && nearEnd)) {
    severity = 0.2;
    findings.push("Two terminators, but not at both ends of the trunk.");
  } else if (count === 3) {
    severity = 0.15;
    findings.push("Three terminators: the differential voltage is low and margins shrink.");
  } else if (count > 3) {
    severity = 0.35 + 0.1 * (count - 4);
    findings.push(`${count} terminators: the drivers are overloaded and the differential voltage collapses.`);
  }

  // ISO 11898 rule of thumb: ~40 m at 1 Mbit/s, scaling inversely with bit rate.
  const maxLen = (40 * 1e6) / net.bitrate;
  const trunkTooLong = net.trunkLengthM > maxLen;
  if (trunkTooLong) {
    severity += 0.3 * (net.trunkLengthM / maxLen - 1) + 0.1;
    findings.push(`Trunk is ${net.trunkLengthM} m; ${Math.round(maxLen)} m is the limit at ${net.bitrate / 1000} kbit/s.`);
  }

  // J1939-11/-15: stubs ≤ 1 m at 250 kbit/s; shorter at higher rates.
  const maxStub = (1 * 250e3) / net.bitrate;
  const longStubs = net.nodes.filter((n) => n.stubM > maxStub).map((n) => n.id);
  for (const n of net.nodes) {
    if (n.stubM > maxStub) {
      severity += 0.08 * (n.stubM / maxStub - 1) + 0.04;
      findings.push(`${n.label}: stub is ${n.stubM} m, limit ${maxStub} m.`);
    }
  }

  return {
    terminationCount: count,
    terminatedAtBothEnds: count >= 2 && nearStart && nearEnd,
    trunkTooLong,
    longStubs,
    severity: Math.min(1, severity),
    findings,
  };
}

/* --------------------------------------------------------------- address claim */

export interface AddressClaim {
  /** Node ids that hold their address. */
  claimed: string[];
  /** Node ids that lost the claim and are silent. */
  cannotClaim: { node: string; address: number; lostTo: string }[];
  invalid: string[];
}

export function addressClaim(net: CanNetwork, canTalk: (n: CanNode) => boolean): AddressClaim {
  const bySa = new Map<number, CanNode[]>();
  const invalid: string[] = [];
  for (const n of net.nodes) {
    if (!canTalk(n)) continue;
    if (n.sourceAddress < 0 || n.sourceAddress > 253 || !Number.isInteger(n.sourceAddress)) {
      invalid.push(n.id);
      continue;
    }
    const list = bySa.get(n.sourceAddress) ?? [];
    list.push(n);
    bySa.set(n.sourceAddress, list);
  }
  const claimed: string[] = [];
  const cannotClaim: AddressClaim["cannotClaim"] = [];
  for (const [sa, list] of bySa) {
    const sorted = [...list].sort((a, b) => a.name - b.name);
    claimed.push(sorted[0]!.id);
    for (const lost of sorted.slice(1)) cannotClaim.push({ node: lost.id, address: sa, lostTo: sorted[0]!.id });
  }
  return { claimed, cannotClaim, invalid };
}

/* --------------------------------------------------------------- traffic model */

export type ErrorState = "error-active" | "error-passive" | "bus-off" | "silent";

export interface NodeReport {
  id: string;
  label: string;
  sourceAddress: number;
  expectedFrames: number;
  deliveredFrames: number;
  /** delivered / expected, 0–1. */
  delivery: number;
  peakTec: number;
  peakRec: number;
  busOffCount: number;
  finalState: ErrorState;
  notes: string[];
}

export interface BusEvent {
  t: number;
  /** 29-bit identifier. */
  canId: number;
  pgn: number;
  sa: number;
  label: string;
  ok: boolean;
}

export interface CanRun {
  resistanceOhms: number;
  integrity: SignalIntegrity;
  claim: AddressClaim;
  nodes: NodeReport[];
  busLoadPct: number;
  errorFrames: number;
  errorFramesPerSec: number;
  /** First frames on the bus, for the bus-monitor view. */
  trace: BusEvent[];
  durationS: number;
}

export function j1939Id(priority: number, pgn: number, sa: number): number {
  return ((priority & 7) << 26) | ((pgn & 0x3ffff) << 8) | (sa & 0xff);
}

/** Extended data frame length with average bit stuffing, plus interframe space. */
function frameBits(dlc: number): number {
  const raw = 67 + 8 * dlc;
  return Math.round(raw + (34 + 8 * dlc) / 5) + 3;
}

interface NodeState {
  cfg: CanNode;
  canDecode: boolean;
  silent: boolean;
  tec: number;
  rec: number;
  busOffUntil: number;
  report: NodeReport;
}

const ERROR_FRAME_BITS = 23;
const BUS_OFF_RECOVERY_S = 0.1;

function stateOf(n: NodeState, t: number): ErrorState {
  if (n.silent) return "silent";
  if (t < n.busOffUntil) return "bus-off";
  if (n.tec > 127 || n.rec > 127) return "error-passive";
  return "error-active";
}

export function simulateCan(net: CanNetwork, opts: { durationS?: number; seed?: number; traceLimit?: number } = {}): CanRun {
  const T = opts.durationS ?? 10;
  const rng = createRng(opts.seed ?? 1);
  const bitTime = 1 / net.bitrate;
  const integrity = signalIntegrity(net);
  const decodes = (n: CanNode) => n.bitrate === net.bitrate && !n.wiringSwapped;
  const claim = addressClaim(net, decodes);
  const lostIds = new Set(claim.cannotClaim.map((c) => c.node).concat(claim.invalid));

  const nodes: NodeState[] = net.nodes.map((cfg) => {
    const notes: string[] = [];
    if (cfg.bitrate !== net.bitrate) notes.push(`Configured for ${cfg.bitrate / 1000} kbit/s; the network runs ${net.bitrate / 1000} kbit/s.`);
    if (cfg.wiringSwapped) notes.push("CAN_H and CAN_L swapped at the connector.");
    const lost = claim.cannotClaim.find((c) => c.node === cfg.id);
    if (lost) notes.push(`Lost address claim for SA ${lost.address} (0x${lost.address.toString(16).toUpperCase()}) to ${lost.lostTo}; sends Cannot Claim and stays silent.`);
    if (claim.invalid.includes(cfg.id)) notes.push(`Source address ${cfg.sourceAddress} is not a valid J1939 address.`);
    const expected = cfg.messages.reduce((a, m) => a + Math.floor((T * 1000) / m.periodMs), 0);
    return {
      cfg,
      canDecode: decodes(cfg),
      silent: lostIds.has(cfg.id),
      tec: 0,
      rec: 0,
      busOffUntil: -1,
      report: {
        id: cfg.id,
        label: cfg.label,
        sourceAddress: cfg.sourceAddress,
        expectedFrames: expected,
        deliveredFrames: 0,
        delivery: 0,
        peakTec: 0,
        peakRec: 0,
        busOffCount: 0,
        finalState: "error-active",
        notes,
      },
    };
  });

  interface Pending {
    node: NodeState;
    msg: CanMessage;
    canId: number;
    ready: number;
    deadline: number;
  }

  // Every scheduled transmission, staggered a little per node so start-up is realistic.
  const schedule: Pending[] = [];
  nodes.forEach((n, ni) => {
    n.cfg.messages.forEach((m, mi) => {
      const period = m.periodMs / 1000;
      const offset = ((ni * 7 + mi * 3) % 10) * 0.0011;
      for (let k = 0; ; k++) {
        const ready = offset + k * period;
        if (ready >= T || k >= Math.floor((T * 1000) / m.periodMs)) break;
        schedule.push({ node: n, msg: m, canId: j1939Id(m.priority, m.pgn, n.cfg.sourceAddress), ready, deadline: ready + period });
      }
    });
  });
  schedule.sort((a, b) => a.ready - b.ready);

  // Reflections matter more on long trunks and at higher bit rates.
  const lengthFactor = 0.3 + 0.7 * Math.min(1, net.trunkLengthM / ((40 * 1e6) / net.bitrate / 6));
  const pErrBase =
    integrity.severity >= 1 ? 1 : Math.min(0.98, 0.4 * integrity.severity ** 2 * (net.bitrate / 250e3) * lengthFactor);
  const trace: BusEvent[] = [];
  const traceLimit = opts.traceLimit ?? 400;
  let busy = 0;
  let errorFrames = 0;
  let t = 0;
  let si = 0;
  const pending: Pending[] = [];

  const bump = (n: NodeState, dTec: number, dRec: number) => {
    n.tec = Math.max(0, n.tec + dTec);
    n.rec = Math.max(0, Math.min(255, n.rec + dRec));
    n.report.peakTec = Math.max(n.report.peakTec, n.tec);
    n.report.peakRec = Math.max(n.report.peakRec, n.rec);
    if (n.tec > 255) {
      n.busOffUntil = t + BUS_OFF_RECOVERY_S;
      n.report.busOffCount++;
      n.tec = 0;
      n.rec = 0;
    }
  };

  while (t < T) {
    while (si < schedule.length && schedule[si]!.ready <= t) pending.push(schedule[si++]!);
    // Drop frames whose next instance is due (the ECU overwrites its transmit buffer).
    for (let i = pending.length - 1; i >= 0; i--) if (pending[i]!.deadline <= t) pending.splice(i, 1);

    const contenders = pending.filter((p) => {
      const st = stateOf(p.node, t);
      return st === "error-active" || st === "error-passive";
    });
    if (contenders.length === 0) {
      const nextReady = si < schedule.length ? schedule[si]!.ready : T;
      const nextRecovery = Math.min(...nodes.map((n) => (n.busOffUntil > t ? n.busOffUntil : Infinity)));
      t = Math.max(t + bitTime, Math.min(nextReady, nextRecovery, T));
      continue;
    }

    // Arbitration: lowest identifier wins.
    contenders.sort((a, b) => a.canId - b.canId);
    const f = contenders[0]!;
    const tx = f.node;
    const bits = frameBits(f.msg.dlc);
    const others = nodes.filter((n) => n !== tx && stateOf(n, t) !== "bus-off" && stateOf(n, t) !== "silent");

    let ok: boolean;
    if (!tx.canDecode) {
      // A node on the wrong bit rate or with swapped wires cannot send a valid frame.
      ok = false;
    } else {
      const disruptor = others.some((n) => !n.canDecode && n.rec <= 127);
      ok = !disruptor && rng() >= pErrBase;
    }

    if (ok) {
      bump(tx, -1, 0);
      for (const n of others) bump(n, 0, n.canDecode ? -1 : 1);
      tx.report.deliveredFrames++;
      pending.splice(pending.indexOf(f), 1);
      busy += bits * bitTime;
      t += bits * bitTime;
    } else {
      errorFrames++;
      bump(tx, 8, 0);
      for (const n of others) bump(n, 0, 1);
      // The error is flagged somewhere mid-frame.
      const used = Math.round(bits * 0.5) + ERROR_FRAME_BITS;
      busy += used * bitTime;
      t += used * bitTime;
    }
    if (trace.length < traceLimit) trace.push({ t, canId: f.canId, pgn: f.msg.pgn, sa: tx.cfg.sourceAddress, label: f.msg.label, ok });
  }

  for (const n of nodes) {
    n.report.delivery = n.report.expectedFrames ? n.report.deliveredFrames / n.report.expectedFrames : 1;
    n.report.finalState = stateOf(n, T);
    if (n.report.busOffCount) n.report.notes.push(`Went bus-off ${n.report.busOffCount}×.`);
  }

  return {
    resistanceOhms: terminationResistance(net),
    integrity,
    claim,
    nodes: nodes.map((n) => n.report),
    busLoadPct: (busy / T) * 100,
    errorFrames,
    errorFramesPerSec: errorFrames / T,
    trace,
    durationS: T,
  };
}
