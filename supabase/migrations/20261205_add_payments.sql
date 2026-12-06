-- Payments: each user's balance (free application, credits, 30-day pass),
-- their purchases, and the applications they have unlocked.
-- Safe to run more than once.
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.
--
-- Only the server (with the secret key) changes these tables, through the
-- functions below. Users can read their own balance and purchases.

create table if not exists public.billing_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  credits integer not null default 0 check (credits >= 0),
  free_used boolean not null default false,
  pass_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.purchases (
  stripe_session_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  plan text not null,
  credits integer not null default 0,
  pass_days integer not null default 0,
  amount_cents integer,
  currency text,
  created_at timestamptz not null default now()
);

create index if not exists purchases_user_id_idx on public.purchases (user_id);

-- One row per application the user has started. Every AI step for that
-- application checks it, up to a fair-use number of AI requests.
create table if not exists public.application_unlocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('free', 'credit', 'pass')),
  uses integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists application_unlocks_user_id_idx
  on public.application_unlocks (user_id);

alter table public.billing_accounts enable row level security;
alter table public.purchases enable row level security;
alter table public.application_unlocks enable row level security;

drop policy if exists "Users can read their own balance" on public.billing_accounts;
create policy "Users can read their own balance"
  on public.billing_accounts for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can read their own purchases" on public.purchases;
create policy "Users can read their own purchases"
  on public.purchases for select
  to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.billing_accounts, public.purchases, public.application_unlocks
  from anon, authenticated;
grant select on public.billing_accounts, public.purchases to authenticated;

-- Starts a new application: uses an active pass, else the free application,
-- else one credit. Returns {"unlockId", "source"}, or null when the user has
-- nothing left.
create or replace function public.start_application(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  account public.billing_accounts;
  chosen text;
  new_id uuid;
begin
  insert into public.billing_accounts (user_id)
  values (p_user)
  on conflict (user_id) do nothing;

  select * into account
  from public.billing_accounts
  where user_id = p_user
  for update;

  if account.pass_expires_at is not null and account.pass_expires_at > now() then
    chosen := 'pass';
  elsif not account.free_used then
    chosen := 'free';
    update public.billing_accounts
    set free_used = true, updated_at = now()
    where user_id = p_user;
  elsif account.credits > 0 then
    chosen := 'credit';
    update public.billing_accounts
    set credits = credits - 1, updated_at = now()
    where user_id = p_user;
  else
    return null;
  end if;

  insert into public.application_unlocks (user_id, source)
  values (p_user, chosen)
  returning id into new_id;

  return jsonb_build_object('unlockId', new_id, 'source', chosen);
end;
$$;

-- Counts one AI request against an unlocked application. False when the
-- application isn't this user's or has reached the fair-use limit.
create or replace function public.use_application(
  p_user uuid,
  p_unlock uuid,
  p_max_uses integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.application_unlocks
  set uses = uses + 1
  where id = p_unlock and user_id = p_user and uses < p_max_uses;

  return found;
end;
$$;

-- Adds a paid purchase to the user's balance exactly once per Stripe
-- checkout session. Returns true the first time, false if already added.
create or replace function public.grant_purchase(
  p_session text,
  p_user uuid,
  p_plan text,
  p_credits integer,
  p_days integer,
  p_amount integer,
  p_currency text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.purchases
    (stripe_session_id, user_id, plan, credits, pass_days, amount_cents, currency)
  values
    (p_session, p_user, p_plan, p_credits, p_days, p_amount, p_currency)
  on conflict (stripe_session_id) do nothing;

  if not found then
    return false;
  end if;

  insert into public.billing_accounts (user_id)
  values (p_user)
  on conflict (user_id) do nothing;

  update public.billing_accounts
  set
    credits = credits + p_credits,
    pass_expires_at = case
      when p_days > 0 then
        greatest(coalesce(pass_expires_at, now()), now())
        + make_interval(days => p_days)
      else pass_expires_at
    end,
    updated_at = now()
  where user_id = p_user;

  return true;
end;
$$;

revoke all on function public.start_application(uuid) from public, anon, authenticated;
revoke all on function public.use_application(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.grant_purchase(text, uuid, text, integer, integer, integer, text)
  from public, anon, authenticated;

grant execute on function public.start_application(uuid) to service_role;
grant execute on function public.use_application(uuid, uuid, integer) to service_role;
grant execute on function public.grant_purchase(text, uuid, text, integer, integer, integer, text)
  to service_role;
