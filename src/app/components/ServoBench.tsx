import { useEffect, useMemo, useRef, useState } from "react";
import { ServoSim, toDeg, toRad, type ServoScenario } from "../../core";
import type { ServoAttemptSettings } from "../../core";
import { Chart } from "./Chart";
import { Panel, Slider, Stat } from "./ui";
import { Rolling, useAnimation } from "./useAnimation";

interface Props {
  sc: ServoScenario;
  settings: ServoAttemptSettings;
  onChange: (s: ServoAttemptSettings) => void;
}

export function ServoControls({ sc, settings, onChange }: Props) {
  const set = (k: keyof ServoAttemptSettings) => (v: number) => onChange({ ...settings, [k]: v });
  return (
    <Panel title="Drive parameters — position loop">
      <Slider label="Kp — proportional" unit="N·m/rad" value={settings.kp} min={sc.limits.kp[0]} max={sc.limits.kp[1]} onChange={set("kp")} help="Stiffness. Higher is faster, but rings without damping." />
      <Slider label="Ki — integral" unit="N·m/(rad·s)" value={settings.ki} min={sc.limits.ki[0]} max={sc.limits.ki[1]} onChange={set("ki")} help="Removes steady offsets from load and friction." />
      <Slider label="Kd — derivative" unit="N·m·s/rad" value={settings.kd} min={sc.limits.kd[0]} max={sc.limits.kd[1]} onChange={set("kd")} help="Damping. Acts on measured velocity, filtered." />
      <dl className="specs">
        <dt>Inertia</dt>
        <dd>{sc.plant.inertia} kg·m²</dd>
        <dt>Drive torque limit</dt>
        <dd>{sc.plant.torqueLimit} N·m</dd>
        <dt>Loop rate</dt>
        <dd>{sc.plant.sampleRate} Hz</dd>
        <dt>Encoder</dt>
        <dd>{sc.plant.encoderCounts ? `${sc.plant.encoderCounts.toLocaleString()} counts/rev` : "ideal"}</dd>
      </dl>
    </Panel>
  );
}

export function ServoBench({ sc, settings }: Omit<Props, "onChange">) {
  const sim = useMemo(() => {
    const s = new ServoSim(sc.plant, { ...settings, derivFilterHz: sc.initial.derivFilterHz });
    s.reset(toRad(sc.profile.steps[0]?.value ?? 0));
    return s;
    // A new plant (after a repair) gets a fresh simulator; gains are updated live below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sc]);
  sim.gains = { ...settings, derivFilterHz: sc.initial.derivFilterHz };

  const targets = useMemo(() => [...new Set(sc.profile.steps.map((s) => s.value))].sort((a, b) => a - b), [sc]);
  const [target, setTarget] = useState(targets[0] ?? 0);
  const [running, setRunning] = useState(true);
  const [disturb, setDisturb] = useState(true);
  const [tripped, setTripped] = useState(false);
  const buf = useRef(new Rolling(5, 3));

  useAnimation((dt) => {
    sim.disturbanceOn = disturb;
    sim.advance(toRad(target), dt);
    if (sim.unstable) {
      setTripped(true);
      setRunning(false);
      return;
    }
    buf.current.push(sim.t, toDeg(sim.theta), target, (sim.u / sc.plant.torqueLimit) * 100);
  }, running);

  const restart = () => {
    sim.reset(toRad(target));
    buf.current.clear();
    setTripped(false);
    setRunning(true);
  };
  useEffect(() => {
    buf.current.clear();
  }, [sim]);

  const b = buf.current;
  const err = target - toDeg(sim.theta);
  return (
    <Panel
      title="Live bench"
      actions={
        <div className="row gap-s">
          <label className="toggle">
            <input type="checkbox" checked={disturb} onChange={(e) => setDisturb(e.target.checked)} /> Load disturbance
          </label>
          <button className="btn small" onClick={() => (running ? setRunning(false) : setRunning(true))} disabled={tripped}>
            {running ? "Pause" : "Resume"}
          </button>
          <button className="btn small" onClick={restart}>
            Reset axis
          </button>
        </div>
      }
    >
      {tripped && (
        <div className="callout bad" role="alert">
          <strong>Drive tripped: following error.</strong> The loop went unstable. Reduce Kp or add Kd, then reset the axis.
        </div>
      )}
      <div className="bench-row">
        <Dial angle={toDeg(sim.theta)} target={target} />
        <div className="stats">
          <Stat label="Position" value={toDeg(sim.theta).toFixed(2)} unit="°" />
          <Stat label="Following error" value={err.toFixed(3)} unit="°" tone={Math.abs(err) > sc.settlingBandDeg ? "warn" : "ok"} />
          <Stat label="Velocity" value={toDeg(sim.omega).toFixed(1)} unit="°/s" />
          <Stat label="Drive effort" value={((sim.u / sc.plant.torqueLimit) * 100).toFixed(0)} unit="%" tone={sim.saturated ? "bad" : undefined} />
        </div>
      </div>
      <div className="row gap-s wrap" role="group" aria-label="Move axis to">
        <span className="muted">Move to</span>
        {targets.map((t) => (
          <button key={t} className={"btn small " + (t === target ? "on" : "")} onClick={() => setTarget(t)}>
            {t}°
          </button>
        ))}
      </div>
      <Chart
        ariaLabel="Live axis position, setpoint and drive effort"
        x={b.t}
        xLabel="time, s"
        yLabel="position, °"
        rightLabel="effort, %"
        rightRange={[-110, 110]}
        series={[
          { label: "setpoint", y: b.cols[1]!, color: "var(--c-ref)", dashed: true },
          { label: "position", y: b.cols[0]!, color: "var(--c-main)" },
          { label: "drive effort", y: b.cols[2]!, color: "var(--c-aux)", right: true },
        ]}
        height={220}
      />
    </Panel>
  );
}

function Dial({ angle, target }: { angle: number; target: number }) {
  const r = 70;
  const pt = (deg: number, rr: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [90 + rr * Math.cos(a), 90 + rr * Math.sin(a)] as const;
  };
  const [ax, ay] = pt(angle, r - 8);
  const [tx, ty] = pt(target, r + 6);
  return (
    <svg viewBox="0 0 180 180" className="dial" role="img" aria-label={`Axis at ${angle.toFixed(1)} degrees, target ${target} degrees`}>
      <circle cx="90" cy="90" r={r} className="dial-face" />
      {Array.from({ length: 24 }, (_, i) => {
        const [x1, y1] = pt(i * 15, r - 2);
        const [x2, y2] = pt(i * 15, r - (i % 6 === 0 ? 12 : 6));
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className="dial-tick" />;
      })}
      <circle cx={tx} cy={ty} r="5" className="dial-target" />
      <line x1="90" y1="90" x2={ax} y2={ay} className="dial-needle" />
      <circle cx="90" cy="90" r="6" className="dial-hub" />
    </svg>
  );
}
