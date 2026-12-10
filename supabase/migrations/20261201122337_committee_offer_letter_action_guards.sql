-- Associate the official letter with the guarantee/contract chemise.
update ref.document_type set chemise_code = 'C3', updated_at = now()
where code = 'LETTRE_ACCORD_PRET' and chemise_code is distinct from 'C3';

create or replace function public.mark_loan_offer_letter_viewed(p_letter_id uuid) returns void
language plpgsql security definer set search_path = '' as $function$
begin
  update public.loan_offer_letters l set viewed_by = (select auth.uid()), viewed_at = now()
  where l.id = p_letter_id and l.viewed_at is null
    and exists (select 1 from public.dossiers d where d.id = l.dossier_id and d.citizen_id = (select auth.uid()));
  if not found and not exists (
    select 1 from public.loan_offer_letters l join public.dossiers d on d.id = l.dossier_id
    where l.id = p_letter_id and l.viewed_at is not null and d.citizen_id = (select auth.uid())
  ) then raise exception 'loan_offer_letter_not_found' using errcode = '42501'; end if;
end;
$function$;
revoke all on function public.mark_loan_offer_letter_viewed(uuid) from public, anon;
grant execute on function public.mark_loan_offer_letter_viewed(uuid) to authenticated;

create or replace function public.accept_loan_offer_letter(p_letter_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $function$
declare accepted_at timestamptz;
begin
  update public.loan_offer_letters l set accepted_by = (select auth.uid()), accepted_at = now()
  where l.id = p_letter_id and l.accepted_at is null and l.viewed_at is not null
    and exists (select 1 from public.dossiers d where d.id = l.dossier_id and d.citizen_id = (select auth.uid()));
  if not found then raise exception 'loan_offer_letter_not_available' using errcode = '42501'; end if;
  update public.loan_offers o set status = 'accepted', updated_by = (select auth.uid())
  where o.id = (select l.loan_offer_id from public.loan_offer_letters l where l.id = p_letter_id);
  select l.accepted_at into accepted_at from public.loan_offer_letters l where l.id = p_letter_id;
  return accepted_at;
end;
$function$;
revoke all on function public.accept_loan_offer_letter(uuid) from public, anon;
grant execute on function public.accept_loan_offer_letter(uuid) to authenticated;

create or replace function private.reject_closed_dossier_document_write()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  if tg_op = 'UPDATE' and exists (
    select 1 from public.loan_offer_letters l where l.document_id = old.id and l.accepted_at is not null
  ) then raise exception 'loan_offer_letter_already_accepted' using errcode = '42501'; end if;
  if exists (select 1 from public.dossiers d where d.id = new.dossier_id and d.status = 'closed') then
    raise exception 'dossier_closed' using errcode = '42501';
  end if;
  return new;
end;
$function$;

create or replace function public.delete_loan_offer_letter_document(p_document_id uuid) returns text
language plpgsql security definer set search_path = '' as $function$
declare
  actor_id uuid := (select auth.uid());
  actor_role text := (select private.current_role());
  storage_path text;
  uploader_id uuid;
  dossier_id uuid;
  accepted_at timestamptz;
begin
  if actor_id is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select dd.storage_path, dd.uploaded_by, dd.dossier_id, letter.accepted_at
  into storage_path, uploader_id, dossier_id, accepted_at
  from public.dossier_documents dd
  join public.loan_offer_letters letter on letter.document_id = dd.id
  where dd.id = p_document_id and dd.deleted_at is null
  for update of dd, letter;
  if storage_path is null then raise exception 'loan_offer_letter_not_found' using errcode = 'P0002'; end if;
  if accepted_at is not null then raise exception 'loan_offer_letter_already_accepted' using errcode = '42501'; end if;
  if (select private.has_capability(actor_role, 'admin:roles')) is not true
     and (uploader_id is distinct from actor_id
       or (select private.has_capability(actor_role, 'committee:deliberate')) is not true) then
    raise exception 'loan_offer_letter_delete_forbidden' using errcode = '42501';
  end if;
  if not (select private.can_act_on_dossier((select private.current_pole()),
    (select d.owner_user_id from public.dossiers d where d.id = dossier_id),
    (select d.agency_id from public.dossiers d where d.id = dossier_id),
    (select d.is_diaspora from public.dossiers d where d.id = dossier_id), dossier_id)) then
    raise exception 'loan_offer_letter_delete_forbidden' using errcode = '42501';
  end if;
  update public.dossier_documents set deleted_at = now(), deleted_by = actor_id, updated_by = actor_id
  where id = p_document_id;
  return storage_path;
end;
$function$;
revoke all on function public.delete_loan_offer_letter_document(uuid) from public, anon;
grant execute on function public.delete_loan_offer_letter_document(uuid) to authenticated;
