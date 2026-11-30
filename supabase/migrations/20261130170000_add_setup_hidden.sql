-- Remembers when someone hides the "Get set up" card on the dashboard
alter table public.user_settings
  add column setup_hidden boolean not null default false;
