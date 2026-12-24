# Especificação: App de Leituras (nome provisório)

App web (PWA) para acompanhar leituras e transformar destaques em notas conectadas, dentro de um livro e entre livros diferentes.

- **Celular primeiro:** cadastrar livro, registrar página, fotografar trechos.
- **PC depois:** visão geral, notas longas, grafo em tela grande.
- **Diferencial:** foto do trecho → texto extraído → nota com o motivo do destaque → ligação com outras notas → grafo no estilo Obsidian.

Interface toda em português do Brasil.

## Instruções para o Claude Code

1. Trabalhe uma fase por vez, na ordem de "Fases". Só avance quando os critérios da fase estiverem cumpridos.
2. Ao fim de cada fase, rode testes, checagem de tipos e build, e peça para eu testar no celular.
3. Antes de instalar cada biblioteca, confira na documentação oficial a versão atual, a compatibilidade e se ainda recebe manutenção. Se trocar alguma, explique o motivo.
4. Não implemente nada de "Fora do MVP" sem me perguntar.
5. Nunca coloque chaves secretas no código nem no repositório. Mantenha um `.env.example`.
6. Tenho um projeto anterior que puxa capas de livros muito rápido. Antes da fase 1, peça para eu mostrar esse código e reaproveite a API e a lógica se fizer sentido.

## Escopo do MVP

### 1. Cadastro de livro

- Três caminhos: ISBN digitado, código de barras lido pela câmera e busca por título ou autor.
- A busca mostra as edições com capa, editora e número de páginas; eu escolho uma.
- Aceitar ISBN-10 e ISBN-13, validando o dígito verificador.
- Tudo pode ser corrigido à mão. Se nada for encontrado, permitir cadastro manual com capa própria.
- Avisar se o livro já está na biblioteca.

### 2. Biblioteca e progresso

- Grade de capas, com filtros: lendo, quero ler, lido.
- Registro rápido: "parei na página X".
- Barra de progresso, páginas restantes, páginas lidas por dia e previsão de término.
- Previsão = páginas restantes ÷ média diária dos últimos 14 dias, contando os dias sem leitura. Se o livro começou há menos tempo, usar os dias desde o início. Sem dados suficientes, não mostrar previsão.

### 3. Notas e destaques

- Criar nota digitando ou a partir de uma foto.
- Fluxo da foto: fotografar → recortar o trecho → extrair o texto → **revisar e corrigir** → escrever por que destaquei → informar capítulo e página → salvar.
- Guardar a foto é opcional.
- Separar visualmente o trecho do livro do meu comentário.
- Na página do livro, notas agrupadas por capítulo, com várias por capítulo.
- Editor confortável para textos longos no PC.

### 4. Ligações entre notas

- Digitar `[[` abre sugestões: primeiro o livro, depois a nota ou o capítulo.
- Funciona no mesmo livro e entre livros diferentes.
- Cada nota mostra também quem aponta para ela ("Citada em").
- Ligações usam o ID, nunca o texto, para não quebrarem quando algo for renomeado.

### 5. Grafo

- Dois modos: um livro só ou a biblioteca inteira.
- Cada nota é um ponto com a cor do seu livro; as ligações são linhas.
- Tocar em um ponto mostra a prévia; tocar de novo abre a nota.
- Zoom, arrastar e filtro por livro.

### 6. Conta, sincronização e offline

- Login com conta Google (via Supabase) para usar os mesmos dados no celular e no PC.
- Tudo é salvo primeiro no aparelho e enviado à nuvem quando houver internet.
- Mostrar o estado: salvo no aparelho, sincronizando, sincronizado ou erro.
- Exportar todos os dados em JSON e as notas em Markdown.

## Fora do MVP

- Kindle, ASIN e progresso por porcentagem (em stand-by)
- Audiolivros
- Escrita à mão com caneta ou dedo
- Recursos sociais e compartilhamento
- Recursos com IA
- Publicação em lojas de aplicativos

## Ferramentas

| Parte | Escolha | Observação |
|---|---|---|
| Base | React, TypeScript, Vite | |
| Estilo | Tailwind CSS | Cores e medidas em variáveis CSS |
| Animações | Motion | Transição da capa para a página do livro |
| PWA | vite-plugin-pwa | Instalação e cache do app |
| Dados no aparelho | Dexie (IndexedDB) | Fonte de dados da interface |
| Nuvem | Supabase | Login, Postgres, arquivos e funções |
| Código de barras | API nativa BarcodeDetector, com ZXing de reserva | A API nativa não existe em todos os navegadores |
| Texto da foto | Tesseract.js, idioma `por` | Roda no navegador, sem custo por uso |
| Editor | Tiptap | Extensão de menção para o `[[` |
| Grafo | react-force-graph-2d | |
| Testes | Vitest e Playwright | |

### Dados dos livros

Consultar nesta ordem, completando os campos que faltarem:

