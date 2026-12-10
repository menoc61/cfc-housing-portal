-- Allow only ADMIN and GESTIONNAIRE to move a dossier between Kanban phases.
insert into ref.capability (code, label, group_label, description, sort_order)
values (
  'dossier:phase:move',
  'Déplacer un dossier entre phases',
  'Dossiers',
  'Changer manuellement la phase visible par le client depuis le kanban.',
  36
)
on conflict (code) do update set
  label = excluded.label,
  group_label = excluded.group_label,
  description = excluded.description,
  sort_order = excluded.sort_order,
  deleted_at = null,
  deleted_by = null;

insert into ref.role_capability (role_code, capability)
values ('ADMIN', 'dossier:phase:move'), ('GESTIONNAIRE', 'dossier:phase:move')
on conflict (role_code, capability) do update set deleted_at = null, deleted_by = null;

-- Repair citizen identities for accounts that were created before the signup
-- provisioning path reliably wrote citizen_profiles. Preserve the auth actor
-- as the source of truth and copy only contact data from an existing dossier.
insert into public.citizen_profiles (id, full_name, email, phone)
select actor.id, dossier.name, account.email, dossier.phone
from public.actors actor
join auth.users account on account.id = actor.id
left join lateral (
  select request.name, request.phone
  from public.dossiers request
  where request.citizen_id = actor.id and request.deleted_at is null
  order by request.created_at desc
  limit 1
) dossier on true
where actor.actor_type = 'citizen'
  and actor.deleted_at is null
  and not exists (select 1 from public.citizen_profiles profile where profile.id = actor.id)
on conflict (id) do nothing;

alter table public.dossiers
  add column if not exists initial_contribution_amount numeric(15, 2)
    check (initial_contribution_amount is null or initial_contribution_amount >= 0);

-- Citizens may declare the requested amounts only while choosing their
-- service. They can never use this field to overwrite platform calculations.
create or replace function private.guard_dossier_amount_updates()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := (select private.current_role());
begin
  if new.loan_amount is distinct from old.loan_amount
     or new.initial_contribution_amount is distinct from old.initial_contribution_amount then
    if v_role is null then
      if (select auth.uid()) = old.citizen_id
         and coalesce(current_setting('app.system_update', true), '0') <> '1' then
        raise exception 'dossier_field_forbidden' using errcode = '42501';
      end if;
    elsif v_role not in ('ADMIN', 'GESTIONNAIRE') then
      raise exception 'dossier_financial_update_forbidden' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists guard_dossier_amount_updates on public.dossiers;
create trigger guard_dossier_amount_updates
before update of loan_amount, initial_contribution_amount on public.dossiers
for each row execute function private.guard_dossier_amount_updates();

revoke all on function private.guard_dossier_amount_updates() from public, anon, authenticated, service_role;

-- Preserve existing workflow advancement while preventing direct phase writes
-- by staff roles that have neither the dedicated permission nor workflow
-- execution rights.
create or replace function private.guard_dossier_phase_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := (select private.current_role());
begin
  if new.current_phase is distinct from old.current_phase
     and coalesce(current_setting('app.system_update', true), '0') <> '1'
     and not (select private.has_capability(v_role, 'workflow:execute'))
     and not (select private.has_capability(v_role, 'dossier:phase:move')) then
    raise exception 'dossier_phase_move_forbidden' using errcode = '42501';
  end if;

  return new;
end;
$function$;

drop trigger if exists guard_dossier_phase_update on public.dossiers;
create trigger guard_dossier_phase_update
before update of current_phase on public.dossiers
for each row execute function private.guard_dossier_phase_update();

revoke all on function private.guard_dossier_phase_update() from public, anon, authenticated, service_role;

create or replace function public.move_dossier_phase(
  p_dossier_id uuid,
  p_phase_code text
) returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := (select private.current_role());
  v_dossier public.dossiers%rowtype;
  v_phase_label text;
  v_previous_phase text;
