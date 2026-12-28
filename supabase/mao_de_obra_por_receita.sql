-- Flor de Baunilha — Mão de obra por receita (migração segura e idempotente)
-- NÃO apaga nem recria tabelas existentes.
-- Receitas antigas ficam com tipo_mao_de_obra = NULL, continuando a usar a tarifa global atual
-- (renda_desejada / horas_mes) sem alterar nenhum custo existente.

-- 1. Três tarifas editáveis em configuracoes (simples, comum, especial)
alter table public.configuracoes
  add column if not exists mao_de_obra_simples numeric,
  add column if not exists mao_de_obra_comum numeric,
  add column if not exists mao_de_obra_especial numeric;

-- 2. Escolha e valor manual de mão de obra por receita
alter table public.receitas
  add column if not exists tipo_mao_de_obra text,
  add column if not exists valor_mao_de_obra_manual numeric;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'receitas_tipo_mao_de_obra_check'
      and conrelid = 'public.receitas'::regclass
  ) then
    alter table public.receitas
      add constraint receitas_tipo_mao_de_obra_check
      check (
        tipo_mao_de_obra is null
        or tipo_mao_de_obra in ('simples', 'comum', 'especial', 'manual')
      );
  end if;
end $$;
