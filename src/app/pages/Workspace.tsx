import { useEffect, useMemo, useState } from "react";
import {
  applyRepairs,
  evaluateAttempt,
  initialSettings,
  type CanAttemptSettings,
  type Evaluation,
  type HydraulicSettings,
  type Scenario,
  type ServoAttemptSettings,
} from "../../core";
import { CanBench } from "../components/CanBench";
import { Chart } from "../components/Chart";
import { HydraulicBench, HydraulicControls } from "../components/HydraulicBench";
import { ServoBench, ServoControls } from "../components/ServoBench";
import { ChecksTable, Panel } from "../components/ui";
import { MODULE_LABEL } from "../data";
import { store, summaryFor, useProgress } from "../store";

type EvalResult = ReturnType<typeof evaluateAttempt>;

export function Workspace({ sc, instructor }: { sc: Scenario; instructor: boolean }) {
  const progress = useProgress();
  const draft = progress.drafts[sc.id];
  const [settings, setSettings] = useState<unknown>(() => draft?.settings ?? initialSettings(sc));
  const [repairs, setRepairs] = useState<string[]>(() => draft?.repairs ?? []);
  const [result, setResult] = useState<EvalResult | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    store.saveDraft(sc.id, { settings, repairs });
  }, [sc.id, settings, repairs]);

  // The live bench always runs on the plant as repaired so far.
  const repairKey = repairs.join("|");
  const live = useMemo(() => applyRepairs(sc, repairs), [sc, repairKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const hintsShown = progress.hints[sc.id] ?? 0;
  const summary = summaryFor(progress, sc.id);

  const runTest = () => {
    setRunning(true);
    // Let the button state paint before the (short) synchronous run.
    setTimeout(() => {
      const ev = evaluateAttempt(sc, { settings, repairs });
      setResult(ev);
      setRunning(false);
      store.addAttempt({
        at: new Date().toISOString(),
        scenarioId: sc.id,
        settings,
        repairs,
        pass: ev.pass,
        score: ev.score,
        downtimeMin: ev.downtimeMin,
        unnecessaryRepairs: ev.unnecessaryRepairs,
        metrics: ev.metrics,
        hintsUsed: hintsShown,
      });
      document.getElementById("result")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 20);
  };

  const resetAll = () => {
    setSettings(initialSettings(sc));
    setRepairs([]);
    setResult(null);
    store.clearDraft(sc.id);
  };

  const loadAnswer = () => {
    if (sc.module === "can") {
      const init = initialSettings(sc) as CanAttemptSettings;
      for (const [id, s] of Object.entries(sc.solution.settings)) init[id] = { ...init[id], ...s };
      setSettings(init);
    } else setSettings({ ...sc.solution.settings });
    setRepairs([...sc.solution.repairs]);
  };

  return (
    <div className="workspace">
      <header className="ws-head">
        <div>
          <p className="overline">
            {MODULE_LABEL[sc.module]} · {sc.industry} · {sc.difficulty} · ~{sc.estimatedMinutes} min
          </p>
          <h1>{sc.title}</h1>
        </div>
        <div className="row gap-s">
          {summary.passed && <span className="badge pass">Signed off · best {summary.best}</span>}
          <button className="btn ghost" onClick={resetAll}>
            Start over
          </button>
        </div>
      </header>

      <div className="ws-grid">
        <aside className="ws-side">
          <Panel title="Work order">
            <p>{sc.workOrder}</p>
            <h4>Acceptance</h4>
            <ul className="objectives">
              {sc.objectives.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          </Panel>

          <Panel title="Hints" actions={<span className="muted small">{hintsShown} of {sc.hints.length} used</span>}>
            {sc.hints.slice(0, hintsShown).map((h, i) => (
              <p key={i} className="hint">
                {h}
              </p>
            ))}
            {hintsShown < sc.hints.length ? (
              <button className="btn small" onClick={() => store.revealHint(sc.id)}>
                Reveal hint {hintsShown + 1}
              </button>
            ) : (
              sc.hints.length > 0 && <p className="muted small">No more hints.</p>
            )}
            <p className="muted small">Hints used are shown on your training record.</p>
          </Panel>

          {sc.repairs.length > 0 && (
            <Panel title="Order repairs">
              <p className="muted small">Repairs cost downtime. Order only what the evidence supports.</p>
              {sc.repairs.map((r) => (
                <label key={r.id} className="repair">
                  <input
                    type="checkbox"
                    checked={repairs.includes(r.id)}
                    onChange={(e) => setRepairs(e.target.checked ? [...repairs, r.id] : repairs.filter((x) => x !== r.id))}
                  />
                  <span>
                    <b>{r.label}</b> <span className="muted">· {r.downtimeMin} min</span>
                    <br />
                    <span className="small">{r.description}</span>
                  </span>
                </label>
              ))}
            </Panel>
          )}

          {instructor && (
            <Panel title="Answer key (instructor)" className="instructor">
              <pre className="mono small">{JSON.stringify(sc.solution, null, 2)}</pre>
              <button className="btn small" onClick={loadAnswer}>
                Load answer key
              </button>
            </Panel>
          )}
        </aside>

        <main className="ws-main">
          {live.module === "servo" && (
            <>
              <ServoBench sc={live} settings={settings as ServoAttemptSettings} />
              <ServoControls sc={live} settings={settings as ServoAttemptSettings} onChange={setSettings} />
            </>
          )}
          {live.module === "hydraulic" && (
            <>
              <HydraulicBench sc={live} settings={settings as HydraulicSettings} />
              <HydraulicControls sc={live} settings={settings as HydraulicSettings} onChange={setSettings} />
            </>
          )}
          {live.module === "can" && <CanBench sc={live} settings={settings as CanAttemptSettings} onChange={setSettings} />}

          <div className="run-bar">
            <button className="btn primary big" onClick={runTest} disabled={running}>
              {running ? "Running…" : "Run acceptance test"}
            </button>
            <span className="muted small">
              {summary.attempts} attempt{summary.attempts === 1 ? "" : "s"} so far. Each run is logged.
            </span>
          </div>

          {result && <ResultView sc={sc} ev={result} />}
        </main>
      </div>
    </div>
  );
}

function ResultView({ sc, ev }: { sc: Scenario; ev: EvalResult }) {
  return (
    <section id="result" className={"result " + (ev.pass ? "pass" : "fail")} aria-live="polite">
      <header className="result-head">
        <div>
          <p className="overline">Acceptance test</p>
          <h2>{ev.pass ? "Pass: ready for sign-off" : "Fail: not ready to hand back"}</h2>
        </div>
        <div className="score">
          <span className="mono">{ev.score}</span>
          <small>score</small>
        </div>
      </header>
      {ev.downtimeMin > 0 && (
        <p className="muted">
          Repair downtime: {ev.downtimeMin} min{ev.unnecessaryRepairs > 0 ? `, including ${ev.unnecessaryRepairs} repair(s) the fault did not need` : ""}.
        </p>
      )}
      <ChecksTable checks={ev.checks} />
      <RunChart sc={sc} ev={ev} />
    </section>
  );
}

function RunChart({ sc, ev }: { sc: Scenario; ev: Evaluation }) {
  if (ev.module === "servo" && sc.module === "servo") {
    const s = ev.run.samples;
    return (
      <Chart
        ariaLabel="Test run: axis position against setpoint, with drive effort"
        x={s.map((p) => p.t)}
        xLabel="time, s"
        yLabel="position, °"
        rightLabel="effort, %"
        rightRange={[-110, 110]}
        series={[
          { label: "setpoint", y: s.map((p) => p.r), color: "var(--c-ref)", dashed: true },
          { label: "position", y: s.map((p) => p.y), color: "var(--c-main)" },
          { label: "drive effort", y: ev.run.effortPct, color: "var(--c-aux)", right: true },
        ]}
        height={280}
      />
    );
  }
  if (ev.module === "hydraulic" && sc.module === "hydraulic") {
    const s = ev.run.samples;
    return (
      <Chart
        ariaLabel="Test run: cylinder position against setpoint, with supply pressure"
        x={s.map((p) => p.t)}
        xLabel="time, s"
        yLabel="position, mm"
        rightLabel="pressure, bar"
        rightRange={[0, Math.max(sc.ratedPressureBar, ev.run.peakSupplyBar) * 1.1]}
        series={[
          { label: "setpoint", y: s.map((p) => p.r), color: "var(--c-ref)", dashed: true },
          { label: "position", y: s.map((p) => p.y), color: "var(--c-main)" },
          { label: "supply pressure", y: ev.run.supplyBar, color: "var(--c-aux)", right: true },
        ]}
        height={280}
      />
    );
  }
  if (ev.module === "can") {
    return (
      <table className="checks">
        <thead>
          <tr>
            <th>ECU</th>
            <th>Delivered</th>
            <th>Bus-off</th>
            {ev.pass && <th>Notes</th>}
          </tr>
        </thead>
        <tbody>
          {ev.run.nodes.map((n) => (
            <tr key={n.id} className={n.delivery >= 0.995 ? "ok" : "bad"}>
              <td>{n.label}</td>
              <td className="mono">{(n.delivery * 100).toFixed(1)} %</td>
              <td className="mono">{n.busOffCount}</td>
              {ev.pass && <td className="small">{n.notes.join(" ")}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return null;
}
