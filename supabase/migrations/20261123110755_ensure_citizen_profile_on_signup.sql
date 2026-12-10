-- Keep every citizen actor submit-ready even if an application-level signup
-- write was interrupted. The application still fills in the validated CNI,
-- phone, and consent data; this trigger creates only the baseline identity.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_type text;
begin
  v_actor_type := case
    when new.raw_user_meta_data ->> 'actor_type' in ('citizen', 'staff', 'service')
      then new.raw_user_meta_data ->> 'actor_type'
    else 'citizen'
  end;

  insert into public.actors (id, actor_type)
  values (new.id, v_actor_type)
  on conflict (id) do nothing;

  if v_actor_type = 'citizen' then
    insert into public.citizen_profiles (id, full_name, email, phone)
    values (
      new.id,
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      new.email,
      nullif(new.phone, '')
    )
    on conflict (id) do nothing;
  end if;

  return new;
end;
$function$;

-- Repair citizen actors created before the signup trigger guaranteed a
-- baseline profile. Do not alter existing or soft-deleted profile records.
insert into public.citizen_profiles (id, full_name, email, phone)
select
  actor.id,
  nullif(auth_user.raw_user_meta_data ->> 'full_name', ''),
  auth_user.email,
  nullif(auth_user.phone, '')
from public.actors as actor
join auth.users as auth_user on auth_user.id = actor.id
where actor.actor_type = 'citizen'
  and actor.deleted_at is null
  and not exists (
    select 1
    from public.citizen_profiles as profile
    where profile.id = actor.id
  )
on conflict (id) do nothing;
