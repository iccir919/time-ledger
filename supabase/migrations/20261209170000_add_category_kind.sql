-- What each category is for: a goal (time you want more of), a limit (time you want less of),
-- or track (just see where it goes). Week goals take their direction from it.
alter table public.categories
  add column kind text not null default 'track'
  check (kind in ('goal', 'limit', 'track'));

-- Existing categories: from their most recent week goal (a 0h goal is always a limit).
-- Categories that never had one stay 'track'.
update public.categories as c
set kind = case
  when latest.direction = 'at_most' or latest.goal = 0 then 'limit'
  else 'goal'
end
from (
  select distinct on (category_id) category_id, direction, goal
  from public.weekly_budgets
  order by category_id, week_start desc
) as latest
where latest.category_id = c.id;
