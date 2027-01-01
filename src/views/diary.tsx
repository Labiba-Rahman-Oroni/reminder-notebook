import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, Feather, KeyRound, Lock, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DateField } from '@/components/fields';
import { useData } from '@/data';
import { dayLabel, fromDay } from '@/lib/dates';
import { db } from '@/lib/db';
import {
  change,
  DiaryError,
  entries as readEntries,
  type Entry,
  erase,
  isOpen,
  lock,
  onLock,
  save,
  setUp,
  startAgain,
  unlock,
} from '@/lib/diary';
import { newCode, type Opener, SHORTEST } from '@/lib/diary-lock';
import { ask, at, Empty, Menu, Modal, type Point, Title, toast } from '@/ui';

/** The diary locks by itself after this long without a key or a tap, and this long after the app was left. */
const IDLE = 5 * 60_000;
const AWAY = 60_000;
const wrong = (e: unknown) => (e instanceof DiaryError ? e.message : 'That did not work. Please try again.');

export function DiaryPage() {
  const { userId } = useData();
  const vault = useLiveQuery(async () => (await db.rows('diary_vaults').get(userId)) ?? null, [userId]);
  const key = useSyncExternalStore(onLock, isOpen);
  const [fresh, setFresh] = useState<{ code: string; enter: () => void } | null>(null);
  const [again, setAgain] = useState(false);
  useEffect(() => {
    document.title = 'Diary · Reminder Notebook';
  }, []);
  if (vault === undefined) return null;
  // Google Translate would send the page away to translate it.
  return (
    <div className="diary" translate="no">
      {fresh ? (
        <CodePage
          code={fresh.code}
          onDone={() => {
            fresh.enter();
            setFresh(null);
            setAgain(false);
          }}
        />
      ) : !vault || again ? (
        <SetUp again={again} onBack={() => setAgain(false)} onMade={setFresh} />
      ) : key === vault.key_id ? (
        <Open />
      ) : (
        <Locked onLost={() => setAgain(true)} />
      )}
    </div>
  );
}

function Secret({
  label,
  value,
  onChange,
  fresh,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  fresh?: boolean;
  autoFocus?: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <label className="stack secret">
      {label}
      <span className="row">
        <input
          className="field"
          type={shown ? 'text' : 'password'}
          autoComplete={fresh ? 'new-password' : 'off'}
          autoCapitalize="off"
          spellCheck={false}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" className="btn small" onClick={() => setShown(!shown)}>
          {shown ? 'Hide' : 'Show'}
        </button>
      </span>
    </label>
  );
}
/** What is wrong with a new password, if anything. */
const fault = (a: string, b: string) =>
  [...a].length < SHORTEST
    ? `Use at least ${SHORTEST} letters. Three or four words are easy to remember.`
    : a !== b
      ? 'The two passwords are not the same.'
      : '';

function SetUp({
  again,
  onBack,
  onMade,
}: {
  again: boolean;
  onBack: () => void;
  onMade: (made: { code: string; enter: () => void }) => void;
}) {
  const { userId } = useData();
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const make = async (e: FormEvent) => {
    e.preventDefault();
    const bad = fault(one, two);
    if (bad) return setNote(bad);
    if (
      again &&
      !(await ask({
        title: 'Delete everything in the diary?',
        text: 'All old entries are deleted for good, on every device. Nobody can bring them back.',
        yes: 'Delete and start again',
        bad: true,
      }))
    )
      return;
    setBusy(true);
    setNote('');
    try {
      onMade(await (again ? startAgain : setUp)(userId, one));
    } catch (e) {
      setNote(wrong(e));
      setBusy(false);
    }
  };
  return (
    <form className="gate" onSubmit={(e) => void make(e)}>
      <span className="disc">
        <Lock size={26} />
      </span>
      <Title title={again ? 'Start an empty diary' : 'Your private diary'} mark="diary" />
      <p className="muted">
        Your words are locked on this device before they are saved. No AI and no company can read them.
      </p>
      <div className="warn">
        <p>
          <b>If you forget this password, nobody can open your diary.</b> Not you, not Google, not Claude. You
          get a recovery code next. Keep it safe.
        </p>
        <p lang="bn">
          পাসওয়ার্ড ভুলে গেলে ডায়েরি আর কেউ খুলতে পারবে না। এরপর একটা রিকভারি কোড পাবে, সেটা যত্ন করে রাখো।
        </p>
      </div>
      <Secret label="New diary password" value={one} onChange={setOne} fresh autoFocus />
      <Secret label="The same password again" value={two} onChange={setTwo} fresh />
      <p className="small muted">Do not use the password you sign in with.</p>
      {note && (
        <p className="late small" role="alert">
          {note}
        </p>
      )}
      <button className={`btn main${again ? ' bad' : ''}`} disabled={busy}>
        {busy ? 'Making the lock…' : again ? 'Delete all and start again' : 'Make my diary'}
      </button>
      {again && (
        <button type="button" className="btn" onClick={onBack}>
          Go back
        </button>
      )}
    </form>
  );
}

