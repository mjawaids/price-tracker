// POST /api/paddle: Paddle's webhook. It only passes the raw body and its signature on to
// the database, where spendless.paddle_event() checks the signature against a secret kept
// in Supabase Vault and records the subscription. So this function holds no secret and
// needs none: it uses the same public key as the app. Nothing is stored or logged here.
//
// In Paddle the destination is the site's own netlify.app address (docs/deployment.md,
// "SpendLess Pro"): Cloudflare in front of the public domain refuses some servers.
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../supabase-public.ts';

const MAX_BODY = 256 * 1024;

const answer = (status: number, text: string) =>
  new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export default async (request: Request) => {
  if (request.method !== 'POST') return answer(405, 'POST only');
  const signature = request.headers.get('paddle-signature');
  if (!signature || signature.length > 1000) return answer(401, 'No signature');
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return answer(503, 'Not set up');
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return answer(413, 'Too big');
  const body = await request.text();
  if (body.length > MAX_BODY) return answer(413, 'Too big');

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/paddle_event`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        // The older anon key is a JWT and goes here too; the newer publishable key doesn't.
        ...(SUPABASE_ANON_KEY.startsWith('eyJ') ? { authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
        'content-type': 'application/json',
        'content-profile': 'spendless_test', // sandbox branch
      },
      body: JSON.stringify({ p_body: body, p_signature: signature }),
    });
    if (res.ok) return answer(200, String(await res.json()));
    // 401 = bad signature, 503 = the secret isn't in Vault yet. Anything but 2xx makes
    // Paddle try again later.
    return answer(res.status === 401 || res.status === 503 ? res.status : 502, 'Not recorded');
  } catch {
    return answer(502, 'Not recorded');
  }
};

export const config = { path: '/api/paddle' };
