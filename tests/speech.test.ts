import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listen, PATIENCE, PAUSE } from '@/lib/speech';

class Fake {
  static all: Fake[] = [];
  lang = '';
  continuous = false;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    Fake.all.push(this);
  }
  start() {}
  abort() {}
  hear(...parts: string[]) {
    this.onresult?.({ resultIndex: 0, results: parts.map((transcript) => [{ transcript }]) });
  }
}
const on = { words: vi.fn(), end: vi.fn(), trouble: vi.fn() };
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('webkitSpeechRecognition', Fake);
  Fake.all = [];
  Object.values(on).forEach((f) => f.mockClear());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('goes on after a sentence, as a phone stops there, and ends at a pause', () => {
  listen('bn', on);
  expect(Fake.all[0]!.lang).toBe('bn-BD');
  Fake.all[0]!.hear('পরশু আমার পরীক্ষা আছে');
  Fake.all[0]!.onend!();
  vi.advanceTimersByTime(PAUSE - 100);
  Fake.all[1]!.hear('স্যার বলেছে');
  vi.advanceTimersByTime(PAUSE - 100);
  expect(on.end).not.toHaveBeenCalled();
  vi.advanceTimersByTime(100);
  expect(on.end).toHaveBeenCalledExactlyOnceWith('পরশু আমার পরীক্ষা আছে স্যার বলেছে');
});
it('does not repeat words that a phone sends again with every new one', () => {
  const ear = listen('en', on);
  Fake.all[0]!.hear('I have', 'I have an exam', 'I have an exam tomorrow');
  ear.finish();
  expect(on.end).toHaveBeenCalledExactlyOnceWith('I have an exam tomorrow');
});
it('says what is wrong', async () => {
  listen('en', on);
  Fake.all[0]!.onerror!({ error: 'not-allowed' });
  expect(on.trouble).toHaveBeenLastCalledWith('blocked');
  listen('en', on);
  vi.advanceTimersByTime(PATIENCE);
  expect(on.trouble).toHaveBeenLastCalledWith('silent');
  vi.unstubAllGlobals();
  listen('en', on);
  await Promise.resolve();
  expect(on.trouble).toHaveBeenLastCalledWith('unsupported');
});
