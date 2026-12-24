-- =====================================================================
-- Schema inicial do app de leituras (offline-first)
-- =====================================================================
--
-- Convenções gerais
-- -----------------
-- * id uuid é gerado NO APARELHO (o registro nasce offline). O default
--   gen_random_uuid() existe só como fallback para inserções manuais.
-- * user_id tem default auth.uid(), mas o cliente pode mandá-lo; a RLS
--   garante que ele seja sempre o do usuário logado.
-- * Sincronização = last-write-wins pelo updated_at ENVIADO PELO CLIENTE.
--   Por isso NÃO existe trigger que sobrescreva updated_at com now().
--   O last-write-wins é aplicado no servidor pela RPC public.sync_upsert
--   (só grava se o updated_at recebido for MAIOR que o atual).
-- * O pull incremental NÃO usa updated_at (relógio do aparelho: uma alteração
--   feita offline chegaria com data antiga e seria pulada). Ele usa
--   sincronizado_em, preenchido por trigger com o relógio do servidor em todo
--   insert/update, com índice (user_id, sincronizado_em). O índice
--   (user_id, updated_at) também existe, para consultas por data de edição.
-- * Exclusão é sempre lógica (deleted_at preenchido). Registros apagados
--   continuam sendo sincronizados para que os outros aparelhos saibam
--   que devem removê-los. O "on delete cascade" das FKs só atua quando a
--   conta inteira é apagada (auth.users).
--
-- Mesmo dono nas referências (book_id, chapter_id, note_id...)
-- -----------------------------------------------------------
-- Em vez de trigger ou policy com exists, usamos FKs COMPOSTAS:
--   (book_id, user_id) references books (id, user_id)
-- Assim o banco garante, sem custo extra de policy, que o livro/capítulo/
-- nota referenciado pertence ao mesmo usuário do registro. Para isso,
-- books, chapters e notes têm unique (id, user_id).
-- Colunas opcionais (chapter_id, destino_note_id...) usam MATCH SIMPLE
-- (padrão): se a coluna for null, a FK não é verificada.
--
-- Ordem de envio na sincronização (decisão)
-- -----------------------------------------
-- Cada requisição do PostgREST (supabase-js .upsert) roda na sua própria
-- transação, então FKs DEFERRABLE sozinhas NÃO resolvem envios fora de
-- ordem entre requisições diferentes. A regra oficial é:
--   o cliente envia a fila na ordem
--   books -> chapters -> notes -> reading_logs -> note_links -> note_conflicts
-- Mesmo assim, as FKs são DEFERRABLE INITIALLY DEFERRED: dentro de uma
-- única transação (ex.: uma futura função RPC que receba o lote inteiro)
-- a ordem deixa de importar e a checagem acontece só no commit.
-- Como nada é apagado de verdade (soft delete), um pai nunca some antes
-- do filho durante a sincronização.
-- =====================================================================


-- ---------------------------------------------------------------------
-- books: livros da biblioteca do usuário
-- ---------------------------------------------------------------------
create table if not exists public.books (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid()
                   references auth.users (id) on delete cascade,
  isbn_10        text,
  isbn_13        text,
  titulo         text not null,
  autores        text[] not null default '{}',
  editora        text,
  total_paginas  int check (total_paginas is null or total_paginas > 0),
  capa_url       text,
  cor_principal  text,  -- cor extraída da capa (ex.: '#3a5f8c'), usada no grafo e no tema
  status         text not null default 'quero_ler'
                   check (status in ('quero_ler', 'lendo', 'lido')),
  iniciado_em    date,
  terminado_em   date,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  sincronizado_em  timestamptz not null default clock_timestamp(),  -- relógio do SERVIDOR (trigger); só para o cursor do pull
  -- alvo das FKs compostas (garante mesmo dono)
  constraint books_id_user_key unique (id, user_id)
);

comment on table public.books is 'Livros da biblioteca de cada usuário.';

-- Aviso de livro duplicado: um mesmo ISBN-13 ativo por usuário.
create unique index if not exists books_user_isbn13_unico
  on public.books (user_id, isbn_13)
  where deleted_at is null and isbn_13 is not null;

create index if not exists books_user_updated_idx on public.books (user_id, updated_at);


