-- Flor de Baunilha — Módulo de Estoque (idempotente)
-- Execute no SQL Editor do projeto Supabase de Flor APÓS supabase/tabelas.sql.
-- Antes de executar, substitua 'TU_EMAIL' e 'EMAIL_DE_LAIS' pelos emails reais (em minúsculas).

create extension if not exists pgcrypto;

-- 1. Movimentos de estoque (o saldo NÃO é guardado; é sempre a soma dos movimentos)
create table if not exists public.estoque_movimentos (
  id uuid primary key default gen_random_uuid(),
  tipo_item text not null check (tipo_item in ('ingrediente', 'embalagem')),
  ingrediente_id uuid references public.ingredientes(id) on delete cascade,
  embalagem_id uuid references public.embalagens(id) on delete cascade,
  tipo_movimento text not null check (tipo_movimento in ('entrada_compra', 'saida_producao', 'ajuste', 'perda')),
  quantidade numeric not null,
  unidade text not null check (unidade in ('g', 'kg', 'ml', 'l', 'un')),
  custo_unitario numeric,
  receita_id uuid references public.receitas(id) on delete set null,
  pedido_id uuid,
  observacoes text,
  criado_por text,
  created_at timestamptz not null default now(),
  constraint estoque_movimentos_item_fk_check check (
    (tipo_item = 'ingrediente' and ingrediente_id is not null and embalagem_id is null)
    or
    (tipo_item = 'embalagem' and embalagem_id is not null and ingrediente_id is null)
  )
);

create index if not exists idx_estoque_movimentos_ingrediente_id on public.estoque_movimentos(ingrediente_id);
create index if not exists idx_estoque_movimentos_embalagem_id on public.estoque_movimentos(embalagem_id);
create index if not exists idx_estoque_movimentos_receita_id on public.estoque_movimentos(receita_id);
create index if not exists idx_estoque_movimentos_created_at on public.estoque_movimentos(created_at desc);

-- 2. Estoque mínimo configurável por item
create table if not exists public.estoque_minimo (
  id uuid primary key default gen_random_uuid(),
  tipo_item text not null check (tipo_item in ('ingrediente', 'embalagem')),
  ingrediente_id uuid references public.ingredientes(id) on delete cascade,
  embalagem_id uuid references public.embalagens(id) on delete cascade,
  quantidade_minima numeric not null default 0 check (quantidade_minima >= 0),
  unique (tipo_item, ingrediente_id, embalagem_id),
  constraint estoque_minimo_item_fk_check check (
    (tipo_item = 'ingrediente' and ingrediente_id is not null and embalagem_id is null)
    or
    (tipo_item = 'embalagem' and embalagem_id is not null and ingrediente_id is null)
  )
);

-- Índices únicos parciais garantem unicidade mesmo com o outro FK NULL
create unique index if not exists idx_estoque_minimo_unique_ing
  on public.estoque_minimo(ingrediente_id)
  where tipo_item = 'ingrediente' and ingrediente_id is not null;

create unique index if not exists idx_estoque_minimo_unique_emb
  on public.estoque_minimo(embalagem_id)
  where tipo_item = 'embalagem' and embalagem_id is not null;

-- 3. View de saldo calculado dinamicamente (com conversão g/kg e ml/l para a unidade do cadastro)
create or replace view public.estoque_saldo
with (security_invoker = true) as
with itens as (
  select
    'ingrediente'::text as tipo_item,
    i.id as ingrediente_id,
    null::uuid as embalagem_id,
    i.nome,
    i.unidade as unidade_cadastro,
    i.ativo
  from public.ingredientes i
  union all
  select
    'embalagem'::text as tipo_item,
    null::uuid as ingrediente_id,
    e.id as embalagem_id,
    e.nome,
    e.unidade as unidade_cadastro,
    e.ativo
  from public.embalagens e
),
movs_norm as (
  select
    m.tipo_item,
    m.ingrediente_id,
    m.embalagem_id,
    case
      when lower(m.unidade) = lower(it.unidade_cadastro) then m.quantidade
      when lower(m.unidade) = 'g' and lower(it.unidade_cadastro) = 'kg' then m.quantidade / 1000.0
      when lower(m.unidade) = 'kg' and lower(it.unidade_cadastro) = 'g' then m.quantidade * 1000.0
      when lower(m.unidade) = 'ml' and lower(it.unidade_cadastro) = 'l' then m.quantidade / 1000.0
      when lower(m.unidade) = 'l' and lower(it.unidade_cadastro) = 'ml' then m.quantidade * 1000.0
      else 0
    end as qtd_convertida
  from public.estoque_movimentos m
  join itens it
    on it.tipo_item = m.tipo_item
   and ((m.tipo_item = 'ingrediente' and it.ingrediente_id = m.ingrediente_id)
     or (m.tipo_item = 'embalagem' and it.embalagem_id = m.embalagem_id))
)
select
  it.tipo_item,
  it.ingrediente_id,
  it.embalagem_id,
  it.nome,
  it.unidade_cadastro as unidade,
  coalesce(sum(mn.qtd_convertida), 0) as saldo_atual,
  coalesce(em.quantidade_minima, 0) as quantidade_minima,
  it.ativo
from itens it
left join movs_norm mn
  on mn.tipo_item = it.tipo_item
 and ((it.tipo_item = 'ingrediente' and mn.ingrediente_id = it.ingrediente_id)
   or (it.tipo_item = 'embalagem' and mn.embalagem_id = it.embalagem_id))
left join public.estoque_minimo em
  on em.tipo_item = it.tipo_item
 and ((it.tipo_item = 'ingrediente' and em.ingrediente_id = it.ingrediente_id)
   or (it.tipo_item = 'embalagem' and em.embalagem_id = it.embalagem_id))
group by
  it.tipo_item,
  it.ingrediente_id,
  it.embalagem_id,
  it.nome,
  it.unidade_cadastro,
  em.quantidade_minima,
  it.ativo;

-- 4. Segurança (RLS) nas tabelas e view de estoque
do $$
declare
  tbl text;
  pol record;
begin
  foreach tbl in array array['estoque_movimentos', 'estoque_minimo']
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

revoke all on public.estoque_saldo from anon, public;
grant select on public.estoque_saldo to authenticated;
