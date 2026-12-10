-- A transfer grants one active staff user access to one dossier without
-- changing the dossier's assigned GESTIONNAIRE or the user's global role.
create table if not exists private.dossier_role_transfers (
  id uuid primary key default gen_random_uuid(),
  dossier_id uuid not null references public.dossiers(id) on delete cascade,
  recipient_user_id uuid not null references public.actors(id) on delete cascade,
  recipient_role text not null,
  transferred_by uuid not null references public.actors(id),
  reason text not null check (length(trim(reason)) >= 10),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references public.actors(id)
);

create unique index if not exists dossier_role_transfers_one_active_per_dossier
  on private.dossier_role_transfers(dossier_id)
  where ended_at is null;
create index if not exists dossier_role_transfers_recipient_active_idx
  on private.dossier_role_transfers(recipient_user_id, recipient_role, dossier_id)
  where ended_at is null;

-- The manager has an explicit capability for transferring a dossier.
insert into ref.role_capability(role_code, capability)
values ('GESTIONNAIRE', 'dossier:assign')
on conflict (role_code, capability) do nothing;
update ref.role_capability set deleted_at = null, deleted_by = null
where role_code = 'GESTIONNAIRE' and capability = 'dossier:assign' and deleted_at is not null;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'kyc.decision', 'document.requested', 'document.validated', 'document.rejected',
  'document.uploaded', 'committee.decision', 'loan.offer', 'disbursement.released',
  'payoff.statement', 'mainlevee.ready', 'support.message', 'dossier.updated',
  'dossier.assigned', 'profile.name_correction_requested', 'profile.name_correction_decided'
));

create or replace function private.can_act_on_dossier(
  p_pole text,
  p_owner uuid,
  p_dossier_agency uuid default null,
  p_dossier_is_diaspora boolean default false,
  p_dossier_id uuid default null
) returns boolean
language sql stable security definer set search_path = '' as $$
  with ctx as (
    select (select private.pole_scope(p_pole)) as scope
  ),
  mandate as (
    select exists (
      select 1
      from public.dossier_parties dp
      join public.grants g
        on g.dossier_id = dp.dossier_id
       and g.party_id = dp.party_id
      where p_dossier_id is not null
        and dp.dossier_id = p_dossier_id
        and dp.deleted_at is null
        and g.deleted_at is null
        and g.revoked_at is null
        and (g.valid_from is null or g.valid_from <= now())
        and (g.valid_to is null or g.valid_to > now())
    ) as has_mandate
  )
  select case
    when p_dossier_id is not null and exists (
      select 1 from private.dossier_role_transfers transfer
      where transfer.dossier_id = p_dossier_id
        and transfer.recipient_user_id = (select auth.uid())
        and transfer.recipient_role = (select private.current_role())
        and transfer.ended_at is null
    ) then true
    when p_pole is null then false
    when ctx.scope is null then false
    when ctx.scope = 'ALL' then true
    when ctx.scope = 'OWN_AGENCY' then
      p_dossier_agency is not null
      and p_dossier_agency = (select private.actor_agency_id())
    when ctx.scope = 'OWN_PORTFOLIO' then
      p_owner is not null and p_owner = (select auth.uid())
    when ctx.scope = 'OWN_FILES' then
      (p_owner is not null and p_owner = (select auth.uid()))
      or (select has_mandate from mandate)
    when ctx.scope = 'DIASPORA_FILES' then
      p_dossier_is_diaspora
      and (
        (p_owner is not null and p_owner = (select auth.uid()))
        or (select has_mandate from mandate)
      )
    else false
  end
  from ctx;
$$;

comment on function private.can_act_on_dossier(text, uuid, uuid, boolean, uuid) is
  'Checks role scope, dossier ownership, active mandates, and a dossier-specific role transfer.';

create or replace function public.has_active_dossier_transfer(p_dossier_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.uid()), null) is not null
    and exists (
      select 1 from private.dossier_role_transfers transfer
      where transfer.dossier_id = p_dossier_id
        and transfer.recipient_user_id = (select auth.uid())
        and transfer.recipient_role = (select private.current_role())
        and transfer.ended_at is null
    );
