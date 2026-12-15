import { save, getAll } from "./db.js";

const ex = (name) => ({ name });
const slot = (group) => ({ slot: group });

export const STARTER_EXERCISES = [
  { name: "Bench", group: "Chest" },
  { name: "Incline bench", group: "Chest" },
  { name: "Chest flys", group: "Chest" },
  { name: "Dips", group: "Chest", weightType: "bodyweight" },
  { name: "Lateral raises", group: "Shoulders" },
  { name: "Military press", group: "Shoulders" },
  { name: "Weighted pull-ups", group: "Back", weightType: "bodyweight" },
  { name: "Lat pulldown", group: "Back", weightType: "machine" },
  { name: "Barbell rows", group: "Back", weightType: "barbell" },
  { name: "Diverging seated row", group: "Back", weightType: "machine" },
  { name: "Wrist curls", group: "Forearms" },
  { name: "Pronate", group: "Forearms" },
];

export const STARTER_PLANS = [
  { name: "Day 1", items: [ex("Bench"), ex("Lateral raises"), ex("Weighted pull-ups"), slot("Triceps"), ex("Wrist curls")] },
  { name: "Day 2", items: [ex("Lat pulldown"), ex("Dips"), ex("Barbell rows"), slot("Biceps"), ex("Pronate")] },
  { name: "Day 3", items: [ex("Incline bench"), ex("Diverging seated row"), slot("Triceps"), ex("Wrist curls")] },
  { name: "Day 4", items: [ex("Military press"), ex("Chest flys"), ex("Weighted pull-ups"), slot("Biceps"), ex("Pronate")] },
];

export const nameKey = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const sameName = (a, b) => nameKey(a) === nameKey(b);

export async function findOrCreateExercise(db, name, details = {}) {
  const clean = name.trim().replace(/\s+/g, " ");
  if (clean === "") throw new Error("An exercise needs a name");
  const existing = (await getAll(db, "exercises")).find((e) => sameName(e.name, clean));
  if (existing) return existing;
  const exercise = { name: clean, group: details.group ?? null, weightType: details.weightType ?? null };
  exercise.id = await save(db, "exercises", exercise);
  return exercise;
}

export async function seedPlans(db) {
  if ((await getAll(db, "templates")).length > 0) return false;
  for (const e of STARTER_EXERCISES) await findOrCreateExercise(db, e.name, e);
  const exercises = await getAll(db, "exercises");
  for (const plan of STARTER_PLANS) {
    const items = plan.items.map((item) =>
      item.slot ? { slot: item.slot } : { exerciseId: exercises.find((e) => sameName(e.name, item.name)).id },
    );
    await save(db, "templates", { name: plan.name, items });
  }
  return true;
}

export async function planView(db, template) {
  const exercises = await getAll(db, "exercises");
  const byName = (a, b) => a.name.localeCompare(b.name);
  return template.items
    .map((item) =>
      item.slot
        ? { slot: item.slot, options: exercises.filter((e) => e.group === item.slot).sort(byName) }
        : { exercise: exercises.find((e) => e.id === item.exerciseId) },
    )
    .filter((item) => item.slot || item.exercise);
}
