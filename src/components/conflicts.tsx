import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useData } from '@/data';
import { dateText, dayKey, time, toLocal } from '@/lib/dates';
import { type Conflict, db } from '@/lib/db';
import { settle } from '@/lib/sync';
import { isGoing, type Task } from '@/lib/types';
import { Modal } from '@/ui';

const PRIORITY: Record<number, string> = { 0: 'None', 1: 'Low', 3: 'Medium', 5: 'High' };
const STATUS: Record<number, string> = { 0: 'Open', 2: 'Done', [-1]: "Won't do" };
const words = (html: string) => html.replace(/\s+/g, ' ').trim().slice(0, 160) || 'Empty';

type Names = { list: (id: string | null) => string; tag: (id: string) => string; today: string };
/** What both devices changed, in words: once as it is saved now, once as this device wanted it. */
export function sidesOf(fields: string[], saved: Task, mine: Task, names: Names) {
  const moment = (iso: string | null, t: Task) => {
    if (!iso) return 'None';
    const d = toLocal(iso, t);
    return dateText(dayKey(d), names.today) + (t.all_day ? '' : ` ${time(d)}`);
  };
  const date = (t: Task) =>
    t.start_at === t.due_at ? moment(t.due_at, t) : `${moment(t.start_at, t)} to ${moment(t.due_at, t)}`;
  const KINDS: [name: string, of: string[], say: (t: Task) => string][] = [
    ['Deleted', ['deleted_at'], (t) => (t.deleted_at ? 'Deleted' : 'Kept')],
    ['Title', ['title'], (t) => t.title || 'Untitled'],
    ['Status', ['status', 'started_at'], (t) => (isGoing(t) ? 'In progress' : (STATUS[t.status] ?? 'Open'))],
    ['Date', ['start_at', 'due_at', 'all_day', 'time_zone', 'floating'], date],
    ['Priority', ['priority'], (t) => PRIORITY[t.priority] ?? 'None'],
    ['List', ['list_id', 'section_id'], (t) => names.list(t.list_id)],
    ['Tags', ['tag_ids'], (t) => t.tag_ids.map(names.tag).join(', ') || 'None'],
    ['Reminders', ['reminders'], (t) => String(t.reminders.length)],
    ['Notes', ['content'], (t) => words(t.content)],
    [
      'Checklist',
      ['items'],
      (t) => t.items.map((i) => `${i.done ? '✓' : '○'} ${i.title}`).join(', ') || 'Empty',
    ],
  ];
  const known = new Set(KINDS.flatMap(([, of]) => of));
  const rows = KINDS.filter(([, of]) => of.some((f) => fields.includes(f))).map(([name, , say]) => ({
    name,
    saved: say(saved),
    mine: say(mine),
  }));
  if (fields.some((f) => !known.has(f)))
    rows.push({ name: 'Other details', saved: 'As saved', mine: 'As changed here' });
  return rows;
}

/** Asks which one to keep when two devices changed the same thing of a task. Nothing is dropped before that. */
export function Conflicts() {
  const { allLists, tags, today } = useData();
  const [later, setLater] = useState<string[]>([]);
  const found = useLiveQuery(async () => {
    const all = await db.conflicts.toArray();
    const rows = await db.rows('tasks').bulkGet(all.map((c) => c.id));
    return all.flatMap((c, i) => (rows[i] ? [{ conflict: c, saved: rows[i] }] : []));
  }, []);
  const next = found?.find((f) => !later.includes(f.conflict.id));
  if (!next) return null;
  const { conflict, saved } = next;
  const gone = saved.deleted_at && !('deleted_at' in conflict.patch) ? { deleted_at: null } : {};
  const mine = { ...saved, ...gone, ...conflict.patch } as Task;
  const rows = sidesOf(conflict.fields, saved, mine, {
    list: (id) => (id ? (allLists.find((l) => l.id === id)?.name ?? 'Another list') : 'Inbox'),
    tag: (id) => tags.find((t) => t.id === id)?.name ?? 'Another tag',
    today,
  });
  const end = (c: Conflict, keepMine: boolean) => void settle(c, keepMine);
  return (
    <Modal small title="Changed on two devices" onClose={() => setLater((was) => [...was, conflict.id])}>
      <p className="muted">
        “{saved.title || mine.title || 'Untitled'}” was changed here and on another device. Which one do you
        want to keep?
      </p>
      <table className="sides">
        <thead>
          <tr>
            <td />
            <th scope="col">Other device</th>
            <th scope="col">This device</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <th scope="row">{r.name}</th>
              <td>{r.saved}</td>
              <td>{r.mine}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row answers">
        <button type="button" className="btn" onClick={() => end(conflict, false)}>
          Keep other device
        </button>
        <button type="button" className="btn main" onClick={() => end(conflict, true)}>
          Keep this device
        </button>
      </div>
    </Modal>
  );
}
