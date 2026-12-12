import { useMemo, useRef, useState } from "react";
import { HydraulicSim, toBar, toLpm, type HydraulicScenario, type HydraulicSettings } from "../../core";
import { Chart } from "./Chart";
import { Panel, Slider, Stat } from "./ui";
import { Rolling, useAnimation } from "./useAnimation";

interface Props {
  sc: HydraulicScenario;
  settings: HydraulicSettings;
  onChange: (s: HydraulicSettings) => void;
}

export function HydraulicControls({ sc, settings, onChange }: Props) {
  const set = (k: keyof HydraulicSettings) => (v: number) => onChange({ ...settings, [k]: v });
  const L = sc.limits;
  return (
    <Panel title="Power unit and axis controller">
      <Slider label="Pump compensator" unit="bar" value={settings.compensatorBar} min={L.compensatorBar[0]} max={L.compensatorBar[1]} step={1} onChange={set("compensatorBar")} help="Pressure where the variable pump de-strokes to zero flow." />
      <Slider label="Relief valve cracking" unit="bar" value={settings.reliefBar} min={L.reliefBar[0]} max={L.reliefBar[1]} step={1} onChange={set("reliefBar")} help="Safety valve: dumps flow to tank above this pressure." />
      <Slider label="Position gain" unit="% spool/mm" value={settings.positionGain} min={L.positionGain[0]} max={L.positionGain[1]} step={0.1} onChange={set("positionGain")} help="Spool opening per mm of position error." />
      <Slider label="Velocity feedback" unit="% spool per mm/s" value={settings.velocityGain} min={L.velocityGain[0]} max={L.velocityGain[1]} step={0.001} onChange={set("velocityGain")} help="Subtracts spool opening in proportion to speed." />
      <dl className="specs">
        <dt>Pump</dt>
        <dd>{sc.plant.pump.maxFlowLpm} L/min max</dd>
        <dt>Cylinder</dt>
        <dd>
          {sc.plant.cylinder.areaCm2} cm² × {sc.plant.cylinder.strokeMm} mm
        </dd>
        <dt>Moving mass</dt>
        <dd>{sc.plant.load.massKg} kg</dd>
        <dt>External load</dt>
        <dd>{(sc.plant.load.externalForceN / 1000).toFixed(1)} kN</dd>
        <dt>Component rating</dt>
        <dd>{sc.ratedPressureBar} bar</dd>
      </dl>
    </Panel>
  );
}

export function HydraulicBench({ sc, settings }: Omit<Props, "onChange">) {
  const targets = useMemo(() => [...new Set(sc.profile.steps.map((s) => s.value))].sort((a, b) => a - b), [sc]);
  const sim = useMemo(() => {
    const s = new HydraulicSim(sc.plant, settings);
    s.reset(targets[0] ?? 0);
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sc]);
  sim.settings = settings;
  const [target, setTarget] = useState(targets[0] ?? 0);
  const [running, setRunning] = useState(true);
  const buf = useRef(new Rolling(6, 3));
  const lastSim = useRef(sim);
  if (lastSim.current !== sim) {
    lastSim.current = sim;
    buf.current.clear();
  }

  useAnimation((dt) => {
    sim.advance(target, dt);
    buf.current.push(sim.t, sim.x * 1000, target, toBar(sim.ps));
  }, running);

  const b = buf.current;
  const ps = toBar(sim.ps);
  const reliefOpen = sim.qRelief > 1e-7;
  return (
    <Panel
      title="Live bench"
      actions={
        <div className="row gap-s">
          <button className="btn small" onClick={() => setRunning(!running)}>
            {running ? "Pause" : "Resume"}
          </button>
          <button
            className="btn small"
            onClick={() => {
              sim.reset(target);
              buf.current.clear();
            }}
          >
            Reset axis
          </button>
        </div>
      }
    >
      <div className="bench-row">
        <Cylinder posMm={sim.x * 1000} strokeMm={sc.plant.cylinder.strokeMm} targetMm={target} />
        <div className="stats">
          <Stat label="Position" value={(sim.x * 1000).toFixed(1)} unit="mm" />
          <Stat label="Supply pressure" value={ps.toFixed(0)} unit="bar" tone={ps > sc.ratedPressureBar ? "bad" : undefined} />
          <Stat label="Load pressure" value={toBar(sim.pl).toFixed(0)} unit="bar" />
          <Stat label="Pump flow" value={toLpm(sim.qPump).toFixed(1)} unit="L/min" />
          <Stat label="Relief flow" value={toLpm(sim.qRelief).toFixed(1)} unit="L/min" tone={reliefOpen ? "bad" : "ok"} />
          <Stat label="Spool" value={(sim.spool * 100).toFixed(0)} unit="%" />
        </div>
      </div>
      <div className="row gap-s wrap" role="group" aria-label="Move cylinder to">
        <span className="muted">Move to</span>
        {targets.map((t) => (
          <button key={t} className={"btn small " + (t === target ? "on" : "")} onClick={() => setTarget(t)}>
            {t} mm
          </button>
        ))}
      </div>
      <Chart
        ariaLabel="Live cylinder position, setpoint and supply pressure"
        x={b.t}
        xLabel="time, s"
        yLabel="position, mm"
        rightLabel="supply, bar"
        rightRange={[0, Math.max(sc.limits.reliefBar[1], sc.ratedPressureBar) * 1.05]}
        series={[
          { label: "setpoint", y: b.cols[1]!, color: "var(--c-ref)", dashed: true },
          { label: "position", y: b.cols[0]!, color: "var(--c-main)" },
          { label: "supply pressure", y: b.cols[2]!, color: "var(--c-aux)", right: true },
        ]}
        height={220}
      />
    </Panel>
  );
}

function Cylinder({ posMm, strokeMm, targetMm }: { posMm: number; strokeMm: number; targetMm: number }) {
  const W = 220;
  const barrel = 130;
  const frac = Math.max(0, Math.min(1, posMm / strokeMm));
  const piston = 20 + frac * (barrel - 20);
  const tgt = 20 + (targetMm / strokeMm) * (barrel - 20);
  return (
    <svg viewBox={`0 0 ${W} 90`} className="cyl" role="img" aria-label={`Cylinder at ${posMm.toFixed(0)} of ${strokeMm} millimetres`}>
      <rect x="10" y="25" width={barrel} height="40" rx="4" className="cyl-barrel" />
      <rect x={piston - 4} y="27" width="8" height="36" className="cyl-piston" />
      <rect x={piston + 4} y="40" width={W - 20 - piston} height="10" className="cyl-rod" />
      <line x1={tgt} x2={tgt} y1="14" y2="76" className="cyl-target" />
      <text x={tgt} y="10" textAnchor="middle" className="cyl-label">
        target
      </text>
    </svg>
  );
}
