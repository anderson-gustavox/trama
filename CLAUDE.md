# Trama: regras para o Claude Code

- Especificação completa: docs/especificacao.md. Análise e decisões: docs/analise.md. Versões: docs/pesquisa-bibliotecas.md.
- Interface, comentários e documentação em **português do Brasil**.
- Uma fase por vez (ver README > Roteiro). Ao fim de cada fase: `npm test`, `npm run typecheck`, `npm run build` e pedir teste no celular.
- Antes de instalar uma biblioteca: conferir versão atual, compatibilidade e manutenção na doc oficial. Instalar com `--save-exact`.
- Nada de "Fora do MVP" sem perguntar. Nenhum segredo no código; manter `.env.example`.
- A interface lê e grava só no Dexie (`src/dados/db.ts`, funções `salvar`/`excluir`). O Supabase é acessado apenas pela sincronização (`src/sync/`) e pelo login.
- Ligações entre notas usam ID: `[[nota:UUID]]`, `[[capitulo:UUID]]`, `[[livro:UUID]]` no Markdown do comentário.
- Regras de negócio em funções puras com testes Vitest ao lado (`*.test.ts`).
- Código de barras: usar `barcode-detector` (API nativa + reserva em zxing-wasm) no lugar de @zxing/browser.
