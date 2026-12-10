-- Staff with document:upload may add dossier documents in any non-committee
-- phase, provided the dossier remains in their normal assignment scope.
-- Committee deliberation is an explicit no-upload phase for every actor.
create or replace function private.can_act_on_document(
  p_dossier_id uuid,
  p_doc_type_code text,
  p_chemise_code text,
  p_action text
) returns boolean
language sql stable security definer set search_path = '' as $$
  with actor as (
    select (select auth.uid()) as actor_id,
           (select private.current_role()) as role_code
  ),
  dossier as (
    select d.id, d.citizen_id, d.owner_user_id, d.agency_id, d.is_diaspora,
           d.service_code, d.current_phase, d.onboarding_state, d.status,
           actor.role_code, actor.actor_id
    from public.dossiers d
    cross join actor
    where d.id = p_dossier_id and d.deleted_at is null
  ),
  eligible_requirement as (
    select requirement.stage
    from dossier d
    join ref.service_document_requirement requirement
      on requirement.service_code = d.service_code
    join ref.document_stage_phase stage
      on stage.stage_code = requirement.stage and stage.deleted_at is null
    join ref.document_type type
      on type.code = requirement.doc_type_code and type.deleted_at is null
    where requirement.doc_type_code = p_doc_type_code
      and requirement.deleted_at is null
      and requirement.effective_from <= current_date
      and (requirement.effective_to is null or requirement.effective_to >= current_date)
      and type.chemise_code = p_chemise_code
      and d.current_phase = stage.phase_code
  ),
  eligible_staff_stage as (
    select stage.stage_code
    from dossier d
    join ref.document_stage_phase stage
      on stage.phase_code = d.current_phase and stage.deleted_at is null
    join ref.document_stage_role_policy policy
      on policy.stage_code = stage.stage_code
     and policy.role_code = d.role_code
     and policy.action = 'upload'
     and policy.enabled
     and policy.deleted_at is null
    join ref.document_type type
      on type.code = p_doc_type_code
     and type.chemise_code = p_chemise_code
     and type.deleted_at is null
    where p_action = 'upload'
      and d.role_code is not null
      and private.has_capability(d.role_code, 'document:upload')
      and private.can_act_on_dossier(
        (select private.current_pole()),
        d.owner_user_id,
        d.agency_id,
        d.is_diaspora,
        d.id
      )
  ),
  eligible_staff_any_phase as (
    select d.id
    from dossier d
    where p_action = 'upload'
      and d.role_code is not null
      and d.current_phase is distinct from 'committees'
      and d.status is distinct from 'closed'
      and private.has_capability(d.role_code, 'document:upload')
      and private.can_act_on_dossier(
        (select private.current_pole()),
        d.owner_user_id,
        d.agency_id,
        d.is_diaspora,
        d.id
      )
      and exists (
        select 1 from ref.document_type type
        where type.code = p_doc_type_code
          and type.chemise_code = p_chemise_code
          and type.deleted_at is null
      )
  ),
  eligible_citizen_checklist_document as (
    select d.id
    from dossier d
    join ref.service_document_requirement requirement
      on requirement.service_code = d.service_code
     and requirement.doc_type_code = p_doc_type_code
     and requirement.deleted_at is null
     and requirement.effective_from <= current_date
     and (requirement.effective_to is null or requirement.effective_to >= current_date)
    join ref.document_type type
      on type.code = requirement.doc_type_code
     and type.chemise_code = p_chemise_code
     and type.deleted_at is null
    where p_action = 'upload'
      and d.role_code is null
      and d.citizen_id = d.actor_id
      and d.current_phase is distinct from 'committees'
      and d.status is distinct from 'closed'
      and p_chemise_code = 'C1'
  ),
  document_type as (
    select type.chemise_code
    from ref.document_type type
    where type.code = p_doc_type_code and type.deleted_at is null
  )
  select case
    when p_action not in ('upload', 'validate', 'reject') then false
    when not exists (select 1 from dossier) then false
    when p_action = 'upload'
      and exists (select 1 from dossier d where d.current_phase = 'committees') then false
    when p_action = 'upload'
      and exists (select 1 from eligible_staff_any_phase) then true
    when p_action = 'upload'
      and exists (select 1 from eligible_citizen_checklist_document) then true
    when p_chemise_code = 'C1'
      and p_action in ('validate', 'reject')
      and exists (select 1 from dossier d where d.role_code is not null and d.role_code <> 'GESTIONNAIRE') then false
    when p_action = 'upload'
      and p_chemise_code = 'C1'
      and exists (
        select 1 from dossier d
        where d.role_code is null
          and d.citizen_id = d.actor_id
          and d.onboarding_state in ('kyc', 'service', 'documents')
      )
      and exists (select 1 from document_type type where type.chemise_code = 'C1') then true
    when p_action = 'upload'
      and exists (select 1 from eligible_staff_stage) then true
    when not exists (select 1 from eligible_requirement) then false
    when p_action = 'upload' and exists (
      select 1 from dossier d
      where d.role_code is null and d.citizen_id = d.actor_id and p_chemise_code = 'C1'
    ) then true
    when not exists (
      select 1
      from dossier d
      join eligible_requirement requirement on true
      join ref.document_stage_role_policy policy
        on policy.stage_code = requirement.stage
       and policy.role_code = d.role_code
       and policy.action = p_action
       and policy.enabled
       and policy.deleted_at is null
      where private.has_capability(
        d.role_code,
        case p_action when 'upload' then 'document:upload'
          when 'validate' then 'document:validate' else 'document:reject' end
      )
        and private.can_act_on_dossier(
          (select private.current_pole()),
          d.owner_user_id,
          d.agency_id,
          d.is_diaspora,
          d.id
        )
    ) then false
    else true
  end;
$$;

revoke all on function private.can_act_on_document(uuid, text, text, text) from public;
grant execute on function private.can_act_on_document(uuid, text, text, text) to authenticated, service_role;
