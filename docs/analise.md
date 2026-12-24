# Análise do projeto

Revisão da especificação antes do desenvolvimento: o que está claro, o que é ambíguo, onde estão os riscos e as decisões que eu (Claude) tomei por padrão. As decisões marcadas **[padrão]** podem ser revertidas. É só pedir.

## 1. Resumo

A especificação é boa: escopo fechado, fases com critério de aceite, modelo de dados definido e uma lista explícita do que fica fora do MVP. Os maiores riscos técnicos são, em ordem:

1. **Sincronização offline com conflitos** (Fase 2). É a parte mais difícil e a que mais pode perder dados se for mal feita.
2. **OCR com Tesseract em fotos reais** (Fase 3). Página curva e luz fraca costumam render texto ruim.
3. **Login Google em PWA instalado no iPhone** (Fase 0). O redirecionamento do OAuth pode abrir o Safari e a sessão não voltar para o app.
4. **Desempenho do desfoque e da transição no celular** (Fases 1 e 5).

## 2. Ambiguidades e como resolvi

| Ponto | Problema | Decisão |
|---|---|---|
| Páginas lidas por dia | `reading_logs` tem página inicial e final, mas o registro rápido é só "parei na página X". | `pagina_inicial` = última página registrada antes (ou 0). Páginas do dia = soma de `final − inicial` dos registros do dia. **[padrão]** |
| "Sem dados suficientes" | Não está definido. | Sem previsão se não houver nenhum registro na janela, se a média for 0 ou se o livro não tiver `total_paginas`. **[padrão]** |
| Janela da previsão | "Últimos 14 dias, ou dias desde o início". | Janela = min(14, dias desde o primeiro registro ou `iniciado_em`), contando hoje. Dias sem leitura entram como zero. |
| Formato do comentário | Tiptap gera JSON, mas o campo `comentario` é `text`. As ligações precisam usar ID. | `comentario` guarda **Markdown** com ligações no formato `[[nota:UUID]]`, `[[capitulo:UUID]]` ou `[[livro:UUID]]`. O editor mostra o título atual. `note_links` é recalculada a cada salvamento a partir desses tokens. Isso facilita a exportação em Markdown e não quebra se algo for renomeado. **[padrão]** |
| Versão perdedora de conflito | Não há tabela para ela. | Nova tabela `note_conflicts`, com aviso na nota ("existe uma versão em conflito"). |
| Cache das consultas de livro | A função do Supabase "guarda resultados", mas sem tabela. | Nova tabela `book_lookup_cache`, compartilhada e acessível só pela função. |
| Relógio dos aparelhos | "Vale a alteração mais recente" usa o `updated_at` do aparelho. Se um relógio estiver errado, ele sempre ganha. | Aceito para o MVP: em uso pessoal o risco é baixo, e a cópia da versão perdedora evita perda de texto. Pode virar contador de versão no futuro. |
| Status do livro | Os valores não estão definidos. | `quero_ler`, `lendo`, `lido`. Registrar progresso em livro "quero ler" muda para "lendo"; chegar na última página sugere marcar como "lido". |
| Nome do app | Em aberto. | Uso **Trama** (nome da pasta) como provisório. Trocar é simples. |

## 3. Riscos e mitigação

### Login Google no iPhone (PWA instalado)
- No modo "standalone" do iOS, o redirecionamento do OAuth pode terminar no Safari, com a sessão salva lá e não no app.
- **Mitigação:** testar logo na Fase 0. Se falhar, usar o fluxo PKCE com `redirectTo` para uma rota `/auth/callback` do próprio app, ou login por link mágico no e-mail como alternativa.

### Código de barras
- `BarcodeDetector` existe no Chrome do Android, mas **não** no Safari do iOS. O ZXing de reserva é obrigatório, não opcional.
- **Mitigação:** carregar o leitor de reserva só quando a API nativa não existir. Decidido: usar o polyfill `barcode-detector` (zxing-wasm), que usa a API nativa quando existe e mantém uma única interface. Ele substitui o @zxing/browser, que tem manutenção lenta.

### OCR (Tesseract)
- O modelo `por` tem cerca de 10 a 15 MB, e a primeira carga é lenta. Página curva e luz fraca derrubam a precisão.
- **Mitigação:** pré-processamento (grayscale, contraste, binarização adaptativa), recorte obrigatório antes do OCR e `extrairTexto()` isolado para trocar o motor. Na Fase 3: teste com 10 ou mais fotos e medição da taxa de correção manual.

### Sincronização
- Principais armadilhas: ordem de envio entre tabelas com chave estrangeira, exclusões que "ressuscitam" e envio duplicado.
- **Mitigação:** fila local idempotente (upsert por `id`), pull incremental por `updated_at`, soft delete e chaves estrangeiras adiáveis ou ordem de envio fixa (ver `supabase/`). Testes automatizados de conflito com Vitest e `fake-indexeddb`.

