# Trama

> Nome provisório.

App web instalável (PWA) para acompanhar leituras e transformar destaques em **notas conectadas**: dentro de um livro e entre livros diferentes.

Fotografe um trecho, revise o texto extraído, escreva por que destacou e ligue a nota a outras com `[[`. Tudo vira um grafo no estilo Obsidian.

- **Celular primeiro:** cadastrar livro, registrar página, fotografar trechos.
- **PC depois:** visão geral, notas longas e grafo em tela grande.
- **Offline primeiro:** tudo é salvo no aparelho e sincronizado com a nuvem quando houver internet.

## Funcionalidades (MVP)

| Área | O que faz |
|---|---|
| Cadastro de livro | ISBN digitado, código de barras pela câmera ou busca por título e autor. Valida ISBN-10/13, avisa duplicados e permite cadastro manual. |
| Biblioteca e progresso | Grade de capas com filtros (lendo, quero ler, lido), registro "parei na página X", páginas por dia e previsão de término. |
| Notas e destaques | Nota digitada ou por foto: foto → recorte → OCR → revisão → comentário → capítulo e página. |
| Ligações | `[[` sugere livro, depois nota ou capítulo. Ligações por ID e seção "Citada em". |
| Grafo | Um livro ou a biblioteca inteira, com cor por livro, prévia ao tocar, zoom e filtro. |
| Conta e sync | Login Google (Supabase), fila offline, estado da sincronização e exportação em JSON e Markdown. |

Fora do MVP: Kindle, audiolivros, escrita à mão, recursos sociais, IA e lojas de aplicativos. Detalhes em [docs/especificacao.md](docs/especificacao.md).

## Tecnologias

React · TypeScript · Vite · Tailwind CSS · Motion · vite-plugin-pwa · Dexie (IndexedDB) · Supabase (Auth, Postgres, Storage, Edge Functions) · BarcodeDetector + barcode-detector (zxing-wasm) · Tesseract.js · Tiptap · react-force-graph-2d · Vitest · Playwright

As versões, a compatibilidade e as justificativas de cada biblioteca estão em [docs/pesquisa-bibliotecas.md](docs/pesquisa-bibliotecas.md).

## Como rodar

Requisitos: Node.js 20 ou superior e uma conta no Supabase.

```bash
npm install
cp .env.example .env    # preencha com os dados do seu projeto Supabase
npm run dev
```

### Variáveis de ambiente

| Variável | Onde encontrar |
|---|---|
| `VITE_SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase → Project Settings → API → chave `anon` / publishable (pode ir para o navegador; a proteção é o RLS) |

**Nunca** coloque a chave `service_role` no `.env` do front-end nem no repositório.

### Banco de dados

A migration em [supabase/migrations/](supabase/migrations/) cria as tabelas, o Row Level Security e os buckets de arquivos. Veja como aplicar em [supabase/README.md](supabase/README.md).

### Login com Google

1. No Google Cloud Console, crie um OAuth Client ID do tipo "Aplicativo da Web".
2. Em *URIs de redirecionamento autorizados*, adicione `https://<seu-projeto>.supabase.co/auth/v1/callback`.
3. No Supabase, vá em Authentication → Providers → Google e cole o Client ID e o Secret.
4. No Supabase, vá em Authentication → URL Configuration e adicione `http://localhost:5173` e a URL de produção.

### Testar no celular

A câmera só funciona em HTTPS. Para testar na rede local:

```bash
npm run dev:https   # servidor com certificado local; abra https://<ip-do-pc>:5173 no celular
```

O navegador vai avisar sobre o certificado autoassinado. Aceite para continuar. Para testar o login e a instalação de verdade, use o deploy em produção.

### Deploy (GitHub Pages)

O site é publicado no **GitHub Pages** pelo workflow [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml) a cada push na `main`. Ele roda os testes, faz o build com `VITE_BASE=/<repositorio>/` e cria o `404.html` de fallback da SPA. O endereço fica assim: `https://<usuario>.github.io/<repositorio>/`.

1. No repositório, vá em **Settings → Pages → Source** e escolha **GitHub Actions**.
2. Em **Settings → Secrets and variables → Actions → Variables**, crie `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`. São valores públicos, por isso vão em Variables e não em Secrets.
3. No Supabase e no Google Cloud, cadastre a URL do Pages.

O passo a passo completo, com a Vercel como alternativa, está em [docs/deploy.md](docs/deploy.md).

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run dev:https` | Servidor com HTTPS, acessível pela rede local |
| `npm run build` | Checagem de tipos e build de produção |
| `npm run preview` | Serve o build localmente |
| `npm run typecheck` | Só a checagem de tipos |
| `npm test` | Testes unitários (Vitest) |
| `npm run test:e2e` | Testes ponta a ponta (Playwright) |

## Estrutura

```
src/
  app/        rotas e layout (barra inferior no celular, lateral no PC)
  tema/       variáveis CSS, vidro fosco, cor dinâmica da capa
  auth/       cliente Supabase e sessão
  dados/      banco local (Dexie) e tipos
  sync/       fila de envio, pull incremental e conflitos       
  livros/     cadastro, biblioteca e página do livro            
  progresso/  registro de leitura e previsão                    
  notas/      editor, fluxo da foto e ligações                  (Fases 3 e 4)
  ocr/        extrairTexto(imagem)                              (Fase 3)
  grafo/      visualização do grafo                             (Fase 4)
supabase/
  migrations/ schema, RLS e storage
docs/         especificação, análise e pesquisa de bibliotecas
```

## Roteiro

- [ ] **Fase 0, base** (publicada, falta configurar o Google e testar o login no celular): projeto, PWA, login Google, banco, tema visual e HTTPS
- [ ] **Fase 1, livros e progresso** (implementada, falta o teste no celular): cadastro pelos três caminhos, biblioteca e previsão
- [ ] **Fase 2, offline e sincronização** (implementada, falta testar com o Supabase real): fila, conflitos e soft delete
- [ ] **Fase 3, notas e foto** (em andamento): OCR com revisão e notas por capítulo
- [ ] **Fase 4, ligações e grafo:** `[[`, "Citada em" e grafo fluido com 500 notas
- [ ] **Fase 5, acabamento:** exportação, acessibilidade, desempenho e testes em aparelhos

A análise de riscos e as decisões tomadas estão em [docs/analise.md](docs/analise.md).

## Licença

A definir.
