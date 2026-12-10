alter table public.dossiers
  add column if not exists committee_decision text
    check (committee_decision is null or committee_decision in ('approve', 'reject', 'adjourn')),
  add column if not exists committee_decision_reason text,
  add column if not exists committee_decided_by uuid references auth.users (id) on delete set null,
  add column if not exists committee_decided_at timestamptz;

create or replace function public.decide_credit_dossier(
  p_dossier_id uuid,
  p_decision text,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  actor_role text := (select private.current_role());
  dossier_row public.dossiers%rowtype;
  session_row public.committee_deliberations%rowtype;
  normalized_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if actor_id is null then raise exception 'committee_auth_required' using errcode = '42501'; end if;
  if not (select private.has_capability(actor_role, 'committee:deliberate')) then
    raise exception 'committee_decision_forbidden' using errcode = '42501';
  end if;
  if p_decision not in ('approve', 'reject', 'adjourn') then
    raise exception 'committee_decision_invalid' using errcode = '22023';
  end if;
  if p_decision = 'adjourn' and normalized_reason is null then
    raise exception 'committee_adjourn_reason_required' using errcode = '22023';
  end if;

  select * into dossier_row from public.dossiers
  where id = p_dossier_id and deleted_at is null for update;
  if dossier_row.id is null then raise exception 'committee_dossier_not_found' using errcode = 'P0002'; end if;
  if dossier_row.current_phase is distinct from 'committees' then
    raise exception 'committee_dossier_not_in_decision_phase' using errcode = '42501';
  end if;
  if dossier_row.committee_decision in ('approve', 'reject') then
    raise exception 'committee_dossier_already_decided' using errcode = '23514';
  end if;

  select * into session_row from public.committee_deliberations
  where dossier_id = dossier_row.id and deleted_at is null
  order by created_at desc limit 1 for update;

  if session_row.id is not null then
    insert into public.deliberation_lines (
      deliberation_id, dossier_id, signer_id, signer_role, vote, comment, signed_at, created_by
    ) values (
      session_row.id, dossier_row.id, actor_id, actor_role,
      case p_decision when 'approve' then 'approve' when 'reject' then 'reject' else 'conditional' end,
      case when p_decision = 'adjourn' then normalized_reason else null end,
      now(), actor_id
    )
    on conflict (deliberation_id, signer_id) where deleted_at is null
    do update set vote = excluded.vote, comment = excluded.comment, signed_at = excluded.signed_at,
      signer_role = excluded.signer_role, updated_by = actor_id;

    update public.committee_deliberations set
      status = case when p_decision = 'adjourn' then 'adjourned' else 'deliberated' end,
      updated_by = actor_id
    where id = session_row.id;
  end if;

  update public.dossiers set
    committee_decision = p_decision,
    committee_decision_reason = case when p_decision = 'adjourn' then normalized_reason else null end,
    committee_decided_by = actor_id,
    committee_decided_at = now(),
    updated_by = actor_id
  where id = dossier_row.id;

  insert into public.dossier_events (
    dossier_id, event_type, actor_id, actor_role, occurred_at, payload, legal_basis
  ) values (
    dossier_row.id, 'COMMITTEE_DECISION', actor_id, actor_role, now(),
    jsonb_build_object('deliberation_id', session_row.id, 'decision', p_decision, 'reason', normalized_reason),
    'Décision enregistrée par un membre habilité du comité de crédit.'
  );
end;
$function$;

revoke all on function public.decide_credit_dossier(uuid, text, text) from public, anon;
grant execute on function public.decide_credit_dossier(uuid, text, text) to authenticated;
