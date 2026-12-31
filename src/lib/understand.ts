/**
 * Turns what someone says, in Bangla, English or both at once, into exams, deadlines, tasks and study notes.
 * It works on the device with rules alone: nothing is sent anywhere and nothing is guessed. What is missing or can
 * mean two things becomes a question. reader.ts asks a free AI first, and uses this to check it and to do without it.
 */
import { addDays, dayKey, fromDay, weekday } from './dates';

export type Kind = 'exam' | 'deadline' | 'event' | 'task';
/** What has to be asked before something can be saved. `half` is morning or evening. */
export type Question = 'title' | 'date' | 'time' | 'half' | 'past' | 'year';
export type Item = {
  kind: Kind;
  title: string;
  subject: string | null;
  day: string | null;
  /** After midnight. 1440 is the midnight at the end of the day. */
  minutes: number | null;
  /** The hour was said without morning or evening, and can be either. */
  unsure: boolean;
  /** That day has just gone by this year, so it may be a slip: most of a year ahead is not taken for granted. */
  far: boolean;
  /** Reminders that were asked for, in minutes before. */
  remind: number[];
  /** It is only a nudge ("remind me to call"), so it rings at its time and not long before. */
  nudge: boolean;
};
export type Topic = { title: string; important: boolean };
export type Understood = {
  /** The words as they were said. */
  said: string;
  items: Item[];
  topics: Topic[];
  /** The exam the topics are for, when it was named apart from the items: "important for the physics exam". */
  about: string | null;
  /** What was finished, in words to look it up by. */
  done: string | null;
  /** What is being worked on (on) or was not started yet, in words to look it up by. */
  going?: { words: string; on: boolean };
};

const nfc = (s: string) => s.normalize('NFC');
const EDGE = '\\p{L}\\p{M}\\p{N}';
/** Whole words. Bangla vowel signs are marks, so \b would cut words in two. */
const rx = (body: string, flags = 'iu') => new RegExp(`(?<![${EDGE}])(?:${nfc(body)})(?![${EDGE}])`, flags);
const has = (body: string) => {
  const r = rx(body);
  return (s: string) => r.test(s);
};

/** English words the way a Bangla recogniser writes them. */
const LOAN: [string, string][] = [
  ['ফ্রে(?:ঞ্চ|ন্চ|ন্স|ঞ্ছ)', 'French'],
  ['ইংলিশ', 'English'],
  ['ম্যাথ(?:স|মেটিক্স)?', 'Math'],
  ['ফিজিক্স', 'Physics'],
  ['কেমিস্ট্রি', 'Chemistry'],
  ['বায়োলজি', 'Biology'],
  ['হিস্ট্রি|হিস্টোরি|হিস্টরি|হিস্ট্রী', 'History'],
  ['অর্গানিক', 'Organic'],
  ['ডা?টা স্ট্রাকচারস?|ডেটা স্ট্রাকচারস?', 'Data Structure'],
  ['অ্যালগরিদম|এলগরিদম|আলগরিদম|অ্যালগোরিদম', 'Algorithm'],
  ['ডা?টাবেজ|ডা?টাবেস|ডেটাবেজ|ডেটাবেস', 'Database'],
  ['ক্যালকুলাস', 'Calculus'],
  ['ইকোনমিক্স', 'Economics'],
  ['স্ট্যাটিস্টিক্স', 'Statistics'],
  ['একাউন্টিং|অ্যাকাউন্টিং', 'Accounting'],
  ['প্রোগ্রামিং|প্রগ্রামিং', 'Programming'],
  ['স্পি?কিং|স্পীকিং', 'speaking'],
  ['রাইটিং', 'writing'],
  ['লিসেনিং', 'listening'],
  ['রিডিং', 'reading'],
  ['গ্রামার', 'grammar'],
  ['এক্সামস?|এগজাম|ইক্সাম|একজাম|এক্জাম', 'exam'],
  ['টেস্ট', 'test'],
  ['কুইজ', 'quiz'],
  ['ভাইভা|ভাইবা', 'viva'],
  ['মিডটার্ম|মিড টার্ম', 'midterm'],
  ['ফাইনাল', 'final'],
  ['অ্যা?সাইনমেন্ট|এসাইনমেন্ট|এ্যাসাইনমেন্ট|আসাইনমেন্ট', 'assignment'],
  ['সাবমিশন', 'submission'],
  ['সাবমিট', 'submit'],
  ['প্রজেক্ট|প্রোজেক্ট', 'project'],
  ['প্রেজেন্টেশন', 'presentation'],
  ['হোমওয়ার্ক', 'homework'],
  ['ল্যাব', 'lab'],
  ['রিপোর্ট', 'report'],
  ['মিটিং', 'meeting'],
  ['ক্লাস', 'class'],
  ['ডেডলাইন', 'deadline'],
  ['চ্যাপ্টার', 'chapter'],
  ['ইম্পর্ট্যান্ট|ইম্পর্টেন্ট|ইমপর্ট্যান্ট|ইমপর্টেন্ট|ইম্পোর্ট্যান্ট', 'important'],
  ['কমপ্লিট|কমপ্লিট', 'complete'],
  ['রিমাইন্ডার', 'reminder'],
  ['রিমাইন্ড', 'remind'],
  ['কোয়েশ্চেন|কোশ্চেন|কোয়েশ্চন', 'question'],
  ['কোয়েশ্চেনস|কোশ্চেনস', 'questions'],
  ['টাইপের', 'type'],
  ['অ্যাফার্মেটিভ|এফার্মেটিভ|অ্যাফারমেটিভ', 'affirmative'],
  ['নেগেটিভ', 'negative'],
  ['সেন্টেন্স', 'sentence'],
  ['টুমরো|টুমোরো|টুমরোও', 'tomorrow'],
  ['টুডে', 'today'],
  ['ইজ|ইস', 'is'],
  ['মাই', 'my'],
  ['হ্যালো|হেলো', 'hello'],
  ['সানডে', 'sunday'],
  ['মানডে|মনডে', 'monday'],
  ['টুইসডে|টিউসডে', 'tuesday'],
  ['ওয়েডনেসডে|ওয়েন্সডে', 'wednesday'],
  ['থার্সডে', 'thursday'],
  ['ফ্রাইডে', 'friday'],
  ['স্যাটারডে', 'saturday'],
  ['নেক্সট', 'next'],
];
const LOANS = LOAN.map(([b, e]) => [rx(b, 'giu'), e] as const);

/** Departments in course codes, and the names of the letters in Bangla. */
const DEPARTMENTS =
  'CSE|CSC|EEE|ECE|ETE|ICE|SWE|MAT|MATH|PHY|CHE|CHEM|BIO|ENG|BUS|BBA|ECO|STA|STAT|ACT|FIN|MGT|MKT|HRM|HIS|SOC|PSY|LAW|ANT|PHR|ENV'.split(
    '|',
  );