$$;
revoke all on function public.has_active_dossier_transfer(uuid) from public, anon;
grant execute on function public.has_active_dossier_transfer(uuid) to authenticated;

create or replace function public.transfer_dossier_to_role(
  p_dossier_id uuid,
  p_recipient_user_id uuid,
  p_recipient_role text,
  p_reason text
) returns text
language plpgsql security definer set search_path = '' as $function$
declare
  dossier_row public.dossiers%rowtype;
  recipient_name text;
  effective_role text;
  transfer_id uuid;
  reason text := trim(coalesce(p_reason, ''));
begin
  if (select private.current_role()) <> 'GESTIONNAIRE'
     or not (select private.has_capability('GESTIONNAIRE', 'dossier:assign')) then
    raise exception 'dossier_transfer_forbidden' using errcode = '42501';
  end if;
  if p_recipient_role is null or p_recipient_role = 'CITIZEN'
     or p_recipient_user_id is null then
    raise exception 'invalid_dossier_transfer_recipient' using errcode = '22023';
  end if;
  if length(reason) < 10 then
    raise exception 'dossier_transfer_reason_required' using errcode = '22023';
  end if;

  select * into dossier_row
  from public.dossiers
  where id = p_dossier_id and deleted_at is null
  for update;
  if not found then raise exception 'dossier_not_found' using errcode = 'P0002'; end if;
  if dossier_row.owner_user_id is distinct from (select auth.uid()) then
    raise exception 'dossier_transfer_out_of_scope' using errcode = '42501';
  end if;

  select assignment.role, coalesce(nullif(trim(profile.full_name), ''), account.email)
    into effective_role, recipient_name
  from public.staff_assignments assignment
  join public.staff_profiles profile
    on profile.id = assignment.actor_id and profile.deleted_at is null
  join public.actors actor
    on actor.id = assignment.actor_id and actor.actor_type = 'staff' and actor.deleted_at is null
  join auth.users account
    on account.id = assignment.actor_id
   and (account.banned_until is null or account.banned_until <= now())
  where assignment.actor_id = p_recipient_user_id
    and assignment.deleted_at is null
    and assignment.starts_at <= now()
    and (assignment.ends_at is null or assignment.ends_at > now())
  order by assignment.starts_at desc, assignment.created_at desc
  limit 1;

  if effective_role is null or effective_role <> p_recipient_role then
    raise exception 'dossier_transfer_recipient_not_active_in_role' using errcode = '23514';
  end if;

  update private.dossier_role_transfers
  set ended_at = now(), ended_by = (select auth.uid())
  where dossier_id = p_dossier_id and ended_at is null;

  insert into private.dossier_role_transfers (
    dossier_id, recipient_user_id, recipient_role, transferred_by, reason
  ) values (
    p_dossier_id, p_recipient_user_id, p_recipient_role, (select auth.uid()), reason
  ) returning id into transfer_id;

  insert into public.dossier_events (
    dossier_id, event_type, actor_id, actor_role, payload, legal_basis, occurred_at
  ) values (
    p_dossier_id, 'DOSSIER_TRANSFERRED', (select auth.uid()), (select private.current_role()),
    jsonb_build_object(
      'transfer_id', transfer_id,
      'recipient_user_id', p_recipient_user_id,
      'recipient_role', p_recipient_role,
      'recipient_name', recipient_name,
      'reason', reason,
      'duc_code', dossier_row.duc_code
    ),
    'Accès nominatif au dossier transféré par le gestionnaire responsable.', now()
  );

  insert into public.notifications (
    recipient_user_id, type, title, body, dossier_id, action_url
  ) values (
    p_recipient_user_id,
    'dossier.assigned',
    'Un dossier vous a été transféré',
    'Le dossier ' || dossier_row.duc_code || ' vous a été transféré. Motif : ' || reason,
    p_dossier_id,
    '/portail-cfc/kanban/' || p_dossier_id::text
  );

  return recipient_name;
end;
$function$;
revoke all on function public.transfer_dossier_to_role(uuid, uuid, text, text) from public, anon;
grant execute on function public.transfer_dossier_to_role(uuid, uuid, text, text) to authenticated;
