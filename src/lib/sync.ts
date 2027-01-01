import { createClient, type Session } from '@supabase/supabase-js';
import { type Conflict, db, newId, type OutboxEntry, TABLES } from './db';
import { commit, setOnWrite } from './store';
import type { DiaryEntry, TableName, Task } from './types';

/** The session is kept next to the data, where the service worker can reach it too. */
const storage = {
  getItem: async (key: string) => ((await db.meta.get(`auth:${key}`))?.value as string | undefined) ?? null,
  setItem: async (key: string, value: string) => {
    await db.meta.put({ key: `auth:${key}`, value });
  },
  removeItem: async (key: string) => {
    await db.meta.delete(`auth:${key}`);
  },
};
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY, {
  auth: { storage },
});

/** The sign-in kept on this device, readable offline and after its hourly token has run out. */
export async function savedSession(): Promise<Session | null> {
  for (const { value } of await db.meta.where('key').startsWith('auth:').toArray()) {
    try {
      const s = JSON.parse(String(value)) as Session;
      if (s?.user?.id) return s;
    } catch {
      /* Another kind of entry. */
    }
  }
  return null;
}

export type SyncState = {
  phase: 'idle' | 'syncing' | 'offline' | 'error';
  pending: number;
  error?: string;
  at?: number;
};
let state: SyncState = { phase: 'idle', pending: 0 };
const listeners = new Set<() => void>();
export const getSyncState = () => state;
export const onSyncState = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const setState = (next: Partial<SyncState>) => {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
};

const UNREACHABLE = /failed to fetch|load failed|networkerror|network request failed/i;
const PAGE = 1000;
const CHUNK = 200;
const OVERLAP_MS = 10_000;
const ZERO = '00000000-0000-0000-0000-000000000000';
const INSTANTS = [
  'start_at',
  'due_at',
  'started_at',
  'completed_at',
  'created_at',
  'end_at',
  'checked_at',
  'deleted_at',
  'archived_at',
];

/** The server writes instants as +00:00 with microseconds; the app compares them as plain ISO text. */
export function normalise(row: Record<string, unknown>) {
  const out = { ...row };
  delete out.user_id;
  for (const key of INSTANTS)
    if (typeof out[key] === 'string' && out[key]) out[key] = new Date(out[key] as string).toISOString();
  return out;
}

/** One merged patch per row, then batches of rows that set exactly the same columns. */
export function batches(entries: OutboxEntry[]) {
  const merged = new Map<string, OutboxEntry>();
  for (const e of entries) {
    const key = `${e.table}/${e.id}`;
    const seen = merged.get(key);
    merged.set(key, { table: e.table, id: e.id, patch: { ...seen?.patch, ...e.patch } });
  }
  const groups = new Map<string, { table: TableName; rows: Record<string, unknown>[] }>();
  for (const { table, id, patch } of merged.values()) {
    const row = { ...patch, id };
    const key = `${table}|${Object.keys(row).sort().join()}`;
    const group = groups.get(key) ?? { table, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(({ table, rows }) =>
    Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, i) => ({
      table,
      rows: rows.slice(i * CHUNK, (i + 1) * CHUNK),
    })),
  );
}

export type Edit = { id: string; patch: Record<string, unknown>; seen: Record<string, unknown[]> };
/**
 * One edit per task, with the values this device knew for each field: the one before its first change, and any it
 * sent before, as the answer to that may have been lost. The server saves an edit only when it still holds one of them.
 */
export function editsOf(entries: OutboxEntry[]): Edit[] {
  const edits = new Map<string, Edit>();
  for (const { id, patch, base, tried } of entries) {
    const edit = edits.get(id) ?? { id, patch: {}, seen: {} };
    for (const [key, value] of Object.entries(patch)) {
      const seen = (edit.seen[key] ??= base && key in base ? [base[key]] : []);
      if (tried) seen.push(value);
      edit.patch[key] = value;
    }
    edits.set(id, edit);
  }
  return [...edits.values()];
}
type Refused = { id: string; fields: string[]; row: Record<string, unknown> };