1. API do projeto anterior, se for aproveitada
2. Google Books
3. Open Library
4. BrasilAPI (consulta por ISBN), útil para edições brasileiras

As consultas passam por uma função do Supabase, que protege chaves, guarda resultados e salva uma cópia da capa. A cópia evita o bloqueio do navegador (CORS) ao extrair a cor da imagem.

### Extração de texto

- Isolar em um módulo com uma única interface, `extrairTexto(imagem)`, para poder trocar o motor depois.
- Antes do OCR: corrigir rotação, recortar, passar para tons de cinza e aumentar o contraste.
- Juntar palavras separadas por hífen no fim da linha.
- Carregar o motor só quando for usado e guardar o idioma para uso offline.
- Na fase 3, testar com pelo menos 10 fotos reais, incluindo página curva e luz fraca. Se a correção manual for grande demais, me apresentar alternativas em nuvem com custo e privacidade.

## Modelo de dados

Todas as tabelas têm `id` (UUID gerado no aparelho), `user_id`, `created_at`, `updated_at` e `deleted_at`.

- **books:** isbn_10, isbn_13, titulo, autores, editora, total_paginas, capa_url, cor_principal, status, iniciado_em, terminado_em
- **chapters:** book_id, numero, titulo, ordem
- **reading_logs:** book_id, data, pagina_inicial, pagina_final
- **notes:** book_id, chapter_id, pagina, trecho, comentario, foto_path
- **note_links:** origem_note_id, destino_book_id, destino_chapter_id, destino_note_id

Regras:

- `chapter_id` e `pagina` são opcionais. Capítulos podem ser criados na hora de escrever a nota.
- Uma ligação sempre tem livro de destino; capítulo e nota são opcionais.
- Ativar Row Level Security em todas as tabelas e nos arquivos: cada usuário só acessa o que é seu.

### Sincronização

- A interface lê e grava no Dexie. Uma fila envia as mudanças ao Supabase.
- Sincronizar ao abrir, ao voltar a internet, ao retornar ao app e após cada alteração. Não depender de sincronização em segundo plano, que não funciona em todos os celulares.
- Conflitos: vale a alteração mais recente. Em notas, guardar a versão perdedora como cópia, para nenhum texto sumir.
- Exclusões usam `deleted_at`, para chegarem aos outros aparelhos.

## Design

Referência: a sensação do Apple Music, com identidade própria.

- Fundo escuro. Ao abrir um livro, a tela assume a cor da capa, com a capa desfocada ao fundo.
- Cartões de vidro fosco no estilo Liquid Glass, com borda fina e brilho sutil.
- Fonte sem serifa, limpa, com títulos grandes.
- Ao tocar na capa, ela cresce e vira a página do livro, sem corte.
- Grafo escuro com pontos luminosos.
- **Evitar:** cor de papel, aparência de revista e fontes serifadas.

Cuidados:

- Texto sempre legível sobre qualquer capa, com contraste mínimo de 4,5:1.
- Respeitar a preferência de movimento reduzido do sistema.
- Se o desfoque pesar, reduzir o efeito em celulares mais fracos.
- Botões com pelo menos 44 px, ao alcance do polegar.

### Telas

- **Celular:** barra inferior flutuante com Biblioteca, botão de adicionar (livro, progresso ou nota) e Grafo.
- **PC:** navegação lateral, conteúdo no centro e notas ligadas à direita.

## Fases

### Fase 0: base
Projeto, PWA, login com Google, banco, tema visual e publicação em HTTPS (a câmera exige).
- [ ] Instala e abre no celular; login funciona no celular e no PC

### Fase 1: livros e progresso
Cadastro pelos três caminhos, biblioteca, página do livro e registro de leitura.
- [ ] Um livro físico é cadastrado pela câmera e aparece com capa e páginas
- [ ] Progresso e previsão conferem com os registros
- [ ] A transição da capa é fluida no celular

### Fase 2: offline e sincronização
- [ ] Uma nota de teste criada sem internet aparece no PC depois que a conexão volta
- [ ] Edição nos dois aparelhos não apaga texto

### Fase 3: notas e foto
- [ ] Da foto à nota salva, com revisão do texto
- [ ] Notas aparecem agrupadas por capítulo

### Fase 4: ligações e grafo
- [ ] `[[` liga notas do mesmo livro e de livros diferentes
- [ ] "Citada em" aparece na nota de destino
- [ ] O grafo continua fluido com 500 notas

### Fase 5: acabamento
Exportação, estados vazios, mensagens de erro, acessibilidade e desempenho.
- [ ] Exportação contém todos os dados
- [ ] Testes completos no Android, no iPhone e no PC

## Decisões em aberto

- [ ] Nome do app
- [ ] API de capas do projeto anterior
- [ ] Onde publicar o site
- [ ] Limites atuais do plano grátis do Supabase (espaço para fotos e pausa por inatividade)
