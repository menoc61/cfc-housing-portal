-- ref.process_phase has no soft-delete column; the previous RPC version
-- referenced a nonexistent phase.deleted_at field and failed before moving
-- any dossier.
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
  where phase.code = trim(p_phase_code);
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