/** These are no words of their own, so they are codes even without a number. */
const SPELT = ['CSE', 'CSC', 'EEE', 'ECE'];
const LETTERS: Record<string, string> = {};
for (const [i, name] of 'এ|বি|সি|ডি|ই|এফ|জি|এইচ|আই|জে|কে|এল|এম|এন|ও|পি|কিউ|আর|এস|টি|ইউ|ভি|ডাব্লিউ|এক্স|ওয়াই|জেড'
  .split('|')
  .entries())
  LETTERS[nfc(name)] = String.fromCharCode(65 + i);
const LETTER = Object.keys(LETTERS)
  .sort((a, b) => b.length - a.length)
  .join('|');
const LETTER_RUN = rx(`(?!এই(?![${EDGE}]))(?:(?:${LETTER})[\\s.-]*){1,4}(?:${LETTER})`, 'giu');
const SHORT: [RegExp, string][] = (
  [
    ['ম্যাট|ম্যাথ|math', 'MAT'],
    ['ইকো', 'ECO'],
    ['স্ট্যাট|স্ট্যাটস', 'STA'],
    ['ফাই|ফিজ', 'PHY'],
    ['বায়ো', 'BIO'],
    ['ইং', 'ENG'],
    ['বাস', 'BUS'],
  ] as const
).map(([b, code]) => [rx(`(?:${b})(?=[\\s-]*\\d{3}(?!\\d))`, 'giu'), code]);
const DIGIT_WORDS =
  'zero oh জিরো শূন্য|one ওয়ান এক|two to too টু দুই|three থ্রি তিন|four ফোর চার|five ফাইভ পাঁচ|six সিক্স ছয়|seven সেভেন সাত|eight এইট আট|nine নাইন নয়'
    .split('|')
    .map((w) => w.split(' ').map(nfc));
const digitOf = (w: string) =>
  /^\d$/.test(w) ? w : String(DIGIT_WORDS.findIndex((d) => d.includes(w.toLowerCase())));
const ONE = `(?:${DIGIT_WORDS.flat().join('|')}|\\d)`;
/** What follows "four" in "four twenty three" and "চারশো" in "চারশো তেইশ". */
const TENS =
  'twenty টোয়েন্টি টুয়েন্টি|thirty থার্টি|forty ফোর্টি|fifty ফিফটি|sixty সিক্সটি|seventy সেভেন্টি|eighty এইটি|ninety নাইনটি'
    .split('|')
    .map((w) => w.split(' ').map(nfc));
const CODE_BEFORE = `(?<=(?<![${EDGE}])(?:${DEPARTMENTS.join('|')})[\\s-]*)`;
const SAID_DIGITS = new RegExp(`${CODE_BEFORE}(${ONE})[\\s-]+(${ONE})[\\s-]+(${ONE})(?![${EDGE}])`, 'giu');
const SAID_TENS = new RegExp(
  `${CODE_BEFORE}(${ONE})[\\s-]+(${TENS.flat().join('|')})(?:[\\s-]+(${ONE}))?(?![${EDGE}])`,
  'giu',
);
const SAID_HUNDREDS = new RegExp(
  `${CODE_BEFORE}(${ONE})\\s*(?:শো|শ|hundred(?: and)?)(?:\\s+([${EDGE}]+))?(?![${EDGE}])`,
  'giu',
);
/** From 1 to 99, as in "চারশো তেইশ". */
const COUNT =
  'এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ এগারো বারো তেরো চৌদ্দ পনেরো ষোলো সতেরো আঠারো উনিশ বিশ একুশ বাইশ তেইশ চব্বিশ পঁচিশ ছাব্বিশ সাতাশ আটাশ ঊনত্রিশ ত্রিশ একত্রিশ বত্রিশ তেত্রিশ চৌত্রিশ পঁয়ত্রিশ ছত্রিশ সাঁইত্রিশ আটত্রিশ ঊনচল্লিশ চল্লিশ একচল্লিশ বিয়াল্লিশ তেতাল্লিশ চুয়াল্লিশ পঁয়তাল্লিশ ছেচল্লিশ সাতচল্লিশ আটচল্লিশ ঊনপঞ্চাশ পঞ্চাশ একান্ন বায়ান্ন তিপ্পান্ন চুয়ান্ন পঞ্চান্ন ছাপ্পান্ন সাতান্ন আটান্ন ঊনষাট ষাট একষট্টি বাষট্টি তেষট্টি চৌষট্টি পঁয়ষট্টি ছেষট্টি সাতষট্টি আটষট্টি ঊনসত্তর সত্তর একাত্তর বাহাত্তর তিয়াত্তর চুয়াত্তর পঁচাত্তর ছিয়াত্তর সাতাত্তর আটাত্তর ঊনআশি আশি একাশি বিরাশি তিরাশি চুরাশি পঁচাশি ছিয়াশি সাতাশি আটাশি ঊননব্বই নব্বই একানব্বই বিরানব্বই তিরানব্বই চুরানব্বই পঁচানব্বই ছিয়ানব্বই সাতানব্বই আটানব্বই নিরানব্বই'
    .split(' ')
    .map(nfc);
const TYPED_CODE = new RegExp(
  `(?<![${EDGE}])(${DEPARTMENTS.map((d) => [...d].join('[.\\s]*')).join('|')})[\\s-]*(\\d{3})(?!\\d)`,
  'giu',
);
const TYPED_SPELT = new RegExp(
  `(?<![${EDGE}])(${SPELT.map((d) => [...d].join('[.\\s]*')).join('|')})(?![${EDGE}])`,
  'giu',
);
/** "সি এস ই ফোর টু থ্রি", "see SE 423" and "cse423" are all CSE 423. */
function codes(text: string): string {
  let s = text
    .replace(rx('(?:see|sea) s\\.? ?e', 'giu'), 'CSE')
    .replace(rx('triple e|ট্রিপল ই', 'giu'), 'EEE')
    .replace(LETTER_RUN, (all: string, at: number, whole: string) => {
      const names = [...all.matchAll(new RegExp(LETTER, 'gu'))];
      const word = names.map((m) => LETTERS[m[0]]).join('');
      const numbered = new RegExp(`^[\\s-]*(?:\\d{3}|${ONE}(?:শো|শ|[\\s-]))`, 'iu').test(
        whole.slice(at + all.length),
      );
      // Only the end may be the code, as in "ক্লাস এ সিএসই".
      for (const [n, m] of names.entries()) {
        const end = word.slice(n);
        if (n && !/[\s.-]/.test(all[m.index - 1]!)) continue;
        if (SPELT.includes(end) || (numbered && DEPARTMENTS.includes(end)))
          return all.slice(0, m.index) + end;
      }
      return numbered && word.length > 2 && /^[\s-]*\d{3}/.test(whole.slice(at + all.length)) ? word : all;
    });
  for (const [r, code] of SHORT) s = s.replace(r, code);
  return s
    .replace(TYPED_SPELT, (c) => c.replace(/[.\s]/g, '').toUpperCase())
    .replace(SAID_DIGITS, (_, a, b, c) => digitOf(a) + digitOf(b) + digitOf(c))
    .replace(
      SAID_TENS,
      (_, a, t, c) =>
        digitOf(a) + (TENS.findIndex((w) => w.includes(t.toLowerCase())) + 2) + (c ? digitOf(c) : '0'),
    )
    .replace(SAID_HUNDREDS, (all, a, b) => {
      if (!b) return `${digitOf(a)}00`;
      const n = /^\d{1,2}$/.test(b)
        ? Number(b)
        : (SMALL[b.toLowerCase()] ?? (COUNT.indexOf(b) + 1 || undefined));
      return n === undefined ? `${digitOf(a)}00 ${b}` : digitOf(a) + String(n).padStart(2, '0');
    })
    .replace(TYPED_CODE, (_, d, n) => `${d.replace(/[.\s]/g, '').toUpperCase()} ${n}`);
}
/** What is said to the phone or to pass the time, and is no part of a plan. */
const TALK = [
  rx(
    '(?:do|can|could) you (?:listen(?: to)?|hear|understand)(?: me)?|are you (?:listening|there)|listen to me|no worries|never ?mind|শুনতে (?:পাচ্ছো|পাচ্ছ|পাচ্ছেন|পাও|পারছো|পারতেছো|পাইতেছো)|(?:আমার কথা )?(?:শুনছো|শুনতেছো|শুনতেসো)|um+|uh+|hmm+|উম+',
    'giu',
  ),
  /^[\s,.!?]*(?:(?:hello|hey|hi|okay|ok|actually|আচ্ছা|thank you|thanks|ধন্যবাদ)(?![\p{L}\p{M}])[\s,.!?]*)+/iu,
  /[\s,.!?]*(?:thank you|thanks|ধন্যবাদ|ওকে)[\s,.!?]*$/iu,
];
const quiet = (text: string) =>
  TALK.reduce((s, r) => s.replace(r, ' '), text)
    .replace(/\s+/g, ' ')
    .trim();

