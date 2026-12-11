-- GAGAN HQ · Phase 1
-- Clean-install schema for a NEW Supabase project.
-- Run once in Supabase SQL Editor.
--
-- IMPORTANT:
-- 1. Create your own account first after running this schema.
-- 2. Promote your account to Controller using the final UPDATE below.
-- 3. Then disable public sign-ups in Supabase Auth settings.
-- 4. Invite members through Supabase Auth (or a future Controller invite workflow).
--
-- This script intentionally does not DROP existing tables or data.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  bio text default '',
  avatar_url text,
  status text not null default 'active'
    check (status in ('active', 'suspended')),
  is_controller boolean not null default false,
  permissions text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  category text not null default 'custom'
);

create table public.member_roles (
  member_id uuid references public.profiles(id) on delete cascade,
  role_id uuid references public.roles(id) on delete cascade,
  primary key (member_id, role_id)
);

insert into public.roles(name, category) values
  ('Lead Singer','musical'),
  ('Vocalist','musical'),
  ('Guitarist','musical'),
  ('Bassist','musical'),
  ('Drummer','musical'),
  ('Percussionist','musical'),
  ('Keyboardist','musical'),
  ('Pianist','musical'),
  ('Violinist','musical'),
  ('Sound Engineer','technical'),
  ('Audio Engineer','technical'),
  ('Drum Technician','technical'),
  ('Guitar Technician','technical'),
  ('Lighting Technician','technical'),
  ('Stage Manager','technical'),
  ('Music Producer','technical'),
  ('Recording Engineer','technical'),
  ('Road Manager','technical')
on conflict (name) do nothing;

create or replace function public.is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.status = 'active'
     from public.profiles p
     where p.id = (select auth.uid())),
    false
  );
$$;

create or replace function public.is_controller()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_controller and p.status = 'active'
     from public.profiles p
     where p.id = (select auth.uid())),
    false
  );
$$;

-- Create a profile automatically whenever Supabase Auth creates a user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Backfill profiles if any Auth users already exist.
insert into public.profiles (id, email)
select u.id, u.email
from auth.users u
on conflict (id) do nothing;

-- Prevent members from changing their own status, Controller flag or permissions.
create or replace function public.guard_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and not public.is_controller()
     and (
       new.status is distinct from old.status
       or new.is_controller is distinct from old.is_controller
       or new.permissions is distinct from old.permissions
     )
  then
    raise exception 'Not allowed to change protected profile fields';
  end if;

  return new;
end;
$$;

create trigger guard_profile
before update on public.profiles
for each row execute procedure public.guard_profile();

-- Enable RLS on all application tables.
alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.member_roles enable row level security;

-- Profiles: members see only their own profile; Controller can see all.
create policy profiles_select_own_or_controller
on public.profiles
for select
to authenticated
using (id = (select auth.uid()) or (select public.is_controller()));

create policy profiles_update_own_or_controller
on public.profiles
for update
to authenticated
using (id = (select auth.uid()) or (select public.is_controller()))
with check (id = (select auth.uid()) or (select public.is_controller()));

create policy profiles_delete_controller_only
on public.profiles
for delete
to authenticated
using ((select public.is_controller()));

-- Roles: active members can view roles; only Controller can manage them.
create policy roles_select_active
on public.roles
for select
to authenticated
using ((select public.is_active()));

create policy roles_manage_controller
on public.roles
for all
to authenticated
using ((select public.is_controller()))
with check ((select public.is_controller()));

-- Member-role assignments: members can see assignments; only Controller can manage.
create policy member_roles_select_active
on public.member_roles
for select
to authenticated
using ((select public.is_active()));

create policy member_roles_manage_controller
on public.member_roles
for all
to authenticated
using ((select public.is_controller()))
with check ((select public.is_controller()));

-- Private avatar bucket. Store each user's avatar under:
-- <auth-user-uuid>/<filename>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  false,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 2097152,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

create policy avatars_insert_own_folder
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy avatars_select_own_folder
on storage.objects
for select
to authenticated
using (
  bucket_id = 'avatars'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.is_controller())
  )
);

create policy avatars_update_own_folder
on storage.objects
for update
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy avatars_delete_own_folder
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'avatars'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.is_controller())
  )
);

-- AFTER creating your own account, replace the email and run this statement
-- separately to promote yourself to Controller:
-- update public.profiles
-- set is_controller = true
-- where email = 'vaishnav.cvv240888@cvv.ac.in';