### Desfoque e transição
- `backdrop-filter` em muitos cartões, somado ao desfoque da capa, pesa em Android de entrada.
- **Mitigação:** variáveis CSS para a intensidade do desfoque, classe `.efeitos-reduzidos` aplicada por heurística (`navigator.hardwareConcurrency`, `deviceMemory`) e `prefers-reduced-motion`. Transição com `layoutId` do Motion.

### Plano grátis do Supabase
- O projeto pausa após um período sem uso, e o armazenamento de arquivos é limitado (valores atuais em `docs/pesquisa-bibliotecas.md`).
- **Mitigação:** comprimir as fotos em WebP (~1600 px, ~200 KB) antes do envio. Guardar a foto já é opcional.

### Cor da capa e CORS
- Ler pixels de uma imagem de outro domínio "suja" o canvas.
- **Mitigação:** como a especificação prevê, a função do Supabase salva uma cópia da capa no bucket `capas`, servido com CORS liberado.

## 4. Arquitetura proposta

```
src/
  app/            rotas, layout (barra inferior no celular / lateral no PC)
  tema/           variáveis CSS, vidro, cor dinâmica da capa
  dados/          Dexie (schema, repositórios), tipos compartilhados
  sync/           fila de envio, pull incremental, resolução de conflitos, estado
  auth/           cliente Supabase, sessão, tela de login
  livros/         cadastro (ISBN, câmera, busca), biblioteca, página do livro
  progresso/      registro rápido, cálculo de progresso e previsão (funções puras)
  notas/          editor Tiptap, fluxo da foto, agrupamento por capítulo, "Citada em"
  ocr/            extrairTexto(imagem) + pré-processamento
  grafo/          react-force-graph-2d
  exportar/       JSON e Markdown
supabase/
  migrations/     schema + RLS + storage
  functions/      buscar-livro (Google Books → Open Library → BrasilAPI, cache, cópia da capa)
```

Princípios:
- **A interface só conversa com o Dexie** (`useLiveQuery`). O Supabase só é acessado pela camada `sync/`.
- **Regras de negócio são funções puras e testadas** (ISBN, previsão, parser de ligações, merge de conflito).
- **Carregamento sob demanda** para Tesseract, ZXing, Tiptap e grafo, para manter leve a abertura no celular.

## 5. Ordem de trabalho

1. **Fase 0 (agora):** projeto Vite, Tailwind, tema escuro e vidro, PWA, cliente Supabase, tela de login Google, migration do banco, `.env.example`, testes iniciais.
2. **Antes da Fase 1:** ver o código do projeto anterior de capas (instrução 6 da especificação).
3. Fases 1 a 5, uma por vez, com testes, checagem de tipos, build e teste no celular ao fim de cada uma.

## 6. O que preciso de você

- [ ] Autenticar o MCP do Supabase (`claude /mcp` num terminal comum, não na extensão) ou me passar a URL do projeto e a chave **anon** para o `.env`.
- [ ] No painel do Supabase: ativar o provedor Google (Authentication → Providers) com o Client ID e o Secret do Google Cloud, e cadastrar as URLs de redirecionamento.
- [ ] Mostrar o código do projeto anterior de capas.
- [ ] Escolher onde publicar. Recomendo **Vercel** ou **Cloudflare Pages**: grátis, HTTPS automático e deploy a cada push no GitHub.
- [ ] Nome do app.

## 7. Decisões das Fases 1 a 3 (24/12/2026)

- **Fases em paralelo:** a pedido do usuário, as Fases 1, 2 e 3 foram desenvolvidas juntas, e não uma de cada vez.
- **Reaproveitamento do projeto anterior** (`Painel-Leitura/js/capas.js`): a busca roda direto no navegador, sem chaves, e foi portada para `src/livros/busca/fontes.ts`.
  - Capa: Amazon pelo ISBN-10 primeiro (rejeita a imagem de 1×1 px que ela devolve quando não tem capa), depois Google Livros, depois Open Library.
  - Dados: Google, Open Library e BrasilAPI consultados ao mesmo tempo, cada um completando os campos que faltam.
  - Desempenho: filas com limite de concorrência, cache local (60 dias se achou, 7 se não achou) e pausa de 6 h no Google quando ele recusa por cota.
- **Diferença em relação à especificação:** as consultas **não** passam por uma função do Supabase.
  - Motivo: as APIs não exigem chave, a consulta direta é mais rápida (a lógica do projeto anterior) e funciona sem a função publicada.
  - A função `copiar-capa` copia só a capa escolhida para o bucket `capas`, que é o que a especificação precisa para extrair a cor sem bloqueio de CORS.
  - Até a função ser publicada, a cor é extraída por um proxy público de imagens (wsrv.nl), que recebe apenas a URL pública da capa.
- **Correção de progresso:** registrar uma página menor que a atual é recusado. Para corrigir, o usuário apaga o registro errado.
