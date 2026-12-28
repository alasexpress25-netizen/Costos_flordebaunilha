# Calculadora Flor de Baunilha

Calculadora de precificação para confeitaria artesanal com custos, subreceitas, preços de varejo e atacado, histórico de preços, ficha técnica imprimível e sincronização opcional via Supabase.

## Publicar no GitHub Pages com Supabase

1. **Troque os emails no SQL**
   Abra `supabase/flor_calculadora.sql` e substitua `'TU_EMAIL'` e `'EMAIL_DE_LAIS'` pelos emails reais que poderão acessar a calculadora.

2. **Rode o SQL no Supabase da Flor**
   No painel do Supabase, vá em **SQL Editor > New query**, cole o conteúdo de `supabase/flor_calculadora.sql` e execute. Isso cria a tabela `flor_calculadora`, ativa RLS, remove políticas genéricas e libera acesso somente aos emails listados.

3. **Crie os usuários**
   No Supabase, acesse **Authentication > Users > Add user** e cadastre o email e senha de cada pessoa autorizada (não há cadastro público no app).

4. **Cadastre as variáveis no GitHub**
   No repositório do GitHub, vá em **Settings > Secrets and variables > Actions > Variables** e crie:
   - `VITE_SUPABASE_URL`: URL do projeto Supabase (`https://...supabase.co`)
   - `VITE_SUPABASE_ANON_KEY`: chave publicável (`anon` / `publishable`) — **nunca** use `service_role`.

5. **Ative o GitHub Pages**
   Vá em **Settings > Pages** e, em **Source**, selecione **GitHub Actions**. A cada push na branch `main`, o workflow `.github/workflows/deploy.yml` faz o build e publica a pasta `dist`.

## Observação sobre os dados iniciais

As receitas iniciais (**Brigadeiro Gourmet de Baunilha**, **Donut base (dúzia)**, **Massa Chiffon**, **Creme de Baunilha** e **Torta Flor de Baunilha**), fornecedores e preços cadastrados são **exemplos fictícios para testar** o aplicativo. Você pode editá-los ou substituí-los a qualquer momento.
