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
