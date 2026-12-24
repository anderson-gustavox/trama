-- =====================================================================
-- Teste de RLS (pgTAP). Rodar com:  supabase test db
-- Simula dois usuários (A e B) e um visitante sem login (anon) e prova que:
--   * A cria e lê os próprios registros;
--   * B não lê, não altera, não apaga e não referencia registros de A;
--   * anon não acessa nada;
--   * o cache compartilhado só é acessível pela service role;
--   * no Storage, cada um só grava na própria pasta de 'fotos-notas';
--   * a RPC sync_upsert aplica last-write-wins, respeita a RLS e não troca
--     user_id; sincronizado_em é sempre preenchido pelo relógio do servidor.
-- Tudo roda numa transação desfeita no fim (rollback).
-- =====================================================================
begin;

create extension if not exists pgtap with schema extensions;

select plan(43);

-- As FKs são DEFERRABLE INITIALLY DEFERRED; para o erro de FK aparecer
-- dentro do throws_ok (e não só no commit), checamos tudo na hora.
set constraints all immediate;

-- Usuários de teste (como postgres, antes de trocar de papel)
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a@teste.local'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b@teste.local');


-- ---------------------------------------------------------------------
-- Usuário A
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);

-- user_id omitido de propósito: o default auth.uid() deve preenchê-lo
select lives_ok($$
  insert into public.books (id, titulo, isbn_13)
  values ('a0000000-0000-0000-0000-000000000001', 'Livro A', '9788535914849')
$$, 'A cria livro (user_id pelo default auth.uid())');

select lives_ok($$
  insert into public.chapters (id, book_id, numero, titulo, ordem)
  values ('a0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 1, 'Cap. 1', 1)
$$, 'A cria capítulo');

select lives_ok($$
  insert into public.notes (id, book_id, chapter_id, trecho, comentario)
  values ('a0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001',
          'a0000000-0000-0000-0000-000000000002', 'trecho A', 'comentário A')
$$, 'A cria nota');

select lives_ok($$
  insert into public.reading_logs (id, book_id, data, pagina_inicial, pagina_final)
  values ('a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000001', '2026-12-24', 0, 30)
$$, 'A cria registro de leitura');

select lives_ok($$
  insert into public.note_links (id, origem_note_id, destino_book_id)
  values ('a0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000003',
          'a0000000-0000-0000-0000-000000000001')
$$, 'A cria ligação');

select lives_ok($$
  insert into public.note_conflicts (id, note_id, trecho, comentario, versao_original)
  values ('a0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000003',
          'antigo', 'antigo', '{}'::jsonb)
$$, 'A cria conflito');

select results_eq(
  $$ select count(*)::int from public.books $$,
  array[1],
  'A vê o próprio livro');

-- RPC sync_upsert (last-write-wins). sincronizado_em enviado pelo cliente
-- (ano 2000) deve ser ignorado e trocado pelo relógio do servidor.
select results_eq($$
  select aceito from public.sync_upsert('books', '[{"id":"a0000000-0000-0000-0000-000000000007",
    "titulo":"RPC v1","autores":[],"status":"quero_ler",
    "updated_at":"2026-01-01T00:00:00Z","sincronizado_em":"2000-01-01T00:00:00Z"}]')
$$, array[true], 'RPC insere registro novo');

select results_eq($$
  select aceito from public.sync_upsert('books', '[{"id":"a0000000-0000-0000-0000-000000000007",
    "titulo":"RPC v2","autores":[],"status":"lendo","updated_at":"2026-02-01T00:00:00Z"}]')
$$, array[true], 'RPC aceita versão mais nova');

select results_eq($$
  select aceito, versao_servidor->>'titulo' from public.sync_upsert('books',
    '[{"id":"a0000000-0000-0000-0000-000000000007",
       "titulo":"RPC velho","autores":[],"status":"lendo","updated_at":"2025-12-01T00:00:00Z"}]')
$$, $$ values (false, 'RPC v2') $$,
'RPC rejeita versão mais antiga e devolve a do servidor');

select results_eq($$
  select aceito, versao_servidor->>'titulo' from public.sync_upsert('books',
    '[{"id":"a0000000-0000-0000-0000-000000000007",
       "titulo":"RPC v2","autores":[],"status":"lendo","updated_at":"2026-02-01T00:00:00Z"}]')
$$, $$ values (true, null::text) $$,
'RPC trata reenvio da mesma versão como aceito');

select results_eq(
  $$ select titulo from public.books where id = 'a0000000-0000-0000-0000-000000000007' $$,
  array['RPC v2'],
  'Versão antiga não sobrescreveu a nova');

select ok(
  (select sincronizado_em > '2020-01-01'::timestamptz
     from public.books where id = 'a0000000-0000-0000-0000-000000000007'),
  'sincronizado_em vem do relógio do servidor, não do cliente');


-- ---------------------------------------------------------------------
-- Usuário B
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);

select is_empty($$ select id from public.books $$,          'B não lê livros de A');
select is_empty($$ select id from public.chapters $$,       'B não lê capítulos de A');
select is_empty($$ select id from public.notes $$,          'B não lê notas de A');
select is_empty($$ select id from public.reading_logs $$,   'B não lê registros de A');
select is_empty($$ select id from public.note_links $$,     'B não lê ligações de A');
select is_empty($$ select id from public.note_conflicts $$, 'B não lê conflitos de A');

