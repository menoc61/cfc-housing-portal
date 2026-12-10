-- Open one auditable housing-savings account for an authorized dossier.

insert into ref.capability (code, label, group_label, description, sort_order)
values (
  'savings:open', 'Ouvrir un carnet d’épargne', 'Épargne',
  'Ouvrir le carnet d’épargne logement d’un dossier autorisé.', 520
)
on conflict (code) do update
set label = excluded.label,
    group_label = excluded.group_label,
    description = excluded.description,
    sort_order = excluded.sort_order,
    deleted_at = null,
    deleted_by = null;

insert into ref.role_capability (role_code, capability)
values
  ('GESTIONNAIRE', 'savings:open'),
  ('GUICHET', 'savings:open'),
  ('ADMIN', 'savings:open')
on conflict (role_code, capability) do update
set deleted_at = null,
    deleted_by = null
where ref.role_capability.deleted_at is not null;

create or replace function public.open_savings_account(p_dossier_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  actor_role text := (select private.current_role());
  dossier_row public.dossiers%rowtype;
  existing_number text;
  new_number text;
begin
  if actor_id is null then
    raise exception 'savings_auth_required' using errcode = '42501';
  end if;
  if not (select private.has_capability(actor_role, 'savings:open')) then
    raise exception 'savings_account_open_forbidden' using errcode = '42501';
  end if;

  select * into dossier_row
  from public.dossiers dossier
  where dossier.id = p_dossier_id and dossier.deleted_at is null
  for update;

  if dossier_row.id is null or not (select private.can_act_on_dossier(
    (select private.current_pole()),
    dossier_row.owner_user_id,
    dossier_row.agency_id,
    dossier_row.is_diaspora,
    dossier_row.id
  )) then
    raise exception 'savings_dossier_not_found' using errcode = 'P0002';
  end if;

  select account.account_number into existing_number
  from public.savings_accounts account
  where account.dossier_id = p_dossier_id and account.deleted_at is null
  order by account.opening_date desc, account.created_at desc
  limit 1;

  -- A retry after a lost response returns the already-created account.
  if existing_number is not null then return existing_number; end if;

  loop
    new_number := 'EP-CFC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
    exit when not exists (
      select 1 from public.savings_accounts account
      where account.account_number = new_number and account.deleted_at is null
    );
  end loop;

  insert into public.savings_accounts (
    dossier_id, citizen_id, account_number, opening_date, target_amount,
    currency, status, created_by
  ) values (
    dossier_row.id, dossier_row.citizen_id, new_number, current_date,
    dossier_row.savings_target, 'XAF', 'active', actor_id
  );

  insert into public.dossier_events (
    dossier_id, event_type, actor_id, actor_role, occurred_at, payload, legal_basis
  ) values (
    dossier_row.id, 'SAVINGS_ACCOUNT_OPENED', actor_id, actor_role, now(),
    jsonb_build_object('account_number', new_number),
    'Ouverture du carnet d’épargne logement par un agent habilité.'
  );

  return new_number;
end;
$function$;

revoke all on function public.open_savings_account(uuid) from public, anon;
grant execute on function public.open_savings_account(uuid) to authenticated;
