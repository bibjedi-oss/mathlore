-- Запусти этот файл в Supabase → SQL Editor

create table if not exists parents (
  id uuid default gen_random_uuid() primary key,
  email text unique not null,
  password_hash text not null,
  name text,
  created_at timestamptz default now()
);

create table if not exists children (
  id uuid default gen_random_uuid() primary key,
  parent_id uuid references parents(id) on delete cascade not null,
  name text not null,
  password_hash text not null,
  grade int,
  created_at timestamptz default now()
);

create table if not exists topic_sessions (
  id uuid default gen_random_uuid() primary key,
  child_id uuid references children(id) on delete cascade not null,
  topic_id text not null,
  topic_label text,
  messages jsonb not null default '[]',
  phase text not null default 'theory',
  completed_at timestamptz,
  created_at timestamptz default now(),
  unique(child_id, topic_id)
);

-- Privacy incidents contain metadata only; original text and images are never stored here.
create table if not exists public.privacy_events (
  id text primary key check (id ~ '^[a-f0-9]{64}$'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  child_id uuid references public.children(id) on delete set null,
  section text not null check (section in ('chat', 'demo', 'oge', 'session', 'unknown')),
  topic_id text,
  kind text not null check (kind in ('text', 'image')),
  status text not null check (status in ('blocked', 'review')),
  reason text not null check (reason in ('contact_details', 'personal_data', 'uncertain_content', 'unreadable_image')),
  notification_state text not null default 'pending' check (notification_state in ('pending', 'sending', 'sent', 'failed', 'not_required')),
  notification_attempts integer not null default 0 check (notification_attempts >= 0),
  notification_error text,
  next_attempt_at timestamptz not null default now(),
  notified_at timestamptz,
  check (status = 'blocked' or notification_state = 'not_required')
);
alter table public.privacy_events enable row level security;
revoke all on public.privacy_events from public, anon, authenticated, service_role;
grant select, insert, update on public.privacy_events to service_role;
create index if not exists privacy_events_occurred_idx on public.privacy_events (occurred_at desc, id desc);
create index if not exists privacy_events_child_idx on public.privacy_events (child_id, occurred_at desc);
create index if not exists privacy_events_notification_idx on public.privacy_events (next_attempt_at)
  where notification_state in ('pending', 'sending');
