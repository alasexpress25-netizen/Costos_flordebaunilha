-- Flor de Baunilha — Módulos de Clientes, Agenda de Encomendas e Financeiro (idempotente)
-- Execute no SQL Editor do projeto Supabase de Flor APÓS tabelas.sql e estoque.sql.
-- Antes de executar, substitua 'TU_EMAIL' e 'EMAIL_DE_LAIS' pelos emails reais (em minúsculas).

create extension if not exists pgcrypto;

-- 1. Clientes
create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  telefone text,
  endereco text,
  observacoes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_clientes_nome on public.clientes(nome);
create index if not exists idx_clientes_telefone on public.clientes(telefone);

-- 2. Agenda de encomendas
create table if not exists public.agenda (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references public.clientes(id) on delete set null,
  pedido_id uuid,
  titulo text not null,
  data_entrega date not null,
  hora_entrega time,
  descricao text,
  status text not null default 'pendente' check (status in ('pendente', 'em_producao', 'entregue', 'cancelado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_agenda_data_entrega on public.agenda(data_entrega);
create index if not exists idx_agenda_cliente_id on public.agenda(cliente_id);
create index if not exists idx_agenda_status on public.agenda(status);

-- 3. Financeiro
create table if not exists public.financeiro (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('receita', 'despesa')),
  categoria text,
  descricao text not null,
  valor numeric not null check (valor >= 0),
  data date not null,
  pago boolean not null default false,
  pedido_id uuid,
  observacoes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_financeiro_data on public.financeiro(data desc);
create index if not exists idx_financeiro_tipo on public.financeiro(tipo);
create index if not exists idx_financeiro_pago on public.financeiro(pago);

-- Segurança (RLS) em todas as tabelas novas
do $$
declare
  tbl text;
  pol record;
begin
  foreach tbl in array array['clientes', 'agenda', 'financeiro']
  loop
    execute format('alter table public.%I enable row level security', tbl);

    for pol in
      select policyname
      from pg_policies
      where schemaname = 'public'
        and tablename = tbl
    loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, tbl);
    end loop;

    execute format('revoke all on table public.%I from anon, public', tbl);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', tbl);

    execute format(
      'create policy %I on public.%I for all to authenticated ' ||
      'using (lower(coalesce(auth.jwt() ->> ''email'', '''')) in (lower(''TU_EMAIL''), lower(''EMAIL_DE_LAIS''))) ' ||
      'with check (lower(coalesce(auth.jwt() ->> ''email'', '''')) in (lower(''TU_EMAIL''), lower(''EMAIL_DE_LAIS'')))',
      tbl || '_allowed_users',
      tbl
    );
  end loop;
end $$;