/** Shows the recovery code once, and goes on when its end was typed: then it was written down. */
function CodePage({ code, onDone }: { code: string; onDone: () => void }) {
  const [end, setEnd] = useState('');
  const right = end.trim().toUpperCase() === code.slice(-4);
  return (
    <form
      className="gate"
      onSubmit={(e) => {
        e.preventDefault();
        if (right) onDone();
      }}
    >
      <span className="disc">
        <KeyRound size={26} />
      </span>
      <Title title="Your recovery code" mark="recovery code" />
      <p className="muted">
        Write this on paper and keep it safe. It opens the diary if you forget the password. It is shown only
        this one time.
      </p>
      <p className="muted" lang="bn">
        এটা কাগজে লিখে রাখো। পাসওয়ার্ড ভুলে গেলে এটা দিয়ে ডায়েরি খুলবে। এটা আর দেখানো হবে না।
      </p>
      <p className="code" data-testid="code">
        {code}
      </p>
      <label className="stack">
        Type the last 4 letters of the code
        <input
          className="field"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={4}
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      </label>
      <button className="btn main" disabled={!right}>
        I wrote it down
      </button>
    </form>
  );
}

function Locked({ onLost }: { onLost: () => void }) {
  const { userId } = useData();
  const [by, setBy] = useState<Opener>('password');
  const [secret, setSecret] = useState('');
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const enter = async (e: FormEvent) => {
    e.preventDefault();
    const bad = by === 'recovery' ? fault(one, two) : '';
    if (bad) return setNote(bad);
    setBusy(true);
    setNote('');
    try {
      if (by === 'recovery') {
        if (await change(userId, 'recovery', secret, { what: 'password', to: one })) {
          await unlock(userId, 'password', one);
          return toast('New password saved');
        }
        setNote('That is not the right code.');
      } else if (!(await unlock(userId, 'password', secret))) setNote('That is not the right password.');
      else return;
    } catch (e) {
      setNote(wrong(e));
    }
    setBusy(false);
  };
  const turn = (to: Opener) => {
    setBy(to);
    setSecret('');
    setNote('');
  };
  return (
    <form className="gate" onSubmit={(e) => void enter(e)}>
      <span className="disc">
        <Lock size={26} />
      </span>
      <Title title="The diary is locked" mark="locked" />
      {by === 'password' ? (
        <Secret key="p" label="Diary password" value={secret} onChange={setSecret} autoFocus />
      ) : (
        <>
          <label className="stack">
            Recovery code
            <input
              className="field"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              autoFocus
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          </label>
          <Secret label="New diary password" value={one} onChange={setOne} fresh />
          <Secret label="The same password again" value={two} onChange={setTwo} fresh />
        </>
      )}
      {note && (
        <p className="late small" role="alert">
          {note}
        </p>
      )}
      <button className="btn main" disabled={busy || !secret}>
        {busy ? 'Opening…' : 'Open'}
      </button>
      <button
        type="button"
        className="plain"
        onClick={() => turn(by === 'password' ? 'recovery' : 'password')}
      >
        {by === 'password' ? 'I forgot the password' : 'Use the password'}
      </button>
      {by === 'recovery' && (
        <button type="button" className="plain" onClick={onLost}>
          I lost the code too
        </button>
      )}
    </form>
  );
}

