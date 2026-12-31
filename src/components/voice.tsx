import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useData } from '@/data';
import { fromDay } from '@/lib/dates';
import { record } from '@/lib/ear';
import { read } from '@/lib/reader';
import { undo } from '@/lib/store';
import { type Lang, listen, type Listening, type Trouble } from '@/lib/speech';
import type { Task } from '@/lib/types';
import { answered, type Item, missing, type Question, type Understood } from '@/lib/understand';
import {
  asNote,
  finishSpoken,
  giveTime,
  ringing,
  type Saved,
  saveSpoken,
  startSpoken,
  tasksNamed,
} from '@/lib/voice';
import { Modal, Seg } from '@/ui';

const SAYS = {
  en: {
    title: 'Speak',
    start: 'Tap the microphone and speak',
    hearing: 'Listening…',
    thinking: 'Understanding…',
    listener: 'Who listens',
    away: 'Cloudflare cannot listen just now, so Chrome does. Please say it again.',
    stop: 'I am done speaking',
    type: 'Or type it here',
    send: 'Send',
    saved: 'Saved',
    again: 'You had this already. I updated it.',
    undo: 'Undo',
    undone: 'Taken back. Nothing was saved.',
    important: 'Important',
    forExam: 'for',
    loose: 'Not linked to an exam. Name the exam to link it, like "for the physics exam".',
    rings: 'Reminders',
    none: 'No reminder: those times have already passed.',
    unknown: 'I did not find an exam, a deadline or a reminder in that, so nothing is saved.',
    hint: 'Try: "History exam on Sunday at 8 AM. Remind me 6 hours before."',
    note: 'Save it as a note',
    which: 'Which one is finished?',
    done: 'Marked as done',
    whichOne: 'Which one do you mean?',
    going: 'In progress',
    todo: 'Back to to do',
    notFound: 'I found no open task called',
    addTime: 'Do you know the time? Say it, and I will also remind you 5 hours before.',
    huh: 'Sorry, I did not understand that.',
    am: 'AM (morning)',
    pm: 'PM (afternoon or evening)',
    yes: 'Yes',
    failed: 'It could not be saved. Please try again.',
  },
  bn: {
    title: 'কথা বলো',
    start: 'মাইক্রোফোনে চাপ দিয়ে কথা বলো',
    hearing: 'শুনছি…',
    thinking: 'বুঝছি…',
    listener: 'কে শুনবে',
    away: 'Cloudflare এখন শুনতে পারছে না, তাই Chrome শুনছে। আরেকবার বলো।',
    stop: 'আমার বলা শেষ',
    type: 'অথবা এখানে লেখো',
    send: 'পাঠাও',
    saved: 'সেভ হয়েছে',
    again: 'এটা আগেই ছিল। আমি আপডেট করেছি।',
    undo: 'বাতিল করো',
    undone: 'বাতিল হয়েছে। কিছু সেভ হয়নি।',
    important: 'গুরুত্বপূর্ণ',
    forExam: 'পরীক্ষা:',
    loose: 'কোনো পরীক্ষার সাথে যুক্ত হয়নি। যুক্ত করতে পরীক্ষার নাম বলো, যেমন "physics পরীক্ষার জন্য"।',
    rings: 'রিমাইন্ডার',
    none: 'রিমাইন্ডার নেই: ওই সময়গুলো পার হয়ে গেছে।',
    unknown: 'এখানে কোনো পরীক্ষা, ডেডলাইন বা রিমাইন্ডার পাইনি, তাই কিছু সেভ হয়নি।',
    hint: 'এভাবে বলো: "রবিবার সকাল ৮টায় আমার ইতিহাস পরীক্ষা। ৬ ঘণ্টা আগে মনে করিয়ে দিও।"',
    note: 'নোট হিসেবে সেভ করো',
    which: 'কোনটা শেষ হয়েছে?',
    done: 'শেষ হিসেবে রাখা হয়েছে',
    whichOne: 'কোনটার কথা বলছ?',
    going: 'চলছে',
    todo: 'এখনো শুরু হয়নি',
    notFound: 'এই নামে কোনো কাজ পাইনি:',
    addTime: 'সময়টা জানো? বললে ৫ ঘণ্টা আগেও মনে করিয়ে দেব।',
    huh: 'দুঃখিত, বুঝতে পারিনি।',
    am: 'সকাল',
    pm: 'দুপুর, বিকেল বা রাত',
    yes: 'হ্যাঁ',
    failed: 'সেভ করা যায়নি। আবার চেষ্টা করো।',
  },
};
const TROUBLE: Record<Trouble, Record<Lang, string>> = {
  unsupported: {
    en: 'This browser cannot listen. Use Chrome, or type below.',
    bn: 'এই ব্রাউজার শুনতে পারে না। Chrome ব্যবহার করো, অথবা নিচে লেখো।',
  },
  blocked: {
    en: 'The microphone is blocked. Allow it in the site settings of your browser, or type below.',
    bn: 'মাইক্রোফোন বন্ধ আছে। ব্রাউজারের সাইট সেটিংসে অনুমতি দাও, অথবা নিচে লেখো।',
  },
  'no-mic': {
    en: 'No microphone was found. You can type below.',
    bn: 'মাইক্রোফোন পাওয়া যায়নি। নিচে লিখতে পারো।',
  },
  offline: {
    en: 'Listening needs the internet. You can type below, also offline.',
    bn: 'কথা শুনতে ইন্টারনেট লাগে। অফলাইনে নিচে লিখতে পারো।',
  },
  language: {
    en: 'This browser cannot listen in this language. You can type below.',
    bn: 'এই ব্রাউজার বাংলা শুনতে পারে না। নিচে লিখতে পারো।',
  },
  silent: {
    en: 'I did not hear anything. Tap the microphone to try again.',
    bn: 'কিছু শুনতে পাইনি। আবার মাইক্রোফোনে চাপ দাও।',
  },
  failed: {
    en: 'Listening stopped. Tap the microphone to try again.',
    bn: 'শোনা থেমে গেছে। আবার মাইক্রোফোনে চাপ দাও।',
  },
};
const LOCALE = { en: 'en-GB', bn: 'bn-BD' };
const dayWords = (day: string, lang: Lang, year = false) =>
  fromDay(day).toLocaleDateString(LOCALE[lang], {
    ...{ weekday: 'long', day: 'numeric', month: 'long' },
    ...(year && { year: 'numeric' }),
  });
