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

-- Security: only your family's key opens your family's board.
alter table public.notes enable row level security;

drop policy if exists "family reads its board"   on public.notes;
drop policy if exists "family adds to its board" on public.notes;
drop policy if exists "family edits its board"   on public.notes;
drop policy if exists "family clears its board"  on public.notes;

create policy "family reads its board" on public.notes
  for select to anon
  using (length(board) >= 20 and board = public.request_board_key());

create policy "family adds to its board" on public.notes
  for insert to anon
  with check (length(board) >= 20 and board = public.request_board_key());

create policy "family edits its board" on public.notes
  for update to anon
  using (length(board) >= 20 and board = public.request_board_key())
  with check (board = public.request_board_key());

create policy "family clears its board" on public.notes
  for delete to anon
  using (length(board) >= 20 and board = public.request_board_key());

grant select, insert, update, delete on public.notes to anon;
