const SET_CHUNK = /^(\d+(?:\.\d+)?)?\s*(kg)?\s*((?:x\s*\d*\s*)*)(.*)$/i;

export function importNotes(text) {
  const exercises = [];
  const warnings = [];
  let group = null;

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNumber = i + 1;
    const line = raw.trim();

    if (/^newer split/i.test(line)) break;
    if (line === "" || line === "-") continue;

    if (!line.startsWith("-")) {
      if (/^[A-Z][A-Z\s]*$/.test(line)) {
        group = titleCase(line);
      } else {
        warnings.push({ line: lineNumber, text: line, reason: "Not an exercise line; ignored" });
      }
      continue;
    }

    const body = line.replace(/^-\s*/, "");
    if (body === "") continue;

    const parsed = parseExerciseLine(body);
    if (!parsed.name) {
      warnings.push({ line: lineNumber, text: line, reason: "Numbers without an exercise name; ignored" });
      continue;
    }
    if (parsed.sets.length === 0) {
      warnings.push({ line: lineNumber, text: line, reason: "No sets found; needs review" });
      continue;
    }
    exercises.push({ name: parsed.name, group, sets: parsed.sets, notes: parsed.notes });
  }

  return { exercises, warnings };
}

export function parseExerciseLine(body) {
  let name = "";
  let rest = body;
  const colon = body.indexOf(":");
  if (colon !== -1) {
    name = body.slice(0, colon).trim();
    rest = body.slice(colon + 1);
  }

  const chunks = rest.split(",").map((c) => c.trim()).filter((c) => c !== "");
  const nameParts = [];
  const sets = [];
  const notes = [];
  let weight = null;
  let firstReps = null;
  let inSets = false;
  let doneWithSets = false;

  for (const chunk of chunks) {
    if (doneWithSets) {
      notes.push(chunk);
      continue;
    }

    const { text, asides } = pullAsides(chunk);
    const match = readSetChunk(text);

    if (!match) {
      if (!inSets && !name) {
        nameParts.push(chunk);
      } else {
        notes.push(chunk);
        if (inSets) doneWithSets = true;
      }
      continue;
    }

    inSets = true;
    notes.push(...asides);

    if (match.weight !== null && (match.hasX || match.unit)) weight = match.weight;

    if (!match.hasX && !match.unit) {
      sets.push({ weight: null, reps: match.weight });
      firstReps ??= match.weight;
    }

    if (match.hasX) {
      for (const r of expandReps(match.reps)) {
        const value = r ?? firstReps;
        if (value === null) continue;
        sets.push({ weight, reps: value });
        firstReps ??= value;
      }
    }

    if (match.trailing) {
      notes.push(match.trailing);
      doneWithSets = true;
    }
  }

  if (!name) name = nameParts.join(", ");
  return { name, sets, notes };
}

function pullAsides(chunk) {
  const asides = [];
  const text = chunk.replace(/\(([^)]*)\)/g, (_, inner) => {
    asides.push(inner.trim());
    return " ";
  }).replace(/\s+/g, " ").trim();
  return { text, asides };
}

function readSetChunk(text) {
  const m = SET_CHUNK.exec(text);
  if (!m) return null;
  const [, num, unit, xPart, trailing] = m;
  if (num === undefined && xPart.trim() === "") return null;

  const reps = [...xPart.matchAll(/x\s*(\d*)/gi)].map((r) => (r[1] === "" ? null : Number(r[1])));
  return {
    weight: num === undefined ? null : Number(num),
    unit: Boolean(unit),
    hasX: xPart.trim() !== "",
    reps,
    trailing: trailing.trim(),
  };
}

function expandReps(reps) {
  if (reps.length === 2 && reps[1] === 2) return [reps[0], reps[0]];
  return reps;
}

function titleCase(s) {
  return s.trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
