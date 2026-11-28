-- Events the user chose to ignore in the Inbox. They stop counting and stop showing anywhere,
-- and sync leaves the mark alone (it never writes this column), so they stay ignored.
alter table public.events
  add column ignored boolean not null default false;
