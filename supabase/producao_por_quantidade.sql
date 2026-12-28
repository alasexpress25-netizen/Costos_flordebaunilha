-- Flor de Baunilha — Produção por quantidade e tempos de produção (migração segura e idempotente)
-- NÃO apaga nem recria tabelas existentes.
-- NÃO altera tempo_preparo_min nem os cálculos de precificação das receitas antigas.

-- 1. Tempos detalhados de produção por receita (todos opcionais / NULL em receitas antigas)
alter table public.receitas
  add column if not exists tempo_fixo_ativo_min numeric,
  add column if not exists tempo_ativo_por_unidade_min numeric,
  add column if not exists tempo_descanso_min numeric;

-- 2. Atalhos configuráveis de produção em configuracoes (ex.: [12, 24, 48, 96])
alter table public.configuracoes
  add column if not exists atalhos_producao jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'receitas_tempos_producao_nao_negativos'
      and conrelid = 'public.receitas'::regclass
  ) then
    alter table public.receitas
      add constraint receitas_tempos_producao_nao_negativos
      check (
        (tempo_fixo_ativo_min is null or tempo_fixo_ativo_min >= 0)
        and (tempo_ativo_por_unidade_min is null or tempo_ativo_por_unidade_min >= 0)
        and (tempo_descanso_min is null or tempo_descanso_min >= 0)
      );
  end if;
end $$;
