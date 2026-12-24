import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

let db: PGlite;
const sql = readFileSync('supabase/setup.sql', 'utf8');
/** As a visitor: the anon role, which is all the publishable key gives. */
const call = (q: string, a: unknown[] = []) => db.transaction(async t => { await t.exec('set local role anon'); return (await t.query<{ v: any }>(`select ${q} as v`, a)).rows[0].v; });
const open = () => call('public.create_room()'), join = (id: string, tok = '') => call('public.join_room($1, $2)', [id, tok]);
beforeAll(async () => { db = new PGlite(); await db.exec('create role anon; create role authenticated;'); await db.exec(sql); await db.exec(sql); }, 30000);

describe('Supabase rooms', () => {
  it('seats two people on the same channel and turns away a third without telling them its name', async () => {
    const r = await open(), h = await join(r.id, r.token), g = await join(r.id);
    expect([h.you, g.you]).toEqual([0, 1]); expect(g.topic).toBe(h.topic); expect(g.token).not.toBe(r.token);
    expect(await join(r.id)).toEqual({ error: 'full' }); expect(await join(r.id, g.token)).toEqual(g); expect(await join('nope')).toEqual({ error: 'gone' });
  });
  it('frees the seat when the guest leaves, or 60 seconds after they vanish', async () => {
    const r = await open(), g = await join(r.id); await call('public.leave_room($1, $2)', [r.id, 'wrong']); expect(await join(r.id)).toEqual({ error: 'full' });
    await call('public.leave_room($1, $2)', [r.id, g.token]); const g2 = await join(r.id); expect(g2.you).toBe(1); expect(await join(r.id, g.token)).toEqual({ error: 'full' });
    await db.query(`update booth_rooms set guest_seen = now() - interval '61 seconds' where id = $1`, [r.id]); expect((await join(r.id)).you).toBe(1);
  });
  it('closes idle rooms and deletes them later', async () => {
    const r = await open(); await db.query(`update booth_rooms set touched = now() - interval '31 minutes' where id = $1`, [r.id]);
    expect(await join(r.id, r.token)).toEqual({ error: 'gone' }); await open(); expect((await db.query('select 1 from booth_rooms where id = $1', [r.id])).rows.length).toBe(0);
  });
  it('hides the table from visitors', async () => {
    await expect(call('(select count(*) from public.booth_rooms)')).rejects.toThrow(/permission denied/); await expect(call('public.booth_code()')).rejects.toThrow(/permission denied/);
  });
});