/** The same words in one spelling: Latin digits, one form of each letter, English words in English. */
export function plain(text: string): string {
  let s = nfc(text)
    .replace(/[\u200b-\u200d\ufeff]/g, (c) => (c === '\u200d' ? c : ''))
    .replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
    .replace(/[’‘]/g, "'")
    .replace(/\b([ap])\s?\.\s?m\b\.?/gi, '$1m');
  for (const [r, e] of LOANS) s = s.replace(r, e);
  return codes(s).replace(/\s+/g, ' ').trim();
}

const SMALL: Record<string, number> = {};
for (const [n, words] of Object.entries({
  1: 'one|a|an|এক|একটা|একটি',
  2: 'two|দুই|দু|দুটো|দুইটা',
  3: 'three|তিন',
  4: 'four|চার',
  5: 'five|পাঁচ|পাচ',
  6: 'six|ছয়|ছ',
  7: 'seven|সাত',
  8: 'eight|আট',
  9: 'nine|নয়',
  10: 'ten|দশ',
  11: 'eleven|এগারো|এগার',
  12: 'twelve|বারো|বার',
  15: 'fifteen|পনেরো|পনের',
  20: 'twenty|বিশ',
  24: 'twenty four|চব্বিশ',
  30: 'thirty|ত্রিশ|তিরিশ',
}))
  for (const w of words.split('|')) SMALL[nfc(w)] = Number(n);
const WORDS = Object.keys(SMALL).sort((a, b) => b.length - a.length);
const NUM = `\\d{1,3}|${WORDS.join('|')}`;
/** Hours: without "a" and "an", which stand before nearly anything. */
const HOUR = `\\d{1,2}|${WORDS.filter((w) => !['a', 'an'].includes(w) && SMALL[w]! <= 12).join('|')}`;
const num = (s: string) => (/^\d/.test(s) ? Number(s) : SMALL[nfc(s.toLowerCase())]!);

const DAYS = [
  'mon(?:day)?|সোমবার|সোমবারে',
  'tue(?:s(?:day)?)?|মঙ্গলবার|মঙ্গলবারে',
  'wed(?:nesday)?|বুধবার|বুধবারে',
  'thu(?:rs(?:day)?)?|বৃহস্পতিবার|বৃহস্পতিবারে|বিষ্যুদবার',
  'fri(?:day)?|শুক্রবার|শুক্রবারে|শুক্কুরবার',
  'sat(?:urday)?|শনিবার|শনিবারে',
  'sun(?:day)?|রবিবার|রবিবারে|রোববার|রোববারে',
];
const ANY_DAY = DAYS.join('|');
const MONTHS = [
  'jan(?:uary)?|জানুয়ারি|জানুয়ারী',
  'feb(?:ruary)?|ফেব্রুয়ারি|ফেব্রুয়ারী',
  'mar(?:ch)?|মার্চ',
  'apr(?:il)?|এপ্রিল',
  'may|মে',
  'june?|জুন',
  'july?|জুলাই',
  'aug(?:ust)?|আগস্ট|অগাস্ট',
  'sept?(?:ember)?|সেপ্টেম্বর',
  'oct(?:ober)?|অক্টোবর',
  'nov(?:ember)?|নভেম্বর',
  'dec(?:ember)?|ডিসেম্বর',
];
const ANY_MONTH = MONTHS.join('|');
const placeIn = (names: string[], word: string) =>
  names.findIndex((n) => new RegExp(`^(?:${nfc(n)})$`, 'iu').test(word));

function calendarDay(d: number, m: number, y: number | null, today: string): string | null {
  const make = (year: number) => {
    const key = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return dayKey(fromDay(key)) === key ? key : null;
  };
  if (y !== null) return make(y);
  const year = Number(today.slice(0, 4));
  const key = make(year);
  return key && key >= today ? key : make(year + 1);
}

