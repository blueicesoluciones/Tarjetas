-- Multisede: un cajero sin sede asignada (personal que rota entre sedes) elige
-- en el escáner la sede donde está, igual que el dueño. Un cajero con sede
-- asignada sigue sellando siempre en la suya (no la puede cambiar).
create or replace function public._resolve_branch(p_business_id uuid, p_branch_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
begin
  if public.auth_role() = 'cashier' then
    select branch_id into v_branch from public.profiles where id = auth.uid();
    if v_branch is not null then
      return v_branch;
    end if;
  end if;
  if p_branch_id is null then
    return null;
  end if;
  if not exists (
    select 1 from public.branches where id = p_branch_id and business_id = p_business_id and is_active
  ) then
    raise exception 'BRANCH_NOT_FOUND';
  end if;
  return p_branch_id;
end;
$$;

revoke all on function public._resolve_branch(uuid, uuid) from public, anon, authenticated;