/** Sends changes of tasks. One that would replace a newer change of another device is set aside, to be asked about. */
async function pushTasks(entries: OutboxEntry[]) {
  const edits = editsOf(entries);
  for (let i = 0; i < edits.length; i += CHUNK) {
    const part = edits.slice(i, i + CHUNK);
    const ids = new Set(part.map((e) => e.id));
    const sent = entries.filter((e) => ids.has(e.id)).map((e) => e.seq!);
    await db.outbox.where('seq').anyOf(sent).modify({ tried: true });
    const { data, error } = await supabase.rpc('save_tasks', { edits: part });
    if (error) throw new Error(`tasks: ${error.message}`);
    await db.transaction('rw', [db.rows('tasks'), db.outbox, db.conflicts], async () => {
      await db.outbox.bulkDelete(sent);
      for (const { id, fields, row } of (data ?? []) as Refused[]) {
        const patch = part.find((e) => e.id === id)!.patch;
        const before = await db.conflicts.get(id);
        await db.conflicts.put({
          id,
          patch: { ...before?.patch, ...patch },
          fields: [...new Set([...(before?.fields ?? []), ...fields])],
        });
        // The device shows what the server has, and what was changed here since then on top.
        const later = await db.outbox.where('[table+id]').equals(['tasks', id]).sortBy('seq');
        await db
          .rows('tasks')
          .put(Object.assign(normalise(row), ...later.map((e) => e.patch)) as unknown as Task);
      }
    });
    setState({ pending: await db.outbox.count() });
  }
}
/**
 * Sends entries of the diary. When another device changed the same one, both texts stay: the server's in its place, and
 * this device's as an entry of its own. They are encrypted, so nothing here can tell what differs.
 */
async function pushDiary(entries: OutboxEntry[]) {
  const edits = editsOf(entries);
  // Encrypted texts can be long.
  for (let i = 0; i < edits.length; i += 50) {
    const part = edits.slice(i, i + 50);
    const ids = new Set(part.map((e) => e.id));
    const sent = entries.filter((e) => ids.has(e.id)).map((e) => e.seq!);
    await db.outbox.where('seq').anyOf(sent).modify({ tried: true });
    const { data, error } = await supabase.rpc('save_diary', { edits: part });
    if (error) throw new Error(`diary_entries: ${error.message}`);
    await db.transaction('rw', [db.rows('diary_entries'), db.outbox], async () => {
      await db.outbox.bulkDelete(sent);
      for (const { id, row } of (data ?? []) as { id: string; row: Record<string, unknown> }[]) {
        const mine = await db.rows('diary_entries').get(id);
        // What was written since then belongs to the copy.
        await db.outbox.where('[table+id]').equals(['diary_entries', id]).delete();
        await db.rows('diary_entries').put(normalise(row) as unknown as DiaryEntry);
        if (!mine || mine.deleted_at) continue;
        const { updated_at, ...copy } = { ...mine, id: newId() };
        void updated_at;
        await db.rows('diary_entries').put(copy);
        await db.outbox.add({ table: 'diary_entries', id: copy.id, patch: copy });
      }
    });
    setState({ pending: await db.outbox.count() });
  }
}
/** Ends a conflict: with this device's change after all, or with what is there now. */
export async function settle({ id, patch }: Conflict, mine: boolean) {
  await db.conflicts.delete(id);
  if (!mine) return;
  const now = await db.rows('tasks').get(id);
  const back = now?.deleted_at && !('deleted_at' in patch) ? { deleted_at: null } : {};
  await commit('Used the change of this device', [{ table: 'tasks', id, patch: { ...patch, ...back } }]);
}

async function push() {
  for (;;) {
    const entries = await db.outbox.orderBy('seq').limit(2000).toArray();
    if (!entries.length) return;
    await pushTasks(entries.filter((e) => e.table === 'tasks'));
    await pushDiary(entries.filter((e) => e.table === 'diary_entries'));
    for (const { table, rows } of batches(
      entries.filter((e) => e.table !== 'tasks' && e.table !== 'diary_entries'),
    )) {
      const { error } = await supabase
        .from(table)
        .upsert(rows as never, { onConflict: 'id', defaultToNull: false });
      if (error) throw new Error(`${table}: ${error.message}`);
      const ids = new Set(rows.map((r) => r.id as string));
      await db.outbox.bulkDelete(
        entries.filter((e) => e.table === table && ids.has(e.id)).map((e) => e.seq!),
      );
      setState({ pending: await db.outbox.count() });
    }
  }
}