/** A piece of the text that was understood, and the text without it. */
type Cut<T> = { value: T; rest: string } | null;
function cut<T>(text: string, pattern: RegExp, read: (m: RegExpExecArray) => T | null): Cut<T> {
  const m = pattern.exec(text);
  const value = m && read(m);
  if (!m || value === null) return null;
  return { value, rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}` };
}
const first = <T>(...tries: (() => Cut<T>)[]): Cut<T> => {
  for (const t of tries) {
    const got = t();
    if (got) return got;
  }
  return null;
};

const ON = '(?:(?:on|by|for|due)\\s+)?(?:the\\s+)?';
function cutDay(text: string, today: string): Cut<string> {
  const coming = (wd: number) => addDays(today, ((wd - weekday(today) + 6) % 7) + 1);
  const inWeek = (wd: number) => addDays(today, 7 - weekday(today) + wd);
  const go = (body: string, read: (m: RegExpExecArray) => string | null) => () => cut(text, rx(body), read);
  return first(
    go(`${ON}(\\d{4})-(\\d{1,2})-(\\d{1,2})`, (m) => calendarDay(+m[3]!, +m[2]!, +m[1]!, today)),
    go(
      `${ON}(\\d{1,2})\\s?(?:st|nd|rd|th|শে|ই|লা|রা|ঠা)?\\s+(?:of\\s+)?(${ANY_MONTH})(?:,?\\s+(\\d{4}))?(?:\\s+তারিখ(?:ে)?)?`,
      (m) => calendarDay(+m[1]!, placeIn(MONTHS, m[2]!) + 1, m[3] ? +m[3] : null, today),
    ),
    go(
      `${ON}(${ANY_MONTH})\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?!\\s*(?::|am|pm|টা))(?:,?\\s+(\\d{4}))?`,
      (m) => calendarDay(+m[2]!, placeIn(MONTHS, m[1]!) + 1, m[3] ? +m[3] : null, today),
    ),
    go(`${ON}day after tomorrow|(?:আগামী\\s+)?পরশু(?:\\s?দিন)?|porshu(?:\\s?din)?`, () => addDays(today, 2)),
    go('(?:by |for )?(?:tomorrow|tmrw)|আগামী\\s?কাল(?:কে|কেই)?|কাল(?:কে|কেই)?|agami\\s?kal|kal(?:ke)?', () =>
      addDays(today, 1),
    ),
    go(`(?:in|after)\\s+(${NUM})\\s+(day|week)s?|(${NUM})\\s?(দিন|সপ্তাহ)\\s+(?:পর|পরে|বাদে)`, (m) =>
      addDays(today, num(m[1] ?? m[3]!) * (/^(?:week|সপ্তাহ)/iu.test(m[2] ?? m[4]!) ? 7 : 1)),
    ),
    // "Next week Monday" is in the next week; "আগামী সোমবার" is the first one to come.
    go(`(?:next week(?:'s)?|(?:আগামী|সামনের|পরের)\\s+সপ্তাহের?)\\s+(?:on\\s+)?(${ANY_DAY})`, (m) =>
      inWeek(placeIn(DAYS, m[1]!)),
    ),
    go(`(${ANY_DAY})\\s+next week`, (m) => inWeek(placeIn(DAYS, m[1]!))),
    go(`(?:on\\s+|by\\s+|due\\s+)?next\\s+(${ANY_DAY})`, (m) => inWeek(placeIn(DAYS, m[1]!))),
    go(`(?:(?:on|by|due|this|coming|this coming|আগামী|সামনের|এই)\\s+)+(${ANY_DAY})`, (m) =>
      coming(placeIn(DAYS, m[1]!)),
    ),
    // Alone, a short form such as "sun" or "sat" is an ordinary word.
    go(`(${ANY_DAY})`, (m) => (/^[a-z]{1,5}$/i.test(m[1]!) ? null : coming(placeIn(DAYS, m[1]!)))),
    go('today|tonight|আজ(?:কে|কেই)?|aj(?:ke)?', () => today),
    go(
      `(?:on\\s+)?the\\s+(\\d{1,2})(?:st|nd|rd|th)|(\\d{1,2})\\s?(?:শে|ই|লা|রা|ঠা)?\\s+(?:তারিখ(?:ে)?|tarikh(?:e)?)`,
      (m) => {
        const d = +(m[1] ?? m[2]!);
        const [y, mo, now] = today.split('-').map(Number) as [number, number, number];
        if (d < 1 || d > 31) return null;
        const at = d >= now ? [y, mo] : mo === 12 ? [y + 1, 1] : [y, mo + 1];
        return calendarDay(d, at[1]!, at[0]!, today);
      },
    ),
  );
}

type Clock = { minutes: number; unsure: boolean };
type Part = 'am' | 'noon' | 'pm' | 'night' | null;
const PARTS: [Part, string][] = [
  ['am', 'am|morning|সকাল|সকালে|সকালবেলা|ভোর|ভোরে|sokal|sokale'],
  ['noon', 'দুপুর|দুপুরে|dupur|dupure'],
  ['pm', 'pm|afternoon|evening|বিকাল|বিকালে|বিকেল|বিকেলে|সন্ধ্যা|সন্ধ্যায়|bikal|bikale|bikele|shondha|shondhay'],
  ['night', 'night|রাত|রাতে|raat|rat|rate|raate'],
];
const partOf = (w: string | undefined): Part =>
  (w && PARTS.find(([, body]) => rx(body).test(w))?.[0]) || null;
function clock(hour: number, minute: number, part: Part): Clock | null {
  if (hour > 23 || minute > 59) return null;
  if (hour > 12 || hour === 0) return { minutes: hour * 60 + minute, unsure: false };
  const h = hour % 12;
  if (part === 'am') return { minutes: h * 60 + minute, unsure: false };
  if (part === 'pm') return { minutes: (h + 12) * 60 + minute, unsure: false };
  // দুপুর ১২টা is noon and দুপুর ২টা is 14:00, but 11 is still before noon.
  if (part === 'noon') return { minutes: (hour === 11 ? 11 : h + 12) * 60 + minute, unsure: false };
  if (part === 'night')
    return { minutes: hour === 12 ? 1440 + minute : (hour < 5 ? h : h + 12) * 60 + minute, unsure: false };
  return { minutes: hour * 60 + minute, unsure: true };
}
const BN_PART =
  'সকাল|সকালে|সকালবেলা|ভোর|ভোরে|দুপুর|দুপুরে|বিকাল|বিকালে|বিকেল|বিকেলে|সন্ধ্যা|সন্ধ্যায়|রাত|রাতে|sokal|sokale|dupur|dupure|bikal|bikale|bikele|shondha|shondhay|raat|raate|rat|rate';
