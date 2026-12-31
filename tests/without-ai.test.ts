import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { DEFAULT_PREFS } from '@/data';
import { AI, withoutAi } from '@/lib/ai';
import { polish } from '@/lib/filing';
import { supabase } from '@/lib/sync';
import { dataAt } from './desk';

test('the parts that need a paid key are off unless they are asked for', () => {
  expect(AI).toBe(false);
});

test('without them nothing asks Claude, whatever was saved', () => {
  const prefs = withoutAi(DEFAULT_PREFS);
  expect(prefs).toMatchObject({ autoFile: false, autoWord: false, plan: { guess: false } });
  expect(prefs.features).toMatchObject({ ask: false, meetings: false, plan: true, calendar: true });
  expect(DEFAULT_PREFS.autoFile).toBe(true);
});

test('a new task is sent nowhere', async () => {
  const invoke = vi.spyOn(supabase.functions, 'invoke');
  const data = await dataAt(Date.now());
  const wanted = [{ id: 'new', list: true, tags: true }];
  expect(await polish(wanted, { ...data, prefs: withoutAi(data.prefs) })).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
});
