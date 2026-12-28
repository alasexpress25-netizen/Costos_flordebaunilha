-- Flor de Baunilha — Tabelas relacionais (idempotente)
-- Antes de executar no SQL Editor do projeto Supabase de Flor:
-- substitua 'TU_EMAIL' e 'EMAIL_DE_LAIS' pelos emails reais (em letras minúsculas).
--
-- Nota: a tabela antiga `flor_calculadora` NÃO é alterada nem apagada aqui;
-- ela permanece como respaldo após a migração automática no primeiro login.

create extension if not exists pgcrypto;

-- 1. Ingredientes
create table if not exists public.ingredientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  unidade text not null check (unidade in ('g', 'kg', 'ml', 'l', 'un')),
  preco numeric not null default 0,
  quantidade_pacote numeric not null default 1,
  fornecedor text,
  observacoes text,
  ultima_compra date,
  ativo boolean not null default true,
  is_example boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Embalagens (mesma estrutura de ingredientes)
create table if not exists public.embalagens (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  unidade text not null check (unidade in ('g', 'kg', 'ml', 'l', 'un')),
  preco numeric not null default 0,
  quantidade_pacote numeric not null default 1,
  fornecedor text,
  observacoes text,
  ultima_compra date,
  ativo boolean not null default true,
  is_example boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Receitas
create table if not exists public.receitas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  categoria text default 'Doces Finos',
  is_subreceita boolean not null default false,
  rendimento numeric default 1,
  unidade_rendimento text default 'un',
  tempo_preparo_min int default 60,
  nivel_operacional text default 'moderada' check (nivel_operacional in ('leve', 'moderada', 'intensa', 'manual')),
  custo_op_manual numeric default 0,
  mao_de_obra numeric default 0,
  margem numeric default 70,
  preco_atual numeric default 0,
  preco_atacado numeric default 0,
  perda_percent numeric default 0,
  entrega_por_unidade numeric default 0,
  taxa_pagamento_percent numeric default 0,
  foto_url text,
  modo_preparo text,
  observacoes text,
  ativa boolean not null default true,
  is_example boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Itens de receita (ingredientes, embalagens e subreceitas)
create table if not exists public.receita_itens (
  id uuid primary key default gen_random_uuid(),
  receita_id uuid not null references public.receitas(id) on delete cascade,
  tipo text not null check (tipo in ('ingrediente', 'embalagem', 'subreceita')),
  ingrediente_id uuid references public.ingredientes(id),
  embalagem_id uuid references public.embalagens(id),
  subreceita_id uuid references public.receitas(id),
  quantidade numeric not null,
  unidade text
);

create index if not exists idx_receita_itens_receita_id on public.receita_itens(receita_id);
create index if not exists idx_receita_itens_ingrediente_id on public.receita_itens(ingrediente_id);
create index if not exists idx_receita_itens_embalagem_id on public.receita_itens(embalagem_id);
create index if not exists idx_receita_itens_subreceita_id on public.receita_itens(subreceita_id);

-- 5. Histórico de preços
create table if not exists public.historico_precos (
  id uuid primary key default gen_random_uuid(),
  ingrediente_id uuid references public.ingredientes(id) on delete cascade,
  embalagem_id uuid references public.embalagens(id) on delete cascade,
  preco_antigo numeric,
  preco_novo numeric,
  quantidade_pacote numeric,
  unidade text,
  fornecedor text,
  alterado_por text,
  created_at timestamptz not null default now()
);

create index if not exists idx_historico_precos_ingrediente_id on public.historico_precos(ingrediente_id);
create index if not exists idx_historico_precos_embalagem_id on public.historico_precos(embalagem_id);

-- 6. Configurações (linha única id = 1)
create table if not exists public.configuracoes (
  id int primary key check (id = 1),
  custo_leve numeric not null default 4.5,
  custo_moderada numeric not null default 8.0,
  custo_intensa numeric not null default 14.0,
  margens jsonb not null default '[50, 70, 100]'::jsonb,
  renda_desejada numeric not null default 4000,
  horas_mes numeric not null default 160,
  nome_negocio text default 'Flor de Baunilha',
  updated_at timestamptz not null default now()
);

-- Segurança (RLS) em todas as tabelas novas
do $$
declare
  tbl text;
  pol record;
begin
  foreach tbl in array array[
    'ingredientes',
    'embalagens',
    'receitas',
    'receita_itens',
    'historico_precos',
    'configuracoes'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);

    -- Remove políticas antigas/genéricas para manter o script idempotente
    for pol in
      select policyname
      from pg_policies
      where schemaname = 'public'
        and tablename = tbl
    loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, tbl);
    end loop;

    -- Revoga qualquer acesso anônimo ou público
    execute format('revoke all on table public.%I from anon, public', tbl);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', tbl);

    -- Política única restrita exclusivamente aos emails autorizados
    execute format(
      'create policy %I on public.%I for all to authenticated ' ||
      'using (lower(coalesce(auth.jwt() ->> ''email'', '''')) in (lower(''TU_EMAIL''), lower(''EMAIL_DE_LAIS''))) ' ||
      'with check (lower(coalesce(auth.jwt() ->> ''email'', '''')) in (lower(''TU_EMAIL''), lower(''EMAIL_DE_LAIS'')))',
      tbl || '_allowed_users',
      tbl
    );
  end loop;
end $$;
