import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

/** Stands in for the server: it holds one locked key, and answers `save_diary` as told. */
const server = vi.hoisted(() => ({
  vault: null as Record<string, unknown> | null,
  rpc: null as unknown as Mock<(name: string, args: { edits: { id: string }[] }) => Promise<unknown>>,
}));
vi.mock('@supabase/supabase-js', () => {
  server.rpc = vi.fn();
  const from = (table: string) => {
    let row: Record<string, unknown> | null = null;
    let error: { code: string; message: string } | null = null;
    const q: Record<string, unknown> = {};
    let updating: Record<string, unknown> | null = null;
    const match: Record<string, unknown> = {};
    for (const m of ['select', 'or', 'order', 'upsert']) q[m] = () => q;
    q.eq = (k: string, v: unknown) => ((match[k] = v), q);
    q.insert = (r: Record<string, unknown>) => {
      if (server.vault) error = { code: '23505', message: 'duplicate' };
      else server.vault = { ...r, updated_at: 't1', deleted_at: null };
      return q;
    };
    q.update = (p: Record<string, unknown>) => ((updating = p), q);
    const one = async () => {
      if (updating) {
        if (!server.vault || server.vault.updated_at !== match.updated_at) return { data: null, error };
        server.vault = { ...server.vault, ...updating, updated_at: `${String(match.updated_at)}+` };
      }
      row = table === 'diary_vaults' ? server.vault : null;
      return { data: error ? null : row, error };
    };
    q.maybeSingle = one;
    q.single = one;
    q.limit = async () => ({ data: [], error: null });
    return q;
  };
  return {
    createClient: () => ({
      rpc: (name: string, args: { edits: { id: string }[] }) => server.rpc(name, args),
      from,
      auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }) },
    }),
  };
});
vi.stubGlobal('navigator', { onLine: true });
const { db } = await import('@/lib/db');
const { sync } = await import('@/lib/sync');
const { makeBackup, restore } = await import('@/lib/backup');
const { change, entries, erase, isOpen, lock, save, setUp, startAgain, unlock } = await import('@/lib/diary');
const { newCode, newVault, openVault, relock, seal, unseal } = await import('@/lib/diary-lock');