const clockWords = (d: Date, lang: Lang) =>
  d.toLocaleTimeString(LOCALE[lang], { hour: 'numeric', minute: '2-digit', hour12: true });
const momentWords = (ms: number, lang: Lang) => {
  const d = new Date(ms);
  const day = d.toLocaleDateString(LOCALE[lang], { weekday: 'short', day: 'numeric', month: 'short' });
  return `${day}, ${clockWords(d, lang)}`;
};
function questionFor(q: Question, i: Item, lang: Lang): string {
  const name = i.title;
  const hour =
    i.minutes === null ? '' : `${Math.floor(i.minutes / 60)}:${String(i.minutes % 60).padStart(2, '0')}`;
  const day = i.day ? dayWords(i.day, lang, true) : '';
  const all: Record<Question, Record<Lang, string>> = {
    title: { en: 'What is it called?', bn: 'এটার নাম কী?' },
    date: { en: `Which day is "${name}"?`, bn: `"${name}" কোন দিন?` },
    time: { en: `What time is "${name}"?`, bn: `"${name}" কয়টায়?` },
    half: { en: `Is ${hour} AM or PM?`, bn: `${hour} সকালে, নাকি দুপুর, বিকেল বা রাতে?` },
    past: {
      en: `That time has already passed. When is "${name}"?`,
      bn: `ওই সময় পার হয়ে গেছে। "${name}" কখন?`,
    },
    year: {
      en: `Do you mean ${day}? Say yes, or the right day.`,
      bn: `${day}? হ্যাঁ বলো, অথবা ঠিক তারিখ বলো।`,
    },
  };
  return all[q][lang];
}

