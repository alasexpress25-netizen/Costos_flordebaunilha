-- Calculadora Flor de Baunilha — Estrutura e segurança (Supabase)
-- Antes de executar no SQL Editor do projeto Supabase de Flor:
-- substitua 'TU_EMAIL' e 'EMAIL_DE_LAIS' pelos emails reais (em letras minúsculas).

create table if not exists public.flor_calculadora (
  id integer primary key check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Ativa Row Level Security (RLS)
alter table public.flor_calculadora enable row level security;

-- Remove quaisquer políticas antigas ou genéricas (ex.: using (true))
do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'flor_calculadora'
  loop
    execute format('drop policy if exists %I on public.flor_calculadora', pol.policyname);
  end loop;
end $$;

-- Revoga qualquer acesso anônimo ou público e concede apenas o necessário para authenticated
revoke all on table public.flor_calculadora from anon, public;
grant select, insert, update on table public.flor_calculadora to authenticated;

-- Política única restrita exclusivamente aos emails autorizados
create policy "flor_calculadora_allowed_users"
  on public.flor_calculadora
  for all
  to authenticated
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) in (
      lower('TU_EMAIL'),
      lower('EMAIL_DE_LAIS')
    )
  )
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) in (
      lower('TU_EMAIL'),
      lower('EMAIL_DE_LAIS')
    )
  );
