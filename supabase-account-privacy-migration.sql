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

alter table public.account_history enable row level security;

drop policy if exists "Authenticated users can view profiles" on public.profiles;
drop policy if exists "Users can view their own profile" on public.profiles;
create policy "Users can view their own profile"
  on public.profiles for select to authenticated using (id = auth.uid());

drop policy if exists "Users can send friend requests" on public.friendships;
create policy "Users can send friend requests"
  on public.friendships for insert to authenticated
  with check (sender_id = auth.uid() and status = 'pending');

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

revoke all on public.account_history from anon, authenticated;
grant select on public.account_history to authenticated;
grant insert (user_id, match_id, opponent_name, result, time_control, end_reason)
  on public.account_history to authenticated;
