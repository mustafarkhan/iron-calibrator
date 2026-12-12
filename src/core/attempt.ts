/** A trainee's attempt at a scenario: the settings they chose plus the repairs they ordered. */
import type { CanNodeSettings, CanScenario, HydraulicScenario, Scenario, ServoScenario } from "./scenario";
import type { ServoGains } from "./servo";
import type { HydraulicSettings } from "./hydraulics";
import type { CanNetwork } from "./can";
import { assess, assessCan, assessHydraulic, assessServo, type CanResult, type HydraulicResult, type ServoResult } from "./assessment";

export type ServoAttemptSettings = Pick<ServoGains, "kp" | "ki" | "kd">;
export type CanAttemptSettings = Record<string, CanNodeSettings>;

export interface Attempt<S = unknown> {
  settings: S;
  repairs: string[];
}

export type Evaluation =
  | ({ module: "servo" } & ServoResult)
  | ({ module: "hydraulic" } & HydraulicResult)
  | ({ module: "can" } & CanResult);

/** Set a dotted path; array segments are matched by element `id`. */
export function setPath(obj: unknown, path: string, value: unknown): void {
  const parts = path.split(".");
  let cur: any = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    cur = Array.isArray(cur) ? cur.find((e: any) => e?.id === key) : cur?.[key];
    if (cur === undefined) throw new Error(`Bad patch path "${path}" at "${key}"`);
  }
  const last = parts[parts.length - 1]!;
  if (Array.isArray(cur)) throw new Error(`Patch path "${path}" ends on an array`);
  if (!(last in cur)) throw new Error(`Bad patch path "${path}": no field "${last}"`);
  cur[last] = value;
}

/** Copy of the scenario with the chosen repairs applied to its plant or network. */
export function applyRepairs<T extends Scenario>(sc: T, repairIds: string[]): T {
  const copy = structuredClone(sc);
  const target = copy.module === "can" ? { network: copy.network } : { plant: (copy as ServoScenario | HydraulicScenario).plant };
  for (const id of repairIds) {
    const r = sc.repairs.find((x) => x.id === id);
    if (!r) throw new Error(`Unknown repair "${id}"`);
    for (const p of r.patch) setPath(target, p.path, p.value);
  }
  return copy;
}

export function canNetworkWith(sc: CanScenario, settings: CanAttemptSettings): CanNetwork {
  const net = structuredClone(sc.network);
  for (const n of net.nodes) {
    const s = settings[n.id];
    if (!s) continue;
    if (sc.editable.sourceAddress && s.sourceAddress !== undefined) n.sourceAddress = s.sourceAddress;
    if (sc.editable.bitrate && s.bitrate !== undefined) n.bitrate = s.bitrate;
    if (sc.editable.internalTermination && s.internalTermination !== undefined) n.internalTermination = s.internalTermination;
  }
  return net;
}

export function initialSettings(sc: Scenario): unknown {
  if (sc.module === "servo") return { kp: sc.initial.kp, ki: sc.initial.ki, kd: sc.initial.kd };
  if (sc.module === "hydraulic") return { ...sc.initial };
  return Object.fromEntries(
    sc.network.nodes.map((n) => [n.id, { sourceAddress: n.sourceAddress, bitrate: n.bitrate, internalTermination: n.internalTermination }])
  );
}

export function evaluateAttempt(sc: Scenario, attempt: Attempt): Evaluation & { unnecessaryRepairs: number; downtimeMin: number } {
  const repaired = applyRepairs(sc, attempt.repairs);
  const ordered = sc.repairs.filter((r) => attempt.repairs.includes(r.id));
  const extra = {
    unnecessaryRepairs: ordered.filter((r) => !r.needed).length,
    downtimeMin: ordered.reduce((a, r) => a + r.downtimeMin, 0),
  };
  let ev: Evaluation;
  if (repaired.module === "servo") {
    const s = attempt.settings as ServoAttemptSettings;
    ev = { module: "servo", ...assessServo(repaired, { ...s, derivFilterHz: repaired.initial.derivFilterHz }) };
  } else if (repaired.module === "hydraulic") {
    ev = { module: "hydraulic", ...assessHydraulic(repaired, attempt.settings as HydraulicSettings) };
  } else {
    const net = canNetworkWith(repaired, attempt.settings as CanAttemptSettings);
    ev = { module: "can", ...assessCan(repaired, net) };
  }
  // Re-assess with the repair metrics so criteria can refer to them.
  const metrics = { ...ev.metrics, unnecessaryRepairs: extra.unnecessaryRepairs, downtimeMin: extra.downtimeMin };
  return { ...ev, ...assess(metrics, sc.criteria), ...extra };
}
