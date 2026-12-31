/** Puts away what was said: exams, assignments and tasks with their reminders, and study notes tied to their exam. */
import type { Data } from '@/data';
import { allDayIso, fromDay, fromLocal, startDay } from './dates';
import { build, db, stableId } from './db';
import { reminderMinutes, reminderText } from './recurrence';
import { ringsOf } from './reminders';
import { type Change, commit } from './store';
import { changing, close, setGoing } from './tasks';
import type { List, Task } from './types';
import type { Item, Understood } from './understand';

/** For comparing words. `fold` in views.ts drops marks, and in Bangla the vowels are marks. */
const fold = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

type Ground = Pick<Data, 'userId' | 'allLists' | 'tasks' | 'prefs'>;
const SHELVES = {
  exam: { name: 'Exam Schedule', icon: '🎓', color: '#5b9bf0', kind: 'task' },
  deadline: { name: 'Assignments', icon: '📝', color: '#f59a5b', kind: 'task' },
  notes: { name: 'Study Notes', icon: '📚', color: '#9b7cf0', kind: 'note' },
} as const;
type Shelf = keyof typeof SHELVES;
/** Made the same way everywhere, so a phone and a laptop that are both offline make one list and not two. */
export const shelfId = (userId: string, shelf: Shelf) => stableId(`voice-list:${shelf}:${userId}`);

/** Every deadline rings a day and five hours before, whatever else was asked for. */
const ALWAYS = [1440, 300];
/** On days without a time, reminders ring at nine in the morning. */
const MORNING = 540;
export function remindersFor(i: Pick<Item, 'minutes' | 'remind' | 'nudge'>): string[] {
  const before = i.nudge ? (i.remind.length ? i.remind : [0]) : [...i.remind, ...ALWAYS];
  const from =
    i.minutes === null
      ? (i.nudge && !i.remind.length ? [0] : [...i.remind, 1440])
          .filter((m) => m % 1440 === 0)
          .map((m) => MORNING - m)
      : before.map((m) => -m);
  return [...new Set(from)].sort((a, b) => a - b).map(reminderText);
}
export function datesFor(i: Pick<Item, 'day' | 'minutes'>): Pick<Task, 'start_at' | 'due_at' | 'all_day'> {
  if (i.minutes === null) return { start_at: allDayIso(i.day!), due_at: allDayIso(i.day!), all_day: true };
  const d = fromDay(i.day!);
  d.setHours(0, i.minutes);
  const at = fromLocal(d, { all_day: false, floating: false });
  return { start_at: at, due_at: at, all_day: false };
}
/** When a task will still ring, the soonest first. */
export const ringing = (t: Task, now: number, zone = Intl.DateTimeFormat().resolvedOptions().timeZone) =>
  ringsOf(t, zone)
    .map((r) => r.at)
    .filter((at) => at > now);

const quoted = (said: string) => `> ${said.replace(/\n+/g, ' ')}`;
const link = (t: Pick<Task, 'id' | 'title'>) =>
  `[${t.title.replace(/[[\]\\]/g, '\\$&')}](/tasks/all?task=${t.id})`;
const joined = (...parts: string[]) => parts.filter(Boolean).join('\n\n');

/** The open exam that some words name; the soonest when there are several. */
export function examNamed(
  words: string,
  { tasks, userId }: Pick<Ground, 'tasks' | 'userId'>,
  now = new Date(),
) {
  const wanted = fold(words).split(' ');
  return tasks
    .filter((t) => t.status === 0 && t.list_id === shelfId(userId, 'exam') && t.kind !== 'note')
    .filter((t) => Date.parse(t.start_at ?? '') > now.getTime() - 86_400_000)
    .filter((t) => wanted.every((w) => fold(t.title).split(' ').includes(w)))
    .sort((a, b) => a.start_at!.localeCompare(b.start_at!))[0];
}
/** Open tasks that the words can mean. */
export function tasksNamed(words: string, tasks: Task[]): Task[] {
  const wanted = fold(words).split(' ').filter(Boolean);
  if (!wanted.length) return [];
  return tasks.filter(
    (t) =>
      t.status === 0 &&
      t.kind !== 'note' &&
      wanted.every((w) =>
        fold(t.title)
          .split(/[\s-]+/)
          .includes(w),
      ),
  );
}

