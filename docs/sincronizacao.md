# Sincronização (projeto da Fase 2)

Este documento descreve como a sincronização funciona. **Implementada na Fase 2** em `src/sync/`:

- `motor.ts`: o ciclo (fotos → push → pull);
- `sincronizador.ts`: debounce, backoff e um ciclo por vez;
- `index.ts`: `iniciarSync`, `sincronizarAgora` e `limparDadosLocais`;
- `IndicadorSync.tsx`: o componente e o hook `useEstadoSync`;
- `supabaseRemoto.ts`: o cliente real; `servidorFalso.ts` simula o servidor nos testes (`sync.test.ts`).

Fotos: `salvarFotoLocal` guarda no Dexie (`fotos`, `enviada: 0`), o ciclo envia ao bucket `fotos-notas` e `urlDaFoto` devolve o blob local ou uma URL assinada. Ao trocar de usuário, `iniciarSync` apaga os dados locais do anterior.

Regras da especificação:

- a interface lê e grava só no Dexie;
- a sincronização roda ao abrir o app, quando a internet volta, quando o usuário volta para o app e depois de cada alteração;
- em conflito vale a alteração mais recente, e a versão perdedora de uma nota é guardada como cópia;
- exclusões usam `deleted_at`.

## 1. Visão geral

```
 Interface ──salvar()/excluir()──► Dexie (tabelas + fila_sync)
                                        │
                     ┌──────────────────┴──────────────────┐
                     ▼                                     ▲
                PUSH (fila → Supabase)              PULL (Supabase → Dexie)
                na ordem fixa, upsert               incremental, cursor por tabela
```

Um ciclo de sincronização é sempre **push e depois pull**, nessa ordem, e só um ciclo roda por vez (ver 5.2).

## 2. A fila (`fila_sync`)

A fila já existe em `src/dados/db.ts`:

- `salvar()` e `excluir()` gravam o registro e colocam `{tabela, registro_id}` na fila **na mesma transação**. Se o app fechar, nenhuma alteração fica fora da fila.
- Cada registro aparece na fila **uma vez só**. O item não guarda uma cópia dos dados: o push lê o estado atual do registro, então três edições seguidas viram um único envio.
- `tentativas` e `ultimo_erro` alimentam o retry e o indicador de erro.

**Cuidado ao tirar um item da fila.** Uma edição pode acontecer enquanto o envio está em andamento. Como `enfileirar()` não duplica o item, apagar o item depois do envio perderia essa edição. Regra: numa transação Dexie, só apague o item se o `updated_at` local do registro ainda for igual ao `updated_at` que foi enviado. Se for diferente, mantenha o item e ele sai no próximo ciclo.

### Mudança necessária no Dexie: a "base"

Para detectar conflitos (seção 6), o aparelho precisa saber **qual versão do servidor ele viu por último** em cada registro. Proposta para a versão 2 do schema:

```ts
this.version(2).stores({ bases: '[tabela+id]' })
// { tabela, id, updated_at, trecho?, comentario? }  — o último estado recebido/confirmado do servidor
```

A base é atualizada sempre que um pull aplica um registro ou um push é confirmado. Para tabelas que não são notas, basta guardar `updated_at`.

## 3. Push

1. Ler a fila agrupada por tabela e percorrer na ordem `ORDEM_SYNC`: `books → chapters → notes → reading_logs → note_links → note_conflicts`. Essa ordem respeita as chaves estrangeiras: cada requisição do PostgREST é uma transação separada, então as FKs adiáveis não ajudam entre requisições.
2. Para cada tabela, ler os registros atuais no Dexie e enviar em lotes (até cerca de 200) pela RPC `sync_upsert` (abaixo). **Não use `.upsert()` do supabase-js.**
3. Antes do upsert de **notas**, rodar a detecção de conflito (seção 6).
4. Se o envio der certo: atualizar a base e tirar o item da fila (com a regra da seção 2).
5. Se um lote falhar, tentar os registros **um a um** para isolar o que está com problema, sem travar os outros (seção 8).

O cliente sempre manda o registro inteiro, com `user_id`, `created_at`, `updated_at` e `deleted_at`, mas **sem** `sincronizado_em` (se mandar, o trigger sobrescreve). O servidor não muda `updated_at`.

### Upsert condicional no servidor ✅ aplicado na migration

Um `upsert` simples **sobrescreve sempre**: uma versão mais velha enviada depois apagaria a mais nova. Por isso o push usa a RPC genérica `public.sync_upsert(tabela, registros)`:

```ts
const { data, error } = await supabase.rpc('sync_upsert', { tabela: 'notes', registros: lote })
// data: { id, aceito, versao_servidor }[]
```

Como ela funciona:

