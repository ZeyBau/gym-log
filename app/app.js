import { openDb, getAll, remove } from "../src/db.js";
import { localDate, setsFor, lastTime, suggestion, step, parseNumber, isBetter, formatSet, logSet } from "../src/workout.js";
import { seedPlans, planView, findOrCreateExercise } from "../src/plans.js";
import {
  activeSession, startSession, addToSession, pickSlot, finishSession, sessionItems, lastFinishedDate, daysBetween,
} from "../src/session.js";
import { exportData, parseBackup, restoreData, summary, backupFileName } from "../src/backup.js";
import { previewImport, applyImport, previousImport, checkChoices } from "../src/notes-import.js";
import { monthGrid, shiftMonth, trainingDays, dayDetail, monthStats } from "../src/calendar.js";

const $ = (id) => document.getElementById(id);
const fields = { weight: $("weight"), reps: $("reps") };
const dayFormat = { weekday: "short", day: "numeric", month: "short" };

const db = await openDb();
navigator.storage?.persist?.();
let updateReady = false;
if ("serviceWorker" in navigator && location.hostname !== "127.0.0.1") {
  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    updateReady = true;
    if (!document.getElementById("view-home").hidden) location.reload();
  });
  navigator.serviceWorker.register("sw.js").then((registration) => {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") registration.update().catch(() => {});
    });
  });
}
await seedPlans(db);

let session = null;
let exercise = null;
let calMonth = { year: new Date().getFullYear(), month: new Date().getMonth() };
let calSelected = null;

function show(view) {
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== `view-${view}`));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === (view === "calendar" ? "calendar" : "log")));
  say("");
  window.scrollTo(0, 0);
}

function say(text) {
  $("message").textContent = text;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function ask(title, text, choices) {
  $("ask-title").textContent = title;
  $("ask-text").textContent = text;
  $("ask-buttons").replaceChildren(
    ...choices.map((c) => {
      const b = el("button", c.style ?? "secondary", c.label);
      b.value = c.value;
      return b;
    }),
  );
  $("ask").showModal();
  return new Promise((resolve) => $("ask").addEventListener("close", () => resolve($("ask").returnValue), { once: true }));
}

async function goHome() {
  if (updateReady) return location.reload();
  $("today").textContent = new Date().toLocaleDateString("en-GB", dayFormat);
  const last = await lastFinishedDate(db);
  const days = last ? daysBetween(last, localDate()) : null;
  $("since").textContent =
    days === null ? "No sessions yet." : days === 0 ? "You trained today." : days === 1 ? "Last session: yesterday." : `Last session: ${days} days ago.`;
  showBackupStatus();
  show("home");
  await prepareBackup();
}

let preparedBackup = null;

async function prepareBackup() {
  const name = backupFileName();
  const text = JSON.stringify(await exportData(db), null, 1);
  preparedBackup = new File([text], name, { type: "application/json" });
}

function download(file) {
  const link = el("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

function showBackupStatus() {
  const last = localStorage.getItem("lastBackupDate");
  const days = last ? daysBetween(last, localDate()) : null;
  const status = $("backup-status");
  status.textContent = days === null ? "No backup saved yet." : days === 0 ? "Last backup: today." : `Last backup: ${days} day${days === 1 ? "" : "s"} ago.`;
  status.classList.toggle("due", days === null || days >= 7);
}

async function saveBackup() {
  const file = preparedBackup;
  if (!file) return say("Backup is still being prepared, try again in a moment.");
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: file.name });
    } else {
      download(file);
    }
  } catch (error) {
    if (error.name === "AbortError") return say("Backup not saved.");
    if (error.name !== "NotAllowedError") return say(`Backup failed: ${error.message}`);
    download(file);
  }
  localStorage.setItem("lastBackupDate", localDate());
  showBackupStatus();
  say(`Backup saved as ${file.name}.`);
}

