-- =============================================================================
-- Mother — ASHA Worker Community Real-Time Chat Schema (Supabase / PostgreSQL)
-- =============================================================================
-- Run this script in your Supabase SQL Editor to create the persistent,
-- real-time table for ASHA Community coordination messages.

create extension if not exists pgcrypto;

create table if not exists public.asha_community_messages (
  id uuid primary key default gen_random_uuid(),
  "conversationId" text not null default 'ASHA-COMMUNITY-MAIN',
  "senderId" text not null,
  "senderName" text not null,
  "senderRole" text not null default 'ASHA Worker'
    check ("senderRole" in ('ASHA Worker', 'Supervisor', 'Admin')),
  content text not null check (char_length(trim(content)) > 0),
  "createdAt" timestamptz not null default now()
);

create index if not exists idx_asha_community_messages_conv_created
  on public.asha_community_messages ("conversationId", "createdAt" asc);

-- Enable Row Level Security on exposed public table
alter table public.asha_community_messages enable row level security;

-- Authenticated Supabase users policy (recommended when Supabase Auth is active)
drop policy if exists "asha_community_select_authenticated" on public.asha_community_messages;
create policy "asha_community_select_authenticated"
  on public.asha_community_messages
  for select
  to authenticated
  using (true);

drop policy if exists "asha_community_insert_authenticated" on public.asha_community_messages;
create policy "asha_community_insert_authenticated"
  on public.asha_community_messages
  for insert
  to authenticated
  with check (char_length(trim(content)) > 0);

-- Development / Demo-only policies when testing Mother MockAuth without Supabase Auth:
-- Uncomment ONLY during local evaluation with an anon key, then drop before production.
-- drop policy if exists "asha_community_select_anon_dev" on public.asha_community_messages;
-- create policy "asha_community_select_anon_dev"
--   on public.asha_community_messages
--   for select
--   to anon
--   using (true);
--
-- drop policy if exists "asha_community_insert_anon_dev" on public.asha_community_messages;
-- create policy "asha_community_insert_anon_dev"
--   on public.asha_community_messages
--   for insert
--   to anon
--   with check (char_length(trim(content)) > 0);

-- Enable Supabase Realtime postgres_changes streaming for this table
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'asha_community_messages'
  ) then
    alter publication supabase_realtime add table public.asha_community_messages;
  end if;
end
$$;
