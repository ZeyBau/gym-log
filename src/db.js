const DB_NAME = "fitness";
const DB_VERSION = 1;

export function openDb(name = DB_NAME) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("exercises", { keyPath: "id", autoIncrement: true });
      const sessions = db.createObjectStore("sessions", { keyPath: "id", autoIncrement: true });
      sessions.createIndex("date", "date");
      const sets = db.createObjectStore("sets", { keyPath: "id", autoIncrement: true });
      sets.createIndex("sessionId", "sessionId");
      sets.createIndex("exerciseId", "exerciseId");
      db.createObjectStore("templates", { keyPath: "id", autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function run(db, store, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const save = (db, store, record) => run(db, store, "readwrite", (s) => s.put(record));
export const get = (db, store, id) => run(db, store, "readonly", (s) => s.get(id));
export const getAll = (db, store) => run(db, store, "readonly", (s) => s.getAll());
export const remove = (db, store, id) => run(db, store, "readwrite", (s) => s.delete(id));
export const findBy = (db, store, index, value) =>
  run(db, store, "readonly", (s) => s.index(index).getAll(value));
