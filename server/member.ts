/** What the parts of this server that cost something share: they work only for someone who is signed in. */
export type Env = {
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  SUPABASE_URL?: string;
  SUPABASE_KEY?: string;
};
export const say = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

/** The AI for a request of someone signed in, or the answer that refuses it. */
export async function member(request: Request, env: Env): Promise<NonNullable<Env['AI']> | Response> {
  if (request.method !== 'POST') return say({ trouble: 'method' }, 405);
  if (!env.AI || !env.SUPABASE_URL || !env.SUPABASE_KEY) return say({ trouble: 'off' }, 503);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return say({ trouble: 'signed-out' }, 401);
  const who = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { authorization, apikey: env.SUPABASE_KEY },
  });
  await who.body?.cancel();
  return who.ok ? env.AI : say({ trouble: 'signed-out' }, 401);
}
