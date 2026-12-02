-- Unchecking a calendar hides it instead of deleting it, like Google Calendar: its saved
-- events stay (and keep syncing) but stop counting anywhere until it's checked again.
alter table public.tracked_calendars add column hidden boolean not null default false;
