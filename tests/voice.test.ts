import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PREFS } from '@/data';
import { build, db } from '@/lib/db';
import { undo } from '@/lib/store';
import type { Task } from '@/lib/types';
import { understand } from '@/lib/understand';
import { giveTime, remindersFor, ringing, saveSpoken, shelfId, tasksNamed } from '@/lib/voice';

const now = new Date(2026, 11, 31, 10, 0);
const userId = 'u';
const live = async () => (await db.rows('tasks').toArray()).filter((t) => !t.deleted_at);
const ground = async () => ({
  ...{ userId, prefs: DEFAULT_PREFS, tasks: await live() },
  allLists: await db.rows('lists').toArray(),
});
const say = async (text: string) => saveSpoken(understand(text, now), await ground(), now);
const rings = (t: Task) => ringing(t, now.getTime()).map((at) => new Date(at));
beforeEach(async () => {
  await Promise.all([db.rows('tasks').clear(), db.rows('lists').clear(), db.outbox.clear()]);
});

describe('saving what was said', () => {
  it('rings two in the morning for an exam at eight, six hours before', async () => {
    const { items } = await say(
      'I have my History exam on Sunday at around 8 AM. Remind me 6 hours before the exam.',
    );
    expect(items[0]).toMatchObject({
      title: 'History Exam',
      all_day: false,
      list_id: shelfId(userId, 'exam'),
    });
    expect(new Date(items[0]!.start_at!)).toEqual(new Date(2027, 0, 3, 8));
    // A day before, the six hours that were asked for, and the five that are always there.
    expect(rings(items[0]!)).toEqual([
      new Date(2027, 0, 2, 8),
      new Date(2027, 0, 3, 2),
      new Date(2027, 0, 3, 3),
    ]);
    expect(await live()).toHaveLength(1);
  });
  it('ties important topics to their exam, both ways', async () => {
    const said =
      'পরশুদিন আমার French speaking test আছে। মিস বোসে affirmative sentence আর WH-question টাইপের questions গুলো important বলেছে।';
    const { items, notes, exam } = await say(said);
    expect(exam!.id).toBe(items[0]!.id);
    expect(notes.map((n) => [n.kind, n.title, n.priority, n.list_id])).toEqual([
      ['note', 'Affirmative Sentence', 5, shelfId(userId, 'notes')],
      ['note', 'WH-question', 5, shelfId(userId, 'notes')],
    ]);
    const rows = new Map((await live()).map((t) => [t.id, t]));
    for (const n of notes) {
      expect(rows.get(n.id)!.content).toContain(`?task=${exam!.id}`);
      expect(rows.get(n.id)!.content).toContain(said);
      expect(rows.get(exam!.id)!.content).toContain(`?task=${n.id}`);
    }
    expect((await db.rows('lists').toArray()).map((l) => [l.name, l.kind])).toEqual(
      expect.arrayContaining([
        ['Exam Schedule', 'task'],
        ['Study Notes', 'note'],
      ]),
    );
    await undo();
    expect(await live()).toEqual([]);
  });
  it('ties later topics to an exam that was saved before, and to none it cannot find', async () => {
    const { items } = await say('I have a physics exam on Sunday at 10 am');
    const later = await say('Sir said chapter 5 is important for the physics exam');
    expect(later.exam!.id).toBe(items[0]!.id);
    expect((await db.rows('tasks').get(items[0]!.id))!.content).toContain(later.notes[0]!.id);
    expect((await say('Sir said chapter 2 is important for the biology exam')).exam).toBeNull();
  });
  it('does not save the same exam twice, and adds what is new', async () => {
    await say('I have a physics exam on Sunday');
    const { items, again } = await say('My physics exam is on Sunday at 10 am');
    expect(again).toBe(true);
    expect(await live()).toHaveLength(1);
    expect(items[0]).toMatchObject({ all_day: false });
    expect(rings(items[0]!)).toEqual([new Date(2027, 0, 2, 10), new Date(2027, 0, 3, 5)]);
  });
  it('takes a time later on', async () => {
    const u = understand('আগামীকাল আমার গণিত পরীক্ষা।', now);
    const { items } = await saveSpoken(u, await ground(), now);
    expect(items[0]!.all_day).toBe(true);
    const row = await giveTime(items[0]!, { ...u.items[0]!, minutes: 600 });
    expect(await db.rows('tasks').get(row.id)).toMatchObject({ all_day: false, start_at: row.start_at });
    expect(rings(row)).toEqual([new Date(2027, 0, 1, 5)]);
  });
});
it('rings a plain reminder once, at its time', () => {
  expect(remindersFor({ minutes: 1020, remind: [], nudge: true })).toEqual(['P0DT0H0M0S']);
});
it('finds tasks by whole words, with Bangla vowels in place', () => {
  const tasks = ['CSE Assignment', 'Math Assignment', 'গণিত পরীক্ষা'].map((title) =>
    build('tasks', { title }),
  );
  const names = (w: string) => tasksNamed(w, tasks).map((t) => t.title);
  expect(names('cse assignment')).toEqual(['CSE Assignment']);
  expect(names('Assignment')).toHaveLength(2);
  expect(names('গণিত')).toEqual(['গণিত পরীক্ষা']);
  expect(names('গণত')).toEqual([]);
});
