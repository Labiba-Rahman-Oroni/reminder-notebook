/**
 * Reads what was said with the free AI on the owner's Cloudflare account, and checks it against the words. A day or a
 * time counts only when it was really said. Without the AI (offline, signed out, used up for today) the rules do it.
 */
import { addDays, dayKey } from './dates';
import { supabase } from './sync';
import {
  clockIn,
  dayIn,
  type Item,
  type Kind,
  plain,
  subjectOf,
  titled,
  type Understood,
  understand,
} from './understand';

type Said<T> = T | null | undefined;
export type Reply = {
  items?: {
    kind?: string;
    title?: Said<string>;
    day_said?: Said<string>;
    date?: Said<string>;
    time_said?: Said<string>;
    time?: Said<string>;
    remind_said?: Said<string>;
    remind_minutes?: Said<number>;
  }[];
  topics?: { title?: Said<string>; important?: boolean }[];
  about?: Said<string>;
  done?: Said<string>;
  doing?: Said<string>;
};
const KINDS: Kind[] = ['exam', 'deadline', 'event', 'task'];
/** How long the AI may take before the rules go ahead. */
export const HURRY = 8000;

const low = (s: string) => plain(s).toLowerCase();
/** Words that can name a day or an hour. Others were taken for one by mistake. */
const DAYISH =
  /\d|day|week|month|year|tomorrow|tonight|eve|christmas|eid|দিন|কাল|পরশু|তরশু|বার|সপ্তাহ|মাস|বছর|তারিখ|ঈদ|পূজা|বৈশাখ|আজ/iu;
const PART = /am\b|pm\b|morning|noon|evening|night|সকাল|ভোর|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত/iu;

/** What the AI made of it, as far as the words bear it out. Null when that is nothing. */
export function checked(text: string, reply: Reply, now = new Date()): Understood | null {
  const rules = understand(text, now);
  const today = dayKey(now);
  const heard = low(text);
  const quote = (s: Said<string>) =>
    typeof s === 'string' && s.trim() && heard.includes(low(s)) ? plain(s) : null;
  const words = (s: Said<string>) => (typeof s === 'string' ? plain(s).slice(0, 120).trim() : '');
  /** Something in it was said. An answer about something else altogether is not used. */
  const real = (s: string) =>
    s
      .toLowerCase()
      .split(' ')
      .some((w) => w.length > 1 && heard.includes(w));
  const list = Array.isArray(reply?.items) ? reply.items : [];
  const alone = list.length === 1 && rules.items.length === 1 ? rules.items[0]! : null;

  const items = list.flatMap((r): Item[] => {
    const kind = KINDS.find((k) => k === r?.kind);
    if (!kind) return [];
    let title = titled(words(r.title));
    if (!title || !real(title)) title = alone?.title ?? '';
    if (!title) return [];
    const dayWords = quote(r.day_said);
    const date = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null;
    const ruled = dayWords ? dayIn(dayWords, today) : null;
    const day =
      ruled ?? (dayWords && DAYISH.test(dayWords) && exists(date) ? date : null) ?? alone?.day ?? null;
    const timeWords = quote(r.time_said);
    let at = timeWords ? clockIn(timeWords) : null;
    const clock = /^(\d{1,2}):(\d{2})$/.exec(r.time ?? '');
    if (!at && timeWords && clock && /\d/.test(timeWords) && Number(clock[1]) < 24 && Number(clock[2]) < 60)
      at = {
        minutes: Number(clock[1]) * 60 + Number(clock[2]),
        unsure: Number(clock[1]) <= 12 && !PART.test(timeWords),
      };
    at ??= alone && alone.minutes !== null ? { minutes: alone.minutes, unsure: alone.unsure } : null;
    const before = r.remind_minutes;
    const remind =
      rules.items.find((i) => i.remind.length)?.remind ??
      (quote(r.remind_said) && Number.isInteger(before) && before! > 0 && before! <= 60 * 24 * 60
        ? [before!]
        : []);
    const item: Item = {
      kind,
      title,
      subject: kind === 'task' ? null : subjectOf(title),
      day,
      minutes: at?.minutes ?? null,
      unsure: at?.unsure ?? false,
      far: !!day && day > addDays(today, 300) && !/\d{4}/.test(text),
      remind,
      nudge: kind === 'task' && rules.items.some((i) => i.nudge),
    };
    // A reminder "to call at five" is today, or tomorrow once five has passed.
    if (!item.day && item.minutes !== null && !item.unsure && kind === 'task')
      item.day = item.minutes > now.getHours() * 60 + now.getMinutes() ? today : addDays(today, 1);
    return [item];
  });
  const topics = (Array.isArray(reply?.topics) ? reply.topics : [])
    .map((t) => ({ title: titled(words(t?.title)), important: t?.important !== false }))
    .filter((t) => t.title && real(t.title));
  const phrase = (s: Said<string>) => (words(s) && real(words(s)) ? words(s) : null);
  if (items.length || topics.length)
    return {
      said: rules.said,
      items: items.length ? items : rules.items,
      topics: topics.length ? topics : rules.topics,
      about: phrase(reply.about) ?? rules.about,
      done: null,
    };
  if (rules.items.length || rules.topics.length || rules.done || rules.going) return null;
  const [done, doing] = [phrase(reply?.done), phrase(reply?.doing)];
  if (!done && !doing) return null;
  return { ...rules, done, ...(!done && doing && { going: { words: doing, on: true } }) };
}
/** A day that exists. */
function exists(date: string | null): boolean {
  return !!date && new Date(`${date}T12:00:00Z`).toJSON()?.slice(0, 10) === date;
}

export async function read(text: string, now = new Date()): Promise<Understood> {
  const rules = () => understand(text, now);
  if (!navigator.onLine) return rules();
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return rules();
    const answer = await fetch('/api/understand', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ text, today: dayKey(now) }),
      signal: AbortSignal.timeout(HURRY),
    });
    if (!answer.ok) return rules();
    return checked(text, (await answer.json()) as Reply, now) ?? rules();
  } catch {
    return rules();
  }
}
