import { useEffect, useRef } from "react";

export interface Series {
  label: string;
  /** y values; x comes from the chart's `x`. */
  y: number[];
  color: string;
  dashed?: boolean;
  /** Plot against the right-hand axis. */
  right?: boolean;
}

interface Props {
  x: number[];
  series: Series[];
  xLabel?: string;
  yLabel?: string;
  rightLabel?: string;
  height?: number;
  /** Fixed y range; auto when omitted. */
  yRange?: [number, number];
  rightRange?: [number, number];
  /** Horizontal reference lines on the left axis. */
  refLines?: { y: number; label: string; color: string }[];
  ariaLabel: string;
}

function niceRange(vals: number[], pad = 0.08): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of vals) {
    if (!isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!isFinite(lo)) return [0, 1];
  if (hi - lo < 1e-9) {
    lo -= 1;
    hi += 1;
  }
  const span = hi - lo;
  return [lo - span * pad, hi + span * pad];
}

function ticks(lo: number, hi: number, n = 5): number[] {
  const raw = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/** Formatter with just enough decimals for the tick spacing. */
function fmtFor(list: number[]) {
  const step = list.length > 1 ? Math.abs(list[1]! - list[0]!) : 1;
  let d = 0;
  while (d < 6 && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-6) d++;
  return (v: number) => v.toFixed(d);
}

export function Chart({ x, series, xLabel, yLabel, rightLabel, height = 240, yRange, rightRange, refLines = [], ariaLabel }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth;
      const h = height;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      const ctx = cv.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const css = getComputedStyle(cv);
      const ink = css.getPropertyValue("--ink-2").trim() || "#666";
      const grid = css.getPropertyValue("--grid").trim() || "#ddd";
      const col = (c: string) => (c.startsWith("var(") ? css.getPropertyValue(c.slice(4, -1)).trim() || "#888" : c);
      const font = "12px " + (css.getPropertyValue("--font-mono").trim() || "monospace");

      const hasRight = series.some((s) => s.right);
      const L = 62;
      const R = hasRight ? 52 : 14;
      const T = 10;
      const B = xLabel ? 34 : 22;
      const pw = w - L - R;
      const ph = h - T - B;
      if (pw <= 0 || x.length < 2) return;

      const leftVals = series.filter((s) => !s.right).flatMap((s) => s.y).concat(refLines.map((r) => r.y));
      const [y0, y1] = yRange ?? niceRange(leftVals);
      const [r0, r1] = rightRange ?? niceRange(series.filter((s) => s.right).flatMap((s) => s.y));
      const x0 = x[0]!;
      const x1 = x[x.length - 1]!;
      const px = (v: number) => L + ((v - x0) / (x1 - x0 || 1)) * pw;
      const py = (v: number, right = false) => {
        const [a, b] = right ? [r0, r1] : [y0, y1];
        return T + ph - ((v - a) / (b - a || 1)) * ph;
      };

      ctx.font = font;
      ctx.lineWidth = 1;
      ctx.strokeStyle = grid;
      ctx.fillStyle = ink;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const yt = ticks(y0, y1);
      const fmt = fmtFor(yt);
      for (const t of yt) {
        const yy = Math.round(py(t)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(L, yy);
        ctx.lineTo(L + pw, yy);
        ctx.stroke();
        ctx.fillText(fmt(t), L - 6, yy);
      }
      if (hasRight) {
        ctx.textAlign = "left";
        const rt = ticks(r0, r1);
        const rf = fmtFor(rt);
        for (const t of rt) ctx.fillText(rf(t), L + pw + 6, py(t, true));
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const xt = ticks(x0, x1, 8);
      const xf = fmtFor(xt);
      for (const t of xt) {
        const xx = Math.round(px(t)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(xx, T);
        ctx.lineTo(xx, T + ph);
        ctx.stroke();
        ctx.fillText(xf(t), xx, T + ph + 5);
      }
      if (xLabel) ctx.fillText(xLabel, L + pw / 2, T + ph + 19);
      ctx.save();
      ctx.translate(12, T + ph / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textBaseline = "middle";
      if (yLabel) ctx.fillText(yLabel, 0, 0);
      ctx.restore();
      if (hasRight && rightLabel) {
        ctx.save();
        ctx.translate(w - 8, T + ph / 2);
        ctx.rotate(Math.PI / 2);
        ctx.fillText(rightLabel, 0, 0);
        ctx.restore();
      }

      for (const r of refLines) {
        ctx.strokeStyle = col(r.color);
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(L, py(r.y));
        ctx.lineTo(L + pw, py(r.y));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = col(r.color);
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(r.label, L + pw - 4, py(r.y) - 2);
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(L, T, pw, ph);
      ctx.clip();
      for (const s of series) {
        ctx.strokeStyle = col(s.color);
        ctx.lineWidth = s.dashed ? 1.5 : 2;
        ctx.setLineDash(s.dashed ? [6, 4] : []);
        ctx.beginPath();
        let started = false;
        const n = Math.min(x.length, s.y.length);
        for (let i = 0; i < n; i++) {
          const v = s.y[i]!;
          if (!isFinite(v)) {
            started = false;
            continue;
          }
          const X = px(x[i]!);
          const Y = py(v, s.right);
          if (!started) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
          started = true;
        }
        ctx.stroke();
      }
      ctx.restore();
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [x, series, xLabel, yLabel, rightLabel, height, yRange, rightRange, refLines]);

  return (
    <figure className="chart">
      <canvas ref={ref} style={{ width: "100%", height }} role="img" aria-label={ariaLabel} />
      <figcaption className="legend">
        {series.map((s) => (
          <span key={s.label}>
            <i style={{ borderColor: s.color, borderStyle: s.dashed ? "dashed" : "solid" }} /> {s.label}
            {s.right ? " (right axis)" : ""}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
