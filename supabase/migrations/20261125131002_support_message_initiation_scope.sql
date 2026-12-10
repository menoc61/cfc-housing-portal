-- A sender may create a dossier conversation only as its citizen or as a
-- staff member authorized to act on that dossier. Keep non-dossier support
-- rooms available to authenticated users.
drop policy if exists support_messages_write on public.support_messages;
create policy support_messages_write on public.support_messages for insert to authenticated
  with check (
    author_user_id = (select auth.uid())
    and (
      dossier_id is null
      or exists (
        select 1
        from public.dossiers d
        where d.id = support_messages.dossier_id
          and d.deleted_at is null
          and (
            d.citizen_id = (select auth.uid())
            or (
              (select private.current_role()) is not null
              and (select private.current_role()) <> 'CITIZEN'
              and (select private.has_capability((select private.current_role()), 'dossier:read'))
              and (select private.can_act_on_dossier(
                (select private.current_pole()),
                d.owner_user_id,
                d.agency_id,
                d.is_diaspora,
                d.id
              ))
            )
          )
      )
    )
  );
