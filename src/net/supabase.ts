/** Set both when hosting on Vercel + Supabase. Without them the app talks to the Node server in server/. */
const url = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, ''), key = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
export const supabase = url && key ? { url, key } : null;

/** Call one of the functions in supabase/setup.sql. */
export async function rpc(name: 'create_room' | 'join_room' | 'leave_room', args: object = {}): Promise<any> {
  const r = await fetch(`${supabase!.url}/rest/v1/rpc/${name}`, { method: 'POST', keepalive: true, headers: { apikey: supabase!.key, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.status === 204 ? null : r.json();
}
