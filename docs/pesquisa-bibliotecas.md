# Pesquisa de bibliotecas (24/12/2026)

Versões tiradas do registro npm (`dist-tags.latest`) e atividade dos repositórios no GitHub em 24/12/2026. "Compatível" significa compatível com React 19.3 + Vite 8, conforme as `peerDependencies` declaradas.

## Tabela

| Biblioteca | Versão | Compatível? | Manutenção | Observação | Fonte |
|---|---|---|---|---|---|
| react / react-dom | 19.3.1 | — | Ativa (out/2026) | Base do projeto. | [npm](https://www.npmjs.com/package/react) |
| typescript | 7.1.2 | Sim | Ativa (dez/2026) | O TS 7 é o compilador nativo, escrito em Go. Alguma ferramenta de lint pode ficar para trás. Se algo quebrar, fixe a 6.x. | [npm](https://www.npmjs.com/package/typescript) |
| vite | 8.4.5 | Sim | Ativa (21/12/2026) | O Vite 8 usa Rolldown. Precisa de Node ≥ 20.19 ou ≥ 22.12. | [npm](https://www.npmjs.com/package/vite) |
| @vitejs/plugin-react | 6.4.0 | Sim (peer `vite ^8`) | Ativa (22/12/2026) | O React Compiler (`babel-plugin-react-compiler`) é opcional. | [npm](https://www.npmjs.com/package/@vitejs/plugin-react) |
| tailwindcss + @tailwindcss/vite | 4.3.5 | Sim (peer `vite ^5–^8`) | Ativa (nov/2026) | Configuração "CSS-first" (`@import "tailwindcss"`, `@theme`). Dispensa `tailwind.config.js`. | [npm](https://www.npmjs.com/package/@tailwindcss/vite) |
| motion | 15.0.3 | Sim (react ^18 \|\| ^19) | Ativa (dez/2026) | `import { motion } from "motion/react"`. Tem `useReducedMotion` e `MotionConfig reducedMotion="user"`. Use `layoutId` na transição da capa. | [npm](https://www.npmjs.com/package/motion) |
| vite-plugin-pwa | 2.0.0 | Sim (peer `vite ^8`) | Ativa (repo dez/2026) | Usa Workbox 7.4. Versão major nova, então confira o guia de migração da 1.x. | [npm](https://www.npmjs.com/package/vite-plugin-pwa) / [GitHub](https://github.com/vite-pwa/vite-plugin-pwa) |
| dexie | 4.4.7 | Sim | Ativa (repo dez/2026) | Banco IndexedDB para uso offline. | [npm](https://www.npmjs.com/package/dexie) |
| dexie-react-hooks | 4.4.0 | Sim (react >=16, dexie 4) | Ok (mar/2026) | `useLiveQuery`. | [npm](https://www.npmjs.com/package/dexie-react-hooks) |
| @supabase/supabase-js | 2.121.0 | Sim | Muito ativa (21/12/2026) | Releases frequentes. | [npm](https://www.npmjs.com/package/@supabase/supabase-js) |
| @zxing/browser | 0.2.1 (+ @zxing/library 0.23.0) | Sim (sem dependência de React) | Lenta (jul/2026; a library teve atividade em out/2026; 195 issues abertas) | Ainda funciona, mas evolui pouco. Fica só como plano B. | [npm](https://www.npmjs.com/package/@zxing/browser) / [GitHub](https://github.com/zxing-js/library) |
| **barcode-detector** (polyfill, zxing-wasm) | 3.2.6 | Sim | Ativa (dez/2026, 1 issue aberta) | **Recomendado.** Usa a API nativa `BarcodeDetector` quando existe e, quando não existe, o WASM. A API é a mesma nos dois casos. Lê EAN-13 (ISBN). | [npm](https://www.npmjs.com/package/barcode-detector) / [GitHub](https://github.com/Sec-ant/barcode-detector) |
| tesseract.js | 7.0.0 | Sim | Moderada (último release dez/2025; repo atualizado em mai/2026) | Idioma `por`. Por padrão o `traineddata` vem de CDN e fica no cache do IndexedDB. Para funcionar offline de verdade, sirva o worker, o core WASM e `por.traineddata.gz` no próprio site (`workerPath`/`corePath`/`langPath`) e coloque esses arquivos no precache ou em runtime cache do Workbox. São cerca de 10–15 MB, então carregue só quando for usar. | [npm](https://www.npmjs.com/package/tesseract.js) / [GitHub](https://github.com/naptha/tesseract.js) |
| @tiptap/react, starter-kit, extension-mention, suggestion | 3.35.3 | Sim (react 17–19) | Muito ativa (18/12/2026) | Todos os pacotes `@tiptap/*` precisam estar **na mesma versão**. Instale também `@tiptap/pm`. A Mention aceita `char: '[['`. Guarde o ID no atributo do nó. | [npm](https://www.npmjs.com/package/@tiptap/react) |
| react-force-graph-2d | 1.29.4 | Sim (peer `react *`) | Ativa (dez/2026) | Desenha em canvas, aguenta 500 nós com folga. É pesada, então carregue sob demanda (`lazy`). | [npm](https://www.npmjs.com/package/react-force-graph-2d) / [GitHub](https://github.com/vasturiano/react-force-graph) |
| vitest | 5.1.2 | Sim (peer `vite ^6–^8`) | Ativa (nov/2026) | Use jsdom ou happy-dom para testar componentes. | [npm](https://www.npmjs.com/package/vitest) |
| @playwright/test | 1.66.1 | Sim | Ativa (dez/2026) | Testes E2E com emulação de celular. | [npm](https://www.npmjs.com/package/@playwright/test) |
| react-router | 8.5.5 | Sim (exige react ≥ 19.2.7) | Ativa (dez/2026) | Para SPA, use o "data mode" (`createBrowserRouter` + `RouterProvider` de `react-router`, sem framework ou SSR) ou o modo declarativo (`BrowserRouter`). Importe de `react-router`, não de `react-router-dom`. A v8 é major nova: confira a doc antes de usar. | [npm](https://www.npmjs.com/package/react-router) |

Nenhuma biblioteca da lista está abandonada ou incompatível. A única troca recomendada é **@zxing/browser → barcode-detector**, porque é mais mantida, usa a API nativa quando ela existe e tem um fallback WASM mais rápido.

## Leitura de código de barras

- A API nativa `BarcodeDetector` tem disponibilidade limitada, segundo o MDN (não é Baseline). Funciona em Chrome/Chromium no Android. **Não existe no Safari iOS** nem no Firefox. Exige HTTPS ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector)).
- Por isso o polyfill `barcode-detector` resolve iPhone e PC com o mesmo código.

## Supabase: plano gratuito ([supabase.com/pricing](https://supabase.com/pricing))

| Item | Limite |
|---|---|
| Banco | 500 MB por projeto (CPU compartilhada, 500 MB de RAM) |
| Armazenamento de arquivos | 1 GB (máximo de 50 MB por upload) |
| Egress | 5 GB + 5 GB de egress em cache |
| Auth | 50.000 MAU |
| Edge Functions | 500.000 invocações/mês |
| Realtime | 200 conexões simultâneas, 2 milhões de mensagens/mês |
| Pausa | O projeto é **pausado após 1 semana sem atividade** |
| Projetos | 2 ativos |

Na prática, 1 GB acaba rápido com fotos. Comprima no cliente (WebP/JPEG, cerca de 1600 px, 200–400 KB) e deixe guardar a foto como opcional, como o escopo já prevê.

### Login Google em PWA instalado no iOS

- Popup não funciona bem no modo standalone do iOS. Use **redirect** (`signInWithOAuth` com `redirectTo` = origem do app, fluxo PKCE, que é o padrão do supabase-js v2).
- Há relatos de que, no PWA instalado, o OAuth abre no Safari e a sessão fica no contexto do Safari, não no app ([Apple Forums](https://developer.apple.com/forums/thread/649699), [Progressier](https://intercom.help/progressier/en/articles/9519381-google-oauth2-is-not-working-in-my-pwa-on-ios-why), [AnswerOverflow](https://www.answeroverflow.com/m/1406939478055977060)). Há também relatos de que funciona no iOS recente, e desde o iOS 16.7 os cookies do Safari passam para o PWA quando ele é adicionado à tela inicial.
- Mitigação: (1) testar cedo num iPhone real (critério da Fase 0); (2) instruir o usuário a fazer login no Safari **antes** de instalar; (3) ter um plano B de login por **magic link ou código OTP por e-mail**, que funciona dentro do PWA (código de 6 dígitos é melhor que link); (4) cadastrar todas as URLs de redirect na allow-list do Supabase.

## Riscos principais

1. **Login Google no PWA iOS:** é o maior risco. Testar na Fase 0 e ter OTP por e-mail como plano B.
2. **Pausa do Supabase após 7 dias parado:** o app offline (Dexie) continua funcionando, mas a sincronização falha até alguém reativar o projeto no painel. Dá para manter ativo com um ping agendado (cron externo), mas isso pode contrariar o espírito do plano grátis.
3. **1 GB de storage:** obriga a comprimir as fotos e deixar o armazenamento opcional.
4. **OCR offline e peso:** o `por.traineddata` mais o WASM somam cerca de 10–15 MB. Carregar sob demanda e cachear. A qualidade do OCR em foto de celular depende do recorte e do pré-processamento (escala de cinza/contraste).
5. **Majors novas (TS 7, Vite 8, React Router 8, vite-plugin-pwa 2):** podem quebrar plugins ou ferramentas periféricas. Fixar versões e, se der problema, recuar o TS para 6.x.
6. **Sincronização sem perda de texto (Fase 2):** nenhuma biblioteca da lista resolve conflitos de edição. Será preciso implementar sync próprio com Dexie + Supabase (timestamps/versão por registro e merge ou preservação das duas versões no conflito), ou avaliar uma opção como Dexie Cloud ou CRDT (Yjs). Isso é uma decisão a tomar.
