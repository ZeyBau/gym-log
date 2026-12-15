import { getAll } from "./db.js";
import { importNotes } from "./import-notes.js";
import { nameKey } from "./plans.js";

export const BASELINE_DATE = "1970-01-01";

export async function previewImport(db, text) {
  const { exercises, warnings } = importNotes(text);
  const existing = await getAll(db, "exercises");
  const rows = exercises.map((e) => ({ ...e, match: existing.find((x) => nameKey(x.name) === nameKey(e.name))?.id ?? null }));
  return { rows, warnings };
}

export async function previousImport(db) {
  return (await getAll(db, "sessions")).find((s) => s.baseline) ?? null;
}

export function checkChoices(choices) {
  const used = choices.filter((c) => c.target !== "skip");
  if (used.length === 0) throw new Error("Nothing selected to import.");
  const seen = new Set();
  for (const c of used) {
    const key = c.target === "new" ? `new:${nameKey(c.row.name)}` : `id:${c.target}`;
    if (seen.has(key)) throw new Error(`Two lines would go to the same exercise (${c.row.name}). Skip one or match it elsewhere.`);
    seen.add(key);
  }
  return used;
}

export function applyImport(db, choices, now = new Date()) {
  const used = checkChoices(choices);
  const stamp = now.toISOString();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["exercises", "sessions", "sets"], "readwrite");
    const exercises = tx.objectStore("exercises");
    const sessions = tx.objectStore("sessions");
    const sets = tx.objectStore("sets");
    let created = 0;
    let setCount = 0;

    const all = sessions.getAll();
    all.onsuccess = () => {
      for (const old of all.result.filter((s) => s.baseline)) {
        sessions.delete(old.id);
        const keys = sets.index("sessionId").getAllKeys(old.id);
        keys.onsuccess = () => keys.result.forEach((k) => sets.delete(k));
      }
      const added = sessions.add({
        date: BASELINE_DATE, startedAt: stamp, finishedAt: stamp, baseline: true, name: "Imported notes", templateId: null, items: [],
      });
      added.onsuccess = () => {
        const sessionId = added.result;
        const addSets = (exerciseId, row) => {
          for (const s of row.sets) {
            sets.add({ sessionId, exerciseId, weight: s.weight ?? 0, reps: s.reps, loggedAt: stamp });
            setCount++;
          }
        };
        const note = (row) => (row.notes.length ? row.notes.join("; ") : null);
        for (const c of used) {
          if (c.target === "new") {
            const made = exercises.add({ name: c.row.name.trim(), group: c.row.group, weightType: null, notes: note(c.row) });
            made.onsuccess = () => addSets(made.result, c.row);
            created++;
          } else {
            const found = exercises.get(c.target);
            found.onsuccess = () => {
              if (!found.result) return tx.abort();
              if (!found.result.notes && note(c.row)) exercises.put({ ...found.result, notes: note(c.row) });
              addSets(c.target, c.row);
            };
          }
        }
      };
    };
    tx.oncomplete = () => resolve({ exercises: used.length, created, sets: setCount });
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("An exercise it was matched to no longer exists; nothing was imported."));
  });
}