-- ---------------------------------------------------------------------
-- chapters: capítulos de um livro (agrupam as notas)
-- ---------------------------------------------------------------------
create table if not exists public.chapters (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid()
                references auth.users (id) on delete cascade,
  book_id     uuid not null,
  numero      int,
  titulo      text,
  ordem       int,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  sincronizado_em  timestamptz not null default clock_timestamp(),  -- relógio do SERVIDOR (trigger); só para o cursor do pull
  constraint chapters_id_user_key unique (id, user_id),
  constraint chapters_book_fk foreign key (book_id, user_id)
    references public.books (id, user_id)
    on delete cascade
    deferrable initially deferred
);

comment on table public.chapters is 'Capítulos de um livro; as notas são agrupadas por eles.';

create index if not exists chapters_user_updated_idx on public.chapters (user_id, updated_at);
create index if not exists chapters_book_idx on public.chapters (book_id);


-- ---------------------------------------------------------------------
-- reading_logs: registros de "parei na página X"
-- ---------------------------------------------------------------------
create table if not exists public.reading_logs (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid()
                    references auth.users (id) on delete cascade,
  book_id         uuid not null,
  data            date not null default current_date,
  pagina_inicial  int check (pagina_inicial is null or pagina_inicial >= 0),
  pagina_final    int not null check (pagina_final >= 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  sincronizado_em  timestamptz not null default clock_timestamp(),  -- relógio do SERVIDOR (trigger); só para o cursor do pull
  constraint reading_logs_paginas_ck
    check (pagina_inicial is null or pagina_final >= pagina_inicial),
  constraint reading_logs_book_fk foreign key (book_id, user_id)
    references public.books (id, user_id)
    on delete cascade
    deferrable initially deferred
);

comment on table public.reading_logs is 'Registros de leitura; base do progresso e da previsão de término.';

create index if not exists reading_logs_user_updated_idx on public.reading_logs (user_id, updated_at);
create index if not exists reading_logs_book_data_idx on public.reading_logs (book_id, data);


-- ---------------------------------------------------------------------
-- notes: notas e destaques (trecho do livro + comentário do usuário)
-- ---------------------------------------------------------------------
create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid()
                references auth.users (id) on delete cascade,
  book_id     uuid not null,
  chapter_id  uuid,
  pagina      int check (pagina is null or pagina >= 0),
  trecho      text,       -- texto do livro (digitado ou extraído da foto)
  comentario  text,       -- por que destaquei / nota do usuário
  foto_path   text,       -- caminho opcional no bucket 'fotos-notas' ({user_id}/...)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  sincronizado_em  timestamptz not null default clock_timestamp(),  -- relógio do SERVIDOR (trigger); só para o cursor do pull
  constraint notes_id_user_key unique (id, user_id),
  constraint notes_book_fk foreign key (book_id, user_id)
    references public.books (id, user_id)
    on delete cascade
    deferrable initially deferred,
  -- Se o capítulo for apagado de verdade, só chapter_id vira null
  -- (user_id é mantido). Requer Postgres 15+.
  constraint notes_chapter_fk foreign key (chapter_id, user_id)
    references public.chapters (id, user_id)
    on delete set null (chapter_id)
    deferrable initially deferred
);

comment on table public.notes is 'Notas e destaques. trecho = texto do livro; comentario = texto do usuário.';

create index if not exists notes_user_updated_idx on public.notes (user_id, updated_at);
create index if not exists notes_book_chapter_idx on public.notes (book_id, chapter_id);
create index if not exists notes_chapter_idx on public.notes (chapter_id) where chapter_id is not null;


-- ---------------------------------------------------------------------
-- note_links: ligações [[...]] entre notas (sempre por ID, nunca por texto)
-- ---------------------------------------------------------------------
-- O destino pode ser: o livro inteiro, um capítulo ou uma nota específica.
-- "Citada em" = consulta por destino_note_id (ou destino_chapter_id).
create table if not exists public.note_links (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid()
                        references auth.users (id) on delete cascade,
  origem_note_id      uuid not null,
  destino_book_id     uuid not null,
  destino_chapter_id  uuid,
  destino_note_id     uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  sincronizado_em  timestamptz not null default clock_timestamp(),  -- relógio do SERVIDOR (trigger); só para o cursor do pull
  constraint note_links_origem_fk foreign key (origem_note_id, user_id)
    references public.notes (id, user_id)
    on delete cascade
    deferrable initially deferred,
  constraint note_links_destino_book_fk foreign key (destino_book_id, user_id)
    references public.books (id, user_id)
    on delete cascade
    deferrable initially deferred,
  constraint note_links_destino_chapter_fk foreign key (destino_chapter_id, user_id)
    references public.chapters (id, user_id)
    on delete cascade
    deferrable initially deferred,
  constraint note_links_destino_note_fk foreign key (destino_note_id, user_id)
    references public.notes (id, user_id)
    on delete cascade
    deferrable initially deferred
);

