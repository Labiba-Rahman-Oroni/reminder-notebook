import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checked, read, type Reply } from '@/lib/reader';
import { supabase } from '@/lib/sync';
import { voiceIn } from '@/lib/ear';
import { EAR, hearSpeech } from '../server/hear';
import { readSpeech } from '../server/understand';

// A Thursday, at ten in the morning.
const now = new Date(2026, 11, 31, 10, 0);
const item = (over: object): Reply => ({ items: [{ kind: 'exam', title: 'History Exam', ...over }] });
afterEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('the answer of the AI', () => {
  it('counts for what was said', () => {
    const text = 'সামনে রবিবার সকাল দশটায় আমার যে হিস্ট্রি এক্সাম ওটা কিন্তু আছে';
    const u = checked(
      text,
      item({ day_said: 'রবিবার', date: '2027-01-03', time_said: 'সকাল দশটায়', time: '10:00' }),
      now,
    )!;
    expect(u.items[0]).toMatchObject({
      title: 'History Exam',
      day: '2027-01-03',
      minutes: 600,
      unsure: false,
    });
  });
  it('gives no day and no time that nobody said', () => {
    const made = item({ day_said: 'tomorrow', date: '2027-01-01', time_said: '9 am', time: '09:00' });
    expect(checked('I have a history exam', made, now)!.items[0]).toMatchObject({ day: null, minutes: null });
    const wrong = item({ day_said: 'history', date: '2027-01-01', time_said: 'exam', time: '09:00' });
    expect(checked('I have a history exam', wrong, now)!.items[0]).toMatchObject({
      day: null,
      minutes: null,
    });
  });
  it('is put right by the calendar, and helps with days the rules do not know', () => {
    const slip = item({ day_said: 'Sunday', date: '2027-01-04' });
    expect(checked('history exam on Sunday', slip, now)!.items[0]!.day).toBe('2027-01-03');
    const last = item({ day_said: 'last day of January', date: '2027-01-31' });
    expect(checked('history exam on the last day of January', last, now)!.items[0]!.day).toBe('2027-01-31');
    const none = item({ day_said: 'last day of January', date: '2027-02-31' });
    expect(checked('history exam on the last day of January', none, now)!.items[0]!.day).toBeNull();
  });
  it('still asks morning or evening', () => {
    const u = checked(
      'history exam Sunday at 8',
      item({ day_said: 'Sunday', time_said: 'at 8', time: '08:00' }),
      now,
    )!;
    expect(u.items[0]).toMatchObject({ minutes: 480, unsure: true });
  });
  it('is left alone when it is about something else, or is no answer', () => {
    expect(checked('nice weather', { items: [{ kind: 'exam', title: 'Physics Quiz' }] }, now)).toBeNull();
    expect(checked('nice weather', {}, now)).toBeNull();
    expect(checked('nice weather', { items: 'x' } as unknown as Reply, now)).toBeNull();
  });
});

describe('reading', () => {
  const signedIn = () =>
    vi
      .spyOn(supabase.auth, 'getSession')
      .mockResolvedValue({ data: { session: { access_token: 'mine' } }, error: null } as never);
  it('falls back to the rules when the AI is not there', async () => {
    signedIn();
    vi.stubGlobal('navigator', { onLine: true });
    for (const answer of [
      () => Promise.reject(new Error('offline')),
      async () => new Response('{"trouble":"failed"}', { status: 502 }),
      async () => new Response('<!doctype html>'),
    ]) {
      vi.stubGlobal('fetch', vi.fn(answer));
      expect((await read('history exam on Sunday', now)).items[0]).toMatchObject({
        title: 'History Exam',
        day: '2027-01-03',
      });
    }
  });
  it('sends nothing when nobody is signed in', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({ data: { session: null }, error: null });
    vi.stubGlobal('navigator', { onLine: true });
    const sent = vi.fn();
    vi.stubGlobal('fetch', sent);
    await read('history exam on Sunday', now);
    expect(sent).not.toHaveBeenCalled();
  });
});

describe('the server', () => {
  const post = (body: unknown, headers: Record<string, string> = { Authorization: 'Bearer mine' }) =>
    new Request('https://x.example/api/understand', { method: 'POST', headers, body: JSON.stringify(body) });
  const env = (run: () => Promise<unknown>) => ({
    AI: { run: vi.fn(run) },
    SUPABASE_URL: 'https://s',
    SUPABASE_KEY: 'k',
  });
  const good = { text: 'exam', today: '2026-12-31' };
  const known = (ok: boolean) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: ok ? 200 : 401 })),
    );

  it('reads for nobody who is not signed in', async () => {
    known(false);
    const e = env(async () => ({}));
    expect((await readSpeech(post(good), e)).status).toBe(401);
    expect((await readSpeech(post(good, {}), e)).status).toBe(401);
    expect(e.AI.run).not.toHaveBeenCalled();
  });
  it('takes the answer in both shapes', async () => {
    known(true);
    for (const answer of [
      { choices: [{ message: { content: '```json\n{"items":[]}\n```' } }] },
      { response: { items: [] } },
      { response: '{"items":[]}' },
    ])
      expect(
        await (
          await readSpeech(
            post(good),
            env(async () => answer),
          )
        ).json(),
      ).toEqual({ items: [] });
  });
  it('says so when it cannot', async () => {
    known(true);
    expect(
      (
        await readSpeech(
          post(good),
          env(() => Promise.reject(new Error('limit'))),
        )
      ).status,
    ).toBe(502);
    expect(
      (
        await readSpeech(
          post(good),
          env(async () => ({ response: 'Sorry' })),
        )
      ).status,
    ).toBe(502);
    expect(
      (
        await readSpeech(
          post({ ...good, text: 'a'.repeat(3000) }),
          env(async () => ({})),
        )
      ).status,
    ).toBe(400);
  });
  it('writes a recording down in the chosen language, and only recordings', async () => {
    known(true);
    const sound = (type = 'audio/webm;codecs=opus') =>
      new Request('https://x.example/api/hear?lang=bn', {
        method: 'POST',
        headers: { Authorization: 'Bearer mine', 'Content-Type': type },
        body: new Uint8Array([1, 2, 3]),
      });
    const e = env(async () => ({
      results: { channels: [{ alternatives: [{ transcript: 'কাল পরীক্ষা' }] }] },
    }));
    expect(await (await hearSpeech(sound(), e)).json()).toEqual({ text: 'কাল পরীক্ষা' });
    expect(e.AI.run).toHaveBeenCalledWith(
      EAR,
      expect.objectContaining({ language: 'bn', audio: { body: 'AQID', contentType: 'audio/webm' } }),
    );
    expect((await hearSpeech(sound('text/plain'), e)).status).toBe(400);
    expect(
      (
        await hearSpeech(
          sound(),
          env(async () => ({})),
        )
      ).status,
    ).toBe(502);
    known(false);
    expect((await hearSpeech(sound(), e)).status).toBe(401);
  });
});
it('tells speech from the noise of a room', () => {
  const speaks = voiceIn();
  const room = Array.from({ length: 50 }, () => speaks(0.008));
  expect(room.some(Boolean)).toBe(false);
  expect(speaks(0.08)).toBe(true);
  expect(speaks(0.008)).toBe(false);
});
