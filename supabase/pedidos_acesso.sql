-- Flor de Baunilha — Acesso à tabela existente `pedidos` (Supabase)
-- Antes de executar no SQL Editor do projeto Supabase de Flor:
-- substitua 'TU_EMAIL' e 'EMAIL_DE_LAIS' pelos emails reais (em letras minúsculas).
--
-- Nota: este aplicativo apenas LÊ (select) e ATUALIZA o status (update) dos pedidos.
-- Não concede permissão de insert nem delete para o app.
-- Se o site público da Flor gravar novos pedidos diretamente com a chave `anon`
-- (sem Edge Function / service_role), mantenha ou recrie apenas a política de INSERT para `anon`.

-- Garante que Row Level Security (RLS) está ativado
alter table public.pedidos enable row level security;

-- Remove políticas antigas ou genéricas (ex.: using (true))
do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'pedidos'
  loop
    execute format('drop policy if exists %I on public.pedidos', pol.policyname);
  end loop;
end $$;

-- Revoga qualquer acesso anônimo ou público e concede apenas SELECT e UPDATE para authenticated
revoke all on table public.pedidos from anon, public;
grant select, update on table public.pedidos to authenticated;

-- Política única restrita exclusivamente aos emails autorizados (sem insert/delete pelo app)
create policy "pedidos_allowed_users"
  on public.pedidos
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
