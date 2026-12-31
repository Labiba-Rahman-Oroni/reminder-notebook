/** Listens with the browser's own speech recognition. In Chrome the sound goes to Google to be turned into text. */
import { plain, sense } from './understand';

export type Lang = 'bn' | 'en';
/** What the recogniser expects. English as it is spoken in South Asia also suits a Bangladeshi accent. */
const CODES: Record<Lang, string> = { bn: 'bn-BD', en: 'en-IN' };
export type Trouble = 'unsupported' | 'blocked' | 'no-mic' | 'offline' | 'language' | 'silent' | 'failed';

type Alternative = { transcript: string };
type Result = { isFinal: boolean; length: number; [i: number]: Alternative };
type Recogniser = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: { length: number; [i: number]: Result } }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type Maker = new () => Recogniser;
const maker = (): Maker | undefined => {
  const w = globalThis as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canListen = () => !!maker();

/** The guess that says most about a plan. The recogniser's own favourite comes first and wins when they are equal. */
function best(r: Result): string {
  let pick = r[0]!.transcript;
  if (!r.isFinal || !(r.length > 1)) return pick.trim();
  let most = sense(pick);
  for (let i = 1; i < r.length; i += 1) {
    const n = sense(r[i]!.transcript);
    if (n > most) [pick, most] = [r[i]!.transcript, n];
  }
  return pick.trim();
}

const TROUBLES: Record<string, Trouble> = {
  'not-allowed': 'blocked',
  'service-not-allowed': 'blocked',
  'audio-capture': 'no-mic',
  network: 'offline',
  'language-not-supported': 'language',
};
/** How long a pause may be before what was said counts as finished. */
export const PAUSE = 2500;
/** How long to wait for the first word. */
export const PATIENCE = 9000;
export type Listening = { finish: () => void; cancel: () => void };

/**
 * Listens until there is a pause. On Android a recogniser hears one sentence and stops, so another one follows it
 * until nothing more is said.
 */
export function listen(
  lang: Lang,
  on: { words: (text: string) => void; end: (text: string) => void; trouble: (t: Trouble) => void },
): Listening {
  const Make = maker();
  if (!Make) {
    queueMicrotask(() => on.trouble('unsupported'));
    return { finish: () => {}, cancel: () => {} };
  }
  let kept = '';
  let now = '';
  let over = false;
  let rec: Recogniser | null = null;
  let timer: ReturnType<typeof setTimeout>;
  const text = () => `${kept} ${now}`.replace(/\s+/g, ' ').trim();
  const close = () => {
    over = true;
    clearTimeout(timer);
    if (rec) rec.onresult = rec.onerror = rec.onend = null;
    rec?.abort();
  };
  const finish = () => {
    if (over) return;
    const heard = text();
    close();
    if (heard) on.end(plain(heard));
    else on.trouble('silent');
  };
  const wait = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(finish, ms);
  };
  const begin = () => {
    rec = new Make();
    rec.lang = CODES[lang];
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.continuous = !/android/i.test(globalThis.navigator?.userAgent ?? '');
    rec.onresult = (e) => {
      // All of this round is read anew each time: some phones send a sentence again with every word.
      const parts: string[] = [];
      for (let i = 0; i < e.results.length; i += 1) {
        const said = best(e.results[i]!);
        const last = parts.at(-1);
        if (last !== undefined && said.startsWith(last)) parts[parts.length - 1] = said;
        else if (said) parts.push(said);
      }
      now = parts.join(' ');
      on.words(plain(text()));
      wait(PAUSE);
    };
    rec.onerror = ({ error }) => {
      if (over || error === 'no-speech' || error === 'aborted') return;
      const heard = text();
      close();
      // What was heard before the connection broke still counts.
      if (heard) on.end(plain(heard));
      else on.trouble(TROUBLES[error] ?? 'failed');
    };
    rec.onend = () => {
      if (over) return;
      kept = text();
      now = '';
      begin();
    };
    try {
      rec.start();
    } catch {
      close();
      on.trouble('failed');
    }
  };
  begin();
  if (!over) wait(PATIENCE);
  return { finish, cancel: close };
}
