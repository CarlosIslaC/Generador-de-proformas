-- Esquema de base de datos del Generador de Proformas (Supabase / Postgres)
-- Guarda clientes y proformas (solo datos, no imágenes).

-- Cada cuenta tiene sus propios clientes y proformas: cualquiera puede
-- crear una cuenta y usar la app, pero solo ve y modifica lo suyo.

-- ---------------------------------------------------------------
-- Fecha de actualización automática
-- ---------------------------------------------------------------
create or replace function public.tocar_actualizado_en()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------
-- Clientes
-- ---------------------------------------------------------------
create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nombre text not null check (length(trim(nombre)) > 0),
  documento text,              -- DNI o RUC
  telefono text,
  direccion text,
  email text,
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create unique index if not exists clientes_documento_unico
  on public.clientes (usuario_id, documento)
  where documento is not null and documento <> '';
create index if not exists clientes_usuario_idx on public.clientes (usuario_id);
create index if not exists clientes_nombre_idx on public.clientes (lower(nombre));

drop trigger if exists clientes_actualizado_en on public.clientes;
create trigger clientes_actualizado_en
  before update on public.clientes
  for each row execute function public.tocar_actualizado_en();

-- ---------------------------------------------------------------
-- Proformas
-- Los datos del cliente se copian en la proforma para que la
-- proforma impresa no cambie si luego se edita el cliente.
-- ---------------------------------------------------------------
create table if not exists public.proformas (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  numero bigint not null,          -- correlativo propio de cada cuenta (lo pone el trigger)
  cliente_id uuid references public.clientes (id) on delete set null,
  cliente_nombre text not null,
  cliente_documento text,
  cliente_telefono text,
  cliente_direccion text,
  fecha date not null default current_date,
  trabajo text not null,
  area text,
  items jsonb not null default '[]'::jsonb,   -- [{ "titulo": "...", "descripcion": "..." }]
  total numeric(12, 2) not null default 0,
  nota_total text,
  basada_en uuid references public.proformas (id) on delete set null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (usuario_id, numero)
);

create index if not exists proformas_cliente_idx on public.proformas (cliente_id);
create index if not exists proformas_basada_en_idx on public.proformas (basada_en);
create index if not exists proformas_creado_idx on public.proformas (creado_en desc);

-- Número correlativo por cuenta: 00001, 00002… para cada una.
create or replace function public.asignar_numero_proforma()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- evita que dos guardados simultáneos de la misma cuenta saquen el mismo número
  perform pg_advisory_xact_lock(hashtextextended(new.usuario_id::text, 0));
  select coalesce(max(p.numero), 0) + 1 into new.numero
    from public.proformas p where p.usuario_id = new.usuario_id;
  return new;
end;
$$;

drop trigger if exists proformas_numero on public.proformas;
create trigger proformas_numero
  before insert on public.proformas
  for each row execute function public.asignar_numero_proforma();

drop trigger if exists proformas_actualizado_en on public.proformas;
create trigger proformas_actualizado_en
  before update on public.proformas
  for each row execute function public.tocar_actualizado_en();

-- ---------------------------------------------------------------
-- Seguridad (RLS): cada cuenta solo ve y cambia lo suyo
-- ---------------------------------------------------------------
alter table public.clientes enable row level security;
alter table public.proformas enable row level security;

drop policy if exists "clientes: solo del dueño" on public.clientes;
create policy "clientes: solo del dueño" on public.clientes
  for all to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));

drop policy if exists "proformas: solo del dueño" on public.proformas;
create policy "proformas: solo del dueño" on public.proformas
  for all to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));

revoke all on public.clientes, public.proformas from anon;

-- ---------------------------------------------------------------
-- Ping: consulta mínima para que Supabase no pause la base por
-- inactividad (la usan GitHub Actions y la función de Netlify).
-- ---------------------------------------------------------------
create or replace function public.ping()
returns integer
language sql
stable
set search_path = ''
as $$ select 1 $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
