-- Give someone free access. The person must have signed up first.
-- Supabase -> SQL Editor -> New query -> paste -> change the email and
-- pick ONE option (delete the others) -> Run.

-- Option A: free applications (change 5 to any number). Adds to what they have.
insert into public.billing_accounts (user_id, credits)
select id, 5 from auth.users where email = 'friend@example.com'
on conflict (user_id) do update
set credits = public.billing_accounts.credits + excluded.credits, updated_at = now();

-- Option B: unlimited for a number of days (change 30). Adds to any pass they have.
insert into public.billing_accounts (user_id, pass_expires_at)
select id, now() + interval '30 days' from auth.users where email = 'friend@example.com'
on conflict (user_id) do update
set pass_expires_at = greatest(coalesce(public.billing_accounts.pass_expires_at, now()), now())
                      + interval '30 days',
    updated_at = now();

-- Option C: unlimited forever (family, testers, yourself).
insert into public.billing_accounts (user_id, pass_expires_at)
select id, '2099-12-31' from auth.users where email = 'friend@example.com'
on conflict (user_id) do update
set pass_expires_at = '2099-12-31', updated_at = now();

-- See everyone's balance:
-- select u.email, b.credits, b.free_used, b.pass_expires_at
-- from public.billing_accounts b join auth.users u on u.id = b.user_id
-- order by u.email;
