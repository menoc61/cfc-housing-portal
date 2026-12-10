begin;

-- The existing disbursements table is the tranche ledger. No duplicate tranche
-- model is introduced: loan_offers.offer_amount is the accepted loan ceiling.
alter table public.disbursements drop constraint if exists disbursements_status_check;
update public.disbursements set status = 'validated' where status = 'authorized';
update public.disbursements set status = 'sended' where status = 'released';
alter table public.disbursements
  add constraint disbursements_status_check
  check (status in ('planned', 'validated', 'sended', 'cancelled'));

create unique index if not exists disbursements_payment_reference_key
  on public.disbursements (payment_reference)
  where payment_reference is not null and deleted_at is null;

create table if not exists public.disbursement_events (
  id uuid primary key default gen_random_uuid(),
  disbursement_id uuid not null references public.disbursements(id) on delete cascade,
  dossier_id uuid not null references public.dossiers(id) on delete cascade,
  event_type text not null check (event_type in ('created', 'status_changed', 'amount_corrected')),
  previous_status text,
  new_status text not null,
  previous_amount numeric(15,2),
  new_amount numeric(15,2) not null check (new_amount > 0),
  reason text,
  actor_id uuid references auth.users(id) on delete set null,
  actor_role text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists disbursement_events_dossier_idx
  on public.disbursement_events(dossier_id, occurred_at desc);
create index if not exists disbursement_events_disbursement_idx
  on public.disbursement_events(disbursement_id, occurred_at asc);
alter table public.disbursement_events enable row level security;
alter table public.disbursement_events force row level security;
create policy disbursement_events_read on public.disbursement_events
  for select to authenticated
  using ((select private.has_capability((select private.current_role()), 'disbursement:read')));
grant select on public.disbursement_events to authenticated;
grant all on public.disbursement_events to service_role;

-- Move all writes through guarded SECURITY DEFINER RPCs. Direct table writes
-- could otherwise bypass the row locks and remaining-balance checks.
drop policy if exists disbursements_write on public.disbursements;
revoke insert, update, delete on public.disbursements from authenticated;

insert into ref.capability(code, label, group_label, description, sort_order)
values
  ('disbursement:create', 'Planifier un décaissement', 'Décaissements', 'Créer une tranche planifiée dans la limite du prêt accordé.', 215),
  ('disbursement:validate', 'Valider un décaissement', 'Décaissements', 'Valider une tranche avant son envoi.', 225),
  ('disbursement:send', 'Envoyer un décaissement', 'Décaissements', 'Confirmer le versement effectif au client.', 235)
on conflict (code) do update set
  label = excluded.label, group_label = excluded.group_label,
  description = excluded.description, sort_order = excluded.sort_order,
  deleted_at = null, deleted_by = null;

insert into ref.role_capability(role_code, capability)
values
  ('ADMIN', 'disbursement:read'), ('ADMIN', 'disbursement:create'),
  ('ADMIN', 'disbursement:validate'), ('ADMIN', 'disbursement:send'),
  ('GESTIONNAIRE', 'disbursement:read'), ('GESTIONNAIRE', 'disbursement:create'),
  ('GESTIONNAIRE', 'disbursement:send'), ('GESTIONNAIRE', 'loan_offer:read'),
  ('ANALYSTE', 'disbursement:read'), ('ANALYSTE', 'disbursement:create'),
  ('ANALYSTE', 'disbursement:validate'), ('ANALYSTE', 'loan_offer:read')
on conflict (role_code, capability) do update
set deleted_at = null, deleted_by = null;

create or replace function public.create_disbursement(
  p_dossier_id uuid,
  p_tranche_number smallint,
  p_amount numeric
) returns table(disbursement_id uuid, payment_reference text, status text)
language plpgsql security definer set search_path = '' as $function$
declare
  actor_id uuid := (select auth.uid());
  actor_role text := (select private.current_role());
  dossier_row public.dossiers%rowtype;
  offer_row public.loan_offers%rowtype;
  sent_amount numeric(15,2);
  reserved_amount numeric(15,2);
  ref text;
  new_id uuid;
begin
  if actor_id is null or not (select private.has_capability(actor_role, 'disbursement:create')) then
    raise exception 'disbursement_create_forbidden' using errcode = '42501';
  end if;
  if p_dossier_id is null or p_tranche_number is null or p_tranche_number < 1
     or p_amount is null or p_amount <= 0 then
    raise exception 'disbursement_invalid_amount_or_tranche' using errcode = '22023';
  end if;

  select * into dossier_row from public.dossiers
  where id = p_dossier_id and deleted_at is null for update;
  if not found or dossier_row.current_phase is distinct from 'disbursements'
     or dossier_row.status = 'closed'
     or not (select private.can_act_on_dossier(
       (select private.current_pole()), dossier_row.owner_user_id,
       dossier_row.agency_id, dossier_row.is_diaspora, dossier_row.id
     )) then
    raise exception 'disbursement_dossier_not_eligible' using errcode = '42501';
  end if;

  select lo.* into offer_row from public.loan_offers lo
  where lo.dossier_id = p_dossier_id and lo.status = 'accepted' and lo.deleted_at is null
  order by lo.created_at desc limit 1 for update;
  if not found then
    raise exception 'disbursement_accepted_offer_required' using errcode = '23514';
  end if;

  select coalesce(sum(existing.amount) filter (where existing.status = 'sended'), 0),
         coalesce(sum(existing.amount) filter (where existing.status in ('planned', 'validated', 'sended')), 0)
    into sent_amount, reserved_amount
  from public.disbursements existing
  where existing.dossier_id = p_dossier_id and existing.deleted_at is null;
  if p_amount > offer_row.offer_amount - reserved_amount then
    raise exception 'disbursement_amount_exceeds_available' using errcode = '23514';
  end if;

  ref := 'DEV-DISB-' || dossier_row.duc_code || '-' || p_tranche_number::text;
  insert into public.disbursements(
    dossier_id, tranche_number, amount, payment_reference, status, created_by, updated_by
  ) values (
    p_dossier_id, p_tranche_number, p_amount, ref, 'planned', actor_id, actor_id
  ) returning id into new_id;

  insert into public.disbursement_events(
    disbursement_id, dossier_id, event_type, new_status, new_amount, actor_id, actor_role
  ) values (new_id, p_dossier_id, 'created', 'planned', p_amount, actor_id, actor_role);

  insert into public.dossier_events(dossier_id, event_type, actor_id, actor_role, payload, created_by)
  values (p_dossier_id, 'DISBURSEMENT_PLANNED', actor_id, actor_role,
    jsonb_build_object('disbursement_id', new_id, 'payment_reference', ref,
      'tranche_number', p_tranche_number, 'amount', p_amount), actor_id);

  return query select new_id, ref, 'planned'::text;
end;
$function$;

create or replace function public.transition_disbursement(
  p_disbursement_id uuid,
  p_new_status text,
  p_new_amount numeric default null,
  p_reason text default null
) returns table(disbursement_id uuid, status text, amount numeric, remaining_amount numeric)
language plpgsql security definer set search_path = '' as $function$
declare
  actor_id uuid := (select auth.uid());
  actor_role text := (select private.current_role());
  v_dossier_id uuid;
  dossier_row public.dossiers%rowtype;
  disbursement_row public.disbursements%rowtype;
  offer_row public.loan_offers%rowtype;
  next_amount numeric(15,2);
  sent_other numeric(15,2);
  reserved_other numeric(15,2);
  required_capability text;
  normalized_reason text := nullif(trim(coalesce(p_reason, '')), '');
  sent_after numeric(15,2);
begin
  if actor_id is null or p_new_status not in ('validated', 'sended', 'cancelled') then
    raise exception 'disbursement_transition_invalid' using errcode = '22023';
  end if;
  select d.dossier_id into v_dossier_id from public.disbursements d
  where d.id = p_disbursement_id and d.deleted_at is null;
  if not found then raise exception 'disbursement_not_found' using errcode = 'P0002'; end if;

  select * into dossier_row from public.dossiers
  where id = v_dossier_id and deleted_at is null for update;
  select * into disbursement_row from public.disbursements
  where id = p_disbursement_id and deleted_at is null for update;
  if not found or dossier_row.current_phase is distinct from 'disbursements'
     or dossier_row.status = 'closed'
     or not (select private.can_act_on_dossier(
       (select private.current_pole()), dossier_row.owner_user_id,
       dossier_row.agency_id, dossier_row.is_diaspora, dossier_row.id
     )) then
    raise exception 'disbursement_dossier_not_eligible' using errcode = '42501';
  end if;

  if p_new_status = 'validated' then
    required_capability := 'disbursement:validate';
    if disbursement_row.status <> 'planned' then
      raise exception 'disbursement_transition_not_allowed' using errcode = '23514';
    end if;
  elsif p_new_status = 'sended' then
    required_capability := 'disbursement:send';
    if disbursement_row.status <> 'validated'
       and not (disbursement_row.status = 'sended' and p_new_amount is not null) then
      raise exception 'disbursement_transition_not_allowed' using errcode = '23514';
    end if;
  else
    required_capability := case when disbursement_row.status = 'sended'
      then 'disbursement:send' else 'disbursement:validate' end;
    if disbursement_row.status not in ('planned', 'validated', 'sended') or normalized_reason is null then
      raise exception 'disbursement_cancellation_reason_required' using errcode = '22023';
    end if;
  end if;
  if not (select private.has_capability(actor_role, required_capability)) then
    raise exception 'disbursement_transition_forbidden' using errcode = '42501';
  end if;

  next_amount := coalesce(p_new_amount, disbursement_row.amount);
  if next_amount <= 0 then raise exception 'disbursement_invalid_amount' using errcode = '22023'; end if;
  if next_amount is distinct from disbursement_row.amount and normalized_reason is null then
    raise exception 'disbursement_correction_reason_required' using errcode = '22023';
  end if;

  select lo.* into offer_row from public.loan_offers lo
  where lo.dossier_id = v_dossier_id and lo.status = 'accepted' and lo.deleted_at is null
  order by lo.created_at desc limit 1 for update;
  if not found then raise exception 'disbursement_accepted_offer_required' using errcode = '23514'; end if;

  select coalesce(sum(other.amount) filter (where other.status = 'sended'), 0),
         coalesce(sum(other.amount) filter (where other.status in ('planned', 'validated', 'sended')), 0)
    into sent_other, reserved_other
  from public.disbursements other
  where other.dossier_id = v_dossier_id and other.id <> p_disbursement_id and other.deleted_at is null;

  if p_new_status = 'sended' and sent_other + next_amount > offer_row.offer_amount then
    raise exception 'disbursement_amount_exceeds_loan' using errcode = '23514';
  end if;
  if p_new_status = 'validated' and reserved_other + next_amount > offer_row.offer_amount then
    raise exception 'disbursement_amount_exceeds_available' using errcode = '23514';
  end if;

  update public.disbursements set
    amount = next_amount,
    status = p_new_status,
    authorized_by = case when p_new_status = 'validated' then actor_id else authorized_by end,
    released_by = case when p_new_status = 'sended' then actor_id else released_by end,
    updated_at = now(), updated_by = actor_id
  where id = p_disbursement_id;

  insert into public.disbursement_events(
    disbursement_id, dossier_id, event_type, previous_status, new_status,
    previous_amount, new_amount, reason, actor_id, actor_role
  ) values (
    p_disbursement_id, v_dossier_id,
    case when p_new_status = disbursement_row.status and next_amount <> disbursement_row.amount
      then 'amount_corrected' else 'status_changed' end,
    disbursement_row.status, p_new_status,
    disbursement_row.amount, next_amount, normalized_reason, actor_id, actor_role
  );

  if p_new_status = 'sended' then
    insert into public.dossier_events(dossier_id, event_type, actor_id, actor_role, payload, created_by)
    values (v_dossier_id, 'DISBURSEMENT_RELEASED', actor_id, actor_role,
      jsonb_build_object('disbursement_id', p_disbursement_id,
        'payment_reference', disbursement_row.payment_reference,
        'tranche_number', disbursement_row.tranche_number, 'amount', next_amount), actor_id);
  end if;

  select coalesce(sum(d.amount), 0) into sent_after
  from public.disbursements d
  where d.dossier_id = v_dossier_id and d.status = 'sended' and d.deleted_at is null;
  return query select p_disbursement_id, p_new_status, next_amount,
    offer_row.offer_amount - sent_after;
end;
$function$;

revoke all on function public.create_disbursement(uuid, smallint, numeric) from public, anon;
revoke all on function public.transition_disbursement(uuid, text, numeric, text) from public, anon;
grant execute on function public.create_disbursement(uuid, smallint, numeric) to authenticated;
grant execute on function public.transition_disbursement(uuid, text, numeric, text) to authenticated;

commit;