async function pull(table: TableName) {
  const key = `cursor:${table}`;
  const saved = (await db.meta.get(key))?.value as string | undefined;
  let at = saved ? new Date(Date.parse(saved) - OVERLAP_MS).toISOString() : '1970-01-01T00:00:00Z';
  let id = ZERO;
  for (;;) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .or(`updated_at.gt."${at}",and(updated_at.eq."${at}",id.gt.${id})`)
      .order('updated_at')
      .order('id')
      .limit(PAGE);
    // The app can be newer than the database for a while. The rest has to go on without the diary.
    if (error?.code === 'PGRST205' && table.startsWith('diary_')) return;
    if (error) throw new Error(`${table}: ${error.message}`);
    const last = data.at(-1) as { updated_at: string; id: string } | undefined;
    if (!last) return;
    await db.transaction('rw', [db.table(table), db.outbox, db.meta], async () => {
      const waiting = new Map<string, Record<string, unknown>>();
      for (const e of await db.outbox.orderBy('seq').toArray())
        if (e.table === table) waiting.set(e.id, { ...waiting.get(e.id), ...e.patch });
      await db
        .table(table)
        .bulkPut(
          data.map((r: Record<string, unknown>) => ({ ...normalise(r), ...waiting.get(r.id as string) })),
        );
      await db.meta.put({ key, value: last.updated_at });
    });
    if (data.length < PAGE) return;
    ({ updated_at: at, id } = last);
  }
}

let running: Promise<void> | null = null;
let again = false;
export function sync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      setState({ pending: await db.outbox.count() });
      if (!navigator.onLine) {
        setState({ phase: 'offline' });
        return;
      }
      setState({ phase: 'syncing', error: undefined });
      const { data, error } = await supabase.auth.getSession();
      if (!data.session) {
        setState({ phase: 'idle' });
        if (error)
          setState({ phase: UNREACHABLE.test(error.message) ? 'offline' : 'error', error: error.message });
        return;
      }
      try {
        await push();
        await Promise.all(TABLES.map(pull));
        await db.meta.put({ key: 'filled', value: true });
        setState({ phase: 'idle', at: Date.now(), pending: await db.outbox.count() });
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        // Browsers can say "online" on a dead connection; an unreachable server counts as offline.
        setState({ phase: navigator.onLine && !UNREACHABLE.test(error) ? 'error' : 'offline', error });
        return;
      }
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

let timer: ReturnType<typeof setTimeout> | undefined;
const soon = (ms: number) => {
  clearTimeout(timer);
  timer = setTimeout(() => void sync(), ms);
};

/** Another person's data must not stay on the device when a new account signs in. */
export async function claimDevice(userId: string): Promise<void> {
  const owner = (await db.meta.get('owner'))?.value;
  if (owner && owner !== userId) {
    await db.transaction('rw', db.tables, async () => {
      for (const t of db.tables) if (t.name !== 'meta') await t.clear();
      await db.meta.where('key').startsWith('cursor:').delete();
      await db.meta.delete('filled');
    });
    dropNotes();
  }
  await db.meta.put({ key: 'owner', value: userId });
}
export function startSync() {
  setOnWrite(() => {
    void db.outbox.count().then((pending) => setState({ pending }));
    soon(600);
  });
  const wake = () => {
    if (document.visibilityState === 'visible') soon(0);
  };
  window.addEventListener('online', wake);
  window.addEventListener('offline', () => setState({ phase: 'offline' }));
  document.addEventListener('visibilitychange', wake);
  const channel = supabase
    .channel('rows')
    .on('postgres_changes', { event: '*', schema: 'public' }, () => soon(400))
    .subscribe();
  const every = setInterval(wake, 5 * 60_000);
  soon(0);
  return () => {
    clearInterval(every);
    window.removeEventListener('online', wake);
    document.removeEventListener('visibilitychange', wake);
    void supabase.removeChannel(channel);
  };
}

/** What is kept about tasks on this device only. */
const dropNotes = () =>
  ['sd-plan', 'sd-lengths', 'sd-vague', 'sd-tidied', 'sd-unsorted'].forEach((key) =>
    localStorage.removeItem(key),
  );
/** Clears this device. Unsent changes would be lost, so callers check pending first. */
export async function signOutHere() {
  await supabase.auth.signOut({ scope: 'local' });
  dropNotes();
  await db.delete();
  location.assign('/');
}
