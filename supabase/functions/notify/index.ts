// Hello Board: sends "New note from Mom" to everyone else's phones and computers.
//
// The app calls this right after it saves a note, with { note_id }. The note
// must be real and only a few minutes old, and each note is announced once, so
// calling this again (or by hand) can't spam anyone.
//
// A GET returns the public VAPID key, which the app needs to sign up for pings.
//
// Secrets to set in Supabase → Edge Functions → Secrets:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY   from `npx web-push generate-vapid-keys`
//   VAPID_SUBJECT                         mailto: plus your email address
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-board-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const publicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const privateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:hello@example.com';
if (publicKey && privateKey) webpush.setVapidDetails(subject, publicKey, privateKey);

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (!publicKey || !privateKey) return reply({ error: 'VAPID keys are not set' }, 503);
  if (req.method === 'GET') return reply({ publicKey });
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);

  const { note_id } = await req.json().catch(() => ({}));
  if (typeof note_id !== 'string') return reply({ error: 'note_id needed' }, 400);

  // Claim the note: only a fresh note that hasn't been announced yet.
  const fresh = new Date(Date.now() - 5 * 60_000).toISOString();
  const { data: note, error } = await db
    .from('notes')
    .update({ notified_at: new Date().toISOString() })
    .eq('id', note_id)
    .is('notified_at', null)
    .gte('created_at', fresh)
    .select('board, author')
    .maybeSingle();
  if (error) return reply({ error: error.message }, 500);
  if (!note) return reply({ sent: 0 });   // unknown, old, or already announced

  const { data: subs } = await db
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('board', note.board)
    .neq('author', note.author);

  const payload = JSON.stringify({ title: `New note from ${note.author}`, tag: note_id });
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86_400 });
      sent++;
    } catch (err) {
      // 404/410: that phone turned notifications off or uninstalled the app.
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      else console.warn('push failed', code, s.endpoint.slice(0, 60));
    }
  }));
  return reply({ sent });
});
