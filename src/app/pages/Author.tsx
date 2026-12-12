import { useState } from "react";
import { evaluateAttempt, initialSettings, scenarioSchema, type Scenario } from "../../core";
import { SCENARIOS } from "../data";

/** Load and check a scenario JSON file: schema errors, then a dry run of the initial state and the answer key. */
export function Author({ onLoad }: { onLoad: (sc: Scenario) => void }) {
  const [text, setText] = useState("");
  const [report, setReport] = useState<{ ok: boolean; lines: string[]; sc?: Scenario } | null>(null);

  const check = (src: string) => {
    let json: unknown;
    try {
      json = JSON.parse(src);
    } catch (e) {
      setReport({ ok: false, lines: [`Not valid JSON: ${(e as Error).message}`] });
      return;
    }
    const parsed = scenarioSchema.safeParse(json);
    if (!parsed.success) {
      setReport({ ok: false, lines: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) });
      return;
    }
    const sc = parsed.data;
    const lines: string[] = [];
    let ok = true;
    try {
      const init = evaluateAttempt(sc, { settings: initialSettings(sc), repairs: [] });
      lines.push(init.pass ? "⚠ The initial state already passes: there is no fault to find." : `✓ Initial state fails (score ${init.score}).`);
      if (init.pass) ok = false;
      let sol: unknown = sc.solution.settings;
      if (sc.module === "can") {
        const base = initialSettings(sc) as Record<string, object>;
        for (const [id, s] of Object.entries(sc.solution.settings)) base[id] = { ...base[id], ...s };
        sol = base;
      }
      const fix = evaluateAttempt(sc, { settings: sol, repairs: sc.solution.repairs });
      if (fix.pass) lines.push(`✓ Answer key passes (score ${fix.score}).`);
      else {
        ok = false;
        lines.push("✗ Answer key fails:");
        for (const c of fix.checks.filter((c) => !c.pass)) lines.push(`   ${c.label}: ${c.value} ${c.unit}`);
      }
    } catch (e) {
      ok = false;
      lines.push(`✗ Could not run: ${(e as Error).message}`);
    }
    if (SCENARIOS.has(sc.id)) lines.push(`ℹ Replaces the built-in scenario "${sc.id}" for this session.`);
    setReport({ ok, lines, sc });
  };

  return (
    <div className="author">
      <header className="ws-head">
        <div>
          <p className="overline">Instructors</p>
          <h1>Check a scenario file</h1>
        </div>
      </header>
      <p>
        Scenarios are JSON files. Copy one from the <code>scenarios/</code> folder, change the plant, the work order and the
        criteria, and paste it here. The checker validates the format, then confirms the starting state fails and the answer key
        passes.
      </p>
      <div className="row gap-s">
        <input
          type="file"
          accept="application/json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) {
              const t = await f.text();
              setText(t);
              check(t);
            }
          }}
        />
      </div>
      <textarea className="mono" rows={16} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste scenario JSON" aria-label="Scenario JSON" />
      <div className="row gap-s">
        <button className="btn primary" onClick={() => check(text)} disabled={!text.trim()}>
          Check
        </button>
        {report?.sc && (
          <button className="btn" onClick={() => onLoad(report.sc!)}>
            Open in workspace
          </button>
        )}
      </div>
      {report && (
        <pre className={"report mono " + (report.ok ? "ok" : "bad")} role="status">
          {report.lines.join("\n")}
        </pre>
      )}
    </div>
  );
}