const EN_PART = '(?:in the |at )?(?:morning|afternoon|evening|night)|tonight';
const AT = '(?:(?:at|by|from)\\s+)?(?:(?:around|about|approximately|almost)\\s+)?';
function cutClock(text: string): Cut<Clock> {
  const go = (body: string, read: (m: RegExpExecArray) => Clock | null) => () => cut(text, rx(body), read);
  // "Tomorrow morning at 8" says the part of the day somewhere else.
  const stray = () =>
    partOf(
      rx(`${BN_PART}|morning|afternoon|evening|tonight|night`)
        .exec(text)?.[0]
        .replace(/tonight/i, 'night'),
    );
  const wide = (got: Cut<Clock>): Cut<Clock> => {
    if (!got) return got;
    const rest = got.rest.replace(
      rx(`${BN_PART}|(?:in the |at |this )?(?:morning|afternoon|evening|night)`),
      ' ',
    );
    return { ...got, rest };
  };
  const mins = (s: string | undefined) => (s ? num(s) : 0);
  return first(
    go(`${AT}(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)`, (m) =>
      +m[1]! > 12 || +m[1]! < 1 ? null : clock(+m[1]!, mins(m[2]), partOf(m[3])),
    ),
    go(`${AT}(?:12\\s+)?noon`, () => ({ minutes: 720, unsure: false })),
    go(`${AT}(?:12\\s+)?midnight`, () => ({ minutes: 1440, unsure: false })),
    // সাড়ে ৮টা is half past eight, সোয়া a quarter past and পৌনে a quarter to.
    go(
      `(?:(${BN_PART})\\s+)?(?:(সাড়ে|সোয়া|পৌনে|share|shoya)\\s+)?(${HOUR})(?:[:.](\\d{2}))?\\s?(?:টা|টায়|টার|টার সময়|ta|tay)(?:\\s+(\\d{1,2})(?:\\s?(?:মিনিট|মিনিটে|এ))?)?(?:\\s+(${BN_PART}))?(?:\\s+(?:বাজে|দিকে|সময়))?`,
      (m) => {
        const got = clock(num(m[3]!), m[4] ? +m[4] : mins(m[5]), partOf(m[1] ?? m[6]) ?? stray());
        const by = m[2] ? ({ সো: 15, পৌ: -15 }[nfc(m[2]).slice(0, 2)] ?? (m[2] === 'shoya' ? 15 : 30)) : 0;
        return got && { ...got, minutes: got.minutes + by };
      },
    ),
    // দেড়টা and আড়াইটা are words of their own: half past one and half past two.
    go(`(?:(${BN_PART})\\s+)?(দেড়|আড়াই)টা(?:য়)?`, (m) => {
      const got = clock(nfc(m[2]!) === nfc('দেড়') ? 1 : 2, 30, partOf(m[1]) ?? stray());
      return got;
    }),
    go(`(${BN_PART})\\s+(\\d{1,2})(?::(\\d{2}))?`, (m) => clock(+m[2]!, mins(m[3]), partOf(m[1]))),
    () =>
      wide(
        cut(text, rx(`${AT}half past\\s+(${HOUR})(?:\\s+(${EN_PART}))?`), (m) =>
          clock(num(m[1]!), 30, partOf(m[2]) ?? stray()),
        ),
      ),
    () =>
      wide(
        cut(text, rx(`${AT}(\\d{1,2}):(\\d{2})(?:\\s+(${EN_PART}))?`), (m) =>
          clock(+m[1]!, +m[2]!, partOf(m[3]) ?? stray()),
        ),
      ),
    () =>
      wide(
        cut(text, rx(`${AT}(${HOUR})\\s+(?:o'?\\s?clock)(?:\\s+(${EN_PART}))?`), (m) =>
          clock(num(m[1]!), 0, partOf(m[2]) ?? stray()),
        ),
      ),
    () =>
      wide(
        cut(
          text,
          rx(
            `at\\s+(?:(?:around|about)\\s+)?(${HOUR})(?:\\s+(${EN_PART}))?(?!\\s+(?:days?|hours?|minutes?|weeks?))`,
          ),
          (m) => clock(num(m[1]!), 0, partOf(m[2]) ?? stray()),
        ),
      ),
  );
}

const UNITS: [string, number][] = [
  ['minutes?|mins?|মিনিট', 1],
  ['hours?|hrs?|ঘণ্টা|ঘন্টা|ghonta', 60],
  ['days?|দিন|din', 1440],
  ['weeks?|সপ্তাহ', 10_080],
];
const ANY_UNIT = UNITS.map(([u]) => u).join('|');
const unitOf = (w: string) =>
  UNITS[
    placeIn(
      UNITS.map(([u]) => u),
      w,
    )
  ]![1];
const AMOUNT = `(?:(${NUM}|half an|আধা|দেড়|আড়াই|সাড়ে তিন)\\s?(${ANY_UNIT}))`;
const amount = (n: string, unit: string) => {
  const odd: Record<string, number> = { 'half an': 0.5, আধা: 0.5, দেড়: 1.5, আড়াই: 2.5, 'সাড়ে তিন': 3.5 };
  const known = Object.entries(odd).find(([k]) => nfc(k) === nfc(n.toLowerCase()))?.[1];
  return (known ?? num(n)) * unitOf(unit);
};
const ASKED =
  '(?:(?:please|and|also|so|then|can you|could you|will you)\\s+)*(?:remind(?: me| us)?|(?:give|send|set) (?:me )?(?:a |the )?(?:reminder|notification|alert)|(?:notify|alert|tell) me|set (?:a |the )?reminder)';
const ASKED_BN =
  '(?:আমাকে\\s+|আমারে\\s+|amake\\s+)?(?:একটা\\s+|একবার\\s+)?(?:মনে\\s+(?:করিয়ে|করায়ে|করায়|করাইয়া)(?:\\s+(?:দিও|দিয়ো|দিবা|দিবে|দেবে|দিবেন|দাও|দিস|দিয়েন|দিলে হবে))?|(?:remind|reminder)(?:\\s+(?:me|করো|কোরো|করবে|করে দিও|করিয়ে দিও|দিও|দিয়ো|দাও|দিবে|দিবা|দেবে|সেট করো|সেট করে দাও))?|জানিয়ে দিও|জানিও|mone koriye (?:dio|diyo|dao|dibe))';
const BEFORE = '(?:before|earlier|prior|ahead|in advance|আগে|আগেই|age)';
const TAIL =
  '(?:\\s+(?:to\\s+)?(?:(?:the|my|this|that)\\s+)?(?:exam|test|quiz|it|that|deadline|event|class|meeting|submission|assignment))?';

/** The reminders that were asked for, and the words without them. */
function cutReminders(text: string): { rest: string; before: number[]; asked: boolean } {
  const before: number[] = [];
  let rest = text;
  const amounts = `(?:${AMOUNT}(?:\\s+${BEFORE})?\\s*(?:,|and|আর|এবং|ও)\\s*)?${AMOUNT}\\s+${BEFORE}`;
  const add = (m: RegExpExecArray) => {
    if (m[1] && m[2]) before.push(amount(m[1], m[2]));
    before.push(amount(m[3]!, m[4]!));
    return true;
  };
  for (const body of [
    `${ASKED}\\s+(?:(?:about it|again|at least)\\s+)?${amounts}${TAIL}`,
    `${amounts}${TAIL}(?:\\s+${ASKED_BN}|,?\\s+${ASKED})`,
    amounts + TAIL,
    `${ASKED_BN}\\s+${amounts}`,
  ])
    for (let got = cut(rest, rx(body), add); got; got = cut(rest, rx(body), add)) rest = got.rest;
  const night = cut(
    rest,
    rx(`(?:${ASKED}\\s+)?(?:the\\s+)?(?:day|night) before${TAIL}|(?:তার\\s+)?আগের দিন(?:\\s+${ASKED_BN})?`),
    () => 1440,
  );
  if (night) {
    before.push(night.value);
    rest = night.rest;
  }
  return { rest, before: [...new Set(before)].sort((a, b) => b - a), asked: before.length > 0 };
}

const EXAM =
  'exams?|tests?|quiz(?:zes)?|midterms?|mid-?terms?|finals|viva|পরীক্ষা|পরীক্ষার|পরিক্ষা|porikkha|class test';
const DEADLINE =
  'assignments?|submissions?|homework|projects?|(?:lab )?reports?|deadlines?|due|submit|জমা|বাড়ির কাজ|joma';
const EVENT =
  'birthdays?|anniversary|wedding|flight|trip|জন্মদিন|বিয়ে|class(?:es)?|meetings?|presentations?|appointments?|interviews?|seminars?|workshops?|lab|ক্লাস|দাওয়াত|অনুষ্ঠান';