comment on table public.note_links is 'Ligações entre notas por ID; destino pode ser livro, capítulo ou nota.';

create index if not exists note_links_user_updated_idx on public.note_links (user_id, updated_at);
create index if not exists note_links_origem_idx on public.note_links (origem_note_id);
create index if not exists note_links_destino_note_idx on public.note_links (destino_note_id)
  where destino_note_id is not null;
create index if not exists note_links_destino_chapter_idx on public.note_links (destino_chapter_id)
  where destino_chapter_id is not null;
create index if not exists note_links_destino_book_idx on public.note_links (destino_book_id);


-- ---------------------------------------------------------------------
-- note_conflicts: cópia da versão PERDEDORA quando duas edições da mesma
-- nota colidem (last-write-wins). Nada de texto se perde: o usuário pode
-- recuperar daqui.
-- ---------------------------------------------------------------------
create table if not exists public.note_conflicts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid()
                     references auth.users (id) on delete cascade,
  note_id          uuid not null,
  trecho           text,
  comentario       text,
  versao_original  jsonb,  -- registro completo da versão perdedora
  detectado_em     timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  sincronizado_em  timestamptz not null default clock_timestamp(),  -- relógio do SERVIDOR (trigger); só para o cursor do pull
  constraint note_conflicts_note_fk foreign key (note_id, user_id)
    references public.notes (id, user_id)
    on delete cascade
    deferrable initially deferred
);

comment on table public.note_conflicts is 'Versões perdedoras de notas em conflitos de sincronização.';

create index if not exists note_conflicts_user_updated_idx on public.note_conflicts (user_id, updated_at);
create index if not exists note_conflicts_note_idx on public.note_conflicts (note_id);


-- ---------------------------------------------------------------------
-- book_lookup_cache: cache COMPARTILHADO das consultas de ISBN/busca feitas
-- pela edge function. Sem user_id. Acesso só pela service role.
-- ---------------------------------------------------------------------
create table if not exists public.book_lookup_cache (
  chave          text primary key,  -- ex.: 'isbn:9788535914849' ou 'busca:dom casmurro'
  resposta       jsonb not null,
  capa_path      text,              -- caminho no bucket 'capas', se a capa foi copiada
  atualizado_em  timestamptz not null default now()
);

comment on table public.book_lookup_cache is 'Cache compartilhado de consultas de livros; acessado apenas pela service role.';


-- =====================================================================
-- Permissões e RLS
-- =====================================================================
-- O script pode rodar mais de uma vez: tabelas/índices usam "if not exists"
-- e as policies são recriadas (drop policy if exists + create policy).
--
-- Tabelas do usuário: nada para anon; CRUD para authenticated, filtrado
-- pela RLS. A forma (select auth.uid()) faz o Postgres calcular o valor
-- uma vez por consulta (initPlan), em vez de uma vez por linha.

do $$
declare
  t text;