- `security invoker`: a RLS vale integralmente. Executar é permitido para `authenticated` e negado para `anon`.
- **Linha nova:** é inserida. Se `user_id` não vier, usa `auth.uid()`; se `created_at` não vier, usa `now()`.
- **Linha existente:** só é atualizada se `updated_at` recebido for maior que o atual. `id`, `user_id` e `created_at` nunca mudam. Um trigger também bloqueia a troca de `user_id` em qualquer update.
- **Id de outro usuário:** erro `42501`, e o lote inteiro falha (só acontece em caso de abuso, já que os ids são UUIDs aleatórios).
- **`user_id` diferente do usuário logado em qualquer linha:** erro `42501`, e o lote inteiro falha. A policy de INSERT vale mesmo quando a linha já existe. Isso acontece de verdade se outra pessoa usou o aparelho antes: ao trocar de conta, descarte ou isole a fila e o banco local do usuário anterior. Nunca reenvie esses dados com o novo `user_id`.
- **Id repetido no mesmo lote:** vale o de maior `updated_at`.
- **Retorno, uma linha por id:**
  - `aceito = true`: o registro foi gravado, ou o servidor já tinha exatamente esse `updated_at` (reenvio depois de uma resposta perdida). Atualizar a base e tirar da fila.
  - `aceito = false`: o servidor tem uma versão mais nova, que vem em `versao_servidor` (jsonb). Aplicar no Dexie, atualizar a base e tirar da fila. Se for nota, antes de aplicar, guardar a versão local em `note_conflicts` (seção 6).
- **Os campos devem vir completos.** Campo ausente vira `null` e pode violar `not null` (por exemplo `autores` e `status`).

Uma RPC única para todas as tabelas, numa transação só (aproveitando as FKs `DEFERRABLE INITIALLY DEFERRED`), continua possível no futuro. Por enquanto vale a ordem fixa, com uma chamada por tabela.

## 4. Pull

- O cursor fica em `meta`, um por tabela: `cursor:books`, `cursor:notes` e assim por diante, no formato `{ em, id }`.
- A consulta segue a ordem `ORDEM_SYNC` e é paginada por keyset:

  ```
  select * from <tabela>
  where (sincronizado_em, id) > (:em, :id)
  order by sincronizado_em, id
  limit 500
  ```

  Repetir até voltar menos de 500 linhas e então salvar o cursor. Registros com `deleted_at` também vêm: é assim que a exclusão chega aos outros aparelhos.
- Para cada linha recebida:
  - **normalizar as datas** com `new Date(x).toISOString()`. O Postgres devolve `+00:00` e microssegundos, e o Dexie compara strings;
  - se o registro **não está na fila**: gravar se não existir localmente ou se `remoto.updated_at > local.updated_at`, e atualizar a base;
  - se **está na fila** (há uma alteração local pendente): é um conflito, tratado como na seção 6.
- Gravar com `banco.table(...).bulkPut` **sem passar por `salvar()`**: o que veio do servidor não volta para a fila.

### Cursor por `sincronizado_em`, não por `updated_at` ✅ aplicado na migration

Como `updated_at` vem do relógio do aparelho, uma alteração feita **offline ontem** e enviada **hoje** chegaria com um `updated_at` menor que o cursor dos outros aparelhos e **nunca seria baixada**. Por isso, toda tabela sincronizada tem:

- a coluna `sincronizado_em timestamptz`, preenchida por trigger (`sync_antes_de_gravar`) com `clock_timestamp()` em todo insert e update, sobrescrevendo o que o cliente mandar;
- o índice `(user_id, sincronizado_em)`.

Por que `clock_timestamp()` e não `now()`: `now()` é o horário de início da transação, então um lote grande ou uma transação lenta ficaria com um horário anterior ao de gravações que outros aparelhos já puxaram. `clock_timestamp()` fica mais perto do momento real da gravação e diferencia as linhas de um mesmo lote.

Na prática:

- o cursor do pull (seção 4) é `{ em: sincronizado_em, id }` da última linha recebida;
- `sincronizado_em` serve **só** para o cursor do pull, e `updated_at` (do cliente) serve **só** para o last-write-wins. Nenhum trigger toca em `updated_at`;
- margem de segurança: puxar com `sincronizado_em > cursor - 5 s`, porque o commit ainda pode acontecer um pouco depois do horário gravado e transações concorrentes podem terminar fora de ordem. Duplicatas são inofensivas, já que o pull é idempotente.

## 5. Gatilhos e execução

### 5.1 Quando sincronizar

| Gatilho | Como |
|---|---|
| Abrir o app | depois de a sessão do Supabase ser restaurada |
| Internet voltou | `window.addEventListener('online', ...)` |
| Voltou para o app | `document.visibilitychange` com `visibilityState === 'visible'` |
| Depois de cada alteração | `salvar()`/`excluir()` avisam o agendador, com *debounce* de cerca de 2 s |
| Retry | temporizador do backoff (seção 8) |

