-- Décisions de comité révisables après ajournement et lettre d'accord.
create or replace function public.decide_credit_dossier(
  p_dossier_id uuid, p_decision text, p_reason text default null
) returns void language plpgsql security definer set search_path = '' as $function$
declare
  actor_id uuid := (select auth.uid());
  actor_role text := (select private.current_role());
  dossier_row public.dossiers%rowtype;
  session_row public.committee_deliberations%rowtype;
  normalized_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if actor_id is null or not (select private.has_capability(actor_role, 'committee:deliberate')) then
    raise exception 'committee_decision_forbidden' using errcode = '42501';
  end if;
  if p_decision not in ('approve', 'reject', 'adjourn') then raise exception 'committee_decision_invalid' using errcode = '22023'; end if;
  if p_decision = 'adjourn' and normalized_reason is null then raise exception 'committee_adjourn_reason_required' using errcode = '22023'; end if;
  select * into dossier_row from public.dossiers where id = p_dossier_id and deleted_at is null for update;
  if dossier_row.id is null then raise exception 'committee_dossier_not_found' using errcode = 'P0002'; end if;
  if dossier_row.current_phase is distinct from 'committees' then raise exception 'committee_dossier_not_in_decision_phase' using errcode = '42501'; end if;
  if dossier_row.committee_decision in ('approve', 'reject') then raise exception 'committee_dossier_already_decided' using errcode = '23514'; end if;
  select * into session_row from public.committee_deliberations where dossier_id = dossier_row.id and deleted_at is null order by created_at desc limit 1 for update;
  if session_row.id is not null then
    insert into public.deliberation_lines (deliberation_id, dossier_id, signer_id, signer_role, vote, comment, signed_at, created_by)
    values (session_row.id, dossier_row.id, actor_id, actor_role,
      case p_decision when 'approve' then 'approve' when 'reject' then 'reject' else 'conditional' end,
      normalized_reason, now(), actor_id)
    on conflict (deliberation_id, signer_id) where deleted_at is null
    do update set vote = excluded.vote, comment = excluded.comment, signed_at = excluded.signed_at, signer_role = excluded.signer_role, updated_by = actor_id;
    update public.committee_deliberations set status = case when p_decision = 'adjourn' then 'adjourned' else 'deliberated' end, updated_by = actor_id where id = session_row.id;
  end if;
  update public.dossiers set committee_decision = p_decision, committee_decision_reason = normalized_reason,
    committee_decided_by = actor_id, committee_decided_at = now(),
    status = case when p_decision = 'reject' then 'closed' else status end,
    closed_at = case when p_decision = 'reject' then coalesce(closed_at, now()) else closed_at end,
    updated_by = actor_id where id = dossier_row.id;
  insert into public.dossier_events (dossier_id, event_type, actor_id, actor_role, occurred_at, payload, legal_basis)
  values (dossier_row.id, 'COMMITTEE_DECISION', actor_id, actor_role, now(),
    jsonb_build_object('deliberation_id', session_row.id, 'decision', p_decision, 'reason', normalized_reason),
    'Décision enregistrée par un membre habilité du comité de crédit.');
end;
$function$;
revoke all on function public.decide_credit_dossier(uuid, text, text) from public, anon;
grant execute on function public.decide_credit_dossier(uuid, text, text) to authenticated;

insert into ref.document_nature (code, label) values ('PRET', 'Notification de prêt')
on conflict (code) do update set label = excluded.label;
insert into ref.document_type (code, nature_code, label, issuing_authority, issuing_country, accepted_mime,
  max_size_bytes, min_count, max_count, standalone_ok, requires_signature, requires_photograph, valid_from)
values ('LETTRE_ACCORD_PRET', 'PRET', 'Lettre de notification d’accord de prêt', 'CFC', 'CM',
  array['application/pdf'], 20971520, 1, 1, true, true, false, date '2020-01-01')
on conflict (code) do update set label = excluded.label, nature_code = excluded.nature_code,
  issuing_authority = excluded.issuing_authority, accepted_mime = excluded.accepted_mime;

