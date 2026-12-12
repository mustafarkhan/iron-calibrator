import { useRef } from "react";
import { COURSES, MODULE_LABEL, SCENARIOS } from "../data";
import { store, summaryFor, useProgress, type Progress } from "../store";

function download(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function Record() {
  const p = useProgress();
  const fileRef = useRef<HTMLInputElement>(null);
  const ids = COURSES.flatMap((c) => c.scenarios);

  const exportCsv = () => {
    const rows = [["trainee", "scenario", "module", "time", "pass", "score", "downtime_min", "unnecessary_repairs", "hints_used", "repairs", "settings"]];
    for (const a of p.attempts) {
      const sc = SCENARIOS.get(a.scenarioId);
      rows.push([p.trainee, a.scenarioId, sc?.module ?? "", a.at, String(a.pass), String(a.score), String(a.downtimeMin), String(a.unnecessaryRepairs), String(a.hintsUsed), a.repairs.join(" "), JSON.stringify(a.settings)]);
    }
    download(`loopbench-${p.trainee || "trainee"}.csv`, rows.map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv");
  };

  const importJson = async (f: File) => {
    try {
      const data = JSON.parse(await f.text()) as Progress;
      if (data.version !== 1 || !Array.isArray(data.attempts)) throw new Error("Not a LoopBench record");
      store.replace(data);
    } catch (e) {
      alert(`Could not import: ${(e as Error).message}`);
    }
  };

  return (
    <div className="record">
      <header className="ws-head">
        <div>
          <p className="overline">Training record</p>
          <h1>{p.trainee || "Unnamed trainee"}</h1>
        </div>
        <div className="row gap-s no-print">
          <button className="btn" onClick={() => window.print()}>
            Print
          </button>
          <button className="btn" onClick={exportCsv}>
            Export CSV
          </button>
          <button className="btn" onClick={() => download(`loopbench-${p.trainee || "trainee"}.json`, JSON.stringify(p, null, 2), "application/json")}>
            Export JSON
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            Import JSON
          </button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
        </div>
      </header>

      <label className="name no-print">
        Trainee name{" "}
        <input value={p.trainee} onChange={(e) => store.setTrainee(e.target.value)} placeholder="Name or employee ID" />
      </label>

      <table className="checks">
        <thead>
          <tr>
            <th>Job</th>
            <th>Module</th>
            <th>Status</th>
            <th>Runs</th>
            <th>Passed on run</th>
            <th>Best score</th>
            <th>Hints</th>
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => {
            const sc = SCENARIOS.get(id)!;
            const s = summaryFor(p, id);
            return (
              <tr key={id} className={s.passed ? "ok" : ""}>
                <td>
                  <a href={`#/job/${id}`}>{sc.title}</a>
                </td>
                <td>{MODULE_LABEL[sc.module]}</td>
                <td>{s.passed ? <span className="badge pass">Signed off</span> : s.attempts ? "In progress" : "Not started"}</td>
                <td className="mono">{s.attempts}</td>
                <td className="mono">{s.firstPassAttempt ?? "—"}</td>
                <td className="mono">{s.attempts ? s.best : "—"}</td>
                <td className="mono">
                  {p.hints[id] ?? 0} / {sc.hints.length}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <p className="muted small">
        Records are stored in this browser only. Export them to hand in or to keep a copy.{" "}
        <button
          className="link no-print"
          onClick={() => {
            if (confirm("Delete all runs, hints and drafts in this browser?")) store.reset();
          }}
        >
          Clear record
        </button>
      </p>
    </div>
  );
}
