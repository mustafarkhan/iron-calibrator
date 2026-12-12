import { useId, type ReactNode } from "react";
import { METRICS, type Check } from "../../core";

export function Slider(props: {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  help?: string;
}) {
  const id = useId();
  const step = props.step ?? (props.max - props.min) / 400;
  return (
    <div className="slider">
      <div className="slider-top">
        <label htmlFor={id}>{props.label}</label>
        <input
          className="num"
          type="number"
          aria-label={`${props.label} value`}
          value={+props.value.toFixed(4)}
          min={props.min}
          max={props.max}
          step={step}
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            if (isFinite(v)) props.onChange(Math.min(props.max, Math.max(props.min, v)));
          }}
        />
        <span className="unit">{props.unit}</span>
      </div>
      <input id={id} type="range" min={props.min} max={props.max} step={step} value={props.value} onChange={(e) => props.onChange(parseFloat(e.target.value))} />
      {props.help && <p className="help">{props.help}</p>}
    </div>
  );
}

export function Panel({ title, actions, children, className }: { title: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={"panel " + (className ?? "")}>
      <header className="panel-head">
        <h3>{title}</h3>
        {actions}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function formatValue(metric: string, v: number): string {
  const d = METRICS[metric]?.decimals ?? 2;
  if (v === Infinity) return metric === "resistanceOhms" ? "open" : "never";
  if (!isFinite(v)) return "—";
  return v.toFixed(d);
}

export function ChecksTable({ checks }: { checks: Check[] }) {
  return (
    <table className="checks">
      <thead>
        <tr>
          <th>Criterion</th>
          <th>Measured</th>
          <th>Limit</th>
          <th>Result</th>
        </tr>
      </thead>
      <tbody>
        {checks.map((c) => (
          <tr key={c.metric} className={c.pass ? "ok" : "bad"}>
            <td>{c.label}</td>
            <td className="mono">
              {formatValue(c.metric, c.value)} {c.unit}
            </td>
            <td className="mono">
              {c.min !== undefined && c.max !== undefined
                ? `${c.min}–${c.max}`
                : c.max !== undefined
                  ? `≤ ${c.max}`
                  : `≥ ${c.min}`}{" "}
              {c.unit}
            </td>
            <td>
              <span className={"badge " + (c.pass ? "pass" : "fail")}>{c.pass ? "Pass" : "Fail"}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Stat({ label, value, unit, tone }: { label: string; value: string; unit?: string; tone?: "warn" | "bad" | "ok" }) {
  return (
    <div className={"stat " + (tone ?? "")}>
      <span className="stat-v mono">
        {value}
        {unit && <small> {unit}</small>}
      </span>
      <span className="stat-l">{label}</span>
    </div>
  );
}
