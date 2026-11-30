-- Enlaces de un solo uso para que un dueño o cajero cree (invitación) o cambie
-- (restablecer) su propia contraseña. El super admin (o el dueño, para sus
-- cajeros) genera el enlace y lo manda por WhatsApp: nadie más conoce la clave.
-- Solo se guarda el hash SHA-256 del token. Sin políticas: solo la service role.
create table public.staff_access_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  purpose text not null check (purpose in ('invite', 'reset')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index staff_access_links_user_idx on public.staff_access_links (user_id);

alter table public.staff_access_links enable row level security;
revoke all on public.staff_access_links from anon, authenticated;
