import type { Medication, Note } from './storage';

type DesiredJob = { key: string; dueAt: number };
type StoredJob = { jobId: string; dueAt: number; synced: boolean };
type StoredJobs = Record<string, StoredJob>;

const JOBS_KEY = 'dailynote.push.jobs';
const HORIZON_DAYS = 30;
let pendingSync: {
  notes: Note[];
  medications: Medication[];
  subscriptionId: string;
  accessToken: string;
} | null = null;
let activeSync: Promise<void> | null = null;
let paused = false;

function desiredJobs(notes: Note[], medications: Medication[], now: Date): DesiredJob[] {
  const result = new Map<string, DesiredJob>();
  const nowMs = now.getTime();

  for (const note of notes) {
    if (note.completedAt || !note.reminderAt) continue;
    const dueAt = new Date(note.reminderAt).getTime();
    if (Number.isFinite(dueAt) && dueAt > nowMs + 60_000) {
      result.set('note:' + note.id, { key: 'note:' + note.id, dueAt });
    }
  }

  for (const medication of medications) {
    if (!medication.active) continue;

    if (medication.reminderAt) {
      const dueAt = new Date(medication.reminderAt).getTime();
      const key = 'medication-once:' + medication.id;
      if (Number.isFinite(dueAt) && dueAt > nowMs + 60_000) {
        result.set(key, { key, dueAt });
      }
    }

    const times = [...new Set((medication.times ?? []).filter(value => /^([01]\d|2[0-3]):[0-5]\\d$/.test(value)))];
    for (const time of times) {
      const [hours, minutes] = time.split(':').map(Number);
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      for (let offset = 0; offset < HORIZON_DAYS; offset += 1) {
        const day = new Date(start);
        day.setDate(start.getDate() + offset);
        day.setHours(hours, minutes, 0, 0);
        const dueAt = day.getTime();
        if (dueAt <= nowMs + 60_000) continue;
        const dateKey = [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
        const key = 'medication-daily:' + medication.id + ':' + time + ':' + dateKey;
        result.set(key, { key, dueAt });
      }
    }
  }

  return [...result.values()].sort((a, b) => a.dueAt - b.dueAt);
}

function readStoredJobs(): StoredJobs {
  try {
    const value = JSON.parse(localStorage.getItem(JOBS_KEY) || '{}') as Record<string, unknown>;
    const jobs: StoredJobs = {};
    for (const [key, entry] of Object.entries(value)) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Partial<StoredJob>;
      if (typeof item.jobId === 'string' && typeof item.dueAt === 'number' && typeof item.synced === 'boolean') {
        jobs[key] = { jobId: item.jobId, dueAt: item.dueAt, synced: item.synced };
      }
    }
    return jobs;
  } catch {
    return {};
  }
}

function writeStoredJobs(jobs: StoredJobs): void {
  localStorage.setItem(JOBS_KEY, JSON.stringify(jobs));
}

async function postJob(
  path: '/api/push/schedule' | '/api/push/cancel',
  subscriptionId: string,
  accessToken: string,
  body: Record<string, unknown>,
): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + accessToken,
    },
    body: JSON.stringify({ subscriptionId, ...body }),
  });
}

async function reconcile(args: NonNullable<typeof pendingSync>): Promise<void> {
  const wanted = new Map(desiredJobs(args.notes, args.medications, new Date()).map(job => [job.key, job]));
  const stored = readStoredJobs();

  for (const [key, current] of Object.entries(stored)) {
    const next = wanted.get(key);
    if (next && next.dueAt === current.dueAt) continue;
    const response = await postJob('/api/push/cancel', args.subscriptionId, args.accessToken, { jobId: current.jobId });
    if (!response.ok) throw new Error('Could not cancel an old reminder job');
    delete stored[key];
    writeStoredJobs(stored);
  }

  for (const job of wanted.values()) {
    let current = stored[job.key];
    if (!current) {
      current = { jobId: crypto.randomUUID(), dueAt: job.dueAt, synced: false };
      stored[job.key] = current;
      writeStoredJobs(stored);
    }
    if (current.synced) continue;

    const response = await postJob('/api/push/schedule', args.subscriptionId, args.accessToken, {
      jobId: current.jobId,
      dueAt: current.dueAt,
    });
    if (!response.ok) throw new Error('Could not schedule a reminder job');
    current.synced = true;
    writeStoredJobs(stored);
  }
}

export function syncPushSchedules(
  notes: Note[],
  medications: Medication[],
  subscriptionId: string,
  accessToken: string,
): Promise<void> {
  if (paused || !subscriptionId || !accessToken) return Promise.resolve();
  pendingSync = { notes, medications, subscriptionId, accessToken };
  if (activeSync) return activeSync;

  const runSync = async () => {
    while (pendingSync && !paused) {
      const current = pendingSync;
      pendingSync = null;
      try {
        await reconcile(current);
      } catch {
        // Keep unsynchronized jobs locally; the next app refresh retries with the same opaque IDs.
        break;
      }
    }
  };

  activeSync = (async () => {
    if (typeof navigator !== 'undefined' && navigator.locks) {
      await navigator.locks.request('dailynote-push-scheduler', runSync);
    } else {
      await runSync();
    }
  })().finally(() => {
    activeSync = null;
    if (pendingSync && !paused) {
      const next = pendingSync;
      pendingSync = null;
      void syncPushSchedules(next.notes, next.medications, next.subscriptionId, next.accessToken);
    }
  });
  return activeSync;
}

export async function waitForPushSync(): Promise<void> {
  if (activeSync) await activeSync;
}

export function pausePushSync(): void {
  paused = true;
  pendingSync = null;
}

export function resumePushSync(): void {
  paused = false;
}

export function clearLocalPushJobs(): void {
  localStorage.removeItem(JOBS_KEY);
}
