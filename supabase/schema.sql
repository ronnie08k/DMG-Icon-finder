-- Icon UK Clinic Finder — database schema + Row Level Security policies
-- Run this once in the Supabase SQL Editor (Project → SQL Editor → New query).
-- Safe to re-run: everything is guarded with IF NOT EXISTS / DROP...IF EXISTS.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- practices: every dental practice, at any stage of the approval workflow
-- ---------------------------------------------------------------------------
create table if not exists practices (
  id                  uuid primary key default gen_random_uuid(),
  practice_type       text not null,
  name                text not null,
  street              text not null,
  city                text not null,
  postcode            text not null,
  phone               text,
  fax                 text,
  email               text,
  website             text,
  interests           text not null default 'smooth surface',
  lat                 double precision,
  lng                 double precision,
  approx              boolean not null default false,
  status              text not null default 'pending'
                        check (status in ('pending', 'approved', 'declined')),
  source              text not null
                        check (source in ('migration', 'public_submission', 'rep_added')),
  geocode_confidence  text,
  consent_given       boolean not null default false,
  consent_at          timestamptz,
  reviewed_by         uuid, -- FK to reps(id) added below, once reps exists
  reviewed_at         timestamptz,
  decline_reason      text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- reps: app-facing profile row for every invited Supabase Auth user
-- (auth.users itself lives in Supabase's protected schema; this table is
-- what RLS policies and the app join against)
-- ---------------------------------------------------------------------------
create table if not exists reps (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null,
  email         text not null,
  role          text not null default 'rep' check (role in ('rep', 'superuser')),
  created_at    timestamptz not null default now()
);

-- practices.reviewed_by references reps, but reps is created after practices
-- above for readability; add the FK now that both tables exist.
do $$
begin
  if not exists (
    select 1 from information_schema.table_constraints
    where constraint_name = 'practices_reviewed_by_fkey'
  ) then
    alter table practices
      add constraint practices_reviewed_by_fkey
      foreign key (reviewed_by) references reps(id) on delete set null;
  end if;
end $$;

-- keep updated_at current on every change
create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists practices_set_updated_at on practices;
create trigger practices_set_updated_at
  before update on practices
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- Helper functions for RLS
--
-- IMPORTANT: policies on `reps` must NOT query `reps` directly inside their
-- own USING clause — Postgres will raise "infinite recursion detected in
-- policy for relation reps", because evaluating the policy for a candidate
-- row requires re-evaluating the same policy to check the subquery's rows,
-- and so on. The standard fix (used throughout Supabase's own docs) is a
-- `security definer` function: it runs with the privileges of the function's
-- owner rather than the calling user, so it reads `reps` directly without
-- ever triggering RLS on it, which breaks the recursion.
-- ---------------------------------------------------------------------------
create or replace function is_rep(uid uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from reps where id = uid);
$$;

create or replace function is_superuser(uid uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from reps where id = uid and role = 'superuser');
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table practices enable row level security;
alter table reps enable row level security;

-- practices: anyone may read approved rows (this is what the public site fetches)
drop policy if exists "public read approved" on practices;
create policy "public read approved" on practices
  for select
  using (status = 'approved');

-- practices: any invited rep/superuser may read every row, any status
drop policy if exists "reps read all" on practices;
create policy "reps read all" on practices
  for select
  using (is_rep(auth.uid()));

-- practices: any invited rep/superuser may insert (used by "add practice directly")
drop policy if exists "reps insert" on practices;
create policy "reps insert" on practices
  for insert
  with check (is_rep(auth.uid()));

-- practices: any invited rep/superuser may update (approve/decline/edit/move-to-pending)
drop policy if exists "reps update" on practices;
create policy "reps update" on practices
  for update
  using (is_rep(auth.uid()))
  with check (is_rep(auth.uid()));

-- practices: only superusers may permanently delete a row
drop policy if exists "superusers delete" on practices;
create policy "superusers delete" on practices
  for delete
  using (is_superuser(auth.uid()));

-- Note: there is deliberately NO insert policy allowing the public/anon role
-- to write to practices. Public submissions only ever reach this table via
-- api/submit.js, which uses the service-role key (bypasses RLS entirely) and
-- is the single, audited write path for anonymous visitors.

-- reps: any invited rep/superuser may read the full list (needed for
-- "approved by <name>" attribution and the admin Users tab visibility check)
drop policy if exists "reps read all reps" on reps;
create policy "reps read all reps" on reps
  for select
  using (is_rep(auth.uid()));

-- Note: there is deliberately NO insert/update/delete policy on reps for any
-- client role. Creating or removing a rep is a Supabase Auth account action,
-- not a plain table write — it only happens via api/admin/users.js using the
-- service-role key, which independently re-checks the caller is a superuser.
