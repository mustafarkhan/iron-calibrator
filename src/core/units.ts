/** Unit helpers. The core works in SI internally; the UI converts at the edges. */

export const DEG = Math.PI / 180;
export const BAR = 1e5; // Pa
export const LPM = 1e-3 / 60; // m³/s per L/min
export const MM = 1e-3; // m

export const toDeg = (rad: number) => rad / DEG;
export const toRad = (deg: number) => deg * DEG;
export const toBar = (pa: number) => pa / BAR;
export const toLpm = (m3s: number) => m3s / LPM;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
