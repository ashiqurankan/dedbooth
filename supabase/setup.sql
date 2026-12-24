-- DEDBOOTH rooms. Paste this whole file into Supabase > SQL Editor and press Run. Running it again is safe.
--
-- The table holds random codes and times only: no names, no photos. Visitors cannot read it. They can only call the
-- three functions below. join_room gives the secret channel name to the two people who hold a seat and nobody else.

create table if not exists public.booth_rooms (
  id text primary key,
  topic text not null,
  host_token text not null,
  guest_token text,
  guest_seen timestamptz,
  touched timestamptz not null default now()
);
create index if not exists booth_rooms_touched on public.booth_rooms (touched);
alter table public.booth_rooms enable row level security;
revoke all on public.booth_rooms from anon, authenticated;

create or replace function public.booth_code() returns text language sql volatile set search_path = '' as
$$ select replace(gen_random_uuid()::text, '-', '') $$;

-- Opens a room. Also clears out rooms nobody has used for 30 minutes.
create or replace function public.create_room() returns json language plpgsql security definer set search_path = '' as $$
declare r public.booth_rooms;
begin
  delete from public.booth_rooms where touched < now() - interval '30 minutes';
  if (select count(*) from public.booth_rooms) >= 5000 then return json_build_object('error', 'busy'); end if;
  insert into public.booth_rooms (id, topic, host_token) values (public.booth_code(), 'booth-' || public.booth_code(), public.booth_code()) returning * into r;
  return json_build_object('id', r.id, 'token', r.host_token);
end $$;

-- Takes a seat, or keeps it: the app calls this again every 20 seconds. A guest who drops out keeps the seat for 60 seconds.
create or replace function public.join_room(room text, tok text) returns json language plpgsql security definer set search_path = '' as $$
declare r public.booth_rooms;
begin
  select * into r from public.booth_rooms where id = room and touched >= now() - interval '30 minutes' for update;
  if not found then return json_build_object('error', 'gone'); end if;
  if tok = r.host_token then
    update public.booth_rooms set touched = now() where id = room;
    return json_build_object('you', 0, 'token', tok, 'topic', r.topic);
  end if;
  if r.guest_token is null or tok is distinct from r.guest_token then
    if r.guest_token is not null and r.guest_seen > now() - interval '60 seconds' then return json_build_object('error', 'full'); end if;
    r.guest_token := public.booth_code();
  end if;
  update public.booth_rooms set guest_token = r.guest_token, guest_seen = now(), touched = now() where id = room;
  return json_build_object('you', 1, 'token', r.guest_token, 'topic', r.topic);
end $$;

-- A guest who leaves on purpose frees the seat at once.
create or replace function public.leave_room(room text, tok text) returns void language sql security definer set search_path = '' as
$$ update public.booth_rooms set guest_seen = '-infinity' where id = room and guest_token = tok $$;

revoke all on function public.booth_code(), public.create_room(), public.join_room(text, text), public.leave_room(text, text) from public, anon, authenticated;
grant execute on function public.create_room(), public.join_room(text, text), public.leave_room(text, text) to anon, authenticated;
