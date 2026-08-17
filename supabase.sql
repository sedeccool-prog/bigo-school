-- ============================================================
-- BIGO SCHOOL — Preparation de la base Supabase (a faire 1 fois)
-- 1) Creez un projet gratuit sur supabase.com
-- 2) SQL Editor > New query > collez tout ce fichier > Run
-- 3) Project Settings > API : copiez l'URL du projet et la cle
--    "service_role" (secret). Mettez-les dans Render en variables
--    d'environnement : SUPABASE_URL et SUPABASE_SERVICE_KEY.
-- ============================================================

create table if not exists public.schools (
  key text primary key,
  school_name text not null default 'Ecole inconnue',
  city text not null default '',
  active boolean not null default true,
  note text not null default '',
  first_ping timestamptz not null default now(),
  last_ping timestamptz not null default now()
);

create table if not exists public.master (
  id integer primary key default 0,
  salt text not null,
  hash text not null
);

alter table public.schools enable row level security;
alter table public.master enable row level security;

-- Acces reserve a la cle de service (utilisee uniquement cote serveur,
-- jamais exposee aux navigateurs des ecoles).
drop policy if exists "service all schools" on public.schools;
create policy "service all schools" on public.schools
  for all using (true) with check (true);
drop policy if exists "service all master" on public.master;
create policy "service all master" on public.master
  for all using (true) with check (true);

-- ============================================================
-- SITE WEB DES ECOLES (Bigo School web — memes fonctions que l'app)
-- ============================================================

create table if not exists public.web_accounts (
  school_key text primary key,
  school_name text not null default '',
  salt text not null default '',
  hash text not null default '',
  password text not null default '',
  director_name text not null default '',
  phone text not null default '',
  city text not null default '',
  address text not null default '',
  motto text not null default '',
  country text not null default '',
  academic_year text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login timestamptz not null default now()
);

create table if not exists public.web_classes (
  school_key text not null,
  class_key text not null,
  name text not null default '',
  level text not null default '',
  cycle text not null default '',
  serie text not null default '',
  subjects jsonb not null default '[]',
  primary key (school_key, class_key)
);

create table if not exists public.web_students (
  school_key text not null,
  student_key text not null,
  class_key text not null default '',
  matricule text not null default '',
  first_name text not null default '',
  last_name text not null default '',
  sex text not null default '',
  birth_date text not null default '',
  birth_place text not null default '',
  parent_name text not null default '',
  parent_phone text not null default '',
  address text not null default '',
  nationality text not null default '',
  enrollment_date text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  primary key (school_key, student_key)
);

create table if not exists public.web_teachers (
  school_key text not null,
  teacher_key text not null,
  first_name text not null default '',
  last_name text not null default '',
  phone text not null default '',
  primary key (school_key, teacher_key)
);

create table if not exists public.web_grades (
  school_key text not null,
  class_key text not null,
  term integer not null,
  data jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  primary key (school_key, class_key, term)
);

create table if not exists public.web_attendance (
  school_key text not null,
  class_key text not null,
  date text not null,
  data jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  primary key (school_key, class_key, date)
);

create table if not exists public.web_announcements (
  id bigserial primary key,
  school_key text not null,
  title text not null default '',
  body text not null default '',
  author text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.web_users (
  school_key text not null,
  id bigserial,
  username text not null default '',
  role text not null default 'Administration',
  salt text not null default '',
  hash text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (school_key, id)
);

alter table public.web_accounts enable row level security;
alter table public.web_classes enable row level security;
alter table public.web_students enable row level security;
alter table public.web_teachers enable row level security;
alter table public.web_grades enable row level security;
alter table public.web_attendance enable row level security;
alter table public.web_announcements enable row level security;
alter table public.web_users enable row level security;

drop policy if exists "service all web_accounts" on public.web_accounts;
create policy "service all web_accounts" on public.web_accounts for all using (true) with check (true);
drop policy if exists "service all web_classes" on public.web_classes;
create policy "service all web_classes" on public.web_classes for all using (true) with check (true);
drop policy if exists "service all web_students" on public.web_students;
create policy "service all web_students" on public.web_students for all using (true) with check (true);
drop policy if exists "service all web_teachers" on public.web_teachers;
create policy "service all web_teachers" on public.web_teachers for all using (true) with check (true);
drop policy if exists "service all web_grades" on public.web_grades;
create policy "service all web_grades" on public.web_grades for all using (true) with check (true);
drop policy if exists "service all web_attendance" on public.web_attendance;
create policy "service all web_attendance" on public.web_attendance for all using (true) with check (true);
drop policy if exists "service all web_announcements" on public.web_announcements;
create policy "service all web_announcements" on public.web_announcements for all using (true) with check (true);
drop policy if exists "service all web_users" on public.web_users;
create policy "service all web_users" on public.web_users for all using (true) with check (true);

-- ============================================================
-- ABONNEMENT MENSUEL (paiement chaque 17 du mois) + PAIEMENTS
-- ============================================================

-- Date limite d'abonnement (fin de la période payée)
alter table public.schools add column if not exists paid_until date;
alter table public.web_accounts add column if not exists paid_until date;

-- Mot de passe visible par le Créateur (aide en cas d'oubli)
alter table public.schools add column if not exists password text;
alter table public.web_accounts add column if not exists password text;

-- Réglages de l'abonnement (montant, numéro qui reçoit l'argent, opérateurs)
create table if not exists public.web_settings (
  id integer primary key default 1,
  amount_monthly integer not null default 25000,
  phone text not null default '061916889',
  operators text not null default 'MTN Money, Airtel Money',
  updated_at timestamptz not null default now()
);

insert into public.web_settings (id, amount_monthly, phone, operators)
values (1, 25000, '061916889', 'MTN Money, Airtel Money')
on conflict (id) do update
  set amount_monthly = excluded.amount_monthly,
      phone = excluded.phone,
      operators = excluded.operators;

-- Déclarations de paiement des écoles
create table if not exists public.web_payments (
  payment_id text primary key,
  school_key text not null default '',
  school_name text not null default '',
  reference text not null default '',
  operator text not null default '',
  phone text not null default '',
  amount integer not null default 0,
  status text not null default 'pending', -- pending / validated / rejected
  created_at timestamptz not null default now(),
  validated_at timestamptz
);

alter table public.web_settings enable row level security;
alter table public.web_payments enable row level security;

drop policy if exists "service all web_settings" on public.web_settings;
create policy "service all web_settings" on public.web_settings for all using (true) with check (true);
drop policy if exists "service all web_payments" on public.web_payments;
create policy "service all web_payments" on public.web_payments for all using (true) with check (true);

-- Fonction : changer la clé d'accès d'une école (met à jour toutes les tables)
create or replace function public.webapi_change_key(old_key text, new_key text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if old_key is null or new_key is null or old_key = new_key then
    return false;
  end if;
  update public.web_classes set school_key = new_key where school_key = old_key;
  update public.web_students set school_key = new_key where school_key = old_key;
  update public.web_teachers set school_key = new_key where school_key = old_key;
  update public.web_grades set school_key = new_key where school_key = old_key;
  update public.web_payments set school_key = new_key where school_key = old_key;
  update public.schools set key = new_key where key = old_key;
  update public.web_accounts set school_key = new_key where school_key = old_key;
  return true;
end $$;
