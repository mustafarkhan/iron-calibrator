/**
 * Every scenario file must parse, start in a failing state, and pass with its answer key.
 * Instructors can run `npm run validate-scenarios` after writing a new scenario.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { courseSchema, evaluateAttempt, initialSettings, parseScenario, type Scenario } from "../src/core";

const dir = path.resolve(import.meta.dirname, "../scenarios");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
const scenarios: Scenario[] = files.map((f) => parseScenario(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))));

function solutionSettings(sc: Scenario) {
  if (sc.module !== "can") return sc.solution.settings;
  const init = initialSettings(sc) as Record<string, object>;
  for (const [id, s] of Object.entries(sc.solution.settings)) init[id] = { ...init[id], ...s };
  return init;
}

describe("scenario library", () => {
  it("has unique ids matching file names", () => {
    expect(new Set(scenarios.map((s) => s.id)).size).toBe(scenarios.length);
    scenarios.forEach((s, i) => expect(files[i]).toBe(`${s.id}.json`));
  });

  it("course files reference existing scenarios", () => {
    const cdir = path.resolve(import.meta.dirname, "../courses");
    for (const f of fs.readdirSync(cdir)) {
      const c = courseSchema.parse(JSON.parse(fs.readFileSync(path.join(cdir, f), "utf8")));
      for (const id of c.scenarios) expect(scenarios.map((s) => s.id)).toContain(id);
    }
  });

  for (const sc of scenarios) {
    describe(sc.id, () => {
      it("fails in its initial state", () => {
        expect(evaluateAttempt(sc, { settings: initialSettings(sc), repairs: [] }).pass).toBe(false);
      });
      it("passes with the answer key, without unnecessary repairs", () => {
        const ev = evaluateAttempt(sc, { settings: solutionSettings(sc), repairs: sc.solution.repairs });
        expect(ev.checks.filter((c) => !c.pass)).toEqual([]);
        expect(ev.unnecessaryRepairs).toBe(0);
      });
      it("answer key respects the trainee's control limits", () => {
        if (sc.module === "servo" || sc.module === "hydraulic") {
          const lim = sc.limits as Record<string, [number, number]>;
          for (const [k, v] of Object.entries(sc.solution.settings)) {
            expect(v).toBeGreaterThanOrEqual(lim[k]![0]);
            expect(v).toBeLessThanOrEqual(lim[k]![1]);
          }
        }
      });
      it("lists every needed repair in the answer key", () => {
        expect(sc.repairs.filter((r) => r.needed).map((r) => r.id).sort()).toEqual([...sc.solution.repairs].sort());
      });
    });
  }
});
