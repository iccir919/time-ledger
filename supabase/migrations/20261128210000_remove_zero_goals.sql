-- A goal of 0 hours means no goal now (saving 0 removes it), so remove the ones saved before.
-- Only rows whose goal is exactly 0 are deleted; every other goal is untouched.
delete from public.weekly_budgets
where goal = 0;
