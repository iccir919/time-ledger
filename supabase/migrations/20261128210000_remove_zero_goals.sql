-- A goal of 0 hours means no goal now (saving 0 removes it), so remove the ones saved before.
-- Only "at least" goals of exactly 0 are deleted. A limit of 0 ("at most" 0h) is a real
-- limit and is kept, like the app does when saving.
delete from public.weekly_budgets
where goal = 0
  and direction = 'at_least';
