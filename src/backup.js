import { getAll } from "./db.js";

const STORES = ["exercises", "sessions", "sets", "templates"];
const APP = "gym-log";
const FORMAT = 1;

export async function exportData(db, now = new Date()) {
  const data = {};
  for (const store of STORES) data[store] = await getAll(db, store);
  return { app: APP, format: FORMAT, exportedAt: now.toISOString(), data };
}

export function backupFileName(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `gym-log-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

export function parseBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error("This file is not a Gym log backup (it could not be read).");
  }
  if (backup?.app !== APP) throw new Error("This file is not a Gym log backup.");
  if (backup.format !== FORMAT) throw new Error("This backup is from a different app version and cannot be restored here.");
  const data = backup.data;
  for (const store of STORES) {
    if (!Array.isArray(data?.[store])) throw new Error(`The backup is damaged: ${store} are missing.`);
    const ids = new Set();
    for (const record of data[store]) {
      if (!record || typeof record !== "object" || !Number.isInteger(record.id) || record.id < 1) {
        throw new Error(`The backup is damaged: a record in ${store} has no valid id.`);
      }
      if (ids.has(record.id)) throw new Error(`The backup is damaged: ${store} has a repeated id.`);
      ids.add(record.id);
    }
  }
  const sessionIds = new Set(data.sessions.map((s) => s.id));
  for (const set of data.sets) {
    if (!sessionIds.has(set.sessionId)) throw new Error("The backup is damaged: a set belongs to a missing session.");
    if (typeof set.weight !== "number" || !Number.isInteger(set.reps)) throw new Error("The backup is damaged: a set has invalid numbers.");
  }
  return backup;
}

export function summary(backup) {
  const finished = backup.data.sessions.filter((s) => s.finishedAt && !s.baseline);
  const dates = finished.map((s) => s.date).sort();
  return {
    sessions: finished.length,
    sets: backup.data.sets.length,
    exercises: backup.data.exercises.length,
    from: dates[0] ?? null,
    to: dates.at(-1) ?? null,
  };
}

export function restoreData(db, backup) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, "readwrite");
    for (const store of STORES) {
      const os = tx.objectStore(store);
      os.clear();
      for (const record of backup.data[store]) os.put(record);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Restore was cancelled; nothing changed."));
  });
}