/** `key` stays the same while an entry gets its id. */
type Draft = { key: string; id: string | null; was: string; day: string; text: string };
function Open() {
  const { today, userId } = useData();
  const rows = useLiveQuery(() => db.rows('diary_entries').toArray(), []);
  const [read, setRead] = useState<{ list: Entry[]; lost: number } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [menu, setMenu] = useState<Point | null>(null);
  const [edit, setEdit] = useState<Opener | null>(null);
  const [failed, setFailed] = useState(false);
  /** The page as it is now, also for what runs later. */
  const page = useRef<Draft | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What each page was last saved as, by its key. */
  const kept = useRef(new Map<string, { id: string; was: string }>());
  /** Saves go one after the other, so each knows what the one before it wrote. */
  const line = useRef<Promise<void>>(Promise.resolve());

  const show = (d: Draft | null) => {
    page.current = d;
    setDraft(d);
  };
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (!dirty.current || !page.current) return line.current;
    dirty.current = false;
    const now = page.current;
    // An empty page that was never saved is not an entry.
    if (!now.id && !kept.current.has(now.key) && !now.text.trim()) return line.current;
    line.current = line.current.then(async () => {
      try {
        const { id, was } = kept.current.get(now.key) ?? now;
        const saved = await save(id, was, { day: now.day, text: now.text });
        kept.current.set(now.key, { id: saved.id, was: saved.sealed });
        setFailed(false);
        const { current } = page;
        // What was typed meanwhile stays, and goes to the same entry.
        if (current?.key === now.key) show({ ...current, id: saved.id, was: saved.sealed });
      } catch (e) {
        // Only the kind of trouble: nothing of the text may reach a log.
        console.error('The diary could not be saved', e instanceof Error ? e.name : '');
        dirty.current = true;
        setFailed(true);
      }
    });
    return line.current;
  }, []);
  const alter = (patch: Partial<Pick<Draft, 'day' | 'text'>>) => {
    if (!page.current) return;
    dirty.current = true;
    show({ ...page.current, ...patch });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 800);
  };
  useEffect(() => {
    let gone = false;
    if (rows)
      void readEntries(rows).then((r) => {
        if (gone) return;
        setRead(r);
        // Another device changed the page that is open here, and nothing was typed on this one.
        const { current } = page;
        const there = current?.id && r.list.find((e) => e.id === current.id);
        if (current && there && !dirty.current && there.sealed !== current.was) {
          kept.current.set(current.key, { id: there.id, was: there.sealed });
          show({ ...current, was: there.sealed, day: there.day, text: there.text });
        }
      });
    return () => {
      gone = true;
    };
  }, [rows]);
  const shut = useCallback(async () => {
    await flush();
    if (!dirty.current) lock();
  }, [flush]);
  useEffect(() => {
    let idle = setTimeout(() => void shut(), IDLE);
    let left = 0;
    const alive = () => {
      clearTimeout(idle);
      idle = setTimeout(() => void shut(), IDLE);
    };
    const seen = () => {
      if (document.visibilityState === 'hidden') {
        left = Date.now();
        void flush();
        clearTimeout(idle);
        idle = setTimeout(() => void shut(), AWAY);
        // A sleeping phone may not run the timer, so the time is looked at again on the way back.
      } else if (left && Date.now() - left > AWAY) void shut();
      else alive();
    };
    const events = ['pointerdown', 'keydown', 'input'] as const;
    events.forEach((e) => window.addEventListener(e, alive));
    document.addEventListener('visibilitychange', seen);
    return () => {
      clearTimeout(idle);
      events.forEach((e) => window.removeEventListener(e, alive));
      document.removeEventListener('visibilitychange', seen);
      // Leaving the diary locks it, once what was typed is saved.
      void flush().then(lock);
    };
  }, [flush, shut]);
  const turnTo = async (d: Draft | null) => {
    await flush();
    // What could not be saved stays on the screen.
    if (dirty.current) return;
    if (d) kept.current.delete(d.key);
    show(d);
  };
  const begin = () => void turnTo({ key: crypto.randomUUID(), id: null, was: '', day: today, text: '' });
  const drop = async () => {
    const now = page.current;
    if (!now) return;
    if (
      (now.id || now.text.trim()) &&
      !(await ask({
        title: 'Delete this entry?',
        text: 'It is deleted for good and cannot be brought back.',
        yes: 'Delete',
        bad: true,
      }))
    )
      return;
    clearTimeout(timer.current);
    dirty.current = false;
    await line.current;
    const id = kept.current.get(now.key)?.id ?? now.id;
    show(null);
    if (id) await erase(id);
  };
  if (!read) return null;
  return (
    <>
      <header className="head">
        <Title kicker="Diary · only you can read it" title="Dear diary," mark="diary," />
        <button className="btn main" onClick={begin}>
          <Plus size={16} />
          Write
        </button>
        <button className="icon-btn" aria-label="Lock the diary" title="Lock" onClick={() => void shut()}>
          <Lock size={18} />
        </button>
        <button className="icon-btn" aria-label="More" onClick={(e) => setMenu(at(e))}>
          <MoreHorizontal size={18} />
        </button>
      </header>
      <div className={`leaves${draft ? ' writing' : ''}`}>
        <div className="entries">
          {read.lost > 0 && (
            <p className="small late">
              {read.lost} {read.lost === 1 ? 'entry' : 'entries'} could not be opened.
            </p>
          )}
          {!read.list.length && !draft && (
            <Empty icon={<Feather size={26} />} title="Nothing written yet">
              Press Write and begin.
            </Empty>
          )}
          {read.list.map((e) => (
            <button
              key={e.id}
              className={`entry${draft?.id === e.id ? ' open' : ''}`}
              onClick={() =>
                draft?.id !== e.id &&
                void turnTo({ key: e.id, id: e.id, was: e.sealed, day: e.day, text: e.text })
              }
            >
              <small>{longDay(e.day)}</small>
              <span className="says">{e.text.trim() || 'Empty page'}</span>
            </button>
          ))}
        </div>
        {draft && (
          <Paper
            key={draft.key}
            draft={draft}
            today={today}
            failed={failed}
            onChange={alter}
            onBack={() => void turnTo(null)}
            onDelete={() => void drop()}
          />
        )}
      </div>
      {menu && (
        <Menu
          point={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Change the password', icon: <Lock size={16} />, onPick: () => setEdit('password') },
            {
              label: 'Make a new recovery code',
              icon: <KeyRound size={16} />,
              onPick: () => setEdit('recovery'),
            },
          ]}
        />
      )}
      {edit && <Change what={edit} userId={userId} onClose={() => setEdit(null)} />}
    </>
  );
}
const longDay = (day: string) =>
  fromDay(day).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