begin
  foreach t in array array[
    'books', 'chapters', 'reading_logs', 'notes', 'note_links', 'note_conflicts'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);

    execute format('drop policy if exists "Dono lê seus registros" on public.%I', t);
    execute format(
      'create policy "Dono lê seus registros" on public.%I
         for select to authenticated
         using ((select auth.uid()) = user_id)', t);

    execute format('drop policy if exists "Dono cria seus registros" on public.%I', t);
    execute format(
      'create policy "Dono cria seus registros" on public.%I
         for insert to authenticated
         with check ((select auth.uid()) = user_id)', t);

    execute format('drop policy if exists "Dono altera seus registros" on public.%I', t);
    execute format(
      'create policy "Dono altera seus registros" on public.%I
         for update to authenticated
         using ((select auth.uid()) = user_id)
         with check ((select auth.uid()) = user_id)', t);

    execute format('drop policy if exists "Dono apaga seus registros" on public.%I', t);
    execute format(
      'create policy "Dono apaga seus registros" on public.%I
         for delete to authenticated
         using ((select auth.uid()) = user_id)', t);
  end loop;
end
$$;

-- Cache compartilhado: RLS ligada e NENHUMA policy -> anon e authenticated
-- não leem nem escrevem. A service role (edge function) ignora a RLS.
alter table public.book_lookup_cache enable row level security;
revoke all on table public.book_lookup_cache from anon, authenticated;


-- =====================================================================
-- Sincronização: sincronizado_em, user_id imutável e upsert condicional
-- =====================================================================

-- Trigger comum às tabelas sincronizadas:
-- * sincronizado_em := clock_timestamp() em todo insert/update. O valor
--   enviado pelo cliente, se houver, é sempre sobrescrito.
--   Por que clock_timestamp() e não now(): now() é o início da transação,
--   então um lote grande (ou uma transação lenta) receberia um horário
--   anterior ao de gravações que outros aparelhos já puxaram. clock_timestamp()
--   fica mais perto do momento real da gravação e diferencia as linhas de
--   um mesmo lote. Como o commit ainda pode acontecer um pouco depois, o
--   cliente puxa com margem (sincronizado_em > cursor - 5 s); repetir linhas
--   é inofensivo.
-- * user_id não pode mudar num update (nem pela service role).
create or replace function public.sync_antes_de_gravar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'user_id não pode ser alterado' using errcode = '42501';
  end if;
  new.sincronizado_em := pg_catalog.clock_timestamp();
  return new;
end
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'books', 'chapters', 'reading_logs', 'notes', 'note_links', 'note_conflicts'
  ]
  loop
    execute format('create index if not exists %I on public.%I (user_id, sincronizado_em)',
                   t || '_user_sincronizado_idx', t);
    execute format('drop trigger if exists sync_antes_de_gravar on public.%I', t);
    execute format(
      'create trigger sync_antes_de_gravar before insert or update on public.%I
         for each row execute function public.sync_antes_de_gravar()', t);
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- public.sync_upsert(tabela, registros): push com last-write-wins
-- ---------------------------------------------------------------------
-- Chamada pelo cliente: supabase.rpc('sync_upsert', { tabela: 'notes', registros: [...] })
--
-- * security invoker: roda com o papel de quem chama, então a RLS vale
--   integralmente. Se o id já existir e pertencer a outro usuário, o
--   ON CONFLICT DO UPDATE falha com erro 42501 (o Postgres não ignora em
--   silêncio a linha que não passa na policy de UPDATE).
-- * user_id diferente do usuário logado em QUALQUER linha do lote => 42501
--   (a policy de INSERT vale para a linha proposta mesmo no caminho do
--   ON CONFLICT DO UPDATE). Ex.: fila de outro usuário que usou o aparelho.
-- * Linha nova: é inserida. user_id ausente => auth.uid(); created_at
--   ausente => now(). Os demais campos devem vir completos (o cliente
--   manda sempre o registro inteiro).
-- * Linha existente: só é atualizada se excluded.updated_at > atual.updated_at.
--   id, user_id e created_at nunca são alterados por esta função.
-- * Ids repetidos no mesmo lote: vale o de maior updated_at.
-- * Retorno, uma linha por id recebido:
--     aceito = true  -> gravado (ou o servidor já tinha exatamente esse
--                       updated_at: reenvio após uma resposta perdida);
--     aceito = false -> o servidor tem versão mais nova; versao_servidor
--                       traz o registro do servidor (jsonb) para o cliente
--                       aplicar localmente e, se for nota, guardar a versão
--                       local em note_conflicts.
-- * Tabelas aceitas: lista fixa abaixo (o nome nunca vai cru para o SQL).
create or replace function public.sync_upsert(tabela text, registros jsonb)
returns table (id uuid, aceito boolean, versao_servidor jsonb)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  colunas    text;  -- colunas do insert
  expressoes text;  -- valores do insert (a partir de "e", o registro recebido)
  atualizar  text;  -- "col = excluded.col" das colunas que podem mudar
begin
  if tabela is null or tabela not in (
    'books', 'chapters', 'reading_logs', 'notes', 'note_links', 'note_conflicts'
  ) then
    raise exception 'tabela inválida para sincronização: %', tabela using errcode = '22023';
  end if;

  if registros is null or pg_catalog.jsonb_typeof(registros) <> 'array' then
    raise exception 'registros deve ser um array JSON' using errcode = '22023';
  end if;

  select
    pg_catalog.string_agg(pg_catalog.quote_ident(a.attname), ', ' order by a.attnum),
    pg_catalog.string_agg(
      case a.attname
        when 'user_id'    then 'coalesce(e.user_id, auth.uid())'
        when 'created_at' then 'coalesce(e.created_at, now())'
        else 'e.' || pg_catalog.quote_ident(a.attname)
      end, ', ' order by a.attnum),
    pg_catalog.string_agg(
      case when a.attname not in ('id', 'user_id', 'created_at')
        then pg_catalog.format('%1$I = excluded.%1$I', a.attname)
      end, ', ' order by a.attnum)
  into colunas, expressoes, atualizar
  from pg_catalog.pg_attribute a
  where a.attrelid = pg_catalog.format('public.%I', tabela)::regclass
    and a.attnum > 0
    and not a.attisdropped
    and a.attname <> 'sincronizado_em';  -- quem define é o trigger

  -- No CTE de escrita, a consulta final enxerga o estado ANTERIOR ao insert:
  -- para as linhas rejeitadas, "s" é exatamente a versão vencedora do servidor.
  return query execute pg_catalog.format($sql$
    with entrada as (
      select distinct on (e.id) e.*
      from pg_catalog.jsonb_populate_recordset(null::public.%1$I, $1) as e
      order by e.id, e.updated_at desc
    ),
    gravados as (
      insert into public.%1$I as t (%2$s)
      select %3$s from entrada as e
      on conflict (id) do update set %4$s
      where excluded.updated_at > t.updated_at
      returning t.id
    )
    select
      e.id,
      (g.id is not null or s.updated_at = e.updated_at) as aceito,
      case when g.id is null and s.updated_at is distinct from e.updated_at
        then pg_catalog.to_jsonb(s)
      end as versao_servidor
    from entrada as e
    left join gravados as g on g.id = e.id
    left join public.%1$I as s on s.id = e.id
  $sql$, tabela, colunas, expressoes, atualizar)
  using registros;
end
$$;

comment on function public.sync_upsert(text, jsonb) is
  'Push da sincronização: upsert com last-write-wins por updated_at; respeita a RLS.';

-- O Supabase concede EXECUTE a anon por padrão em funções novas do schema public.
revoke all on function public.sync_upsert(text, jsonb) from public, anon;
grant execute on function public.sync_upsert(text, jsonb) to authenticated;
revoke all on function public.sync_antes_de_gravar() from public, anon, authenticated;


-- =====================================================================
-- Storage
-- =====================================================================

-- Buckets. 'fotos-notas' é privado (acesso por URL assinada);
-- 'capas' é público para leitura (servido pela URL pública, sem policy).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('fotos-notas', 'fotos-notas', false, 10485760,  -- 10 MB
     array['image/jpeg', 'image/png', 'image/webp']),
  ('capas', 'capas', true, 5242880,                -- 5 MB
     array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- fotos-notas: cada usuário só mexe na própria pasta '{user_id}/...'.
-- A primeira pasta do caminho precisa ser o id do usuário logado.
drop policy if exists "fotos-notas: dono lê" on storage.objects;
create policy "fotos-notas: dono lê"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'fotos-notas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "fotos-notas: dono envia" on storage.objects;
create policy "fotos-notas: dono envia"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'fotos-notas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "fotos-notas: dono substitui" on storage.objects;
create policy "fotos-notas: dono substitui"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'fotos-notas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'fotos-notas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "fotos-notas: dono apaga" on storage.objects;
create policy "fotos-notas: dono apaga"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'fotos-notas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- capas: bucket público -> download pela URL pública não passa por policy.
-- Não criamos policy de insert/update/delete: só a service role (edge
-- function) grava aqui, pois ela ignora a RLS.
