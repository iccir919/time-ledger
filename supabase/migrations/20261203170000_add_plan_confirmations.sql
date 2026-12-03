-- What happened to a Plan block once its time passed. A passed block counts as done only
-- after the user confirms it: "done" copies it to the Log calendar (log_event_id is that copy),
-- "skipped" means it didn't happen. Blocks without a row here are still to confirm. The Plan
-- event itself is never changed, so it stays as the record of what was planned.
create table public.plan_confirmations (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  google_event_id text not null,
  status text not null check (status in ('done', 'skipped')),
  log_event_id text,
  created_at timestamptz not null default now(),
  primary key (user_id, google_event_id)
);

alter table public.plan_confirmations enable row level security;

grant select, insert, update, delete on public.plan_confirmations to authenticated;

create policy "Users manage their own plan confirmations"
  on public.plan_confirmations
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
