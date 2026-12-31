import { hearSpeech } from './hear';
import type { Env as Member } from './member';
import { readSpeech } from './understand';

/**
 * Answers every request for which there is no file; wrangler.jsonc names this. The app has one page for all
 * its addresses, but a missing file must not get that page as well. For a moment after an update some files
 * are missing, and a browser would keep the page in place of a script for a year.
 */
type Env = Member & { ASSETS: { fetch: (request: Request) => Promise<Response> } };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { ASSETS } = env;
    const { pathname } = new URL(request.url);
    if (pathname === '/api/understand') return readSpeech(request, env);
    if (pathname === '/api/hear') return hearSpeech(request, env);
    // None of the app's own addresses ends like the name of a file.
    if (/\.\w+$/.test(pathname))
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    return ASSETS.fetch(request);
  },
};
