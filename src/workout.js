import { save, get, findBy } from "./db.js";

export function localDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export async function sessionFor(db, date) {
  const [existing] = await findBy(db, "sessions", "date", date);
  if (existing) return existing;
  const session = { date };
  session.id = await save(db, "sessions", session);
  return session;
}

export async function setsFor(db, sessionId, exerciseId) {
  const sets = await findBy(db, "sets", "sessionId", sessionId);
  return sets.filter((s) => s.exerciseId === exerciseId).sort((a, b) => a.id - b.id);
}

export async function lastTime(db, exerciseId, currentSessionId) {
  const sets = await findBy(db, "sets", "exerciseId", exerciseId);
  const sessionIds = [...new Set(sets.map((s) => s.sessionId))].filter((id) => id !== currentSessionId);
  if (sessionIds.length === 0) return [];
  const sessions = await Promise.all(sessionIds.map((id) => get(db, "sessions", id)));
  const latest = sessions
    .filter(Boolean)
    .sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1))
    .at(-1);
  if (!latest) return [];
  return sets.filter((s) => s.sessionId === latest.id).sort((a, b) => a.id - b.id);
}

export function suggestion(today, last) {
  const n = today.length;
  const weight = today[n - 1]?.weight ?? last[n]?.weight ?? last.at(-1)?.weight ?? 0;
  const reps = last[n]?.reps ?? today[n - 1]?.reps ?? last.at(-1)?.reps ?? 8;
  return { weight, reps };
}

export function step(value, delta) {
  return Math.max(0, Math.round((value + delta) * 100) / 100);
}

export function parseNumber(text) {
  const cleaned = String(text).trim().replace(",", ".");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function isBetter(set, lastSet) {
  if (!lastSet) return false;
  return set.weight > lastSet.weight || (set.weight === lastSet.weight && set.reps > lastSet.reps);
}

export function formatSet(set) {
  return `${set.weight} × ${set.reps}`;
}

export async function logSet(db, sessionId, exerciseId, weight, reps) {
  if (weight === null || weight < 0) throw new Error("Weight must be 0 or more");
  if (!Number.isInteger(reps) || reps < 1) throw new Error("Reps must be a whole number, 1 or more");
  const set = { sessionId, exerciseId, weight, reps, loggedAt: new Date().toISOString() };
  set.id = await save(db, "sets", set);
  return set;
}
