import { getAll } from "./db.js";
import { daysBetween } from "./session.js";

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Math.ceil((lead + daysInMonth) / 7) * 7;
  const weeks = [];
  for (let i = 0; i < cells; i++) {
    const d = new Date(year, month, 1 - lead + i);
    if (i % 7 === 0) weeks.push([]);
    weeks.at(-1).push({ date: iso(d.getFullYear(), d.getMonth(), d.getDate()), day: d.getDate(), inMonth: d.getMonth() === month });
  }
  return weeks;
}

export function shiftMonth(year, month, by) {
  const d = new Date(year, month + by, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

export async function trainingDays(db) {
  const sessions = (await getAll(db, "sessions")).filter((s) => s.finishedAt && !s.baseline);
  const dates = [...new Set(sessions.map((s) => s.date))].sort();
  return new Map(dates.map((date, i) => [date, { gap: i === 0 ? null : daysBetween(dates[i - 1], date) }]));
}

export async function dayDetail(db, date) {
  const sessions = (await getAll(db, "sessions")).filter((s) => s.finishedAt && !s.baseline && s.date === date).sort((a, b) => a.id - b.id);
  if (sessions.length === 0) return [];
  const exercises = await getAll(db, "exercises");
  const sets = await getAll(db, "sets");
  return sessions.map((session) => {
    const own = sets.filter((s) => s.sessionId === session.id).sort((a, b) => a.id - b.id);
    const order = [...new Set(own.map((s) => s.exerciseId))];
    return {
      name: session.name,
      startedAt: session.startedAt,
      finishedAt: session.finishedAt,
      exercises: order.map((exerciseId) => ({
        name: exercises.find((e) => e.id === exerciseId)?.name ?? "Deleted exercise",
        sets: own.filter((s) => s.exerciseId === exerciseId),
      })),
    };
  });
}

export function monthStats(days, year, month) {
  const prefix = `${year}-${pad(month + 1)}-`;
  const inMonth = [...days.keys()].filter((d) => d.startsWith(prefix));
  const gaps = inMonth.map((d) => days.get(d).gap).filter((g) => g !== null);
  return {
    sessions: inMonth.length,
    averageGap: gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null,
  };
}
