import { save, getAll, remove, findBy } from "./db.js";
import { localDate, lastTime } from "./workout.js";

export async function activeSession(db) {
  return (await getAll(db, "sessions")).find((s) => s.startedAt && !s.finishedAt) ?? null;
}

export async function startSession(db, template = null, now = new Date()) {
  if (await activeSession(db)) throw new Error("A session is already running");
  const session = {
    date: localDate(now),
    startedAt: now.toISOString(),
    finishedAt: null,
    templateId: template?.id ?? null,
    name: template?.name ?? "Free session",
    items: (template?.items ?? []).map((item) => ({ ...item })),
  };
  session.id = await save(db, "sessions", session);
  return session;
}

export async function addToSession(db, session, exerciseId) {
  if (session.items.some((item) => item.exerciseId === exerciseId)) return session;
  session.items.push({ exerciseId });
  await save(db, "sessions", session);
  return session;
}

export async function pickSlot(db, session, index, exerciseId) {
  const item = session.items[index];
  if (!item?.slot) throw new Error("That item is not a slot");
  session.items[index] = { slot: item.slot, exerciseId };
  await save(db, "sessions", session);
  return session;
}

export async function finishSession(db, session, now = new Date()) {
  const sets = await findBy(db, "sets", "sessionId", session.id);
  if (sets.length === 0) {
    await remove(db, "sessions", session.id);
    return null;
  }
  session.finishedAt = now.toISOString();
  await save(db, "sessions", session);
  return session;
}

export async function sessionItems(db, session) {
  const exercises = await getAll(db, "exercises");
  const sets = await findBy(db, "sets", "sessionId", session.id);
  const items = session.items
    .map((item, index) => ({
      index,
      slot: item.slot ?? null,
      exercise: exercises.find((e) => e.id === item.exerciseId) ?? null,
    }))
    .filter((item) => item.slot || item.exercise);
  return Promise.all(
    items.map(async (item) => ({
      ...item,
      done: item.exercise ? sets.filter((s) => s.exerciseId === item.exercise.id).length : 0,
      last: item.exercise ? await lastTime(db, item.exercise.id, session.id) : [],
    })),
  );
}

export async function lastFinishedDate(db) {
  const dates = (await getAll(db, "sessions")).filter((s) => s.finishedAt && !s.baseline).map((s) => s.date).sort();
  return dates.at(-1) ?? null;
}

export function daysBetween(from, to) {
  const toUtc = (d) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((toUtc(to) - toUtc(from)) / 86400000);
}
