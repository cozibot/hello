-- Hello Board: shared notes table.
-- Paste this whole file into Supabase → SQL Editor → Run. It's safe to run again.
--
-- How the family key works: the app sends your family's secret key in an
-- "x-board-key" header with every request. Row Level Security only lets a
-- request see or change notes whose `board` column matches that key, so
-- anyone without the key sees an empty table.

create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  board       text not null,
  author      text not null check (char_length(author) between 1 and 20),
  text        text not null check (char_length(text) between 1 and 280),
  color       text not null default 'yellow',
  x           real not null default 10,   -- percent across the board
  y           real not null default 10,   -- percent down the board
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists notes_board_idx on public.notes (board);

-- The family key sent with this request ('' if none).
create or replace function public.request_board_key()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('request.headers', true)::json ->> 'x-board-key', '')
$$;

-- Keep updated_at honest.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists notes_touch on public.notes;
create trigger notes_touch before update on public.notes
  for each row execute function public.touch_updated_at();

-- Allowed boards: only family phrases listed here can be used at all, so
-- strangers can't invent their own phrase and use your database as theirs.
-- Add your phrase once, in the SQL Editor:
--   insert into public.boards (key) values ('your-family-phrase');
-- This table has no rules for the app, so it's invisible to the app; only
-- you (in the Supabase dashboard) can read or change it.
create table if not exists public.boards (
  key         text primary key check (length(key) >= 20),
  created_at  timestamptz not null default now()
);
alter table public.boards enable row level security;
revoke all on public.boards from anon, authenticated;

-- True when the request's family key is on the allowed list.
create or replace function public.request_board_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.boards b
    where b.key = coalesce(current_setting('request.headers', true)::json ->> 'x-board-key', '')
  )
$$;
revoke all on function public.request_board_allowed() from public;
grant execute on function public.request_board_allowed() to anon;

-- Lets the welcome card check a typed family phrase before saving it.
create or replace function public.board_is_allowed()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.request_board_allowed()
$$;
revoke all on function public.board_is_allowed() from public;
grant execute on function public.board_is_allowed() to anon;

-- Security: only your family's key opens your family's board.
alter table public.notes enable row level security;

drop policy if exists "family reads its board"   on public.notes;
drop policy if exists "family adds to its board" on public.notes;
drop policy if exists "family edits its board"   on public.notes;
drop policy if exists "family clears its board"  on public.notes;

create policy "family reads its board" on public.notes
  for select to anon
  using (public.request_board_allowed() and board = public.request_board_key());

create policy "family adds to its board" on public.notes
  for insert to anon
  with check (public.request_board_allowed() and board = public.request_board_key());

create policy "family edits its board" on public.notes
  for update to anon
  using (public.request_board_allowed() and board = public.request_board_key())
  with check (board = public.request_board_key());

create policy "family clears its board" on public.notes
  for delete to anon
  using (public.request_board_allowed() and board = public.request_board_key());

grant select, insert, update, delete on public.notes to anon;

-- ---------------------------------------------------------------------------
-- Emoji reactions: one row per person, per emoji, per note.
-- Same family-phrase lock as notes; reactions vanish with their note.

create table if not exists public.reactions (
  note_id     uuid not null references public.notes (id) on delete cascade,
  board       text not null,
  author      text not null check (char_length(author) between 1 and 20),
  emoji       text not null check (char_length(emoji) between 1 and 16),
  created_at  timestamptz not null default now(),
  primary key (note_id, author, emoji)
);

create index if not exists reactions_board_idx on public.reactions (board);

alter table public.reactions enable row level security;

drop policy if exists "family sees reactions"   on public.reactions;
drop policy if exists "family adds reactions"   on public.reactions;
drop policy if exists "family removes reactions" on public.reactions;

create policy "family sees reactions" on public.reactions
  for select to anon
  using (public.request_board_allowed() and board = public.request_board_key());

create policy "family adds reactions" on public.reactions
  for insert to anon
  with check (
    public.request_board_allowed()
    and board = public.request_board_key()
    and exists (select 1 from public.notes n where n.id = note_id and n.board = board)
  );

create policy "family removes reactions" on public.reactions
  for delete to anon
  using (public.request_board_allowed() and board = public.request_board_key());

grant select, insert, delete on public.reactions to anon;

-- ---------------------------------------------------------------------------
-- Notifications: one row per phone or computer that said "notify me".
-- Nobody can read this table through the app. The app signs up or stops
-- through the two functions below; only the "notify" Edge Function reads it,
-- with the service key that lives inside Supabase.

alter table public.notes add column if not exists notified_at timestamptz;

create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  board       text not null,
  author      text not null check (char_length(author) between 1 and 20),
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);

create index if not exists push_subscriptions_board_idx on public.push_subscriptions (board);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- Sign this device up (or refresh it) for the request's family board.
create or replace function public.save_push(p_endpoint text, p_author text, p_p256dh text, p_auth text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.request_board_allowed() then return false; end if;
  insert into public.push_subscriptions (endpoint, board, author, p256dh, auth)
  values (p_endpoint, public.request_board_key(), p_author, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set board = excluded.board, author = excluded.author,
        p256dh = excluded.p256dh, auth = excluded.auth;
  return true;
end;
$$;
revoke all on function public.save_push(text, text, text, text) from public;
grant execute on function public.save_push(text, text, text, text) to anon;

-- Stop pinging this device.
create or replace function public.forget_push(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions
  where endpoint = p_endpoint and board = public.request_board_key();
$$;
revoke all on function public.forget_push(text) from public;
grant execute on function public.forget_push(text) to anon;