const isExam = has(EXAM);
const isDeadline = has(DEADLINE);
const isEvent = has(EVENT);
const isMeeting = has('meetings?|appointments?|interviews?');
const isTodo = has(
  "(?:i\\s+)?(?:need|have|got|want) to|must|gotta|don't (?:let me )?forget(?: to)?|remember to|করতে হবে|করা লাগবে|দিতে হবে|যেতে হবে|কিনতে হবে|পড়তে হবে|লিখতে হবে|আনতে হবে|korte hobe|dite hobe|jete hobe|porte hobe",
);
const isPast = has(
  'yesterday|last (?:week|month|night|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:i |we )?had|was|were|went|গতকাল|গত|ছিল|ছিলো|হয়েছিল|chilo',
);
const isNot = has(
  "not|haven't|hasn't|didn't|isn't|aren't|never|no|cancell?ed|postponed|নেই|নাই|না|হবে না|হয়নি|করিনি|হয় নাই|করি নাই|বাতিল|nai|nei|hobe na",
);
const isOff = has(
  "no (?:exam|test|quiz|class)|(?:don't|do not|doesn't) have|won't be|will not be|cancell?ed|postponed|নেই|নাই|হবে না|বাতিল|nei|nai|hobe na",
);
const IMPORTANT =
  'very important|really important|most important|important|(?:থেকে )?(?:প্রশ্ন|questions?) আসবে|গুরুত্বপূর্ণ|দরকারি|জরুরি|joruri|will (?:come|be) (?:on|in) (?:the |our |my )?(?:exam|test|quiz)|(?:পরীক্ষায়|exam ?এ|exam ?e|test ?এ) (?:আসবে|আসতে পারে)';
const isImportant = has(`${IMPORTANT}|focus on|concentrate on`);
const isGoing = has('in progress|(?:is|am|are) (?:working|studying)|started|চলছে|শুরু করেছি|korchi|cholche');
/** "I have not started it yet": back to to do. */
const isIdle = has(
  "(?:not|haven't|hasn't|didn't) (?:yet )?start(?:ed)?(?: yet)?|শুরু (?:করিনি|করি নাই|করি নি|হয়নি|হয় নাই)|shuru korini",
);
const GOING_WORDS =
  "i'm|i am|i've|i have|is|are|am|now|currently|still|yet|just|in progress|working on|working|studying|started|start|not|haven't|hasn't|didn't|preparation|preparing|the|for|প্রস্তুতি|এখনো|এখন|এখনও|কাজটা|কাজ|চলছে|শুরু|করেছি|করিনি|করি|নাই|নি|হয়নি|হয়|আমি|আমার|korchi|cholche|shuru|korini";
const isNoted =
  /^\s*(?:please\s+)?(?:(?:take a |make a )?note(?: that| down)?|নোট(?:\s+(?:করো|কর|রাখো|নাও))?)\s*[:,]?\s+/iu;
const isDone = has(
  "(?:i(?:'ve| have)?\\s+)?(?:already |just )?(?:finished|completed|submitted|done with)|(?:is|are) (?:done|finished|complete|completed)|(?:complete|done|শেষ|submit|জমা) (?:হয়ে গেছে|হয়ে গেছে|হয়েছে|হইছে|করেছি|করছি|করে ফেলেছি|করে ফেলছি|দিয়েছি|দিছি|দিয়ে দিয়েছি|hoye geche|korechi|korsi)|শেষ|shesh",
);
const SAID =
  'said|says|told (?:us|me)|mentioned|highlighted|emphasi[sz]ed|বলেছে|বলেছেন|বলছে|বলছেন|বলসে|বলসেন|বোলসে|বোসে|বললো|বলল|বললেন|বলে দিয়েছে|বলে দিয়েছেন|bolse|bolche|boleche|bolsen|bolechen';
const TEACHER =
  "(?:my |our |the )?(?:teacher|professor|sir|miss|ma'?am|madam|instructor|lecturer|faculty)|মিস|ম্যাম|ম্যাডাম|স্যার|শিক্ষক|টিচার";

/** Ends of thoughts. A recogniser writes few full stops, so some words mark them too. */
function thoughts(text: string): string[] {
  const marked = text
    .replace(/[।!?\n]+|\.(?!\d)/g, '|')
    .replace(rx('আছে|ache|achhe', 'giu'), '$&|')
    .replace(
      rx(
        `(?:and |also |আর )?(?:(?:${TEACHER})(?:\\s+[\\p{L}\\p{M}]+)?\\s+(?:${SAID})|(?:she|he|they) (?:said|told us|told me)|the important topics|(?:please )?focus on)`,
        'giu',
      ),
      '|$&',
    )
    .replace(rx('(?:and |also |so |please |আর )*(?:remind me|আমাকে মনে)', 'giu'), '|$&');
  return marked
    .split('|')
    .map((s) => s.replace(/^[\s,;:]+|[\s,;:]+$/g, ''))
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}

const FILLER = [
  `(?:hey|hi|ok|okay|so|well|and|also|but|then|please|আচ্ছা|শোনো|তো|আর|এবং|কিন্তু)`,
  `(?:that|যে)`,
  "(?:i|we)(?:'ve| have| will have|'ll have)?(?: got| also)?(?: to (?:take|sit|give|attend|submit))?",
  "there(?:'s| is| will be)",
  "(?:need|have|got|want) to|must|gotta|don't (?:let me )?forget(?: to)?|remember to",
  '(?:is|are|will be|be|by|going to be|happening|scheduled|has been|have been|starts?|starting|have|got|due|also|again|too)',
  '(?:my|our|a|an|the|some|upcoming|next)',
  '(?:আমার|আমাদের|আমি|আমরা|একটা|একটি|একখান|আছে|হবে|থাকবে|তারিখ|তারিখে|তারিখের|দিন|সময়|দিকে|এর|এ|এই|তে|যে|লাগবে)',
  '(?:ভাই|আপু|তো|একদম|মধ্যে|ভিতরে|bhai|apu|te|ta|tar|moddhe|tarikh)',
  `(?:${TEACHER})\\s+(?:will|is going to)\\s+(?:take|give|hold)`,
  '(?:amar|amader|ami|ekta|ache|achhe|hobe|thakbe)',
].map((b) => rx(b, 'giu'));
const LOOSE =
  'on|at|by|in|for|of|to|from|about|around|with|and|this|coming|that|it|আর|এবং|ও|জন্য|আগামী|সামনের|এই|সম্পর্কে|কথা|ব্যাপারে';
const KEEP_SMALL = new Set(['and', 'of', 'the', 'to', 'for', 'in', 'on', 'at', 'a', 'an', 'with', 'or']);
/** French Speaking Test: English words get capitals; Bangla has none. */
export const titled = (s: string) =>
  s
    .split(' ')
    .map((w, i) => (i && KEEP_SMALL.has(w.toLowerCase()) ? w : w.replace(/^[a-z]/, (c) => c.toUpperCase())))
    .join(' ');
