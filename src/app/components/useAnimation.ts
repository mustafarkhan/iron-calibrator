import { useEffect, useRef, useState } from "react";

/** Calls `step(dt)` every animation frame while `running`, and re-renders ~20×/s. */
export function useAnimation(step: (dt: number) => void, running: boolean) {
  const stepRef = useRef(step);
  stepRef.current = step;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    let lastRender = 0;
    const loop = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      stepRef.current(dt);
      if (now - lastRender > 50) {
        lastRender = now;
        setTick((t) => t + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [running]);
}

/** Fixed-length rolling buffer for live scopes. */
export class Rolling {
  t: number[] = [];
  cols: number[][];
  constructor(
    public windowS: number,
    nCols: number
  ) {
    this.cols = Array.from({ length: nCols }, () => []);
  }
  push(t: number, ...vals: number[]) {
    this.t.push(t);
    vals.forEach((v, i) => this.cols[i]!.push(v));
    while (this.t.length > 2 && this.t[0]! < t - this.windowS) {
      this.t.shift();
      this.cols.forEach((c) => c.shift());
    }
  }
  clear() {
    this.t = [];
    this.cols.forEach((c) => (c.length = 0));
  }
}