Não dependemos de Background Sync: não funciona no iOS. O evento `offline` só muda o indicador de estado.

### 5.2 Um ciclo por vez

- No mesmo aparelho, use uma flag em memória. Se chegar um gatilho durante um ciclo, marque "rodar de novo ao terminar".
- Entre abas, use `navigator.locks.request('trama-sync', ...)` (Web Locks), suportado nos navegadores atuais. Sem suporte, rode mesmo assim: o upsert é idempotente.
- Sem sessão válida, não sincronize. O estado fica em "salvo no aparelho".

## 6. Last-write-wins e conflitos de notas

**Regra geral (todas as tabelas):** vence o registro com o maior `updated_at`. A comparação usa `Date` ou strings ISO normalizadas.

**Notas:** a versão perdedora vira uma linha em `note_conflicts`, para nenhum texto sumir. A detecção compara a base conhecida com o servidor **antes do upsert**:

1. Para as notas na fila, buscar no servidor `id, updated_at, trecho, comentario` (um `select ... in (ids)`).
2. Para cada nota:
   - **Não existe no servidor** → é nova e não há conflito.
   - **`servidor.updated_at == base.updated_at`** → ninguém mexeu desde a última sincronização e não há conflito. Enviar.
   - **`servidor.updated_at != base.updated_at`** → outro aparelho alterou também. Se `trecho` e `comentario` forem iguais nos dois lados, não há conflito real e vale o LWW comum. Se forem diferentes:
     - **local mais novo**: criar em `note_conflicts` uma cópia da versão do **servidor** e enviar a nota local;
     - **servidor mais novo**: criar em `note_conflicts` uma cópia da versão **local**, gravar a do servidor no Dexie e tirar a nota da fila.
3. A cópia em `note_conflicts` tem um `id` novo e guarda `trecho`, `comentario` e `versao_original` (o registro inteiro em JSON). É gravada com `salvar()`, então também sobe para a nuvem e aparece nos dois aparelhos.
4. A interface mostra na nota o aviso "existe uma versão em conflito", com as opções **comparar**, **restaurar** (que vira uma nova edição) e **descartar** (soft delete do conflito).

O mesmo tratamento vale quando o **pull** traz uma nota que está na fila: a base mostra se o servidor mudou desde a última vez.

**Janela de corrida:** entre o `select` e o upsert, outro aparelho pode gravar. A RPC `sync_upsert` (seção 3) garante que a versão mais nova nunca é sobrescrita. No pior caso, a versão perdedora ainda aparece no próximo pull e gera o conflito nesse momento. Para fechar a janela por completo, a mesma comparação pode ir para dentro de uma RPC específica para notas, `sync_upsert_notes(registros, bases)`,, que grava a cópia em `note_conflicts` na mesma transação. Fica como melhoria se os testes mostrarem necessidade.

**Relógio errado:** se um aparelho estiver com o relógio adiantado, ele sempre vence. Isso foi aceito no MVP (ver `docs/analise.md`), e as cópias de conflito evitam perda de texto.

## 7. Exclusão lógica (soft delete)

- `excluir()` preenche `deleted_at` e `updated_at`, e o registro sobe como qualquer alteração. Nunca usamos `DELETE` no Supabase.
- Toda consulta da interface filtra `deleted_at == null`.
- **Exclusão em cascata é feita pelo cliente:** excluir um livro marca, na mesma transação, os capítulos, notas, registros de leitura e ligações dele. Excluir uma nota marca as ligações que saem dela. As ligações que **chegam** nela continuam guardadas, mas o "Citada em" e o grafo as ignoram.
- **Ressurreição:** como `deleted_at` faz parte do registro, uma edição posterior feita em outro aparelho (com `updated_at` maior) traz o registro de volta. Para notas, a cópia de conflito preserva os dois lados. Aceito no MVP.
- **Limpeza definitiva** de registros excluídos há muito tempo fica fora do MVP.

## 8. Erros e retry

| Situação | Como reconhecer | O que fazer |
|---|---|---|
| Sem internet | `navigator.onLine === false` ou `TypeError` no `fetch` | parar o ciclo sem contar tentativa; estado "salvo no aparelho"; esperar o evento `online` |
| Sessão expirada | 401 / JWT expirado | `supabase.auth.refreshSession()` e repetir uma vez; se falhar, pedir login de novo (os dados locais continuam) |
| Servidor indisponível, projeto pausado, limite de requisições | 5xx, 429, 503 | backoff exponencial |
| Pai ainda não existe | `23503` (FK) | manter na fila; resolve no próximo ciclo depois que o pai subir; vira erro depois de N tentativas |
| Livro duplicado (ISBN repetido) | `23505` em `books_user_isbn13_unico` | erro visível na tela ("este livro já está na biblioteca"); o usuário escolhe qual manter (o outro recebe soft delete); sem fusão automática no MVP |
| Sem permissão | `42501` | erro definitivo para aquele item (`ultimo_erro`); não repetir |