create table if not exists public.loan_offer_letters (
  id uuid primary key default gen_random_uuid(),
  dossier_id uuid not null references public.dossiers(id) on delete cascade,
  loan_offer_id uuid not null references public.loan_offers(id) on delete cascade,
  document_id uuid not null unique references public.dossier_documents(id) on delete restrict,
  supplemental_fields jsonb not null default '{}'::jsonb,
  generated_by uuid references auth.users(id) on delete set null,
  generated_at timestamptz not null default now(),
  viewed_by uuid references auth.users(id) on delete set null,
  viewed_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint loan_offer_letters_acceptance_pair check ((accepted_at is null) = (accepted_by is null)),
  constraint loan_offer_letters_view_pair check ((viewed_at is null) = (viewed_by is null))
);
create unique index if not exists loan_offer_letters_offer_key on public.loan_offer_letters(loan_offer_id);
create index if not exists loan_offer_letters_dossier_idx on public.loan_offer_letters(dossier_id);
alter table public.loan_offer_letters enable row level security;
alter table public.loan_offer_letters force row level security;
revoke all on public.loan_offer_letters from anon, authenticated;
grant select on public.loan_offer_letters to authenticated;
create policy loan_offer_letters_read on public.loan_offer_letters for select to authenticated using (
  exists (select 1 from public.dossiers d where d.id = dossier_id and d.citizen_id = (select auth.uid()))
  or ((select private.has_capability((select private.current_role()), 'document:read'))
    and exists (select 1 from public.dossiers d where d.id = dossier_id and
      (select private.can_act_on_dossier((select private.current_pole()), d.owner_user_id, d.agency_id, d.is_diaspora, d.id))))
  or ((select private.has_capability((select private.current_role()), 'committee:read'))
    and exists (select 1 from public.dossiers d where d.id = dossier_id and
      (select private.can_act_on_dossier((select private.current_pole()), d.owner_user_id, d.agency_id, d.is_diaspora, d.id))))
);

-- Les écritures passent par cette RPC après génération du PDF sur le serveur.
create or replace function public.record_loan_offer_letter(
  p_dossier_id uuid, p_monthly_payment numeric, p_offer_amount numeric,
  p_rate numeric, p_duration_years smallint, p_valid_until date,
  p_supplemental_fields jsonb, p_storage_path text, p_filename text,
  p_size_bytes bigint, p_checksum text
) returns uuid language plpgsql security definer set search_path = '' as $function$
declare
  actor_id uuid := (select auth.uid());
  actor_role text := (select private.current_role());
  dossier_row public.dossiers%rowtype;
  offer_id uuid;
  document_id uuid;
  letter_id uuid;
