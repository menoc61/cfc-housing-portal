-- A DUC manager can decide any currently actionable document in their own
-- portfolio. Decisions by other staff roles remain phase and stage scoped.
create or replace function public.decide_dossier_document(
  p_document_id uuid,
  p_decision text,
  p_note text
) returns text
language plpgsql security definer set search_path = '' as $function$
declare
  document_row public.dossier_documents%rowtype;
  dossier_row public.dossiers%rowtype;
  decision text := lower(trim(coalesce(p_decision, '')));
  note text := trim(coalesce(p_note, ''));
  event_type text;
  decision_capability text;
  manager_can_decide boolean := false;
begin
  if p_document_id is null or decision not in ('validated', 'rejected', 'under_review') then
    raise exception 'invalid_document_decision' using errcode = '42501';
  end if;

  select * into document_row
  from public.dossier_documents
  where id = p_document_id and deleted_at is null
  for update;
  if not found then raise exception 'document_not_found' using errcode = '42501'; end if;

  select * into dossier_row
  from public.dossiers
  where id = document_row.dossier_id and deleted_at is null;
  if not found then raise exception 'dossier_not_found' using errcode = '42501'; end if;

  decision_capability := case when decision = 'rejected' then 'document:reject' else 'document:validate' end;
  if private.current_role() = 'GESTIONNAIRE'
    and private.has_capability(private.current_role(), decision_capability)
    and private.can_act_on_dossier(
      private.current_pole(), dossier_row.owner_user_id, dossier_row.agency_id,
      dossier_row.is_diaspora, dossier_row.id
    ) then
    manager_can_decide := true;
  end if;

  if not manager_can_decide and not private.can_act_on_document(
    dossier_row.id, document_row.doc_type_code, document_row.chemise_code,
    case decision when 'rejected' then 'reject' else 'validate' end
  ) then
    raise exception 'document_decision_forbidden' using errcode = '42501';
  end if;
  if document_row.status not in ('uploaded', 'under_review') then
    raise exception 'document_not_decidable' using errcode = '42501';
  end if;
  if decision in ('rejected', 'under_review') and note = '' then
    raise exception 'motif_required' using errcode = '42501';
  end if;

  event_type := case decision
    when 'validated' then 'DOCUMENT_VALIDATED'
    when 'under_review' then 'DOCUMENT_UNDER_REVIEW'
    else 'DOCUMENT_REJECTED'
  end;

  update public.dossier_documents
  set status = decision,
      validated_by = case when decision = 'under_review' then validated_by else (select auth.uid()) end,
      validated_at = case when decision = 'under_review' then validated_at else now() end,
      rejection_reason = case when decision = 'rejected' then note else null end,
      review_note = case when decision = 'under_review' then note else null end,
      updated_at = now(),
      updated_by = (select auth.uid())
  where id = document_row.id;

  insert into public.dossier_events (
    dossier_id, event_type, actor_id, actor_role, payload, legal_basis, occurred_at
  ) values (
    dossier_row.id, event_type, (select auth.uid()), (select private.current_role()),
    jsonb_build_object(
      'document_id', document_row.id, 'doc_type_code', document_row.doc_type_code,
      'decision', decision, 'note', nullif(note, ''), 'duc_code', dossier_row.duc_code
    ),
    'Contrôle documentaire selon le circuit et la phase en vigueur.', now()
  );
  return event_type;
end;
$function$;

revoke all on function public.decide_dossier_document(uuid, text, text) from public, anon;
grant execute on function public.decide_dossier_document(uuid, text, text) to authenticated, service_role;