- **Backoff:** `min(2^tentativas × 1 s, 5 min)`, com variação aleatória de ±20%. O contador zera quando um envio dá certo.
- **Erro de um registro não trava a fila:** os outros itens continuam (seção 3, passo 5). Itens com erro definitivo ficam na fila, marcados, até o usuário agir ou um ciclo conseguir enviar.
- **Pull que falha no meio** não salva o cursor da página incompleta, então o próximo ciclo repete. O pull é idempotente.

## 9. Indicador de estado

Quatro estados, ligados à barra inferior no celular e à lateral no PC, com texto acessível (`aria-live="polite"`):

| Estado | Quando | Texto |
|---|---|---|
| `local` | há itens na fila e o aparelho está sem internet ou sem sessão | "Salvo no aparelho" |
| `sincronizando` | um ciclo está rodando | "Sincronizando…" |
| `sincronizado` | fila vazia e o último ciclo terminou sem erro | "Sincronizado" (com a hora do último ciclo) |
| `erro` | o último ciclo falhou com erro que não é de rede, ou há item com erro definitivo | "Erro ao sincronizar". Tocar mostra o motivo e um botão "Tentar de novo" |

O estado é derivado de: contagem da fila (`useLiveQuery`), `navigator.onLine`, a flag "ciclo rodando" e o resultado do último ciclo, guardado em `meta`.

## 10. Casos de teste

**Unitários** (Vitest + `fake-indexeddb`, com o Supabase simulado):

1. Uma nota criada offline entra na fila; ao "voltar a internet" é enviada e sai da fila.
2. Três edições seguidas geram um envio só, com o estado final.
3. Uma edição feita **durante** o envio não sai da fila (regra do `updated_at` igual).
4. O push respeita `ORDEM_SYNC`: um livro e sua nota, criados juntos, sobem livro antes da nota.
5. O pull aplica o registro remoto mais novo e ignora o mais velho.
6. O pull não coloca nada na fila.
7. Os cursores avançam e a paginação de 500 em 500 não perde nem repete registros (empate no cursor resolvido por `id`).
8. Datas `+00:00` com microssegundos vindas do servidor são normalizadas e comparadas corretamente.
9. Conflito de nota com o local mais novo: o servidor recebe a versão local e `note_conflicts` recebe a do servidor.
10. Conflito de nota com o servidor mais novo: o Dexie recebe a do servidor e `note_conflicts` recebe a local.
11. Mesmo texto nos dois lados não gera conflito.
12. Uma exclusão feita no aparelho A chega ao B e some da interface.
13. Excluir um livro marca capítulos, notas, registros e ligações.
14. Erro `23503` mantém o item na fila; `42501` marca como erro definitivo; erro de rede não conta tentativa.
15. O backoff cresce e é limitado a 5 min.
16. O indicador passa por `local` → `sincronizando` → `sincronizado`, e vai para `erro` quando o caso pede.

**Integração** (Supabase local com `supabase start`):

17. `sync_upsert`: enviar uma versão mais velha não sobrescreve a mais nova (já coberto em pgTAP).
18. Uma alteração enviada com `updated_at` antigo (aparelho que ficou offline) é baixada por outro aparelho, o que valida `sincronizado_em`.
19. RLS: `supabase/tests/database/rls_test.sql`.

**Manuais** (critérios da Fase 2):

20. Celular em modo avião → criar uma nota → voltar a internet → a nota aparece no PC.
21. Editar a mesma nota no celular (offline) e no PC → reconectar → nenhum texto se perde: a versão vencedora fica na nota e a perdedora em "versão em conflito".

## 11. Mudanças na migration

1. ✅ **Aplicada:** coluna `sincronizado_em` (relógio do servidor), com trigger `sync_antes_de_gravar` e índice `(user_id, sincronizado_em)` em cada tabela sincronizada, para o cursor do pull. O mesmo trigger impede a troca de `user_id`.
2. ✅ **Aplicada:** RPC `public.sync_upsert(tabela, registros)`, com last-write-wins por `updated_at`, `security invoker`, execução negada a `anon` e permitida a `authenticated`. Coberta por `supabase/tests/database/rls_test.sql`.
3. ⏳ **Opcional, não aplicada:** detecção de conflito de notas dentro da RPC, gravando `note_conflicts` na mesma transação.
