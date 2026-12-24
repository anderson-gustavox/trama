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

**Opção 2: SQL Editor**

No painel do Supabase, abra **SQL Editor**, cole o conteúdo do arquivo `.sql` e clique em **Run**. O script pode rodar mais de uma vez: usa `if not exists` e recria as policies.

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