begin
  if (select auth.uid()) is null
     or not (select private.has_capability(v_role, 'dossier:phase:move')) then
    raise exception 'dossier_phase_move_forbidden' using errcode = '42501';
  end if;
  if p_dossier_id is null or nullif(trim(p_phase_code), '') is null then
    raise exception 'invalid_dossier_phase' using errcode = '22023';
  end if;

  select phase.label into v_phase_label
  from ref.process_phase phase
  where phase.code = trim(p_phase_code) and phase.deleted_at is null;
  if v_phase_label is null then
    raise exception 'dossier_phase_not_found' using errcode = '22023';
  end if;

  select dossier.* into v_dossier
  from public.dossiers dossier
  where dossier.id = p_dossier_id and dossier.deleted_at is null
  for update;
  if v_dossier.id is null then
    raise exception 'dossier_not_found' using errcode = 'P0002';
  end if;

  if not (select private.can_act_on_dossier(
      (select private.current_pole()),
      v_dossier.owner_user_id,
      v_dossier.agency_id,
      v_dossier.is_diaspora,
      v_dossier.id
  )) then
    raise exception 'dossier_forbidden' using errcode = '42501';
  end if;
  if v_dossier.status = 'closed' then
    raise exception 'dossier_closed' using errcode = '42501';
  end if;

  v_previous_phase := v_dossier.current_phase;
  if v_previous_phase is not distinct from trim(p_phase_code) then
    return trim(p_phase_code);
  end if;

  perform set_config('app.system_update', '1', true);
  update public.dossiers
  set current_phase = trim(p_phase_code),
      entered_phase_at = now(),
      updated_at = now(),
      updated_by = (select auth.uid())
  where id = p_dossier_id;
  perform set_config('app.system_update', '0', true);

  perform private.append_dossier_event(
    p_dossier_id,
    'DOSSIER_PHASE_CHANGED',
    jsonb_build_object(
      'from_phase', v_previous_phase,
      'to_phase', trim(p_phase_code),
      'to_label', v_phase_label
    )
  );

  if v_dossier.citizen_id is not null then
    perform public.cfc_notify(
      v_dossier.citizen_id,
      'dossier.updated',
      'Votre dossier a avancé',
      'Votre dossier ' || v_dossier.duc_code || ' est maintenant à l’étape « ' || v_phase_label || ' ».',
      p_dossier_id,
      '/portail-client/demandes/' || p_dossier_id::text
    );
  end if;

  return trim(p_phase_code);
end;
$function$;

revoke all on function public.move_dossier_phase(uuid, text) from public, anon;
grant execute on function public.move_dossier_phase(uuid, text) to authenticated;

create or replace function public.save_borrower_request_amounts(
  p_dossier_id uuid,
  p_loan_amount numeric,
  p_initial_contribution_amount numeric default null
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_dossier public.dossiers%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_loan_amount is null or p_loan_amount <= 0
     or p_initial_contribution_amount < 0 then
    raise exception 'invalid_borrower_request_amounts' using errcode = '22023';
  end if;

  select dossier.* into v_dossier
  from public.dossiers dossier
  where dossier.id = p_dossier_id
    and dossier.citizen_id = (select auth.uid())
    and dossier.deleted_at is null
  for update;
  if v_dossier.id is null then
    raise exception 'borrower_request_not_found' using errcode = '42501';
  end if;
  if not exists (
    select 1 from ref.product product
    where product.service_code = v_dossier.service_code
      and product.is_active
      and product.deleted_at is null
  ) then
    raise exception 'credit_service_required' using errcode = '42501';
  end if;
  if v_dossier.onboarding_state <> 'service' or v_dossier.status = 'closed' then
    raise exception 'request_amounts_locked' using errcode = '42501';
  end if;

  perform set_config('app.system_update', '1', true);
  update public.dossiers
  set loan_amount = p_loan_amount,
      initial_contribution_amount = p_initial_contribution_amount,
      updated_at = now(),
      updated_by = (select auth.uid())
  where id = p_dossier_id;
  perform set_config('app.system_update', '0', true);
end;
$function$;

revoke all on function public.save_borrower_request_amounts(uuid, numeric, numeric) from public, anon;
grant execute on function public.save_borrower_request_amounts(uuid, numeric, numeric) to authenticated;

create or replace function public.update_dossier_request_amounts(
  p_dossier_id uuid,
  p_loan_amount numeric,
  p_initial_contribution_amount numeric default null
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := (select private.current_role());
  v_dossier public.dossiers%rowtype;
begin
  if v_role not in ('ADMIN', 'GESTIONNAIRE')
     or not (select private.has_capability(v_role, 'dossier:update')) then
    raise exception 'dossier_financial_update_forbidden' using errcode = '42501';
  end if;
  if p_loan_amount < 0 or p_initial_contribution_amount < 0 then
    raise exception 'invalid_dossier_amounts' using errcode = '22023';
  end if;

  select dossier.* into v_dossier
  from public.dossiers dossier
  where dossier.id = p_dossier_id and dossier.deleted_at is null
  for update;
  if v_dossier.id is null then
    raise exception 'dossier_not_found' using errcode = 'P0002';
  end if;
  if not (select private.can_act_on_dossier(
      (select private.current_pole()),
      v_dossier.owner_user_id,
      v_dossier.agency_id,
      v_dossier.is_diaspora,
      v_dossier.id
  )) then
    raise exception 'dossier_forbidden' using errcode = '42501';
  end if;

  update public.dossiers
  set loan_amount = p_loan_amount,
      initial_contribution_amount = p_initial_contribution_amount,
      updated_at = now(),
      updated_by = (select auth.uid())
  where id = p_dossier_id;
end;
$function$;

revoke all on function public.update_dossier_request_amounts(uuid, numeric, numeric) from public, anon;
grant execute on function public.update_dossier_request_amounts(uuid, numeric, numeric) to authenticated;
