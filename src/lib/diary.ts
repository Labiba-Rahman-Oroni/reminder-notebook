/** Keeps the diary: only encrypted text reaches the database on this device, the queue and the server. */
import { db, demo, newId } from './db';
import { newCode, newVault, type Opener, openVault, type Page, relock, seal, unseal } from './diary-lock';
import { write } from './store';
import { supabase, sync } from './sync';
import type { DiaryEntry, DiaryVault } from './types';

/** The open key lives here and nowhere else. It is gone when the diary locks or the page closes. */
let open: { key: CryptoKey; id: string } | null = null;
const listeners = new Set<() => void>();
export const isOpen = () => open?.id ?? null;
export const onLock = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const set = (next: typeof open) => {
  open = next;
  listeners.forEach((fn) => fn());
};
export const lock = () => set(null);

export class DiaryError extends Error {}
const OFFLINE = 'This needs the internet. Connect and try again.';
const NOT_READY = 'The diary is not set up on the server yet. Run the database update first.';
function check(error: { code?: string; message: string } | null) {
  if (!error) return;
  if (error.code === 'PGRST205' || error.code === 'PGRST202') throw new DiaryError(NOT_READY);
  if (/fetch|load failed|network/i.test(error.message)) throw new DiaryError(OFFLINE);
  throw new DiaryError(error.message);
}
/**
 * The locked key never goes through the queue of changes: two devices that each made one offline would leave one of
 * them with entries that nothing can open. So it is made and changed only while online.
 */
async function fetchVault(userId: string): Promise<DiaryVault | null> {
  if (demo) return (await db.rows('diary_vaults').get(userId)) ?? null;
  if (!navigator.onLine) throw new DiaryError(OFFLINE);
  const { data, error } = await supabase.from('diary_vaults').select('*').eq('id', userId).maybeSingle();
  check(error);
  if (data) await db.rows('diary_vaults').put(data as DiaryVault);
  return data as DiaryVault | null;
}
const keep = (row: unknown) => db.rows('diary_vaults').put(row as DiaryVault);

/** Makes the diary. Returns the recovery code, which is shown once. The diary opens when `enter` is called. */
export async function setUp(userId: string, password: string): Promise<{ code: string; enter: () => void }> {
  if (await fetchVault(userId))
    throw new DiaryError('Your diary was already made on another device. Open it with that password.');
  const code = newCode();
  const { vault, key } = await newVault(password, code);
  const row = { id: userId, ...vault };
  if (demo) await keep({ ...row, created_at: new Date().toISOString(), deleted_at: null });
  else {
    const { data, error } = await supabase.from('diary_vaults').insert(row).select().single();
    if (error?.code === '23505') {
      await fetchVault(userId);
      throw new DiaryError('Your diary was already made on another device. Open it with that password.');
    }
    check(error);
    await keep(data);
  }
  return { code, enter: () => set({ key, id: vault.key_id }) };
}
/** Opens the diary, also offline. False when the password or code is wrong. */
export async function unlock(userId: string, by: Opener, secret: string): Promise<boolean> {
  let vault = await db.rows('diary_vaults').get(userId);
  if (!vault) return false;
  let key = await openVault(vault, by, secret);
  if (!key) {
    // The password may have been changed on the other device a moment ago.
    const now = await fetchVault(userId).catch(() => null);
    if (now && JSON.stringify(now.data) !== JSON.stringify(vault.data)) {
      vault = now;
      key = await openVault(vault, by, secret);
    }
  }
  if (!key) return false;
  set({ key, id: vault.key_id });
  return true;
}
/** Changes the password, or makes a new recovery code. False when `secret` is wrong. */
export async function change(
  userId: string,
  by: Opener,
  secret: string,
  to: { what: Opener; to: string },
): Promise<boolean> {
  const now = await fetchVault(userId);
  if (!now) return false;
  const next = await relock(now, by, secret, to);
  if (!next) return false;
  if (demo) await keep({ ...now, ...next });
  else {
    const { data, error } = await supabase
      .from('diary_vaults')
      .update({ data: next.data })
      .eq('id', userId)
      .eq('updated_at', now.updated_at!)
      .select()
      .maybeSingle();
    check(error);
    if (!data) throw new DiaryError('The diary was changed on another device just now. Please try again.');
    await keep(data);
  }
  return true;
}
/** Deletes every entry for good and starts an empty diary with a new password. */
export async function startAgain(
  userId: string,
  password: string,
): Promise<{ code: string; enter: () => void }> {
  if (!(await fetchVault(userId))) return setUp(userId, password);
  const code = newCode();
  const { vault, key } = await newVault(password, code);
  if (!demo) {
    const { error } = await supabase.rpc('restart_diary', { new_key: vault.key_id, new_data: vault.data });
    check(error);
  }
  await db.transaction('rw', [db.rows('diary_entries'), db.rows('diary_vaults'), db.outbox], async () => {
    await db.outbox.filter((e) => e.table === 'diary_entries').delete();
    await db.rows('diary_entries').clear();
    await db.rows('diary_vaults').update(userId, vault);
  });
  void sync();
  return { code, enter: () => set({ key, id: vault.key_id }) };
}

export type Entry = Page & { id: string; sealed: string; created_at: string };
const read = new Map<string, Page>();
onLock(() => {
  if (!open) read.clear();
});
/** The entries this key opens, newest day first. `lost` is how many could not be read. */
export async function entries(rows: DiaryEntry[]): Promise<{ list: Entry[]; lost: number }> {
  const now = open;
  if (!now) return { list: [], lost: 0 };
  const mine = rows.filter((r) => !r.deleted_at && r.key_id === now.id);
  const pages = await Promise.all(
    mine.map(async (r) => {
      const page = read.get(r.sealed) ?? (await unseal(now.key, r.sealed));
      if (page && open === now) read.set(r.sealed, page);
      return page && { ...page, id: r.id, sealed: r.sealed, created_at: r.created_at };
    }),
  );
  const list = pages.filter((p) => p !== null);
  list.sort((a, b) => b.day.localeCompare(a.day) || b.created_at.localeCompare(a.created_at));
  return { list, lost: mine.length - list.length };
}
/**
 * Encrypts and saves a page. `was` is the encrypted text it was opened from: when another device has changed it since,
 * this one is saved as an entry of its own, so nothing that was written gets lost.
 */
export async function save(
  id: string | null,
  was: string,
  page: Page,
): Promise<{ id: string; sealed: string }> {
  if (!open) throw new DiaryError('The diary is locked.');
  const { key, id: key_id } = open;
  const sealed = await seal(key, page);
  if (open?.key === key) read.set(sealed, page);
  return db.transaction('rw', [db.rows('diary_entries'), db.outbox], async () => {
    const now = id ? await db.rows('diary_entries').get(id) : undefined;
    const same = !!now && !now.deleted_at && now.sealed === was;
    const to = same ? id! : newId();
    await write([{ table: 'diary_entries', id: to, patch: { key_id, sealed } }]);
    return { id: to, sealed };
  });
}
/** Empties the entry as well, so not even its encrypted text stays behind. */
export const erase = (id: string) =>
  write([{ table: 'diary_entries', id, patch: { sealed: '', deleted_at: new Date().toISOString() } }]);
