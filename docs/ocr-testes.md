# Testes do OCR (Fase 3)

Motor: **tesseract.js 7.0.0**, idioma `por` (modelo `4.0.0_best_int`, 1,4 MB), modo LSTM. Roda no aparelho, sem enviar a foto para ninguém.
Arquivos servidos pelo próprio site, em `public/tesseract/`:
- worker e core WASM: copiados de `node_modules` por `scripts/copiar-tesseract.mjs`;
- idioma em `lang/`: versionado no repositório.

O service worker guarda esses arquivos no cache `ocr` no primeiro uso, e o idioma também fica no IndexedDB. Na primeira leitura o aparelho baixa cerca de 6 MB: o core da variante que ele suporta (~3,9 MB), o idioma (1,4 MB) e o worker.

## Pipeline

1. **Recorte e rotação pelo usuário** (react-easy-crop): botões ↺/↻, ajuste fino de ±20° e zoom.
2. **Pré-processamento** (`src/ocr/preProcessamento.ts`): a orientação EXIF é corrigida no `createImageBitmap`. Em seguida:
   - reduz a imagem para no máximo 2000 px;
   - converte para tons de cinza;
   - aplica mediana 3×3 contra ruído;
   - estica o contraste (percentis 1%–99%);
   - aplica a binarização adaptativa de **Sauvola**.
3. **Reconhecimento** com `rotateAuto` (corrige inclinação pequena).
4. **Estratégia `auto`**: se a confiança ficar abaixo de 75%, repete sem binarização (só cinza e contraste) e fica com o resultado de maior confiança. Na revisão, o usuário ainda pode pedir "Ler de novo sem/com filtro de sombra".
5. **Pós-processamento** (`src/ocr/posProcessamento.ts`):
   - junta a palavra quebrada por hífen no fim da linha ("conhe-\ncimento" → "conhecimento"), mas mantém o hífen quando a linha seguinte começa com maiúscula;
   - une as linhas de um mesmo parágrafo;
   - remove o espaço antes da pontuação.

## Resultado com imagens sintéticas (24/12/2026)

As imagens foram geradas em canvas (texto em português, 1100 px de largura) e lidas no Chromium pelo Playwright. O script está em `scratchpad/scripts/ocr.mjs` e não faz parte do repositório.

- **Precisão (caracteres)** = 1 − distância de Levenshtein ÷ tamanho do texto esperado.
- **Palavras** = % das palavras esperadas encontradas.
- A coluna **auto** mostra o que o app entrega por padrão.

| Caso | Adaptativa (car. / pal. / conf.) | Só cinza (car. / pal. / conf.) | **auto** |
|---|---|---|---|
| Limpo, serifada 30 px | 99,5% / 97,5% / 95 | 100% / 100% / 95 | 99,5% |
| Sem serifa 26 px | 100% / 100% / 95 | 100% / 100% / 95 | 100% |
| Letra pequena (serifada 16 px) | 96,2% / 85% / 83 | 98,6% / 95% / 91 | 96,2% |
| Hifenização no fim da linha | 99,2% / 94,7% / 94 | 100% / 100% / 95 | 99,2% |
| Pouco contraste (#8a8a8a sobre #b4b4b4) | 100% / 100% / 95 | 100% / 100% / 95 | 100% |
| Sombra forte em degradê (luz fraca) | **100%** / 100% / 95 | 48,8% / 60% / 95 | **100%** |
| Ruído moderado (±20) + desfoque | 100% / 100% / 95 | 100% / 100% / 95 | 100% |
| Ruído extremo (±45) + desfoque | 47,3% / 76,9% / 55 | 100% / 100% / 89 | **100%** (2ª tentativa) |
| Inclinada 4° | 98,1% / 92,5% / 94 | 100% / 100% / 95 | 98,1% |
| Girada 90° **sem** corrigir | 0% / 0% / 54 | 0% / 0% / 47 | 0% |
| Girada 90° corrigida com ↺ | 100% / 100% / 95 | 100% / 100% / 95 | 100% |

Tempo por leitura no PC: 100–450 ms depois que o motor está carregado. Num celular médio, espere de 3 a 10× isso.

### Conclusões

- A binarização adaptativa é o que salva fotos com **sombra ou luz desigual**, o caso mais comum com livro aberto. Sem ela, o resultado caiu para 49%, e com confiança alta (95), então a confiança do Tesseract **não** serve para detectar esse erro. Por isso ela é o padrão.
- Em imagens limpas, a adaptativa perde 1–4 pontos por pequenos erros, como uma maiúscula trocada ("Perigoso") ou "lê" lido como "Iê". A revisão manual cobre isso, e o botão "Ler de novo sem filtro de sombra" está à mão.
- **Rotação de 90° precisa do usuário.** O `rotateAuto` só corrige alguns graus. Os botões ↺/↻ ficam na tela de recorte. Fotos do celular com EXIF já chegam na orientação certa.
- O primeiro teste do fluxo completo mostrou que o recorte com proporção fixa podia cortar o texto. Agora o padrão é **"Inteira"**, na proporção da própria foto. As opções "Linhas", "Parágrafo" e "Página" continuam disponíveis.

## Pendente: 10 fotos reais

A especificação pede pelo menos 10 fotos reais, incluindo página curva e luz fraca. Para cada uma, anote:

| # | Livro / situação | Recorte | Precisão estimada | Correções feitas | Observação |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |
| 6 | | | | | |
| 7 | | | | | |
| 8 | | | | | |
| 9 | | | | | |
| 10 | | | | | |

Se a correção manual for grande demais, o próximo passo previsto na especificação é apresentar alternativas em nuvem, com custo e privacidade. A troca é simples: basta implementar `MotorOcr` e chamar `definirMotor`, em `src/ocr/extrairTexto.ts`.
