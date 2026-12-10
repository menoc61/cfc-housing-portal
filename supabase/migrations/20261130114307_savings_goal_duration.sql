alter table public.savings_accounts
  add column if not exists target_duration_months integer
  check (target_duration_months is null or target_duration_months between 1 and 600);

update public.savings_accounts set interest_rate = 3.25 where interest_rate is null;
alter table public.savings_accounts alter column interest_rate set default 3.25;

create or replace function public.update_savings_goal(
  p_account_id uuid,
  p_target_amount numeric,
  p_duration_months integer,
  p_interest_rate numeric default null
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  actor_role text := (select private.current_role());
  account_row public.savings_accounts%rowtype;
begin
  if actor_id is null then raise exception 'savings_auth_required' using errcode = '42501'; end if;
  if p_target_amount is not null and (p_target_amount <= 0 or p_target_amount > 1000000000000) then
    raise exception 'savings_goal_invalid' using errcode = '22023';
  end if;
  if p_duration_months is not null and p_duration_months not between 1 and 600 then
    raise exception 'savings_goal_invalid' using errcode = '22023';
  end if;
  if p_interest_rate is not null and (p_interest_rate < 0 or p_interest_rate > 100) then
    raise exception 'savings_rate_invalid' using errcode = '22023';
  end if;
  select * into account_row from public.savings_accounts
    where id = p_account_id and deleted_at is null for update;
  if account_row.id is null then raise exception 'savings_account_not_found' using errcode = 'P0002'; end if;

  if actor_role = 'CITIZEN' then
    if account_row.citizen_id is distinct from actor_id or p_interest_rate is not null then
      raise exception 'savings_goal_forbidden' using errcode = '42501';
    end if;
  else
    if not (select private.has_capability(actor_role, 'savings:credit')) or account_row.dossier_id is null
      or not exists (
        select 1 from public.dossiers d where d.id = account_row.dossier_id and d.deleted_at is null
          and (select private.can_act_on_dossier((select private.current_pole()), d.owner_user_id, d.agency_id, d.is_diaspora, d.id))
      ) then raise exception 'savings_goal_forbidden' using errcode = '42501';
    end if;
  end if;

  update public.savings_accounts set
    target_amount = p_target_amount,
    target_duration_months = p_duration_months,
    interest_rate = case when actor_role = 'CITIZEN' then interest_rate else coalesce(p_interest_rate, interest_rate) end,
    status = case when p_target_amount is not null and balance >= p_target_amount then 'objective_reached'
      when status = 'objective_reached' then 'active' else status end,
    updated_at = now(), updated_by = actor_id
  where id = p_account_id;
end;
$function$;

revoke all on function public.update_savings_goal(uuid, numeric, integer, numeric) from public;
grant execute on function public.update_savings_goal(uuid, numeric, integer, numeric) to authenticated;
