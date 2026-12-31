/**
 * Listens by recording until there is a pause, and has the recording written down by the speech model on the owner's
 * Cloudflare account. Chrome's own recogniser (speech.ts) takes over when that is not possible.
 */
import { PATIENCE, PAUSE, type Lang, type Listening, type Trouble } from './speech';
import { supabase } from './sync';
import { plain } from './understand';

/** No recording is longer than this. */
export const LIMIT = 60_000;
/** How long writing it down may take. */
const HURRY = 15_000;
const EVERY = 100;

export type On = {
  /** The recording has ended and is being written down. */
  sent: () => void;
  end: (text: string) => void;
  trouble: (t: Trouble) => void;
  /** It cannot be written down now, so Chrome has to listen. `spoken` when what was said is lost. */
  away: (spoken: boolean) => void;
};

/** Whether someone speaks, from how loud it is compared with the room. */
export function voiceIn(): (level: number) => boolean {
  let room = 0.01;
  return (level) => {
    const speaks = level > Math.max(0.012, room * 2.5);
    // The room is learnt quickly when it gets quieter, and slowly when it gets louder.
    room += (level - room) * (level < room ? 0.3 : 0.005);
    return speaks;
  };
}
const KINDS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export function record(lang: Lang, on: On): Listening {
  let over = false;
  let stream: MediaStream | null = null;
  let sound: AudioContext | null = null;
  let recorder: MediaRecorder | null = null;
  let watch: ReturnType<typeof setInterval> | undefined;
  let cancelled = false;
  const close = () => {
    over = true;
    clearInterval(watch);
    stream?.getTracks().forEach((t) => t.stop());
    void sound?.close().catch(() => {});
    sound = null;
  };
  const cancel = () => {
    if (recorder) recorder.onstop = null;
    close();
  };
  const finish = () => {
    if (over) return;
    if (recorder?.state === 'recording') recorder.stop();
    else {
      cancel();
      on.trouble('silent');
    }
  };
  const write = async (parts: Blob[], type: string, token: string) => {
    try {
      const answer = await fetch(`/api/hear?lang=${lang}`, {
        method: 'POST',
        headers: { 'Content-Type': type, Authorization: `Bearer ${token}` },
        body: new Blob(parts, { type }),
        signal: AbortSignal.timeout(HURRY),
      });
      if (!answer.ok) return null;
      const { text } = (await answer.json()) as { text?: string };
      return typeof text === 'string' ? text.trim() : null;
    } catch {
      return null;
    }
  };
  const begin = async () => {
    const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
    if (over) return;
    const type = globalThis.MediaRecorder && KINDS.find((k) => MediaRecorder.isTypeSupported(k));
    if (!data.session || !navigator.onLine || !type || !navigator.mediaDevices) {
      close();
      return on.away(false);
    }
    const token = data.session.access_token;
    let got: MediaStream;
    try {
      got = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      if (over) return;
      close();
      const name = (e as Error).name;
      return on.trouble(
        name === 'NotAllowedError' ? 'blocked' : name === 'NotFoundError' ? 'no-mic' : 'failed',
      );
    }
    stream = got;
    // The window was closed while the browser asked for the microphone.
    if (over) return close();
    const parts: Blob[] = [];
    let spoke = false;
    recorder = new MediaRecorder(got, { mimeType: type, audioBitsPerSecond: 48_000 });
    recorder.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data);
    };
    recorder.onstop = async () => {
      close();
      on.sent();
      const text = await write(parts, type, token);
      if (cancelled) return;
      if (text === null) on.away(true);
      else if (text) on.end(plain(text));
      else on.trouble('silent');
    };
    recorder.start();
    sound = new AudioContext();
    void sound.resume();
    const meter = sound.createAnalyser();
    meter.fftSize = 1024;
    sound.createMediaStreamSource(got).connect(meter);
    const wave = new Float32Array(meter.fftSize);
    const speaks = voiceIn();
    let time = 0;
    let quiet = 0;
    watch = setInterval(() => {
      time += EVERY;
      meter.getFloatTimeDomainData(wave);
      const now = speaks(Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length));
      if (now) spoke = true;
      quiet = now ? 0 : quiet + EVERY;
      if (time >= LIMIT || (spoke && quiet >= PAUSE)) return finish();
      // Without a running meter nothing can be told about silence: then the button or the limit ends it.
      if (!spoke && time >= PATIENCE && sound?.state === 'running') {
        cancel();
        on.trouble('silent');
      }
    }, EVERY);
  };
  void begin().catch(() => {
    if (over) return;
    cancel();
    on.away(false);
  });
  return {
    finish,
    cancel: () => {
      cancelled = true;
      cancel();
    },
  };
}