-- UPDATE/DELETE em linhas invisíveis afetam 0 linhas (sem erro)
select is_empty($$
  update public.books set titulo = 'invadido'
  where id = 'a0000000-0000-0000-0000-000000000001' returning id
$$, 'B não altera livro de A');

select is_empty($$
  update public.notes set comentario = 'invadido', deleted_at = now()
  where id = 'a0000000-0000-0000-0000-000000000003' returning id
$$, 'B não altera (nem apaga logicamente) nota de A');

select is_empty($$
  delete from public.notes where id = 'a0000000-0000-0000-0000-000000000003' returning id
$$, 'B não apaga nota de A');

select throws_ok($$
  insert into public.books (id, user_id, titulo)
  values ('b0000000-0000-0000-0000-00000000000f', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Falso')
$$, '42501', null, 'B não cria registro em nome de A');

select throws_ok($$
  insert into public.notes (id, book_id, comentario)
  values ('b0000000-0000-0000-0000-00000000000e', 'a0000000-0000-0000-0000-000000000001', 'x')
$$, '23503', null, 'B não cria nota no livro de A (FK composta)');

select lives_ok($$
  insert into public.books (id, titulo) values ('b0000000-0000-0000-0000-000000000001', 'Livro B')
$$, 'B cria o próprio livro');

select lives_ok($$
  insert into public.notes (id, book_id, comentario)
  values ('b0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'nota B')
$$, 'B cria a própria nota');

select throws_ok($$
  insert into public.note_links (id, origem_note_id, destino_book_id, destino_note_id)
  values ('b0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000002',
          'b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000003')
$$, '23503', null, 'B não liga a própria nota a uma nota de A');

select throws_ok($$
  update public.books set user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  where id = 'b0000000-0000-0000-0000-000000000001'
$$, '42501', null, 'B não transfere o próprio livro para A');

select throws_ok($$
  select * from public.sync_upsert('books', '[{"id":"a0000000-0000-0000-0000-000000000007",
    "titulo":"invadido","autores":[],"status":"lido","updated_at":"2999-01-01T00:00:00Z"}]')
$$, '42501', null, 'B não sobrescreve livro de A via RPC');

-- A policy de INSERT (with check) vale para a linha proposta mesmo quando
-- o ON CONFLICT cai no UPDATE: user_id de outra pessoa no lote => 42501.
select throws_ok($$
  select * from public.sync_upsert('books', '[{"id":"b0000000-0000-0000-0000-000000000001",
    "user_id":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    "titulo":"Livro B v2","autores":[],"status":"lendo","updated_at":"2999-01-01T00:00:00Z"}]')
$$, '42501', null, 'RPC recusa lote que tenta trocar o user_id');

select throws_ok($$ select * from public.book_lookup_cache $$,
  '42501', null, 'authenticated não lê o cache compartilhado');

select throws_ok($$
  insert into storage.objects (bucket_id, name)
  values ('fotos-notas', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/invasao.jpg')
$$, '42501', null, 'B não grava foto na pasta de A');

select lives_ok($$
  insert into storage.objects (bucket_id, name)
  values ('fotos-notas', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/foto.jpg')
$$, 'B grava foto na própria pasta');


-- ---------------------------------------------------------------------
-- Conferência como postgres: os dados de A continuam intactos
-- ---------------------------------------------------------------------
reset role;

select results_eq(
  $$ select titulo from public.books where id = 'a0000000-0000-0000-0000-000000000001' $$,
  array['Livro A'],
  'Livro de A não foi alterado');

select results_eq(
  $$ select comentario, deleted_at is null from public.notes
     where id = 'a0000000-0000-0000-0000-000000000003' $$,
  $$ values ('comentário A', true) $$,
  'Nota de A não foi alterada nem apagada');

select results_eq(
  $$ select user_id::text, titulo from public.books where id = 'b0000000-0000-0000-0000-000000000001' $$,
  $$ values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Livro B') $$,
  'RPC não trocou o dono do livro de B');

select results_eq(
  $$ select titulo from public.books where id = 'a0000000-0000-0000-0000-000000000007' $$,
  array['RPC v2'],
  'Livro de A intacto após tentativa de B via RPC');


-- ---------------------------------------------------------------------
-- Visitante sem login (anon)
-- ---------------------------------------------------------------------
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select throws_ok($$ select * from public.books $$, '42501', null, 'anon não lê livros');
select throws_ok($$ select * from public.notes $$, '42501', null, 'anon não lê notas');
select throws_ok($$ insert into public.books (titulo) values ('x') $$,
  '42501', null, 'anon não cria livros');
select throws_ok($$ select * from public.book_lookup_cache $$,
  '42501', null, 'anon não lê o cache compartilhado');
select throws_ok($$ select * from public.sync_upsert('books', '[]') $$,
  '42501', null, 'anon não executa a RPC de sincronização');
select is_empty($$ select id from storage.objects where bucket_id = 'fotos-notas' $$,
  'anon não lista fotos');

reset role;

select * from finish();
rollback;
