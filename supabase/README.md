# Supabase

Banco (Postgres), autenticação e Storage do app.

## Migrations

`migrations/20261224000000_schema_inicial.sql` cria:

- as tabelas `books`, `chapters`, `reading_logs`, `notes`, `note_links`, `note_conflicts` e `book_lookup_cache`;
- a RLS de todas elas (cada usuário só vê os próprios dados);
- os buckets `fotos-notas` (privado) e `capas` (leitura pública).

## Como aplicar

**Opção 1: Supabase CLI**

```bash
supabase login
supabase link --project-ref <ref-do-projeto>
supabase db push
```

Atalho no `package.json`: `npm run db:push` (equivale a `npx supabase db push`). Ele exige ter rodado antes `npx supabase login` e `npx supabase link --project-ref <ref>`. O `db push` pede a senha do banco: ela nunca vai para o repositório.

**Opção 2: SQL Editor**

No painel do Supabase, abra **SQL Editor**, cole o conteúdo do arquivo `.sql` e clique em **Run**. O script pode rodar mais de uma vez: usa `if not exists` e recria as policies.

## Edge Function `copiar-capa`

`functions/copiar-capa/index.ts` copia a capa de um livro para o bucket público `capas`, para o app conseguir extrair a cor da capa sem bloqueio de CORS.

- **Quem pode chamar:** só usuário logado (o JWT é verificado).
- **De onde aceita imagens:** Amazon (`ssl-images-amazon.com`), Google Livros, `googleusercontent.com`, Open Library, `archive.org` e BrasilAPI. Os redirecionamentos só são seguidos para esses mesmos hosts.
- **O que aceita:** JPEG, PNG ou WebP de até 5 MB.
- **Idempotente:** o caminho no bucket é o SHA-256 da URL, registrado em `book_lookup_cache` (`capa:<hash>`).
- **No cliente:** `copiarCapaParaNuvem(url)` em `src/livros/busca/capaNuvem.ts`. Devolve `null` se a função não estiver publicada.

Deploy (depois do `supabase link`):

```bash
npm run functions:deploy      # = npx supabase functions deploy copiar-capa
```

A plataforma já fornece `SUPABASE_URL` e a chave secreta (`SUPABASE_SERVICE_ROLE_KEY` ou `SUPABASE_SECRET_KEYS`): não é preciso configurar segredos. Se o projeto usar as novas chaves e a plataforma recusar o JWT antes da função (401 `INVALID_JWT`), publique com `--no-verify-jwt`: a função já confere o usuário com `auth.getUser`.

## Testes de RLS

`tests/database/rls_test.sql` (pgTAP) simula dois usuários e um visitante sem login. Ele prova que o usuário B não lê, não altera, não apaga e não referencia registros do usuário A, que `anon` não acessa nada que, no Storage, cada usuário só grava na própria pasta, e que a RPC `sync_upsert` rejeita versões antigas e respeita a RLS. Tudo roda dentro de uma transação desfeita no fim.

Requer Docker e a CLI do Supabase:

```bash
supabase init          # só na primeira vez (cria config.toml)
supabase start         # sobe o Postgres local e aplica as migrations
supabase test db       # roda os arquivos .sql em supabase/tests
```

O resultado esperado é `Result: PASS`.

## Regras importantes

- `updated_at` é enviado pelo cliente (last-write-wins). Não crie trigger que o troque por `now()`.
- O push usa a RPC `sync_upsert(tabela, registros)`, que só grava se o `updated_at` for mais novo. Não use `.upsert()` direto.
- O pull usa `sincronizado_em` (relógio do servidor, preenchido por trigger) como cursor. O cliente não envia esse campo.
- `user_id` não pode ser alterado depois de criado (trigger).
- Exclusão é lógica: preencha `deleted_at` em vez de usar `DELETE`.
- Ordem de envio na sincronização: `books`, `chapters`, `notes`, `reading_logs`, `note_links`, `note_conflicts`.
- Requer Postgres 15 ou mais novo (usa `on delete set null (coluna)`), que é o padrão dos projetos novos no Supabase.
