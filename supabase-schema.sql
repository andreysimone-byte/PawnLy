create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null,
  wins integer not null default 0 check (wins >= 0),
  losses integer not null default 0 check (losses >= 0),
  draws integer not null default 0 check (draws >= 0),
  rating integer not null default 1200 check (rating >= 0),
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create unique index if not exists friendships_unique_pair
  on public.friendships (least(sender_id, recipient_id), greatest(sender_id, recipient_id));

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  white_id uuid not null references public.profiles (id) on delete cascade,
  black_id uuid not null references public.profiles (id) on delete cascade,
  time_control integer not null default 600 check (time_control >= 0),
  status text not null default 'pending' check (status in ('pending', 'playing', 'finished', 'declined')),
  fen text not null default 'start',
  white_clock integer not null default 600 check (white_clock >= 0),
  black_clock integer not null default 600 check (black_clock >= 0),
  turn text not null default 'w' check (turn in ('w', 'b')),
  winner_id uuid references public.profiles (id) on delete set null,
  result text check (result in ('white', 'black', 'draw')),
  end_reason text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (white_id <> black_id)
);

create table if not exists public.account_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  match_id uuid references public.matches (id) on delete set null,
  opponent_name text not null,
  result text not null check (result in ('win', 'loss', 'draw')),
  time_control integer not null check (time_control >= 0),
  end_reason text,
  played_at timestamptz not null default now(),
  unique (user_id, match_id)
);

create table if not exists public.match_messages (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.matches (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  content text not null check (char_length(content) between 1 and 300),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.matches enable row level security;
alter table public.account_history enable row level security;
alter table public.match_messages enable row level security;

drop policy if exists "Authenticated users can view profiles" on public.profiles;
drop policy if exists "Users can view their own profile" on public.profiles;
create policy "Users can view their own profile"
  on public.profiles for select to authenticated using (id = auth.uid());

drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile"
  on public.profiles for insert to authenticated with check (id = auth.uid());

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create or replace function public.create_pawnly_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_username text;
  new_display_name text;
begin
  new_username := lower(regexp_replace(
    coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)),
    '[^a-zA-Z0-9_]', '', 'g'
  ));
  new_display_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    new_username
  );

  insert into public.profiles (id, username, display_name)
  values (new.id, new_username, new_display_name);
  return new;
end;
$$;

drop trigger if exists create_pawnly_profile_after_signup on auth.users;
create trigger create_pawnly_profile_after_signup
  after insert on auth.users
  for each row execute procedure public.create_pawnly_profile();

drop policy if exists "Users can view their friend requests" on public.friendships;
create policy "Users can view their friend requests"
  on public.friendships for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

drop policy if exists "Users can send friend requests" on public.friendships;
create policy "Users can send friend requests"
  on public.friendships for insert to authenticated
  with check (sender_id = auth.uid() and status = 'pending');

drop policy if exists "Recipients can respond to friend requests" on public.friendships;
create policy "Recipients can respond to friend requests"
  on public.friendships for update to authenticated
  using (recipient_id = auth.uid() and status = 'pending')
  with check (recipient_id = auth.uid() and status in ('accepted', 'declined'));

drop policy if exists "Users can view their own account history" on public.account_history;
create policy "Users can view their own account history"
  on public.account_history for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can add to their own account history" on public.account_history;
create policy "Users can add to their own account history"
  on public.account_history for insert to authenticated
  with check (
    user_id = auth.uid()
    and (
      match_id is null
      or exists (
        select 1 from public.matches m
        where m.id = match_id and (m.white_id = auth.uid() or m.black_id = auth.uid())
      )
    )
  );

