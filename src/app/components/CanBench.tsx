import { useMemo, useState } from "react";
import { canNetworkWith, signalIntegrity, simulateCan, terminationResistance, type CanAttemptSettings, type CanRun, type CanScenario } from "../../core";
import { Chart } from "./Chart";
import { Panel } from "./ui";

interface Props {
  sc: CanScenario;
  settings: CanAttemptSettings;
  onChange: (s: CanAttemptSettings) => void;
}

const hex = (n: number) => "0x" + n.toString(16).toUpperCase().padStart(2, "0");

export function CanBench({ sc, settings, onChange }: Props) {
  const net = useMemo(() => canNetworkWith(sc, settings), [sc, settings]);
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<"none" | "meter" | "scope" | "monitor">("none");
  const [capture, setCapture] = useState<CanRun | null>(null);
  const node = net.nodes.find((n) => n.id === selected);

  const runCapture = () => {
    setCapture(simulateCan(net, { durationS: 2, seed: sc.seed + 1000, traceLimit: 60 }));
    setTool("monitor");
  };

  const update = (id: string, patch: Partial<CanAttemptSettings[string]>) => {
    onChange({ ...settings, [id]: { ...settings[id], ...patch } });
    setCapture(null);
  };

  return (
    <>
      <Panel title="Network layout">
        <Topology sc={sc} net={net} selected={selected} onSelect={setSelected} />
        <p className="muted small">Select an ECU to open it in the service tool.</p>
      </Panel>

      <Panel title="Diagnostic tools">
        <div className="row gap-s wrap" role="toolbar">
          <button className={"btn " + (tool === "meter" ? "on" : "")} onClick={() => setTool("meter")}>
            Multimeter (key off)
          </button>
          <button className={"btn " + (tool === "scope" ? "on" : "")} onClick={() => setTool("scope")}>
            Oscilloscope
          </button>
          <button className={"btn " + (tool === "monitor" ? "on" : "")} onClick={runCapture}>
            Bus monitor (2 s capture)
          </button>
        </div>
        {tool === "meter" && <Meter ohms={terminationResistance(net)} />}
        {tool === "scope" && <Scope severity={signalIntegrity(net).severity} />}
        {tool === "monitor" && capture && <Monitor run={capture} />}
      </Panel>

      {node && (
        <Panel title={`Service tool — ${node.label}`} actions={<button className="btn small" onClick={() => setSelected(null)}>Close</button>}>
          <div className="form-grid">
            <label htmlFor="sa">Source address</label>
            {sc.editable.sourceAddress ? (
              <input
                id="sa"
                className="num"
                type="number"
                min={0}
                max={253}
                value={node.sourceAddress}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) update(node.id, { sourceAddress: v });
                }}
              />
            ) : (
              <span className="mono">{node.sourceAddress}</span>
            )}
            <span className="mono muted">{hex(node.sourceAddress)}</span>

            <label htmlFor="br">Bit rate</label>
            {sc.editable.bitrate ? (
              <select id="br" value={node.bitrate} onChange={(e) => update(node.id, { bitrate: parseInt(e.target.value, 10) })}>
                {sc.bitrateOptions.map((b) => (
                  <option key={b} value={b}>
                    {b / 1000} kbit/s
                  </option>
                ))}
              </select>
            ) : (
              <span className="mono">{node.bitrate / 1000} kbit/s</span>
            )}
            <span />

            <label htmlFor="term">Internal 120 Ω termination</label>
            {sc.editable.internalTermination ? (
              <input id="term" type="checkbox" checked={node.internalTermination} onChange={(e) => update(node.id, { internalTermination: e.target.checked })} />
            ) : (
              <span>{node.internalTermination ? "On" : "Off"}</span>
            )}
            <span />
          </div>
          <dl className="specs">
            <dt>Position on trunk</dt>
            <dd>{node.positionM} m</dd>
            <dt>Drop cable</dt>
            <dd>{node.stubM} m</dd>
            <dt>Transmits</dt>
            <dd>
              {node.messages.map((m) => (
                <div key={m.pgn}>
                  PGN {m.pgn} (0x{m.pgn.toString(16).toUpperCase()}) {m.label}, every {m.periodMs} ms
                </div>
              ))}
            </dd>
          </dl>
        </Panel>
      )}
    </>
  );
}