export type Saved = { items: Task[]; notes: Task[]; exam: Task | null; again: boolean };
/** Saves it all as one step, so one undo takes it all back. Every item needs a title and a day by now. */
export async function saveSpoken(u: Understood, ground: Ground, now = new Date()): Promise<Saved> {
  const { userId, tasks, prefs, allLists } = ground;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const changes: Change[] = [];
  const shelves = new Set<Shelf>();
  const shelf = (s: Shelf) => {
    const id = shelfId(userId, s);
    if (!shelves.has(s) && !allLists.some((l) => l.id === id)) {
      const last = Math.max(0, ...allLists.map((l) => l.sort_order));
      const fresh: Partial<List> = {
        ...SHELVES[s],
        sort_order: last + 1024 * (shelves.size + 1),
        deleted_at: null,
      };
      changes.push({ table: 'lists', id, patch: fresh });
    }
    shelves.add(s);
    return id;
  };
  const usual = allLists.some((l) => l.id === prefs.defaultList) ? prefs.defaultList : null;
  const top = Math.min(0, ...tasks.map((t) => t.sort_order));
  let again = false;
  const rows = u.items.map((i, n) => {
    const dates = datesFor(i);
    const reminders = remindersFor(i);
    const same = tasks.find(
      (t) => t.status === 0 && t.kind !== 'note' && fold(t.title) === fold(i.title) && startDay(t) === i.day,
    );
    if (same) {
      // Said twice: it is the same exam, perhaps with a time or a reminder it did not have yet.
      again = true;
      const timed = i.minutes !== null;
      const kept = timed === !same.all_day ? same.reminders : [];
      const known = new Set(kept.map(reminderMinutes));
      const patch: Partial<Task> = {
        ...(timed && dates),
        ...((timed || same.all_day) && {
          reminders: [...kept, ...reminders.filter((r) => !known.has(reminderMinutes(r)))],
        }),
      };
      return { row: { ...same, ...patch }, patch, same };
    }
    const row = build('tasks', {
      ...dates,
      title: i.title,
      content: quoted(u.said),
      list_id: i.kind === 'exam' || i.kind === 'deadline' ? shelf(i.kind) : usual,
      reminders,
      time_zone: zone,
      created_at: now.toISOString(),
      sort_order: top - 1024 * (n + 1),
    });
    return { row, patch: null, same: null };
  });
  const own = u.items.findIndex((i) => i.kind === 'exam');
  const named = u.about ? rows.find((r) => tasksNamed(u.about!, [r.row]).length)?.row : undefined;
  const old = u.about && !named ? examNamed(u.about, ground, now) : undefined;
  const exam = !u.topics.length ? null : (named ?? old ?? (u.about ? null : (rows[own]?.row ?? null)));
  const notes = u.topics.map((t, n) =>
    build('tasks', {
      kind: 'note',
      title: t.title,
      content: joined(exam ? `For ${link(exam)}` : '', quoted(u.said)),
      list_id: shelf('notes'),
      priority: t.important ? 5 : 0,
      created_at: now.toISOString(),
      sort_order: 1024 * (n + 1),
    }),
  );
  /** The exam lists its notes, below whatever it says already. */
  const listed = (content: string) =>
    joined(content, `Study notes:\n${notes.map((n) => `- ${link(n)}`).join('\n')}`);
  for (const r of rows) {
    const content = exam?.id === r.row.id ? { content: listed(r.row.content) } : {};
    Object.assign(r.row, content);
    if (!r.same) changes.push({ table: 'tasks', id: r.row.id, patch: r.row });
    else if (Object.keys({ ...r.patch, ...content }).length)
      changes.push(...changing(r.same, { ...r.patch, ...content }));
  }
  if (old) changes.push({ table: 'tasks', id: old.id, patch: { content: listed(old.content) } });
  for (const n of notes) changes.push({ table: 'tasks', id: n.id, patch: n });
  await commit('Saved from your voice', changes);
  return { items: rows.map((r) => r.row), notes, exam, again };
}
/** Adds the time to something that was saved without one, with the reminders that need it. */
export async function giveTime(t: Task, i: Item): Promise<Task> {
  const now = (await db.rows('tasks').get(t.id)) ?? t;
  const patch = { ...datesFor(i), reminders: remindersFor(i) };
  await commit('Time added', changing(now, patch));
  return { ...now, ...patch };
}
export const finishSpoken = (t: Task) => close([t]);
/** "I am working on it", or "I have not started yet". */
export const startSpoken = (t: Task, on: boolean) => setGoing([t], on);
/** Keeps words that are no event as a plain note, when the owner wants that. */
export const asNote = (said: string, ground: Ground) =>
  saveSpoken(
    { said, items: [], topics: [{ title: said.slice(0, 200), important: false }], about: null, done: null },
    ground,
  );