create or replace function public.search_pawnly_profiles(search_username text)
returns table (id uuid, username text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.username
  from public.profiles p
  where auth.uid() is not null
    and p.id <> auth.uid()
    and p.username = lower(trim(search_username))
  limit 1
$$;

create or replace function public.get_pawnly_related_profiles()
returns table (id uuid, username text, display_name text, last_seen_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.username, p.display_name, p.last_seen_at
  from public.profiles p
  where auth.uid() is not null
    and p.id <> auth.uid()
    and exists (
      select 1
      from public.friendships f
      where f.status in ('accepted', 'pending')
        and (
          (f.sender_id = auth.uid() and f.recipient_id = p.id)
          or (f.recipient_id = auth.uid() and f.sender_id = p.id)
        )
    )
$$;

create or replace function public.get_pawnly_match_player_profile(target_user_id uuid, match_id uuid)
returns table (id uuid, username text, display_name text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.username, p.display_name
  from public.profiles p
  where auth.uid() is not null
    and p.id = target_user_id
    and p.id <> auth.uid()
    and exists (
      select 1
      from public.matches m
      where m.id = match_id
        and auth.uid() in (m.white_id, m.black_id)
        and target_user_id in (m.white_id, m.black_id)
    )
$$;

revoke all on function public.search_pawnly_profiles(text) from public, anon, authenticated;
revoke all on function public.get_pawnly_related_profiles() from public, anon, authenticated;
revoke all on function public.get_pawnly_match_player_profile(uuid, uuid) from public, anon, authenticated;
grant execute on function public.search_pawnly_profiles(text) to authenticated;
grant execute on function public.get_pawnly_related_profiles() to authenticated;
grant execute on function public.get_pawnly_match_player_profile(uuid, uuid) to authenticated;

drop policy if exists "Match participants can view matches" on public.matches;
create policy "Match participants can view matches"
  on public.matches for select to authenticated
  using (white_id = auth.uid() or black_id = auth.uid());

drop policy if exists "Users can challenge accepted friends" on public.matches;
create policy "Users can challenge accepted friends"
  on public.matches for insert to authenticated
  with check (
    white_id = auth.uid()
    and status = 'pending'
    and fen = 'start'
    and exists (
      select 1
      from public.friendships f
      where f.status = 'accepted'
        and (
          (f.sender_id = auth.uid() and f.recipient_id = black_id)
          or (f.recipient_id = auth.uid() and f.sender_id = black_id)
        )
    )
  );

drop policy if exists "Match participants can update matches" on public.matches;
create policy "Match participants can update matches"
  on public.matches for update to authenticated
  using (white_id = auth.uid() or black_id = auth.uid())
  with check (white_id = auth.uid() or black_id = auth.uid());

drop policy if exists "Match participants can read chat" on public.match_messages;
create policy "Match participants can read chat"
  on public.match_messages for select to authenticated
  using (
    exists (
      select 1 from public.matches m
      where m.id = match_id and (m.white_id = auth.uid() or m.black_id = auth.uid())
    )
  );

drop policy if exists "Match participants can send chat" on public.match_messages;
create policy "Match participants can send chat"
  on public.match_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.matches m
      where m.id = match_id
        and m.status = 'playing'
        and (m.white_id = auth.uid() or m.black_id = auth.uid())
    )
  );

revoke all on public.profiles, public.friendships, public.matches, public.account_history, public.match_messages
  from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name, wins, losses, draws, rating, last_seen_at)
  on public.profiles to authenticated;
grant select on public.friendships to authenticated;
grant insert (sender_id, recipient_id) on public.friendships to authenticated;
grant update (status) on public.friendships to authenticated;
grant select on public.matches to authenticated;
grant insert (white_id, black_id, time_control, white_clock, black_clock)
  on public.matches to authenticated;
grant update (fen, white_clock, black_clock, turn, status, winner_id, result, end_reason, updated_at)
  on public.matches to authenticated;
grant select on public.account_history to authenticated;
grant insert (user_id, match_id, opponent_name, result, time_control, end_reason)
  on public.account_history to authenticated;
grant select on public.match_messages to authenticated;
grant insert (match_id, sender_id, content) on public.match_messages to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      execute 'alter publication supabase_realtime add table public.matches';
    exception when duplicate_object then
      null;
    end;
    begin
      execute 'alter publication supabase_realtime add table public.match_messages';
    exception when duplicate_object then
      null;
    end;
  end if;
end;
$$;
