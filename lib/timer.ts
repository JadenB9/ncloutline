// a stopwatch per question, kept in this browser only (localStorage), so you
// can see how long you've been sinking into one challenge. nothing about it
// goes to the team or the database.

export type TimerState = {
  startedAt: number | null; // epoch ms while running, null while paused
  accumulated: number;      // ms counted up before the current run
};

export const STOPPED: TimerState = { startedAt: null, accumulated: 0 };

export function isRunning(t: TimerState) {
  return t.startedAt !== null;
}

export function elapsed(t: TimerState, now = Date.now()) {
  return t.accumulated + (t.startedAt !== null ? Math.max(0, now - t.startedAt) : 0);
}

export function start(t: TimerState, now = Date.now()): TimerState {
  return t.startedAt !== null ? t : { ...t, startedAt: now };
}

export function pause(t: TimerState, now = Date.now()): TimerState {
  return t.startedAt === null ? t : { startedAt: null, accumulated: elapsed(t, now) };
}

// "4:07", "12:30", "1:02:33"
export function formatElapsed(ms: number) {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

const PREFIX = "ncl:timer:";

export function loadTimer(questionId: string): TimerState {
  try {
    const raw = localStorage.getItem(PREFIX + questionId);
    if (!raw) return STOPPED;
    const parsed = JSON.parse(raw) as Partial<TimerState>;
    const startedAt = typeof parsed.startedAt === "number" ? parsed.startedAt : null;
    const accumulated = typeof parsed.accumulated === "number" ? parsed.accumulated : 0;
    return { startedAt, accumulated };
  } catch {
    return STOPPED;
  }
}

export function saveTimer(questionId: string, t: TimerState) {
  try {
    if (t.startedAt === null && t.accumulated === 0) {
      localStorage.removeItem(PREFIX + questionId);
    } else {
      localStorage.setItem(PREFIX + questionId, JSON.stringify(t));
    }
  } catch {
    // private window or full storage: the timer still works for this page
  }
}

export function clearTimer(questionId: string) {
  try {
    localStorage.removeItem(PREFIX + questionId);
  } catch {
    // nothing to clear then
  }
}