const SECRET = 'আজ আমি খুব খুশি, my secret day';
const PASSWORD = 'mango tree blue river';
const rows = () => db.rows('diary_entries').toArray();
const texts = async () => (await entries(await rows())).list.map((e) => e.text);
const open = async () => {
  const made = await setUp('u', PASSWORD);
  made.enter();
  return made.code;
};
beforeEach(async () => {
  lock();
  server.vault = null;
  server.rpc.mockReset().mockResolvedValue({ data: [], error: null });
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('the lock', () => {
  it('opens with the password and with the recovery code, however that is typed, and with nothing else', async () => {
    const code = newCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    const { vault, key } = await newVault('পাসওয়ার্ড আমার', code, 1000);
    const sealed = await seal(key, { day: '2026-12-31', text: SECRET });
    for (const [by, secret] of [
      ['password', 'পাসওয়ার্ড আমার'],
      ['recovery', code],
      ['recovery', code.toLowerCase().replaceAll('-', ' ')],
    ] as const) {
      const k = await openVault(vault, by, secret);
      expect(await unseal(k!, sealed)).toEqual({ day: '2026-12-31', text: SECRET });
    }
    expect(await openVault(vault, 'password', 'পাসওয়ার্ড')).toBeNull();
    expect(await openVault(vault, 'recovery', newCode())).toBeNull();
    expect(await openVault(vault, 'password', code)).toBeNull();
  });
  it('never lets scripts read the open key', async () => {
    const { vault } = await newVault(PASSWORD, newCode(), 1000);
    const key = (await openVault(vault, 'password', PASSWORD))!;
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });
  it('hides the length, uses a new number each time, and notices any change', async () => {
    const { key } = await newVault(PASSWORD, newCode(), 1000);
    const page = (text: string) => ({ day: '2026-12-31', text });
    const [a, b, c] = [
      await seal(key, page('a')),
      await seal(key, page('a')),
      await seal(key, page('a'.repeat(300))),
    ];
    expect(a).not.toBe(b);
    expect(a.length).toBe(c.length);
    const at = a.length - 20;
    expect(await unseal(key, a.slice(0, at) + (a[at] === 'A' ? 'B' : 'A') + a.slice(at + 1))).toBeNull();
  });
  it('keeps entries readable after a new password, and the old one stops working', async () => {
    const code = newCode();
    const { vault, key } = await newVault(PASSWORD, code, 1000);
    const sealed = await seal(key, { day: '2026-12-31', text: SECRET });
    const next = (await relock(vault, 'recovery', code, { what: 'password', to: 'another long one' }))!;
    expect(await openVault(next, 'password', PASSWORD)).toBeNull();
    expect((await unseal((await openVault(next, 'password', 'another long one'))!, sealed))?.text).toBe(
      SECRET,
    );
    expect(await relock(vault, 'password', 'wrong one', { what: 'password', to: 'x' })).toBeNull();
  });
});

describe('what is kept', () => {
  it('stores and sends only encrypted text', async () => {
    const code = await open();
    await save(null, '', { day: '2026-12-31', text: SECRET });
    expect(await texts()).toEqual([SECRET]);
    const everything = JSON.stringify(await Promise.all(db.tables.map((t) => t.toArray())));
    await sync();
    const sent = JSON.stringify([server.rpc.mock.calls, server.vault]);
    for (const place of [everything, sent, JSON.stringify(await makeBackup())]) {
      expect(place).toContain('v1.');
      for (const secret of ['secret day', 'খুশি', PASSWORD, code]) expect(place).not.toContain(secret);
    }
    expect(server.rpc.mock.calls[0]![0]).toBe('save_diary');
  });
  it('reads nothing while it is locked, and opens again', async () => {
    await open();
    await save(null, '', { day: '2026-12-31', text: SECRET });
    lock();
    expect(isOpen()).toBeNull();
    expect(await texts()).toEqual([]);
    await expect(save(null, '', { day: '2026-12-31', text: 'x' })).rejects.toThrow('locked');
    expect(await unlock('u', 'password', 'not this one')).toBe(false);
    expect(await unlock('u', 'password', PASSWORD)).toBe(true);
    expect(await texts()).toEqual([SECRET]);
  });
  it('is made only once, also when two devices try', async () => {
    await open();
    const first = server.vault;
    await db.rows('diary_vaults').clear();
    await expect(setUp('u', 'the other device')).rejects.toThrow('already made');
    expect(server.vault).toBe(first);
  });
  it('opens with a password that was changed on the other device', async () => {
    const code = await open();
    const old = (await db.rows('diary_vaults').get('u'))!;
    expect(await change('u', 'recovery', code, { what: 'password', to: 'a new password' })).toBe(true);
    await db.rows('diary_vaults').put(old);
    lock();
    expect(await unlock('u', 'password', 'a new password')).toBe(true);
  });
});

describe('two devices', () => {
  it('keeps both texts when the entry was changed on another device', async () => {
    await open();
    const { id } = await save(null, '', { day: '2026-12-31', text: 'first' });
    await sync();
    const was = (await db.rows('diary_entries').get(id))!;
    await save(id, was.sealed, { day: '2026-12-31', text: 'from this device' });
    const theirs = await save(null, '', { day: '2026-12-31', text: 'from the phone' });
    await db.rows('diary_entries').delete(theirs.id);
    await db.outbox.filter((e) => e.id === theirs.id).delete();
    server.rpc.mockResolvedValueOnce({ data: [{ id, row: { ...was, sealed: theirs.sealed } }], error: null });
    await sync();
    expect((await texts()).sort()).toEqual(['from the phone', 'from this device']);
    expect(await db.outbox.count()).toBe(0);
    // The copy went to the server as an entry of its own.
    expect(server.rpc.mock.calls.at(-1)![1].edits[0]!.id).not.toBe(id);
  });
  it('does not write over a text that arrived while the entry was open', async () => {
    await open();
    const { id, sealed } = await save(null, '', { day: '2026-12-31', text: 'first' });
    await save(id, sealed, { day: '2026-12-31', text: 'newer' });
    const other = await save(id, sealed, { day: '2026-12-31', text: 'typed on the old one' });
    expect(other.id).not.toBe(id);
    expect((await texts()).sort()).toEqual(['newer', 'typed on the old one']);
  });
  it('leaves nothing of a deleted entry', async () => {
    await open();
    const { id } = await save(null, '', { day: '2026-12-31', text: 'gone' });
    await erase(id);
    expect(await texts()).toEqual([]);
    expect((await rows())[0]!.sealed).toBe('');
  });
});

describe('starting again and backups', () => {
  it('starts empty with a new password, and says so to the server', async () => {
    await open();
    await save(null, '', { day: '2026-12-31', text: 'old' });
    const before = await makeBackup();
    const next = await startAgain('u', 'a different password');
    next.enter();
    expect(server.rpc.mock.calls.some((c) => c[0] === 'restart_diary')).toBe(true);
    expect(await texts()).toEqual([]);
    // Entries of the old key could never be opened, so they do not come back.
    await restore(before, 'u');
    expect(await rows()).toEqual([]);
  });
  it('puts entries back from a backup, still encrypted', async () => {
    await open();
    const { id } = await save(null, '', { day: '2026-12-31', text: 'kept' });
    const file = await makeBackup();
    await erase(id);
    await restore(file, 'u');
    expect(await texts()).toEqual(['kept']);
  });
});
