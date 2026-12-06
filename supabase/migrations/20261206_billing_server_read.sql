-- Lets the server (secret key) read balances. Newer Supabase projects don't
-- give the server role access to new tables automatically.
-- Safe to run more than once.
grant select on public.billing_accounts to service_role;
grant select on public.purchases to service_role;