function trimmed(text: string): string {
  let s = text
    .replace(/[,;:"।.!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const ends = [
    new RegExp(`^(?:${nfc(LOOSE)})(?![${EDGE}])\\s*`, 'iu'),
    new RegExp(`\\s*(?<![${EDGE}])(?:${nfc(LOOSE)})$`, 'iu'),
  ];
  for (let was = ''; was !== s;) {
    was = s;
    for (const e of ends) s = s.replace(e, '').trim();
  }
  return s;
}
function nameOf(text: string, todo: boolean): string {
  let s = text;
  // What is to be done is a sentence of its own ("call my brother"), so only its beginning is cleaned.
  for (const f of todo ? FILLER.slice(0, 5) : FILLER) s = s.replace(f, ' ');
  if (todo) s = s.replace(rx('আমার|আমাকে|আমি|amar|ami', 'giu'), ' ');
  s = trimmed(s);
  return titled(s);
}
const SKILL = `${EXAM}|speaking|writing|reading|listening|oral|written|practical|grammar|midterm|mid|final|class|lab|${DEADLINE}|${EVENT}`;
export function subjectOf(title: string): string | null {
  const s = trimmed(title.replace(rx(SKILL, 'giu'), ' '));
  return s && s.split(' ').length <= 4 ? titled(s) : null;
}

const COURSE = `(?:${DEPARTMENTS.join('|')}|[A-Z]{3,4}) \\d{3}`;
/** Subjects that are known by name. Others work too; these help to tell the name from the words around it. */
const SUBJECTS =
  'French|English|Bangla|Math|Physics|Chemistry|Organic Chemistry|Biology|History|Economics|Statistics|Accounting|Programming|Data Structures?|Algorithms?|Database|Calculus|Geography|Philosophy|Psychology|Sociology|Finance|Marketing|Management|ICT|বাংলা|ইংরেজি|গণিত|অংক|অঙ্ক|ইতিহাস|পদার্থবিজ্ঞান|পদার্থ|রসায়ন|জীববিজ্ঞান|ভূগোল|অর্থনীতি|পরিসংখ্যান|হিসাববিজ্ঞান|দর্শন|ধর্ম';
const KNOWN = rx(`${COURSE}|${SUBJECTS}`);
/** "Exam CSE 423" is the CSE 423 Exam, and of a long sentence only the words about the exam are its name. */
function named(title: string): string {
  const known = KNOWN.exec(title);
  if (!known) return title;
  const [name] = known;
  const before = title.slice(0, known.index).trim();
  const after = title.slice(known.index + name.length).trim();
  const kinds = `(?:(?:${SKILL})(?![${EDGE}])\\s*)+`;
  const early = new RegExp(`(?<![${EDGE}])${kinds}(?:(?:of|on|for)\\s*)?$`, 'iu').exec(before);
  if (early && !rx(SKILL).test(after)) {
    const type = trimmed(early[0]);
    return titled(trimmed(`${name} ${after} ${type}`));
  }
  return before.split(' ').length > 2 && rx(SKILL).test(after) ? titled(`${name} ${after}`) : title;
}
/** The day and the hour that a few words name. */
export const dayIn = (text: string, today: string) => cutDay(plain(text), today)?.value ?? null;
export const clockIn = (text: string) => cutClock(plain(text))?.value ?? null;
/** How much of a plan can be read from these words. The best of several guesses at what was said has the most. */
export function sense(text: string, now = new Date()): number {
  const s = plain(text);
  const day = cutDay(s, dayKey(now));
  return [isExam(s) || isDeadline(s) || isEvent(s), KNOWN.test(s), !!day, !!cutClock(day?.rest ?? s)].filter(
    Boolean,
  ).length;
}

/** "for the physics exam", "physics পরীক্ষার জন্য": which exam a topic is for, and the text without it. */
function cutAbout(text: string): Cut<string> {
  const W = '[\\p{L}\\p{M}]+';
  const read = (m: RegExpExecArray) =>
    trimmed(m[1]!.replace(rx(SKILL + '|আমার|my|the|our', 'giu'), ' ')) || null;
  return first(
    () => cut(text, rx(`(?:for|in|on) (?:the |my |our )?((?:${W} ){1,3}?(?:${EXAM}))`), read),
    () => cut(text, rx(`((?:${W} ){1,2}?(?:${EXAM}))(?:এর|র|er)?\\s*(?:জন্য|jonno)`), read),
    () => cut(text, rx(`((?:${W} ){1,2}?)(?:পরীক্ষায়|(?:${EXAM}) ?(?:এ|e))(?=\\s)`), read),
  );
}
function topicsIn(text: string, important = true): Topic[] {
  let s = ` ${text} `
    .replace(
      rx(
        `(?:and |also |আর )?(?:${TEACHER})(?:\\s+(?!(?:${SAID})(?![${EDGE}]))[\\p{L}\\p{M}]+(?=\\s+(?:${SAID})))?`,
        'giu',
      ),
      ' ',
    )
    .replace(rx(`${SAID}|(?:she|he|they)(?=\\s)`, 'giu'), ' ')
    .replace(
      rx(
        `(?:(?:the|these|those) )?(?:important (?:topics?|questions?|things?|chapters?|parts?) (?:is|are|will be)|(?:to )?focus on|(?:to )?concentrate on)`,
        'iu',
      ),
      ' ',
    )
    .replace(
      rx(
        `(?:(?:is|are|will be|going to be|as|গুলো|গুলি|টা) )*(?:${IMPORTANT})(?: (?:topics?|for (?:the|my|our)?.*))?`,
        'giu',
      ),
      ' ',
    )
    .replace(rx(`(?:for|in|on) (?:the|my|our) (?:[\\p{L}]+ ){0,3}(?:${EXAM})`, 'iu'), ' ')
    .replace(
      rx('(?:type|kind|টাইপ|ধরনের|type er|এর)?\\s*(?:questions?|প্রশ্ন)?\\s*(?:গুলো|গুলি|গুলা|gulo|gula)', 'giu'),
      ' ',
    )
    .replace(rx('(?:type|kind of|ধরনের)(?: questions?| প্রশ্ন)?', 'giu'), ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s
    .split(/\s*[,;]\s*|\s+(?:and|আর|এবং|ও|ar|ebong)\s+/iu)
    .map((t) =>
      trimmed(t.replace(rx('is|are|that|the|আছে|হবে|খুব|অনেক|very|really|also|আমাদের|আমাকে', 'giu'), ' ')),
    )
    .filter((t) => t.length > 1)
    .map((t) => ({ title: titled(t), important }));
}

/** One thought that is about something to come. */
function itemIn(text: string, now: Date): Item & { named: boolean } {
  const today = dayKey(now);
  const nudged =
    /^\s*(?:(?:and|also|so|please|can you|could you)\s+)*(?:remind me|don't let me forget)\s+(?:to|that|about)\s+/i;
  const nudge = nudged.test(text) || rx(ASKED_BN).test(text);
  const about = /remind me\s+about/i.test(text);
  let rest = text.replace(nudged, '').replace(rx(ASKED, 'giu'), ' ').replace(rx(ASKED_BN, 'giu'), ' ');
  const at = cutClock(rest);
  if (at) rest = at.rest;
  const on = cutDay(rest, today);
  if (on) rest = on.rest;
  // Where something was said is no event: "in class", "ক্লাসে".
  rest = rest.replace(rx('(?:in|during) class|class (?:e|এ)|ক্লাসে|classে', 'giu'), ' ');
  const kind: Kind = isExam(rest)
    ? 'exam'
    : isMeeting(rest)
      ? 'event'
      : isDeadline(rest)
        ? 'deadline'
        : isEvent(rest)
          ? 'event'
          : 'task';
  const todo = (isTodo(text) && kind !== 'exam') || (nudge && !about && kind === 'task');
  // Of "a French test, revise the verbs" the first half is the name. All of it stays with the task as it was said.
  const typed = { exam: isExam, deadline: isDeadline, event: isEvent, task: () => true }[kind];
  if (kind !== 'task') rest = rest.split(',').find(typed) ?? rest;
  if (kind === 'deadline')
    rest = rest.replace(
      rx('(?:জমা|submit)?\\s*(?:দিতে হবে|করতে হবে|korte hobe|dite hobe)|to submit', 'giu'),
      ' ',
    );
  const name = nameOf(rest, todo && kind === 'task');
  const title = kind === 'task' ? name : named(name);
  return {
    kind,
    title,
    subject: kind === 'task' ? null : subjectOf(title),
    day: on?.value ?? null,
    minutes: at?.value.minutes ?? null,
    unsure: at?.value.unsure ?? false,
    far: !!on && on.value > addDays(today, 300) && !/\d{4}/.test(text),
    remind: [],
    nudge: nudge && !about && kind === 'task',
    named: !!title && !rx(`^(?:${EXAM}|${DEADLINE}|${EVENT})$`).test(title),
  };
}

/** "Math quiz on Monday and physics exam on Wednesday" is two thoughts, each with a day of its own. */
function apart(text: string, today: string): string[] {
  const parts = text.split(/\s*,\s*(?:and\s+)?|\s+(?:and|আর|এবং|ar)\s+/iu);
  const whole = (s: string) => !!cutDay(s, today) && (isExam(s) || isDeadline(s) || isEvent(s) || isTodo(s));
  return parts.length > 1 && parts.every(whole) ? parts : [text];
}

export function understand(text: string, now = new Date()): Understood {
  const said = text.replace(/\s+/g, ' ').trim();
  const out: Understood = { said, items: [], topics: [], about: null, done: null };
  const s = quiet(plain(said));
  const { rest, before } = cutReminders(s);
  const today = dayKey(now);
  for (const t of thoughts(rest)) {
    if (isNoted.test(t)) {
      const words = t.replace(isNoted, '');
      out.topics.push({ title: titled(trimmed(words)), important: isImportant(words) });
      continue;
    }
    if (isImportant(t) && !(cutDay(t, today) && isExam(t) && !rx(SAID).test(t))) {
      const about = cutAbout(t);
      if (about) out.about = titled(about.value);
      out.topics.push(...topicsIn(about?.rest ?? t));
      continue;
    }
    if (isOff(t)) continue;
    if (isDone(t) && !isNot(t) && !cutDay(t, today)) {
      out.done = trimmed(
        nameOf(
          t.replace(
            rx(
              "i've|i have|already|just|finished|completed|complete|submitted|done with|done|শেষ|shesh|হয়ে গেছে|হয়েছে|হইছে|করেছি|করছি|করে ফেলেছি|করে ফেলছি|দিয়েছি|দিছি|দিয়ে দিয়েছি|hoye geche|korechi|korsi|জমা|submit",
              'giu',
            ),
            ' ',
          ),
          false,
        ),
      );
      continue;
    }
    if ((isIdle(t) || (isGoing(t) && !isNot(t))) && !cutDay(t, today) && !isTodo(t)) {
      const words = trimmed(nameOf(t.replace(rx(GOING_WORDS, 'giu'), ' '), false));
      if (words) out.going = { words, on: !isIdle(t) };
      continue;
    }
    if (isPast(t) || (isGoing(t) && !cutDay(t, today))) continue;
    for (const part of apart(t, today)) {
      const it = itemIn(part, now);
      const last = out.items.at(-1);
      const counts = it.kind !== 'task' || it.nudge || isTodo(part);
      // "The exam is at 8" adds to what was said before.
      if (last && !it.named && (it.day === null || last.day === null || it.day === last.day)) {
        last.day ??= it.day;
        if (last.minutes === null && it.minutes !== null)
          [last.minutes, last.unsure] = [it.minutes, it.unsure];
        continue;
      }
      if (!counts && !rx('remind me').test(part)) continue;
      const { named, ...item } = it;
      void named;
      out.items.push(item);
    }
  }
  for (const i of out.items) i.remind = before;
  // A reminder "to call at five" is today, or tomorrow once five has passed.
  for (const i of out.items)
    if (!i.day && i.minutes !== null && !i.unsure && i.kind === 'task')
      i.day = i.minutes > now.getHours() * 60 + now.getMinutes() ? today : addDays(today, 1);
  return out;
}

/** The first thing to ask before this can be saved, if anything. */
export function missing(i: Item, now = new Date()): Question | null {
  if (!i.title) return 'title';
  if (!i.day) return 'date';
  if (i.minutes !== null && i.unsure) return 'half';
  if (i.minutes === null && i.remind.some((m) => m % 1440)) return 'time';
  if (i.far) return 'year';
  const today = dayKey(now);
  if (i.day < today) return 'past';
  if (i.day === today && i.minutes !== null && i.minutes <= now.getHours() * 60 + now.getMinutes())
    return 'past';
  return null;
}
/** The item with an answer filled in, or null when the answer was not understood. */
export function answered(i: Item, q: Question, text: string, now = new Date()): Item | null {
  const s = plain(text);
  if (q === 'title') {
    const title = nameOf(s, false);
    return title ? { ...i, title, subject: subjectOf(title) } : null;
  }
  const at = cutClock(s);
  const clocked = at && { minutes: at.value.minutes, unsure: at.value.unsure };
  if (q === 'half') {
    if (clocked && !clocked.unsure) return { ...i, ...clocked };
    const part = partOf(rx(PARTS.map(([, b]) => b).join('|')).exec(s)?.[0]);
    const got = part && clock(Math.floor(i.minutes! / 60), i.minutes! % 60, part);
    return got ? { ...i, ...got } : null;
  }
  if (q === 'time') {
    const bare = clocked ?? (/^\D*(\d{1,2})\D*$/.test(s) ? clock(Number(/\d+/.exec(s)![0]), 0, null) : null);
    return bare && { ...i, ...bare };
  }
  const on = cutDay(at?.rest ?? s, dayKey(now));
  if (q === 'year' && !on)
    return rx('yes|yeah|yep|right|correct|next year|হ্যাঁ|হ্যা|হা|জি|জ্বি|ঠিক|আগামী বছর|পরের বছর|ha|hae|ji').test(
      s,
    )
      ? { ...i, far: false }
      : null;
  if (!on && !(q === 'past' && clocked)) return null;
  return { ...i, ...(on && { day: on.value, far: false }), ...clocked };
}
