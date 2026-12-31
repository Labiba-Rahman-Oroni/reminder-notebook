import type { Prefs } from '@/data';

/**
 * Whether the parts that ask Claude are in the app. They need a paid Anthropic key and their own server functions, so
 * they are off unless VITE_AI=on is set in .env. Speech does not belong to them: a free model on
 * Cloudflare reads it (reader.ts), or the rules on the device do.
 */
export const AI: boolean = import.meta.env.VITE_AI === 'on';

/** The settings with everything that asks Claude switched off, whatever was saved. What was saved stays as it is. */
export const withoutAi = (prefs: Prefs): Prefs => ({
  ...prefs,
  autoFile: false,
  autoWord: false,
  features: { ...prefs.features, ask: false, meetings: false },
  plan: { ...prefs.plan, guess: false },
});