function Topology({ sc, net, selected, onSelect }: { sc: CanScenario; net: CanScenario["network"]; selected: string | null; onSelect: (id: string) => void }) {
  const W = 760;
  const H = 240;
  const x = (m: number) => 40 + (m / net.trunkLengthM) * (W - 80);
  const trunkY = 70;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="topo" role="img" aria-label="CAN trunk with ECUs and terminators">
      <line x1={x(0)} x2={x(net.trunkLengthM)} y1={trunkY} y2={trunkY} className="trunk" />
      <text x={x(0)} y={trunkY - 30} className="topo-small">
        0 m
      </text>
      <text x={x(net.trunkLengthM)} y={trunkY - 30} textAnchor="end" className="topo-small">
        {net.trunkLengthM} m
      </text>
      {net.terminators.map((t) => (
        <g key={t.id}>
          <rect x={x(t.positionM) - 12} y={trunkY - 18} width="24" height="12" rx="2" className={t.fitted ? "term on" : "term off"} />
          <text x={x(t.positionM)} y={trunkY - 22} textAnchor="middle" className="topo-small">
            {t.fitted ? "120 Ω" : "missing"}
          </text>
        </g>
      ))}
      {net.nodes.map((n, i) => {
        const nx = x(n.positionM);
        // Alternate rows so neighbouring ECUs do not overlap; long drops draw longer.
        const lane = i % 2;
        const ny = trunkY + 20 + lane * 52 + Math.min(n.stubM, 5) * 10;
        return (
          <g
            key={n.id}
            className={"ecu " + (selected === n.id ? "sel" : "")}
            onClick={() => onSelect(n.id)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelect(n.id)}
            tabIndex={0}
            role="button"
            aria-label={`${n.label}, address ${n.sourceAddress}`}
          >
            <line x1={nx} x2={nx} y1={trunkY} y2={ny} className="stub" />
            <rect x={nx - 50} y={ny} width="100" height="34" rx="4" className="ecu-box" />
            {n.internalTermination && <circle cx={nx + 43} cy={ny + 6} r="4" className="term-dot" />}
            <text x={nx} y={ny + 14} textAnchor="middle" className="ecu-name">
              {n.label.length > 17 ? n.label.slice(0, 16) + "…" : n.label}
            </text>
            <text x={nx} y={ny + 27} textAnchor="middle" className="topo-small">
              SA {hex(n.sourceAddress)} · {n.bitrate / 1000}k
            </text>
          </g>
        );
      })}
      <text x={W - 8} y={H - 6} textAnchor="end" className="topo-small">
        {sc.network.bitrate / 1000} kbit/s network · ● = internal termination on
      </text>
    </svg>
  );
}

function Meter({ ohms }: { ohms: number }) {
  return (
    <div className="meter" role="status">
      <span className="meter-read mono">{isFinite(ohms) ? ohms.toFixed(1) : "O.L"}</span>
      <span className="meter-unit">Ω</span>
      <p className="muted small">Measured between CAN_H and CAN_L at the diagnostic connector, ignition off.</p>
    </div>
  );
}

/** Synthesised differential waveform: two bit edges with ringing that grows with the reflection severity. */
function Scope({ severity }: { severity: number }) {
  const { t, v } = useMemo(() => {
    const t: number[] = [];
    const v: number[] = [];
    const bit = 4; // µs at 250 kbit/s
    for (let i = 0; i <= 600; i++) {
      const tt = (i / 600) * 16;
      const dominant = tt >= bit && tt < 3 * bit;
      const edge = dominant ? tt - bit : tt >= 3 * bit ? tt - 3 * bit : Infinity;
      const base = dominant ? 2 : 0;
      const ring = isFinite(edge) ? severity * 1.6 * Math.exp(-edge / (0.6 + 2.5 * severity)) * Math.cos(2 * Math.PI * edge * 2.2) : 0;
      const droop = severity >= 1 ? -0.8 : 0;
      t.push(tt);
      v.push(base + (dominant ? droop : 0) + ring * (dominant ? 1 : -1));
    }
    return { t, v };
  }, [severity]);
  return (
    <div>
      <Chart
        ariaLabel="Differential CAN voltage over two bit times"
        x={t}
        series={[{ label: "CAN_H − CAN_L", y: v, color: "var(--c-main)" }]}
        xLabel="time, µs"
        yLabel="V diff"
        yRange={[-1.5, 3.5]}
        refLines={[
          { y: 0.9, label: "dominant threshold 0.9 V", color: "var(--c-ref)" },
          { y: 0.5, label: "recessive threshold 0.5 V", color: "var(--c-aux)" },
        ]}
        height={200}
      />
      <p className="muted small">A clean bus shows square edges with no overshoot. Ringing that crosses a threshold corrupts bits.</p>
    </div>
  );
}

function Monitor({ run }: { run: CanRun }) {
  return (
    <div className="monitor">
      <div className="row gap-m wrap">
        <span>
          Bus load <b className="mono">{run.busLoadPct.toFixed(1)} %</b>
        </span>
        <span>
          Error frames <b className="mono">{run.errorFramesPerSec.toFixed(1)}/s</b>
        </span>
        {run.claim.cannotClaim.map((c) => (
          <span key={c.node} className="badge fail">
            Cannot Claim from SA {c.address}
          </span>
        ))}
      </div>
      <table className="checks">
        <thead>
          <tr>
            <th>ECU</th>
            <th>SA</th>
            <th>Frames seen</th>
            <th>TEC / REC peak</th>
            <th>State</th>
          </tr>
        </thead>
        <tbody>
          {run.nodes.map((n) => (
            <tr key={n.id} className={n.delivery < 0.995 || n.finalState !== "error-active" ? "bad" : "ok"}>
              <td>{n.label}</td>
              <td className="mono">{hex(n.sourceAddress)}</td>
              <td className="mono">
                {n.deliveredFrames} / {n.expectedFrames}
              </td>
              <td className="mono">
                {n.peakTec} / {n.peakRec}
              </td>
              <td>{n.finalState}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <details>
        <summary>Raw trace (first {run.trace.length} frames)</summary>
        <div className="trace mono">
          {run.trace.map((e, i) => (
            <div key={i} className={e.ok ? "" : "err"}>
              {e.t.toFixed(4).padStart(8)} {e.canId.toString(16).toUpperCase().padStart(8, "0")} {e.ok ? "   " : "ERR"} {e.label}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
