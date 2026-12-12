/**
 * Trainee progress, kept in localStorage behind a small interface so a server-backed
 * store (cohorts, instructors) can replace it later without touching the UI.
 */
import { useSyncExternalStore } from "react";

export interface AttemptRecord {
  at: string;
  scenarioId: string;
  settings: unknown;
  repairs: string[];
  pass: boolean;
  score: number;
  downtimeMin: number;
  unnecessaryRepairs: number;
  metrics: Record<string, number>;
  hintsUsed: number;
}

export interface Progress {
  version: 1;
  trainee: string;
  attempts: AttemptRecord[];
  /** Hints revealed per scenario. */
  hints: Record<string, number>;
  /** Unsaved settings per scenario, so a page reload keeps the trainee's work. */
  drafts: Record<string, { settings: unknown; repairs: string[] }>;
}

const KEY = "loopbench.progress.v1";
const empty = (): Progress => ({ version: 1, trainee: "", attempts: [], hints: {}, drafts: {} });

function load(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const p = JSON.parse(raw);
    return p?.version === 1 ? { ...empty(), ...p } : empty();
  } catch {
    return empty();
  }
}

let state: Progress = load();
const listeners = new Set<() => void>();

function commit(next: Progress) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: keep in memory */
  }
  listeners.forEach((l) => l());
}

export const store = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  setTrainee(name: string) {
    commit({ ...state, trainee: name });
  },
  addAttempt(a: AttemptRecord) {
    commit({ ...state, attempts: [...state.attempts, a] });
  },
  revealHint(id: string) {
    commit({ ...state, hints: { ...state.hints, [id]: (state.hints[id] ?? 0) + 1 } });
  },
  saveDraft(id: string, draft: { settings: unknown; repairs: string[] }) {
    commit({ ...state, drafts: { ...state.drafts, [id]: draft } });
  },
  clearDraft(id: string) {
    const drafts = { ...state.drafts };
    delete drafts[id];
    commit({ ...state, drafts });
  },
  replace(p: Progress) {
    commit({ ...empty(), ...p });
  },
  reset() {
    commit(empty());
  },
};

export function useProgress(): Progress {
  return useSyncExternalStore(store.subscribe, store.get);
}

export function summaryFor(p: Progress, scenarioId: string) {
  const list = p.attempts.filter((a) => a.scenarioId === scenarioId);
  const passed = list.filter((a) => a.pass);
  return {
    attempts: list.length,
    passed: passed.length > 0,
    best: list.reduce((m, a) => Math.max(m, a.score), 0),
    firstPassAttempt: list.findIndex((a) => a.pass) + 1 || null,
  };
}