begin
  if actor_id is null or not (select private.has_capability(actor_role, 'committee:deliberate')) then
    raise exception 'loan_offer_letter_forbidden' using errcode = '42501';
  end if;
  if p_monthly_payment <= 0 or p_offer_amount <= 0 or p_rate < 0 or p_duration_years <= 0
     or p_size_bytes <= 0 or p_size_bytes > 20971520 or p_checksum !~ '^[0-9a-f]{64}$'
     or nullif(btrim(p_storage_path), '') is null then
    raise exception 'loan_offer_letter_invalid' using errcode = '22023';
  end if;
  select * into dossier_row from public.dossiers where id = p_dossier_id and deleted_at is null for update;
  if dossier_row.id is null or dossier_row.current_phase is distinct from 'committees'
     or dossier_row.committee_decision is distinct from 'approve' or dossier_row.status = 'closed' then
    raise exception 'loan_offer_not_approved' using errcode = '42501';
  end if;

  select id into offer_id from public.loan_offers where dossier_id = p_dossier_id and deleted_at is null
    order by created_at desc limit 1 for update;
  if offer_id is null then
    insert into public.loan_offers (dossier_id, deliberation_id, offer_amount, rate, duration_years,
      monthly_payment, valid_until, status, issued_by, issued_at, created_by, updated_by)
    values (p_dossier_id,
      (select id from public.committee_deliberations where dossier_id = p_dossier_id and deleted_at is null order by created_at desc limit 1),
      p_offer_amount, p_rate, p_duration_years, p_monthly_payment, p_valid_until, 'issued', actor_id, now(), actor_id, actor_id)
    returning id into offer_id;
  else
    update public.loan_offers set offer_amount = p_offer_amount, rate = p_rate, duration_years = p_duration_years,
      monthly_payment = p_monthly_payment, valid_until = p_valid_until, status = 'issued',
      issued_by = actor_id, issued_at = now(), updated_by = actor_id where id = offer_id;
  end if;
  if exists (select 1 from public.loan_offer_letters l join public.dossier_documents dd on dd.id = l.document_id
    where l.loan_offer_id = offer_id and dd.deleted_at is null) then
    raise exception 'loan_offer_letter_already_generated' using errcode = '23505';
  end if;
  update public.dossiers set monthly_payment = p_monthly_payment, updated_by = actor_id where id = p_dossier_id;

  insert into public.dossier_documents (dossier_id, doc_type_code, chemise_code, storage_path,
    original_filename, mime_type, size_bytes, checksum_sha256, status, uploaded_by, uploaded_at, created_by)
  values (p_dossier_id, 'LETTRE_ACCORD_PRET', 'C3', p_storage_path, p_filename,
    'application/pdf', p_size_bytes, p_checksum, 'validated', actor_id, now(), actor_id)
  returning id into document_id;
  insert into public.loan_offer_letters (dossier_id, loan_offer_id, document_id, supplemental_fields, generated_by)
  values (p_dossier_id, offer_id, document_id, coalesce(p_supplemental_fields, '{}'::jsonb), actor_id)
  on conflict (loan_offer_id) do update set document_id = excluded.document_id,
    supplemental_fields = excluded.supplemental_fields, generated_by = actor_id, generated_at = now(),
    viewed_by = null, viewed_at = null, accepted_by = null, accepted_at = null
  returning id into letter_id;
  return letter_id;
end;
$function$;
revoke all on function public.record_loan_offer_letter(uuid,numeric,numeric,numeric,smallint,date,jsonb,text,text,bigint,text) from public, anon;
grant execute on function public.record_loan_offer_letter(uuid,numeric,numeric,numeric,smallint,date,jsonb,text,text,bigint,text) to authenticated;

create or replace function public.mark_loan_offer_letter_viewed(p_letter_id uuid) returns void
language plpgsql security definer set search_path = '' as $function$
begin
  update public.loan_offer_letters l set viewed_by = (select auth.uid()), viewed_at = now()
  where l.id = p_letter_id and l.viewed_at is null
    and exists (select 1 from public.dossiers d where d.id = l.dossier_id and d.citizen_id = (select auth.uid()));
  if not found and not exists (select 1 from public.loan_offer_letters l join public.dossiers d on d.id = l.dossier_id
      where l.id = p_letter_id and l.viewed_at is not null and d.citizen_id = (select auth.uid())) then
    raise exception 'loan_offer_letter_not_found' using errcode = '42501';
  end if;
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

create or replace function private.guard_dossier_phase_update()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare v_role text := (select private.current_role());
begin
  if old.status = 'closed' and new.current_phase is distinct from old.current_phase then
    raise exception 'dossier_closed' using errcode = '42501';
  end if;
  if new.current_phase is distinct from old.current_phase
     and coalesce(current_setting('app.system_update', true), '0') <> '1'
     and not (select private.has_capability(v_role, 'workflow:execute'))
     and not (select private.has_capability(v_role, 'dossier:phase:move')) then
    raise exception 'dossier_phase_move_forbidden' using errcode = '42501';
  end if;
  return new;
end;
$function$;

create or replace function private.reject_closed_dossier_document_write()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  if tg_op = 'UPDATE' and exists (select 1 from public.loan_offer_letters l
      where l.document_id = old.id and l.accepted_at is not null) then
    raise exception 'loan_offer_letter_already_accepted' using errcode = '42501';
  end if;
  if exists (select 1 from public.dossiers d where d.id = new.dossier_id and d.status = 'closed') then
    raise exception 'dossier_closed' using errcode = '42501';
  end if;
  return new;
end;
$function$;
drop trigger if exists reject_closed_dossier_document_write on public.dossier_documents;
create trigger reject_closed_dossier_document_write before insert or update on public.dossier_documents
for each row execute function private.reject_closed_dossier_document_write();
