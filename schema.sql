-- GAGAN HQ · Phase 1 (simple). Supabase → SQL Editor → Run. Safe to re-run.
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists audit_login on auth.sessions;
drop table if exists public.audit_log, public.member_roles, public.roles, public.profiles cascade;
drop function if exists public.revoke_sessions(uuid), public.audit_trg(), public.audit_login(), public.guard_profile(), public.handle_new_user(), public.is_controller(), public.is_active() cascade;

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null,
  full_name text not null default '',
  bio text default '',
  avatar_url text,
  status text not null default 'active' check (status in ('active','suspended')),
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
  member_id uuid references public.profiles on delete cascade,
  role_id uuid references public.roles on delete cascade,
  primary key (member_id, role_id)
);
insert into public.roles(name,category) values
 ('Lead Singer','musical'),('Vocalist','musical'),('Guitarist','musical'),('Bassist','musical'),('Drummer','musical'),
 ('Percussionist','musical'),('Keyboardist','musical'),('Pianist','musical'),('Violinist','musical'),
 ('Sound Engineer','technical'),('Audio Engineer','technical'),('Drum Technician','technical'),('Guitar Technician','technical'),
 ('Lighting Technician','technical'),('Stage Manager','technical'),('Music Producer','technical'),('Recording Engineer','technical'),('Road Manager','technical');

create function public.is_active() returns boolean language sql stable security definer set search_path=public as
$$ select coalesce((select status='active' from profiles where id=auth.uid()), false) $$;
create function public.is_controller() returns boolean language sql stable security definer set search_path=public as
$$ select coalesce((select is_controller and status='active' from profiles where id=auth.uid()), false) $$;

-- Anyone who signs up through your link becomes an active member (never Controller)
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id,email,full_name) values (new.id,new.email,coalesce(new.raw_user_meta_data->>'full_name','')); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
insert into public.profiles(id,email) select id,email from auth.users on conflict do nothing;

-- Members can't make themselves Controller or change their own status/permissions
create function public.guard_profile() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is not null and not public.is_controller() and (new.status is distinct from old.status
     or new.is_controller is distinct from old.is_controller or new.permissions is distinct from old.permissions) then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;
create trigger guard_profile before update on public.profiles for each row execute function public.guard_profile();

alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.member_roles enable row level security;
create policy p_read on public.profiles for select using (id=auth.uid() or is_active());
create policy p_edit on public.profiles for update using (id=auth.uid() or is_controller());
create policy p_del on public.profiles for delete using (is_controller());
create policy r_read on public.roles for select using (is_active());
create policy r_admin on public.roles for all using (is_controller()) with check (is_controller());
create policy mr_read on public.member_roles for select using (is_active());
create policy mr_admin on public.member_roles for all using (is_controller()) with check (is_controller());

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('avatars','avatars',true,2097152,array['image/png','image/jpeg','image/webp']) on conflict do nothing;
drop policy if exists av_ins on storage.objects;
create policy av_ins on storage.objects for insert to authenticated
  with check (bucket_id='avatars' and (storage.foldername(name))[1]=auth.uid()::text);

-- After you create your own account, make yourself Controller:
-- update public.profiles set is_controller=true where email='you@example.com';