async function restoreBackup(fileInput) {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file) return;
  let backup;
  try {
    backup = parseBackup(await file.text());
  } catch (error) {
    return say(error.message);
  }
  const s = summary(backup);
  const nice = (d) => new Date(`${d}T12:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const range = s.from ? ` from ${nice(s.from)} to ${nice(s.to)}` : "";
  const answer = await ask(
    "Replace all data?",
    `This backup has ${s.sessions} session${s.sessions === 1 ? "" : "s"} and ${s.sets} sets${range}. Everything on this phone now will be replaced by it.`,
    [
      { label: "Cancel", value: "no" },
      { label: "Replace", value: "yes", style: "danger" },
    ],
  );
  if (answer !== "yes") return say("Nothing was changed.");
  try {
    await restoreData(db, backup);
  } catch (error) {
    return say(`Restore failed, nothing was changed: ${error.message}`);
  }
  sessionStorage.setItem("restored", `Restored ${s.sessions} sessions and ${s.sets} sets.`);
  location.reload();
}

async function goDays() {
  const plans = await getAll(db, "templates");
  const buttons = await Promise.all(
    plans.map(async (plan) => {
      const items = await planView(db, plan);
      const b = el("button", "item");
      b.append(el("span", "item-name", plan.name), el("span", "item-sub", items.map((i) => i.slot ?? i.exercise.name).join(", ")));
      b.addEventListener("click", () => begin(plan));
      return b;
    }),
  );
  const free = el("button", "item");
  free.append(el("span", "item-name", "Free session"), el("span", "item-sub", "Start empty and add exercises as you go"));
  free.addEventListener("click", () => begin(null));
  $("day-list").replaceChildren(...buttons, free);
  show("days");
}

async function begin(plan) {
  session = await startSession(db, plan);
  await goSession();
}

async function goSession() {
  $("session-name").textContent = session.name;
  const started = new Date(session.startedAt);
  $("session-started").textContent = `Started ${started.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  const items = await sessionItems(db, session);
  $("session-items").replaceChildren(
    ...items.map((item) => {
      const b = el("button", "item");
      const name = item.exercise ? item.exercise.name : `${item.slot}: pick one`;
      const sub = item.exercise ? (item.last.length ? `Last: ${item.last.map(formatSet).join(", ")}` : "No previous numbers") : "Choose today's variation";
      const text = el("span", "item-text");
      text.append(el("span", "item-name", item.slot && item.exercise ? `${name} (${item.slot})` : name), el("span", "item-sub", sub));
      b.append(text);
      if (item.done > 0) b.append(el("span", "item-done", `✓ ${item.done}`));
      if (!item.exercise) b.classList.add("slot");
      b.addEventListener("click", () => (item.exercise ? goLog(item.exercise) : chooseForSlot(item)));
      const li = el("li");
      li.append(b);
      return li;
    }),
  );
  if (items.length === 0) $("session-items").append(el("li", "empty", "Nothing here yet. Add an exercise to start."));
  show("session");
}

async function chooseForSlot(item) {
  const picked = await pickExercise(`Pick ${item.slot.toLowerCase()}`, item.slot);
  if (!picked) return;
  await pickSlot(db, session, item.index, picked.id);
  await goSession();
}

async function addExercise() {
  const picked = await pickExercise("Add exercise", null);
  if (!picked) return;
  await addToSession(db, session, picked.id);
  await goSession();
}

async function pickExercise(title, group) {
  const all = (await getAll(db, "exercises")).sort((a, b) => a.name.localeCompare(b.name));
  const options = group ? all.filter((e) => e.group === group) : all;
  const dialog = $("picker");
  $("picker-title").textContent = title;
  $("new-name").value = "";
  $("new-group").value = group ?? "Chest";
  $("new-group").hidden = $("new-group-label").hidden = Boolean(group);
  return new Promise((resolve) => {
    const done = (result) => {
      dialog.close();
      resolve(result);
    };
    const list = options.map((e) => {
      const b = el("button", "item");
      b.append(el("span", "item-name", e.name), el("span", "item-sub", e.group ?? ""));
      b.addEventListener("click", () => done(e));
      return b;
    });
    if (list.length === 0) list.push(el("p", "empty", group ? `No ${group.toLowerCase()} exercises yet. Add one below.` : "No exercises yet."));
    $("picker-list").replaceChildren(...list);
    $("new-exercise").onsubmit = async (event) => {
      event.preventDefault();
      try {
        done(await findOrCreateExercise(db, $("new-name").value, { group: group ?? $("new-group").value }));
      } catch (error) {
        $("new-name").focus();
        $("new-name").placeholder = error.message;
      }
    };
    $("picker-cancel").onclick = () => done(null);
    dialog.oncancel = () => resolve(null);
    dialog.showModal();
  });
}

async function finish(confirmFirst = true) {
  const items = await sessionItems(db, session);
  const sets = items.reduce((n, i) => n + i.done, 0);
  const exercises = items.filter((i) => i.done > 0).length;
  if (confirmFirst) {
    const summary = sets === 0
      ? "No sets logged, so this session will be discarded."
      : `${exercises} exercise${exercises === 1 ? "" : "s"}, ${sets} set${sets === 1 ? "" : "s"} logged.`;
    const answer = await ask("Finish session?", summary, [
      { label: "Keep training", value: "no" },
      sets === 0 ? { label: "Discard", value: "yes", style: "danger" } : { label: "Finish", value: "yes", style: "primary" },
    ]);
    if (answer !== "yes") return;
  }
  await finishSession(db, session);
  session = null;
  await goHome();
  if (sets > 0) say("Session saved. Nice work.");
}

async function goLog(chosen) {
  exercise = chosen;
  $("exercise-name").textContent = exercise.name;
  $("exercise-meta").textContent = [exercise.group, exercise.weightType === "dumbbell" ? "per dumbbell" : null].filter(Boolean).join(" · ");
  $("exercise-notes").textContent = exercise.notes ?? "";
  $("exercise-notes").hidden = !exercise.notes;
  $("weight-unit").textContent = exercise.weightType === "bodyweight" ? "ADDED KG" : "KG";
  await renderLog();
  show("log");
}

async function renderLog() {
  const today = await setsFor(db, session.id, exercise.id);
  const last = await lastTime(db, exercise.id, session.id);
  const list = $("done-sets");
  list.replaceChildren();
  today.forEach((set, i) => {
    const b = el("button", "tag", `${i + 1} · ${formatSet(set)}${isBetter(set, last[i]) ? " ↑" : ""}`);
    b.type = "button";
    b.setAttribute("aria-label", `Set ${i + 1}, ${set.weight} kg, ${set.reps} reps. Tap to delete.`);
    b.addEventListener("click", () => deleteSet(set, i + 1));
    const li = el("li");
    li.append(b);
    list.append(li);
  });
  if (last.length > 0) list.append(el("li", "tag last", `Last: ${last.map(formatSet).join(", ")}`));
  const next = suggestion(today, last);
  setField(fields.weight, next.weight);
  setField(fields.reps, next.reps);
  $("entry-title").textContent = `Set ${today.length + 1}`;
  $("log").textContent = `Log set ${today.length + 1}`;
}

async function deleteSet(set, number) {
  const answer = await ask(`Delete set ${number}?`, formatSet(set), [
    { label: "Keep", value: "no" },
    { label: "Delete", value: "yes", style: "danger" },
  ]);
  if (answer !== "yes") return;
  await remove(db, "sets", set.id);
  await renderLog();
  say(`Set ${number} deleted.`);
}

function setField(input, value) {
  input.value = value;
  input.classList.toggle("long", input.value.length >= 5);
}

document.querySelectorAll(".step").forEach((button) => {
  button.addEventListener("click", () => {
    const input = fields[button.dataset.field];
    setField(input, step(parseNumber(input.value) ?? 0, Number(button.dataset.delta)));
  });
});

Object.values(fields).forEach((input) => {
  input.addEventListener("focus", () => input.select());
  input.addEventListener("input", () => setField(input, input.value));
});

$("entry").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await logSet(db, session.id, exercise.id, parseNumber(fields.weight.value), parseNumber(fields.reps.value));
    await renderLog();
  } catch (error) {
    say(error.message);
  }
});

