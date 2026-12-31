import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { due, ringsOf } from '@/lib/reminders';
import { create, undo } from '@/lib/store';
import { close, reopen, setGoing } from '@/lib/tasks';
import { isGoing, type Task } from '@/lib/types';
import { understand } from '@/lib/understand';
import { build } from '@/lib/db';

const zone = 'Asia/Dhaka';
const iso = (n: number) => new Date(n).toISOString();
const timed = (start: string, end = start, more: Partial<Task> = {}) =>
  build('tasks', { title: 'Quiz', start_at: start, due_at: end, all_day: false, ...more });
const rings = (t: Task) => ringsOf(t, zone).map((r) => iso(r.at));

describe('automatic reminders', () => {
  // 28 December 23:59 in Dhaka, the example of the plan.
  const quiz = timed('2026-12-28T17:59:00.000Z');
  it('ring a day and five hours before, without being chosen', () => {
    expect(rings(quiz)).toEqual(['2026-12-27T17:59:00.000Z', '2026-12-28T12:59:00.000Z']);
  });
  it('ring once when the same one was chosen too', () => {
    const t = { ...quiz, reminders: ['-P1D', '-PT5H', '-PT300M', 'PT0S'] };
    expect(rings(t)).toEqual([
      '2026-12-27T17:59:00.000Z',
      '2026-12-28T12:59:00.000Z',
      '2026-12-28T17:59:00.000Z',
    ]);
  });
  it('follow a new date, and stop when the task is done or deleted', () => {
    const w = { habits: [], checkins: [], run: null, daily: null, evening: null, habitNudges: true, zone };
    const at = Date.parse('2026-12-28T12:59:00.000Z');
    const sent = (t: Task) =>
      due({ ...w, areaOf: () => 'private' as const, tasks: [t] }, at - 60_000, at).map((n) => n.body);
    expect(sent(quiz)).toEqual(['Today at 23:59']);
    expect(sent({ ...quiz, started_at: iso(at) })).toEqual(['Today at 23:59']);
    expect(sent({ ...quiz, status: 2 })).toEqual([]);
    expect(
      sent({ ...quiz, start_at: '2026-12-30T17:59:00.000Z', due_at: '2026-12-30T17:59:00.000Z' }),
    ).toEqual([]);
  });
  it('count back from the start of an exam, but from the end of work over several days', () => {
    expect(rings(timed('2026-12-28T04:00:00.000Z', '2026-12-28T06:00:00.000Z'))[1]).toBe(
      '2026-12-27T23:00:00.000Z',
    );
    expect(rings(timed('2026-12-20T04:00:00.000Z', '2026-12-28T06:00:00.000Z'))[1]).toBe(
      '2026-12-28T01:00:00.000Z',
    );
  });
  it('ring at nine the day before when there is no time, and never for notes', () => {
    const day = build('tasks', { start_at: '2026-12-28T00:00:00.000Z', due_at: '2026-12-28T00:00:00.000Z' });
    expect(rings(day)).toEqual(['2026-12-27T03:00:00.000Z']);
    expect(rings({ ...day, kind: 'note' })).toEqual([]);
    expect(rings(build('tasks', { title: 'No date' }))).toEqual([]);
  });
});
describe('in progress', () => {
  const row = async (id: string) => (await db.rows('tasks').get(id))!;
  it('is an open task that was started, and can be taken back', async () => {
    const t = await create('tasks', { title: 'Essay' });
    await setGoing([t], true);
    expect(isGoing(await row(t.id))).toBe(true);
    await undo();
    expect(isGoing(await row(t.id))).toBe(false);
  });
  it('ends when the task is done, and does not come back when it is reopened', async () => {
    const t = await create('tasks', { title: 'Essay' });
    await setGoing([t], true);
    await close([await row(t.id)]);
    expect(isGoing(await row(t.id))).toBe(false);
    await reopen(await row(t.id));
    expect(await row(t.id)).toMatchObject({ status: 0, started_at: null });
    await close([await row(t.id)]);
    await setGoing([await row(t.id)], true);
    expect(await row(t.id)).toMatchObject({ status: 0, completed_at: null });
    expect(isGoing(await row(t.id))).toBe(true);
  });
  it('begins anew on the next day of a repeating task', async () => {
    const t = await create('tasks', {
      ...{ title: 'Vocabulary', start_at: '2026-12-28T00:00:00.000Z', due_at: '2026-12-28T00:00:00.000Z' },
      repeat_rule: 'FREQ=DAILY;INTERVAL=1',
    });
    await setGoing([t], true);
    await close([await row(t.id)]);
    expect(await row(t.id)).toMatchObject({ status: 0, started_at: null });
  });
});
describe('saying it', () => {
  const now = new Date('2026-12-28T10:00:00');
  it.each([
    ['My French quiz preparation is in progress.', 'French Quiz', true],
    ['CSE Assignment চলছে', 'CSE Assignment', true],
    ['I am working on the lab report', 'Lab Report', true],
    ['আমি এখনো CSE Assignment শুরু করিনি', 'CSE Assignment', false],
    ["I haven't started the lab report yet", 'Lab Report', false],
  ])('%s', (said, words, on) => {
    const u = understand(said, now);
    expect(u.going?.words.toLowerCase()).toBe(words.toLowerCase());
    expect([u.going?.on, u.items, u.done]).toEqual([on, [], null]);
  });
  it('still saves an exam that has a day', () => {
    const u = understand('My essay is in progress. The CSE quiz is on Monday at 10 AM', now);
    expect(u.items.map((i) => [i.title, i.day, i.minutes])).toEqual([['CSE Quiz', '2027-01-04', 600]]);
  });
});
