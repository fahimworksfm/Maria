-- Now status, open-when letters, weekly photo prompts, shared calendar and
-- reactions. Run in the Supabase SQL editor. Idempotent.
--
-- Every table is scoped to the couple with the existing current_couple_id()
-- helper. Two of them hide content from your partner until a condition is met;
-- that is enforced here, in row security, not only in the app, because the
-- browser holds a key that can query these tables directly.

-- ---------------------------------------------------------------------------
-- Now status: one short line per person, shown at the top of Thread. It
-- expires on its own; expired rows are simply ignored when read.
-- ---------------------------------------------------------------------------
create table if not exists now_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  couple_id uuid not null references couples(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 80),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table now_status enable row level security;
drop policy if exists "now_status_couple_read" on now_status;
create policy "now_status_couple_read" on now_status for select
  using (couple_id = current_couple_id());
drop policy if exists "now_status_own_write" on now_status;
create policy "now_status_own_write" on now_status for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and couple_id = current_couple_id());

-- ---------------------------------------------------------------------------
-- Open-when letters. The envelope (who, title, when it opens) is visible to
-- both of you; the letter itself lives in a separate table that your partner
-- can only read once it has unlocked. "Open when…" letters (no date) can be
-- opened by the recipient whenever they choose.
-- ---------------------------------------------------------------------------
create table if not exists letters (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references couples(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  -- Exactly one of these says when it may be opened.
  unlock_on date,
  open_when text check (open_when is null or char_length(open_when) <= 120),
  opened_at timestamptz,
  created_at timestamptz not null default now(),
  check ((unlock_on is null) <> (open_when is null))
);
create index if not exists letters_couple_idx on letters(couple_id, created_at desc);
alter table letters enable row level security;
drop policy if exists "letters_couple_read" on letters;
create policy "letters_couple_read" on letters for select
  using (couple_id = current_couple_id());
drop policy if exists "letters_author_insert" on letters;
create policy "letters_author_insert" on letters for insert
  with check (couple_id = current_couple_id() and author_id = auth.uid());
drop policy if exists "letters_author_delete" on letters;
create policy "letters_author_delete" on letters for delete
  using (couple_id = current_couple_id() and author_id = auth.uid());
-- The recipient marks a letter opened, and that is the only change anyone can
-- make: row security picks *which rows* can be updated, and the column grant
-- below limits updates to opened_at.
drop policy if exists "letters_recipient_open" on letters;
create policy "letters_recipient_open" on letters for update
  using (couple_id = current_couple_id() and author_id <> auth.uid())
  with check (couple_id = current_couple_id() and author_id <> auth.uid());
revoke update on letters from authenticated, anon;
grant update (opened_at) on letters to authenticated;

create table if not exists letter_bodies (
  letter_id uuid primary key references letters(id) on delete cascade,
  body text not null check (char_length(body) <= 10000),
  media_url text
);
alter table letter_bodies enable row level security;
drop policy if exists "letter_bodies_read" on letter_bodies;
create policy "letter_bodies_read" on letter_bodies for select
  using (exists (
    select 1 from letters l
    where l.id = letter_bodies.letter_id
      and l.couple_id = current_couple_id()
      and (
        l.author_id = auth.uid()
        or l.open_when is not null
        or l.unlock_on <= current_date
      )
  ));
drop policy if exists "letter_bodies_author_write" on letter_bodies;
create policy "letter_bodies_author_write" on letter_bodies for all
  using (exists (select 1 from letters l where l.id = letter_bodies.letter_id and l.author_id = auth.uid()))
  with check (exists (select 1 from letters l where l.id = letter_bodies.letter_id and l.author_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- Weekly photo prompts: both photograph the same thing; each sees the other's
-- photo only after posting their own.
-- ---------------------------------------------------------------------------
create table if not exists photo_prompts (
  couple_id uuid not null references couples(id) on delete cascade,
  week_of date not null,
  prompt text not null,
  primary key (couple_id, week_of)
);
alter table photo_prompts enable row level security;
drop policy if exists "photo_prompts_couple_all" on photo_prompts;
create policy "photo_prompts_couple_all" on photo_prompts for all
  using (couple_id = current_couple_id())
  with check (couple_id = current_couple_id());

create table if not exists photo_prompt_entries (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references couples(id) on delete cascade,
  week_of date not null,
  author_id uuid not null references auth.users(id) on delete cascade,
  media_url text not null,
  caption text check (caption is null or char_length(caption) <= 200),
  created_at timestamptz not null default now(),
  unique (couple_id, week_of, author_id)
);
alter table photo_prompt_entries enable row level security;
-- Security definer, so the check below can look at your own entry without the
-- policy recursing into itself.
create or replace function has_photo_entry(p_couple uuid, p_week date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from photo_prompt_entries
    where couple_id = p_couple and week_of = p_week and author_id = auth.uid()
  )
$$;
drop policy if exists "photo_entries_read" on photo_prompt_entries;
create policy "photo_entries_read" on photo_prompt_entries for select
  using (
    couple_id = current_couple_id()
    and (author_id = auth.uid() or has_photo_entry(couple_id, week_of))
  );
drop policy if exists "photo_entries_own_write" on photo_prompt_entries;
create policy "photo_entries_own_write" on photo_prompt_entries for all
  using (author_id = auth.uid())
  with check (author_id = auth.uid() and couple_id = current_couple_id());

-- ---------------------------------------------------------------------------
-- Shared calendar strip: what each of you has on, day by day.
-- ---------------------------------------------------------------------------
create table if not exists calendar_entries (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references couples(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  on_date date not null,
  kind text not null check (kind in ('work', 'travel', 'free', 'busy')),
  note text check (note is null or char_length(note) <= 80),
  unique (user_id, on_date)
);
create index if not exists calendar_couple_idx on calendar_entries(couple_id, on_date);
alter table calendar_entries enable row level security;
drop policy if exists "calendar_couple_read" on calendar_entries;
create policy "calendar_couple_read" on calendar_entries for select
  using (couple_id = current_couple_id());
drop policy if exists "calendar_own_write" on calendar_entries;
create policy "calendar_own_write" on calendar_entries for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and couple_id = current_couple_id());

-- ---------------------------------------------------------------------------
-- Reactions: one per person per thing, on anything that has an id.
-- ---------------------------------------------------------------------------
create table if not exists reactions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references couples(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in (
    'memory', 'journal', 'gratitude', 'pulse', 'bucket', 'watch', 'song', 'letter', 'photo_prompt'
  )),
  target_id text not null,
  emoji text not null check (char_length(emoji) between 1 and 8),
  created_at timestamptz not null default now(),
  unique (user_id, target_type, target_id)
);
create index if not exists reactions_target_idx on reactions(couple_id, target_type, target_id);
alter table reactions enable row level security;
drop policy if exists "reactions_couple_read" on reactions;
create policy "reactions_couple_read" on reactions for select
  using (couple_id = current_couple_id());
drop policy if exists "reactions_own_write" on reactions;
create policy "reactions_own_write" on reactions for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and couple_id = current_couple_id());

-- Live updates for the things that change while you watch.
do $$
declare t text;
begin
  foreach t in array array['now_status', 'reactions', 'photo_prompt_entries'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
