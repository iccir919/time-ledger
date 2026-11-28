-- Undo the Inbox's Ignore: remove the ignored mark from events. Anything that was ignored
-- counts again, and shows in the Inbox if it has no category.
alter table public.events
  drop column if exists ignored;