type Mark = 'done' | 'going' | 'todo';
type Step =
  | { at: 'start' }
  | { at: 'ask'; u: Understood; n: number; q: Question; again?: boolean }
  | { at: 'saved'; u: Understood; saved: Saved; timeFor: number | null; timed?: boolean }
  | { at: 'which'; tasks: Task[]; as: Mark }
  | { at: 'told'; text: string; said?: string; undo?: boolean };
const KEY = 'voice-lang';

type Listener = 'cloudflare' | 'chrome';
const LISTENER = 'voice-listener';

/** Speak, and it is put away. It asks only for what is missing, and says what it saved. */
export function VoiceWindow({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const data = useData();
  const latest = useRef(data);
  latest.current = data;
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem(KEY) === 'en' ? 'en' : 'bn'));
  const say = SAYS[lang];
  const [step, setStep] = useState<Step>({ at: 'start' });
  const [words, setWords] = useState('');
  const [typed, setTyped] = useState('');
  const [hearing, setHearing] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const ear = useRef<Listening | null>(null);
  const busy = useRef(false);
  const [listener, setListener] = useState<Listener>(() =>
    localStorage.getItem(LISTENER) === 'chrome' ? 'chrome' : 'cloudflare',
  );
  /** Cloudflare could not listen, so Chrome does until this window is closed. */
  const lost = useRef(false);
  const [away, setAway] = useState(false);
  const [thinking, setThinking] = useState(false);
  /** The window was closed while the AI was still reading: then nothing is saved unseen. */
  const gone = useRef(false);

  const hear = (step: Step, inLang = lang, by = listener) => {
    ear.current?.cancel();
    setTrouble(null);
    setAway(false);
    setThinking(false);
    setWords('');
    setHearing(true);
    const end = (text: string) => {
      setHearing(false);
      setThinking(false);
      setWords(text);
      void take(text, step, true);
    };
    const failed = (t: Trouble) => {
      setHearing(false);
      setThinking(false);
      // After a question that need not be answered, silence is an answer too.
      if (!(t === 'silent' && step.at === 'saved')) setTrouble(t);
    };
    const chrome = () => {
      ear.current = listen(inLang, { words: setWords, end, trouble: failed });
    };
    if (by === 'chrome' || lost.current) return chrome();
    ear.current = record(inLang, {
      sent: () => {
        setHearing(false);
        setThinking(true);
      },
      end,
      trouble: failed,
      away: (spoken) => {
        lost.current = true;
        setThinking(false);
        setHearing(true);
        setAway(spoken);
        chrome();
      },
    });
  };
  useEffect(() => {
    gone.current = false;
    hear({ at: 'start' });
    return () => {
      gone.current = true;
      ear.current?.cancel();
    };
  }, []);

  /** Shows the next step, and listens for the answer when the last one was spoken. */
  const show = (next: Step, spoken: boolean) => {
    setStep(next);
    if (spoken && (next.at === 'ask' || (next.at === 'saved' && next.timeFor !== null))) hear(next);
  };
  const settle = async (u: Understood, spoken: boolean) => {
    const now = new Date();
    for (const [n, i] of u.items.entries()) {
      const q = missing(i, now);
      if (q) return show({ at: 'ask', u, n, q }, spoken);
    }
    if (u.items.length || u.topics.length) {
      const saved = await saveSpoken(u, latest.current, now);
      const open = u.items.findIndex(
        (i, n) => i.minutes === null && i.kind !== 'task' && saved.items[n]!.all_day,
      );
      return show({ at: 'saved', u, saved, timeFor: open < 0 ? null : open }, spoken);
    }
    const mark: [string, Mark] | null = u.done
      ? [u.done, 'done']
      : u.going
        ? [u.going.words, u.going.on ? 'going' : 'todo']
        : null;
    if (mark) {
      const [named, as] = mark;
      const found = tasksNamed(named, latest.current.tasks);
      if (found.length === 1) return finish(found[0]!, as);
      return setStep(
        found.length ? { at: 'which', tasks: found, as } : { at: 'told', text: `${say.notFound} "${named}"` },
      );
    }
    setStep({ at: 'told', text: say.unknown, said: u.said });
  };
  const finish = async (t: Task, as: Mark) => {
    await (as === 'done' ? finishSpoken(t) : startSpoken(t, as === 'going'));
    setStep({ at: 'told', text: `${say[as]}: ${t.title}`, undo: true });
  };
  async function take(text: string, step: Step, spoken: boolean) {
    if (!text.trim() || busy.current) return;
    busy.current = true;
    try {
      if (step.at === 'ask') {
        const item = answered(step.u.items[step.n]!, step.q, text);
        if (!item) return setStep({ ...step, again: true });
        const items = step.u.items.map((i, n) => (n === step.n ? item : i));
        return await settle({ ...step.u, items }, spoken);
      }
      if (step.at === 'saved' && step.timeFor !== null) {
        const { timeFor: n, u, saved } = step;
        const was = u.items[n]!;
        const item = (was.unsure ? answered(was, 'half', text) : null) ?? answered(was, 'time', text);
        // Whether it is morning or evening is asked before the time is added.
        if (item?.unsure) {
          const next = { ...step, u: { ...u, items: u.items.map((i, k) => (k === n ? item : i)) } };
          return show(next, spoken);
        }
        if (item) {
          const row = await giveTime(saved.items[n]!, item);
          return setStep({
            ...step,
            timeFor: null,
            timed: true,
            saved: { ...saved, items: saved.items.map((t, k) => (k === n ? row : t)) },
          });
        }
        // Not a time: something new was said.
      }
      setThinking(true);
      const u = await read(text).finally(() => setThinking(false));
      if (gone.current) return;
      await settle(u, spoken);
    } catch (e) {
      console.error(e);
      setStep({ at: 'told', text: say.failed });
    } finally {
      busy.current = false;
    }
  }
  const asked = step.at === 'saved' && step.timeFor !== null ? step.u.items[step.timeFor]! : null;
  const half = asked?.unsure || (step.at === 'ask' && step.q === 'half');
  const question =
    step.at === 'ask'
      ? questionFor(step.q, step.u.items[step.n]!, lang)
      : asked && (asked.unsure ? questionFor('half', asked, lang) : say.addTime);
  const answer = (text: string) => {
    ear.current?.cancel();
    setHearing(false);
    void take(text, step, false);
  };
  const fresh = () => {
    setStep({ at: 'start' });
    hear({ at: 'start' });
  };

  return (
    <Modal title={say.title} onClose={onClose}>
      <div className="voice" lang={lang}>
        <Seg
          fill
          label="Language"
          value={lang}
          options={[
            ['bn', 'বাংলা'],
            ['en', 'English'],
          ]}
          onChange={(l) => {
            setLang(l);
            localStorage.setItem(KEY, l);
            if (hearing) hear(step, l);
          }}
        />
        <Seg
          fill
          label={say.listener}
          value={listener}
          options={[
            ['cloudflare', 'Cloudflare'],
            ['chrome', 'Chrome'],
          ]}
          onChange={(l) => {
            setListener(l);
            localStorage.setItem(LISTENER, l);
            lost.current = false;
            if (hearing) hear(step, lang, l);
          }}
        />
        {step.at === 'saved' && <Kept step={step} lang={lang} onOpen={onOpen} />}
        {step.at === 'told' && (
          <>
            <p className="asks" role="status">
              {step.text}
            </p>
            {step.said && <p className="heard">{say.hint}</p>}
          </>
        )}
        {step.at === 'ask' && step.again && <p className="heard">{say.huh}</p>}
        {question && (
          <p className="asks" role="status">
            {question}
          </p>
        )}
        {step.at === 'which' && (
          <>
            <p className="asks">{step.as === 'done' ? say.which : say.whichOne}</p>
            {step.tasks.map((t) => (
              <button key={t.id} type="button" className="kept" onClick={() => void finish(t, step.as)}>
                {t.title}
              </button>
            ))}
          </>
        )}
        {half && (
          <div className="choices">
            <button type="button" className="btn" onClick={() => answer('morning')}>
              {say.am}
            </button>
            <button type="button" className="btn" onClick={() => answer('evening')}>
              {say.pm}
            </button>
          </div>
        )}
        {step.at === 'ask' && step.q === 'year' && (
          <div className="choices">
            <button type="button" className="btn" onClick={() => answer('yes')}>
              {say.yes}
            </button>
          </div>
        )}
        <button
          type="button"
          className={`ear${hearing ? ' on' : ''}`}
          aria-label={hearing ? say.stop : say.start}
          disabled={thinking}
          onClick={() => (hearing ? ear.current?.finish() : question ? hear(step) : fresh())}
        >
          {hearing ? <Square size={26} /> : <Mic size={32} />}
        </button>
        <p className="heard" aria-live="polite">
          {trouble ? TROUBLE[trouble][lang] : words || (hearing ? say.hearing : say.start)}
        </p>
        {away && (
          <p className="heard" role="status">
            {say.away}
          </p>
        )}
        {thinking && (
          <p className="heard" role="status">
            {say.thinking}
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const text = typed;
            setTyped('');
            setWords(text);
            setTrouble(null);
            answer(text);
          }}
        >
          <input
            className="field"
            value={typed}
            aria-label={say.type}
            placeholder={say.type}
            onFocus={() => {
              ear.current?.cancel();
              setHearing(false);
            }}
            onChange={(e) => setTyped(e.target.value)}
          />
          <button className="btn main" disabled={thinking || !typed.trim()}>
            {say.send}
          </button>
        </form>
        {(step.at === 'saved' || step.at === 'told') && (
          <div className="choices">
            {(step.at === 'saved' || step.undo) && (
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  ear.current?.cancel();
                  setHearing(false);
                  await undo();
                  // The time was a step of its own.
                  if (step.at === 'saved' && step.timed) await undo();
                  setStep({ at: 'told', text: say.undone });
                }}
              >
                {say.undo}
              </button>
            )}
            {step.at === 'told' && step.said && (
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const u = { said: step.said!, items: [], topics: [], about: null, done: null };
                  setStep({ at: 'saved', u, saved: await asNote(step.said!, latest.current), timeFor: null });
                }}
              >
                {say.note}
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
function Kept({
  step,
  lang,
  onOpen,
}: {
  step: Extract<Step, { at: 'saved' }>;
  lang: Lang;
  onOpen: (id: string) => void;
}) {
  const say = SAYS[lang];
  const { items, notes, exam, again } = step.saved;
  const now = Date.now();
  return (
    <>
      <p className="asks" role="status">
        ✓ {again ? say.again : say.saved}
      </p>
      {items.map((t) => {
        const rings = ringing(t, now);
        const at = new Date(t.start_at!);
        return (
          <button key={t.id} type="button" className="kept" onClick={() => onOpen(t.id)}>
            <strong>{t.title}</strong>
            <span>
              {t.all_day
                ? dayWords(t.start_at!.slice(0, 10), lang)
                : `${at.toLocaleDateString(LOCALE[lang], { weekday: 'long', day: 'numeric', month: 'long' })}, ${clockWords(at, lang)}`}
            </span>
            <small>
              {rings.length
                ? `${say.rings}: ${rings.map((r) => momentWords(r, lang)).join(' · ')}`
                : say.none}
            </small>
          </button>
        );
      })}
      {notes.map((t) => (
        <button key={t.id} type="button" className="kept" onClick={() => onOpen(t.id)}>
          <strong>{t.title}</strong>
          <small>
            {[t.priority ? say.important : '', exam ? `${say.forExam} ${exam.title}` : '']
              .filter(Boolean)
              .join(' · ')}
          </small>
        </button>
      ))}
      {notes.some((n) => n.priority) && !exam && <p className="heard">{say.loose}</p>}
    </>
  );
}