function Paper({
  draft,
  today,
  failed,
  onChange,
  onBack,
  onDelete,
}: {
  draft: Draft;
  today: string;
  failed: boolean;
  onChange: (p: { day?: string; text?: string }) => void;
  onBack: () => void;
  onDelete: () => void;
}) {
  return (
    <section className="paper" aria-label="Entry">
      <div className="row">
        <button className="icon-btn back" aria-label="Back to all entries" onClick={onBack}>
          <ArrowLeft size={18} />
        </button>
        <DateField label="Day" value={draft.day} onChange={(day) => day && onChange({ day })} />
        <span className="grow small muted">{dayLabel(draft.day, today)}</span>
        <button className="icon-btn" aria-label="Delete this entry" onClick={onDelete}>
          <Trash2 size={17} />
        </button>
      </div>
      {/* Some spelling checkers and writing helpers send what is typed to a company, so they are off here. */}
      <textarea
        aria-label="What you want to write"
        placeholder="How was your day?"
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        data-gramm="false"
        data-gramm_editor="false"
        data-lt-active="false"
        autoFocus={!draft.id}
        value={draft.text}
        onChange={(e) => onChange({ text: e.target.value })}
      />
      {failed && (
        <p className="small late" role="alert">
          Not saved yet. Copy your text before you close this page.
        </p>
      )}
      <p className="small muted">
        <Lock size={12} /> Typing stays private. The microphone key of a phone keyboard may send your voice to
        its maker.
      </p>
    </section>
  );
}

function Change({ what, userId, onClose }: { what: Opener; userId: string; onClose: () => void }) {
  const [old, setOld] = useState('');
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const go = async (e: FormEvent) => {
    e.preventDefault();
    const bad = what === 'password' ? fault(one, two) : '';
    if (bad) return setNote(bad);
    setBusy(true);
    setNote('');
    const to = what === 'password' ? one : newCode();
    try {
      if (await change(userId, 'password', old, { what, to })) {
        if (what === 'recovery') return setCode(to);
        toast('New password saved');
        return onClose();
      }
      setNote('That is not the right password.');
    } catch (e) {
      setNote(wrong(e));
    }
    setBusy(false);
  };
  if (code)
    return (
      <Modal title="New recovery code" onClose={onClose}>
        <div className="diary">
          <CodePage code={code} onDone={onClose} />
        </div>
      </Modal>
    );
  return (
    <Modal
      small
      title={what === 'password' ? 'Change the password' : 'Make a new recovery code'}
      onClose={onClose}
    >
      <form className="stack" onSubmit={(e) => void go(e)}>
        {what === 'recovery' && <p className="muted">The old code stops working.</p>}
        <Secret label="Diary password now" value={old} onChange={setOld} autoFocus />
        {what === 'password' && (
          <>
            <Secret label="New diary password" value={one} onChange={setOne} fresh />
            <Secret label="The same password again" value={two} onChange={setTwo} fresh />
          </>
        )}
        {note && (
          <p className="late small" role="alert">
            {note}
          </p>
        )}
        <button className="btn main" disabled={busy || !old}>
          {busy ? 'One moment…' : 'Save'}
        </button>
      </form>
    </Modal>
  );
}
