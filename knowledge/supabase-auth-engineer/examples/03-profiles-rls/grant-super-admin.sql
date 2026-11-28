-- Make one account super_admin. Only the project owner runs this, in the Supabase dashboard's SQL editor
-- (it runs as the database owner, which the API roles never are). Replace the placeholder with the
-- owner's sign-in email; never commit a real address.
update public.profiles
set role = 'super_admin'
where id = (select id from auth.users where email = 'OWNER_EMAIL_PLACEHOLDER');

-- To remove it again:
-- update public.profiles set role = 'user' where id = (select id from auth.users where email = 'OWNER_EMAIL_PLACEHOLDER');
