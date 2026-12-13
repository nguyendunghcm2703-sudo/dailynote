export type NoteGroup = { id: string; name: string };

export type Note = {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  reminderAt?: string;
  todayChecklist?: boolean;
  hiddenTodayKeys?: string[];
  completedAt?: string;
  confirmedAt?: string;
  pinned: boolean;
  group?: string;
};

export type Activity = {
  id: string;
  noteId: string;
  action: "created" | "edited" | "completed" | "reopened" | "pinned" | "unpinned" | "deleted";
  content: string;
  at: string;
};

export type Medication = {
  id: string;
  name: string;
  dosage?: string;
  times?: string[];
  reminderAt?: string;
  instructions?: string;
  createdAt: string;
  updatedAt: string;
  active: boolean;
  hiddenTodayKeys?: string[];
};

export type TodayItem = {
  id: string;
  content: string;
  dateKey: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  confirmedAt?: string;
  repeatDaily?: boolean;
  recurringFromId?: string;
  skippedDateKeys?: string[];
};

export type DoseEvent = {
  id: string;
  medicationId: string;
  medicationName: string;
  dosage: string;
  scheduledAt?: string;
  dateKey?: string;
  slotTime?: string;
  takenAt?: string;
  status: "taken" | "skipped" | "unsure";
  confirmedAt: string;
  note?: string;
};

const DB_NAME = "dailynote";
const DB_VERSION = 6;
const NOTES = "notes";
const ACTIVITIES = "activities";
const MEDICATIONS = "medications";
const DOSE_EVENTS = "doseEvents";
const TODAY_ITEMS = "todayItems";
const NOTE_GROUPS = "noteGroups";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(NOTES)) {
        const store = db.createObjectStore(NOTES, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt");
        store.createIndex("reminderAt", "reminderAt");
      }
      if (!db.objectStoreNames.contains(ACTIVITIES)) {
        const store = db.createObjectStore(ACTIVITIES, { keyPath: "id" });
        store.createIndex("at", "at");
        store.createIndex("noteId", "noteId");
      }
      if (!db.objectStoreNames.contains(MEDICATIONS)) {
        const store = db.createObjectStore(MEDICATIONS, { keyPath: "id" });
        store.createIndex("active", "active");
        store.createIndex("name", "name");
      }
      if (!db.objectStoreNames.contains(TODAY_ITEMS)) {
        const store = db.createObjectStore(TODAY_ITEMS, { keyPath: "id" });
        store.createIndex("dateKey", "dateKey");
      }
      if (!db.objectStoreNames.contains(NOTE_GROUPS)) {
        db.createObjectStore(NOTE_GROUPS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(DOSE_EVENTS)) {
        const store = db.createObjectStore(DOSE_EVENTS, { keyPath: "id" });
        store.createIndex("scheduledAt", "scheduledAt");
        store.createIndex("medicationId", "medicationId");
        store.createIndex("dateKey", "dateKey");
      } else {
        const store = request.transaction!.objectStore(DOSE_EVENTS);
        if (!store.indexNames.contains("dateKey")) store.createIndex("dateKey", "dateKey");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Database upgrade is blocked by another tab."));
  });
}

function requestResult<T>(db: IDBDatabase, storeName: string, mode: IDBTransactionMode, requestFactory: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = requestFactory(tx.objectStore(storeName));
    let result: T;
    let requestError: DOMException | null = null;

    request.onsuccess = () => { result = request.result; };
    request.onerror = () => { requestError = request.error; };
    tx.oncomplete = () => {
      db.close();
      resolve(result);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? requestError ?? new Error("Database transaction failed."));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? requestError ?? new Error("Database transaction aborted."));
    };
  });
}

export async function getNoteGroups(): Promise<NoteGroup[]> {
  const db = await openDb();
  const items = await requestResult(db, NOTE_GROUPS, "readonly", store => store.getAll()) as NoteGroup[];
  return items.sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export async function saveNoteGroup(group: NoteGroup): Promise<void> {
  const db = await openDb();
  await requestResult(db, NOTE_GROUPS, "readwrite", store => store.put(group));
}

export async function deleteNoteGroup(id: string): Promise<void> {
  const db = await openDb();
  await requestResult(db, NOTE_GROUPS, "readwrite", store => store.delete(id));
}

export async function getNotes(): Promise<Note[]> {
  const db = await openDb();
  const items = await requestResult(db, NOTES, "readonly", (store) => store.getAll()) as Note[];
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveNote(note: Note): Promise<void> {
  const db = await openDb();
  await requestResult(db, NOTES, "readwrite", (store) => store.put(note));
}

export async function deleteNote(id: string): Promise<void> {
  const db = await openDb();
  await requestResult(db, NOTES, "readwrite", (store) => store.delete(id));
}

export async function getActivities(): Promise<Activity[]> {
  const db = await openDb();
  const items = await requestResult(db, ACTIVITIES, "readonly", (store) => store.getAll()) as Activity[];
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

export async function saveActivity(activity: Activity): Promise<void> {
  const db = await openDb();
  await requestResult(db, ACTIVITIES, "readwrite", (store) => store.put(activity));
}

export async function deleteActivity(id: string): Promise<void> {
  const db = await openDb();
  await requestResult(db, ACTIVITIES, "readwrite", store => store.delete(id));
}

export async function getMedications(): Promise<Medication[]> {
  const db = await openDb();
  const items = await requestResult(db, MEDICATIONS, "readonly", (store) => store.getAll()) as Medication[];
  return items.sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export async function saveMedication(medication: Medication): Promise<void> {
  const db = await openDb();
  await requestResult(db, MEDICATIONS, "readwrite", (store) => store.put(medication));
}

export async function getDoseEvents(): Promise<DoseEvent[]> {
  const db = await openDb();
  const items = await requestResult(db, DOSE_EVENTS, "readonly", (store) => store.getAll()) as DoseEvent[];
  return items.sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
}

export async function saveDoseEvent(event: DoseEvent): Promise<void> {
  const db = await openDb();
  await requestResult(db, DOSE_EVENTS, "readwrite", (store) => store.put(event));
}

export async function deleteDoseEvent(id: string): Promise<void> {
  const db = await openDb();
  await requestResult(db, DOSE_EVENTS, "readwrite", (store) => store.delete(id));
}

export async function deleteMedication(id: string): Promise<void> {
  const db = await openDb();
  await requestResult(db, MEDICATIONS, "readwrite", (store) => store.delete(id));
}

export async function getTodayItems(): Promise<TodayItem[]> {
  const db = await openDb();
  const items = await requestResult(db, TODAY_ITEMS, "readonly", store => store.getAll()) as TodayItem[];
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveTodayItem(item: TodayItem): Promise<void> {
  const db = await openDb();
  await requestResult(db, TODAY_ITEMS, "readwrite", store => store.put(item));
}

export async function deleteTodayItem(id: string): Promise<void> {
  const db = await openDb();
  await requestResult(db, TODAY_ITEMS, "readwrite", store => store.delete(id));
}
