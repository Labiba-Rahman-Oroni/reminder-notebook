/**
 * Turns a short recording into text with a speech model on the owner's own Cloudflare account, for people who are
 * signed in. The recording is passed on and kept nowhere. The app listens with Chrome instead when this fails.
 */
import { type Env, member, say } from './member';

export const EAR = '@cf/deepgram/nova-3';
/** In bytes. A minute of speech is about half a megabyte. */
const LONGEST = 4_000_000;

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
type Heard = { results?: { channels?: { alternatives?: { transcript?: string }[] }[] } } | null;

export async function hearSpeech(request: Request, env: Env): Promise<Response> {
  const ai = await member(request, env);
  if (ai instanceof Response) return ai;
  const language = new URL(request.url).searchParams.get('lang') === 'en' ? 'en' : 'bn';
  const contentType = request.headers.get('Content-Type') ?? '';
  if (!/^audio\/\w/.test(contentType)) return say({ trouble: 'audio' }, 400);
  if (Number(request.headers.get('Content-Length') ?? 0) > LONGEST) return say({ trouble: 'long' }, 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > LONGEST) return say({ trouble: 'audio' }, 400);
  try {
    const heard = (await ai.run(EAR, {
      audio: { body: base64(bytes), contentType: contentType.split(';')[0] },
      language,
      punctuate: true,
      // Not to be used to make the model better.
      mip_opt_out: true,
    })) as Heard;
    const text = heard?.results?.channels?.[0]?.alternatives?.[0]?.transcript;
    if (typeof text !== 'string') return say({ trouble: 'failed' }, 502);
    return say({ text });
  } catch (e) {
    // The free amount for today can be used up. The app then listens with Chrome.
    console.error(e);
    return say({ trouble: 'failed' }, 502);
  }
}
