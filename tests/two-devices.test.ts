import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Answers `save_tasks` in place of the server. */
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => {
  const none: Record<string, unknown> = {};
  for (const m of ['select', 'or', 'order', 'upsert']) none[m] = () => none;
  none.limit = async () => ({ data: [], error: null });
  return {
    createClient: () => ({
      rpc,
      from: () => none,
      auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }) },
    }),
  };
});
vi.stubGlobal('navigator', { onLine: true });
const { db } = await import('@/lib/db');
const { create, update } = await import('@/lib/store');
const { editsOf, getSyncState, settle, sync } = await import('@/lib/sync');

beforeEach(async () => {
  await Promise.all([db.outbox.clear(), db.conflicts.clear(), db.rows('tasks').clear()]);
  rpc.mockReset().mockResolvedValue({ data: [], error: null });
});
const sentEdits = (call = 0) => rpc.mock.calls[call]![1].edits;

describe('what a device sends', () => {
  it('says what it knew before its first change, not what it wrote in between', async () => {
    const t = await create('tasks', { title: 'exam' });
    await db.outbox.clear();
    await update('tasks', t.id, { title: 'CSE exam' });
    await update('tasks', t.id, { title: 'CSE exam 2', priority: 5 });
    expect(editsOf(await db.outbox.toArray())).toEqual([
      { id: t.id, patch: { title: 'CSE exam 2', priority: 5 }, seen: { title: ['exam'], priority: [0] } },
    ]);
  });
  it('knows its own change again when the answer to it was lost', async () => {
    const t = await create('tasks', { title: 'exam' });
    await db.outbox.clear();
    await update('tasks', t.id, { title: 'B' });
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } });
    await sync();
    expect(getSyncState().phase).toBe('offline');
    await update('tasks', t.id, { title: 'C' });
    await sync();
    expect(sentEdits(1)).toEqual([{ id: t.id, patch: { title: 'C' }, seen: { title: ['exam', 'B'] } }]);
    expect(await db.outbox.count()).toBe(0);
  });
});
describe('a change that would replace a newer one', () => {
  const refused = async () => {
    const t = await create('tasks', { title: 'exam' });
    await db.outbox.clear();
    await update('tasks', t.id, { title: 'Old phone title', priority: 3 });
    const row = { ...t, title: 'Newer Mac title', user_id: 'u' };
    rpc.mockResolvedValueOnce({ data: [{ id: t.id, fields: ['title'], row }], error: null });
    await sync();
    return t.id;
  };
  it('is set aside, and the newer one is shown', async () => {
    const id = await refused();
    expect(await db.rows('tasks').get(id)).toMatchObject({ title: 'Newer Mac title', priority: 0 });
    expect(await db.outbox.count()).toBe(0);
    expect(await db.conflicts.toArray()).toEqual([
      { id, patch: { title: 'Old phone title', priority: 3 }, fields: ['title'] },
    ]);
  });
  it('goes again when it is chosen, now knowing the newer one', async () => {
    const id = await refused();
    await settle((await db.conflicts.get(id))!, true);
    await sync();
    expect(sentEdits(1)[0]).toMatchObject({
      patch: { title: 'Old phone title' },
      seen: { title: ['Newer Mac title'] },
    });
    expect(await db.conflicts.count()).toBe(0);
  });
  it('is dropped only when the other one is chosen', async () => {
    const id = await refused();
    await settle((await db.conflicts.get(id))!, false);
    expect(await db.rows('tasks').get(id)).toMatchObject({ title: 'Newer Mac title' });
    expect([await db.outbox.count(), await db.conflicts.count()]).toEqual([0, 0]);
  });
});
