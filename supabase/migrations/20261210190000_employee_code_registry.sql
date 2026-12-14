create table if not exists public.employee_code_registry (
  employee_code text primary key,
  state text not null default 'active' check (state in ('active','disabled','deleted')),
  created_at timestamptz not null default now(),
  deleted_at timestamptz null
);
comment on table public.employee_code_registry is 'Permanent reservation registry for staff employee codes; deleted codes must never be reused.';
alter table public.employee_code_registry enable row level security;
revoke all on table public.employee_code_registry from anon, authenticated;
grant all on table public.employee_code_registry to service_role;
insert into public.employee_code_registry (employee_code,state)
select employee_code, case when active then 'active' else 'disabled' end
from public.patrol_profiles
where employee_code is not null
on conflict (employee_code) do nothing;