async function goCalendar() {
  const { year, month } = calMonth;
  const days = await trainingDays(db);
  const today = localDate();
  $("month-title").textContent = new Date(year, month, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const last = [...days.keys()].at(-1);
  const since = last ? daysBetween(last, today) : null;
  const stats = monthStats(days, year, month);
  $("cal-stats").textContent = [
    since === null ? "No sessions yet" : since === 0 ? "Trained today" : `${since} day${since === 1 ? "" : "s"} since last session`,
    `${stats.sessions} session${stats.sessions === 1 ? "" : "s"} this month`,
    stats.averageGap !== null ? `avg ${stats.averageGap} days apart` : null,
  ].filter(Boolean).join(" · ");

  const heads = ["M", "T", "W", "T", "F", "S", "S"].map((d) => el("span", "cal-head", d));
  const cells = monthGrid(year, month).flat().map((cell) => {
    const trained = days.get(cell.date);
    const b = el("button", "cal-day");
    b.append(el("span", "", String(cell.day)));
    if (!cell.inMonth) b.classList.add("out");
    if (trained) {
      b.classList.add("trained");
      if (trained.gap !== null) b.append(el("span", "cal-gap", `+${trained.gap}`));
    }
    if (cell.date === today) b.classList.add("today");
    if (cell.date === calSelected) b.classList.add("selected");
    const label = new Date(`${cell.date}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    b.setAttribute("aria-label", trained ? `${label}, trained${trained.gap !== null ? `, ${trained.gap} days after the previous session` : ""}` : label);
    b.addEventListener("click", () => selectDay(cell.date));
    return b;
  });
  $("cal").replaceChildren(...heads, ...cells);
  await renderDayDetail(days);
  show("calendar");
}

async function selectDay(date) {
  calSelected = date;
  const [y, m] = date.split("-").map(Number);
  if (y !== calMonth.year || m - 1 !== calMonth.month) calMonth = { year: y, month: m - 1 };
  await goCalendar();
  $("day-detail").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function renderDayDetail(days) {
  const box = $("day-detail");
  if (!calSelected) {
    box.replaceChildren(el("p", "empty", "Tap a day to see what you did."));
    return;
  }
  const title = el("h2", "", new Date(`${calSelected}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }));
  const sessions = await dayDetail(db, calSelected);
  if (sessions.length === 0) {
    box.replaceChildren(title, el("p", "empty", calSelected > localDate() ? "Not here yet." : "Rest day."));
    return;
  }
  const gap = days.get(calSelected)?.gap;
  const time = (t) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const cards = sessions.map((s, i) => {
    const card = el("div", "detail-session");
    const meta = [s.name, `${time(s.startedAt)}–${time(s.finishedAt)}`];
    if (i === 0 && gap != null) meta.push(`${gap} day${gap === 1 ? "" : "s"} after the previous session`);
    card.append(el("p", "detail-meta", meta.join(" · ")));
    s.exercises.forEach((e) => {
      const row = el("div", "detail-row");
      row.append(el("span", "item-name", e.name), el("span", "", e.sets.map(formatSet).join(", ")));
      card.append(row);
    });
    return card;
  });
  box.replaceChildren(title, ...cards);
}

$("prev-month").addEventListener("click", () => {
  calMonth = shiftMonth(calMonth.year, calMonth.month, -1);
  goCalendar();
});
$("next-month").addEventListener("click", () => {
  calMonth = shiftMonth(calMonth.year, calMonth.month, 1);
  goCalendar();
});
document.querySelectorAll(".tab").forEach((tab) =>
  tab.addEventListener("click", () => {
    if (tab.dataset.tab === "calendar") goCalendar();
    else if (tab.dataset.tab === "log") session ? goSession() : goHome();
    else say("Progress is coming next.");
  }),
);

let importRows = [];

function goImport() {
  $("import-review").hidden = true;
  show("import");
}

async function readNotes() {
  const text = $("notes-text").value;
  if (text.trim() === "") return say("Paste your notes first.");
  const { rows, warnings } = await previewImport(db, text);
  if (rows.length === 0) return say("No exercises found. Lines need to start with a dash, like - Bench: 100x5x2");
  say("");
  importRows = rows;
  const existing = (await getAll(db, "exercises")).sort((a, b) => a.name.localeCompare(b.name));
  const matched = rows.filter((r) => r.match !== null).length;
  $("import-summary").textContent = `${rows.length} exercises found: ${matched} match exercises already in the app, ${rows.length - matched} will be new. Check where each one goes.`;
  $("import-rows").replaceChildren(
    ...rows.map((row, i) => {
      const li = el("li", "import-row");
      const sets = row.sets.map((s) => `${s.weight ?? 0} × ${s.reps}`).join(", ");
      li.append(el("span", "item-name", row.name), el("span", "item-sub", [row.group ?? "No group", sets].join(" · ")));
      if (row.notes.length) li.append(el("span", "item-sub", row.notes.join("; ")));
      const select = el("select");
      select.id = `import-target-${i}`;
      select.setAttribute("aria-label", `Where ${row.name} goes`);
      const option = (value, label) => {
        const o = el("option", "", label);
        o.value = value;
        return o;
      };
      const group = el("optgroup");
      group.label = "Existing exercises";
      group.append(...existing.map((e) => option(String(e.id), e.name)));
      select.append(option("new", "New exercise"), option("skip", "Skip this one"), group);
      select.value = row.match === null ? "new" : String(row.match);
      select.addEventListener("change", () => li.classList.toggle("skipped", select.value === "skip"));
      li.append(select);
      return li;
    }),
  );
  $("import-warnings").hidden = warnings.length === 0;
  $("import-warnings-title").textContent = `${warnings.length} line${warnings.length === 1 ? "" : "s"} not imported`;
  $("import-warning-list").replaceChildren(...warnings.map((w) => el("li", "", `Line ${w.line}: "${w.text}" (${w.reason})`)));
  $("import-review").hidden = false;
  $("import-summary").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function runImport() {
  const choices = importRows.map((row, i) => {
    const value = $(`import-target-${i}`).value;
    return { row, target: value === "new" || value === "skip" ? value : Number(value) };
  });
  let used;
  try {
    used = checkChoices(choices);
  } catch (error) {
    return say(error.message);
  }
  const earlier = await previousImport(db);
  const answer = await ask(
    earlier ? "Replace earlier import?" : "Import notes?",
    `${used.length} exercise${used.length === 1 ? "" : "s"} will get a starting point.${earlier ? " The numbers from your earlier import will be replaced; logged sessions are not touched." : ""}`,
    [
      { label: "Cancel", value: "no" },
      { label: "Import", value: "yes", style: "primary" },
    ],
  );
  if (answer !== "yes") return;
  try {
    const result = await applyImport(db, choices);
    $("notes-text").value = "";
    importRows = [];
    await goHome();
    say(`Imported ${result.exercises} exercises (${result.created} new, ${result.sets} sets).`);
  } catch (error) {
    say(`Import failed, nothing was saved: ${error.message}`);
  }
}

$("open-import").addEventListener("click", goImport);
$("notes-read").addEventListener("click", readNotes);
$("import-go").addEventListener("click", runImport);
$("start").addEventListener("click", goDays);
$("backup-save").addEventListener("click", saveBackup);
$("backup-restore").addEventListener("click", () => {
  say("");
  $("restore-file").click();
});
$("restore-file").addEventListener("change", () => restoreBackup($("restore-file")));
$("add").addEventListener("click", addExercise);
$("finish").addEventListener("click", finish);
document.querySelectorAll("[data-go]").forEach((b) =>
  b.addEventListener("click", () => (b.dataset.go === "home" ? goHome() : goSession())),
);

session = await activeSession(db);
if (!session) {
  await goHome();
} else if (session.date === localDate()) {
  await goSession();
} else {
  await goSession();
  const started = new Date(session.startedAt).toLocaleDateString("en-GB", dayFormat);
  const answer = await ask("Session still running", `${session.name} from ${started} was never finished.`, [
    { label: "Resume", value: "resume" },
    { label: "Finish it", value: "finish", style: "primary" },
  ]);
  if (answer === "finish") await finish(false);
}

const restoredNote = sessionStorage.getItem("restored");
if (restoredNote) {
  sessionStorage.removeItem("restored");
  say(restoredNote);
}
