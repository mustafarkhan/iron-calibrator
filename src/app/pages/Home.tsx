import { COURSES, MODULE_LABEL, SCENARIOS } from "../data";
import { summaryFor, useProgress } from "../store";
import type { Scenario } from "../../core";

export function Home({ extra }: { extra: Scenario[] }) {
  const progress = useProgress();
  return (
    <div className="home">
      <section className="hero">
        <h1>Fault-finding practice for servo, hydraulic and CAN systems</h1>
        <p className="lede">
          Each job is a real-world fault on a simulated machine. Read the work order, use the bench and the diagnostic tools,
          change settings or order repairs, then run the acceptance test. Every run is scored against the job's criteria and logged
          on your training record.
        </p>
      </section>

      {COURSES.map((c) => {
        const done = c.scenarios.filter((id) => summaryFor(progress, id).passed).length;
        return (
          <section key={c.id} className="course">
            <header className="course-head">
              <div>
                <h2>{c.title}</h2>
                <p className="muted">{c.description}</p>
              </div>
              <div className="progress" aria-label={`${done} of ${c.scenarios.length} jobs signed off`}>
                <div className="bar">
                  <i style={{ width: `${(done / c.scenarios.length) * 100}%` }} />
                </div>
                <span className="mono small">
                  {done} / {c.scenarios.length} signed off
                </span>
              </div>
            </header>
            <ol className="cards">
              {c.scenarios.map((id, i) => {
                const sc = SCENARIOS.get(id)!;
                return <Card key={id} sc={sc} n={i + 1} />;
              })}
            </ol>
          </section>
        );
      })}

      {extra.length > 0 && (
        <section className="course">
          <header className="course-head">
            <h2>Loaded scenarios</h2>
          </header>
          <ol className="cards">
            {extra.map((sc, i) => (
              <Card key={sc.id} sc={sc} n={i + 1} />
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function Card({ sc, n }: { sc: Scenario; n: number }) {
  const progress = useProgress();
  const s = summaryFor(progress, sc.id);
  return (
    <li className={"card mod-" + sc.module}>
      <a href={`#/job/${sc.id}`}>
        <span className="card-n mono">{String(n).padStart(2, "0")}</span>
        <span className="overline">
          {MODULE_LABEL[sc.module]} · {sc.difficulty}
        </span>
        <h3>{sc.title}</h3>
        <span className="muted small">
          {sc.industry} · ~{sc.estimatedMinutes} min
        </span>
        <span className="card-foot">
          {s.passed ? (
            <span className="badge pass">Signed off · {s.best}</span>
          ) : s.attempts ? (
            <span className="badge warn">In progress · {s.attempts} run{s.attempts > 1 ? "s" : ""}</span>
          ) : (
            <span className="badge">Not started</span>
          )}
        </span>
      </a>
    </li>
  );
}
