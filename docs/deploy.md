# Publicação passo a passo (Fase 0)

Guia para colocar o Trama no ar em HTTPS, com login Google funcionando no celular e no PC. Siga na ordem. Onde aparecer `USUARIO`, `SEU-PROJETO` etc., troque pelo seu valor.

> **Opção principal: GitHub Pages**, grátis e com repositório público. O endereço do site fica `https://USUARIO.github.io/trama/` (o último trecho é o nome do repositório). A Vercel fica como alternativa no fim do passo 2.

> O que você vai precisar: conta no GitHub, conta Google e o projeto no Supabase já criado.

---

## 1. Subir o código para o GitHub

1. Crie um repositório **público** e **vazio** em <https://github.com/new>, chamado `trama`, sem README e sem .gitignore.
2. Na pasta do projeto, no terminal:

   ```bash
   git init
   git add .
   git commit -m "Fase 0: base do projeto"
   git branch -M main
   git remote add origin https://github.com/USUARIO/trama.git
   git push -u origin main
   ```

3. Antes do `git add`, confira que o arquivo `.env` **não** aparece em `git status`. Ele tem que estar no `.gitignore`. Só o `.env.example` vai para o repositório.

## 2. Publicar no GitHub Pages

O workflow [`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml) já faz tudo a cada push na `main`: instala, roda os testes, faz o build com o subcaminho `/trama/`, cria o `404.html` (para rotas como `/trama/grafo` funcionarem ao recarregar) e publica.

1. No repositório: **Settings → Pages → Build and deployment → Source** e escolha **GitHub Actions**. Sem isso, o deploy falha.
2. Cadastre as variáveis (passo 3).
3. Vá em **Actions → "Deploy no GitHub Pages" → Run workflow**, ou faça um novo push.
4. Quando ficar verde, o link aparece em **Settings → Pages** e no resumo do workflow: `https://USUARIO.github.io/trama/`.

Se renomear o repositório, o endereço muda junto. O build usa o nome do repositório automaticamente, mas será preciso atualizar as URLs no Supabase.

### Alternativa: Vercel

1. Em <https://vercel.com/new>, clique em **Import** no repositório. O `vercel.json` já define build, pasta `dist`, rewrite de SPA e cache (`sw.js`, `index.html` e manifest sem cache; `/assets/*` imutável).
2. Cadastre as variáveis em **Settings → Environment Variables**. **Não** defina `VITE_BASE`, porque na Vercel o site fica na raiz `/`. Depois faça **Redeploy**.
3. Use a URL da Vercel (ex.: `https://trama-usuario.vercel.app`) no lugar da do Pages nos passos 4 e 5.

> Cloudflare Pages ou Netlify: build `npm run build`, pasta `dist`. O `public/_redirects` já faz o rewrite de SPA.

## 3. Variáveis de ambiente

Copie do Supabase em **Project Settings → API** (ou **API Keys**):

| Nome | Valor |
|---|---|
| `VITE_SUPABASE_URL` | `https://SEU-PROJETO.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | a chave **anon / publishable** (pública) |

- **GitHub Pages:** **Settings → Secrets and variables → Actions → aba Variables → New repository variable**, uma para cada linha da tabela. Use **Variables** e não Secrets: esses valores são públicos e vão para o navegador de qualquer jeito. Quem protege os dados é o RLS do banco.
- **No seu PC:** copie `.env.example` para `.env` e preencha.
- **Nunca** use a chave `service_role` / secret no front-end nem em Variables.

## 4. Google Cloud: credencial OAuth

1. Acesse <https://console.cloud.google.com/>, crie um projeto (ex.: "Trama") e selecione-o.
2. **APIs e serviços → Tela de consentimento OAuth** (ou "Google Auth Platform → Branding"):
   - Tipo **Externo**. Preencha o nome do app, o seu e-mail de suporte e o e-mail de contato.
   - Escopos: os básicos (`openid`, `email`, `profile`).
   - Em **Público-alvo / Test users**, adicione seu e-mail enquanto o app estiver em "Teste".
3. **Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web**:
   - **Origens JavaScript autorizadas:** `https://USUARIO.github.io` (só o domínio, sem `/trama/`) e `http://localhost:5173`.
   - **URIs de redirecionamento autorizados:** só este:
     `https://SEU-PROJETO.supabase.co/auth/v1/callback`
     (quem recebe o retorno do Google é o Supabase, não o app).
4. Copie o **Client ID** e o **Client Secret**. O segredo vai **só** no painel do Supabase, nunca no código.

## 5. Supabase: provider Google e URLs

1. **Authentication → Sign In / Providers → Google**: ative, cole o Client ID e o Client Secret e salve.
2. **Authentication → URL Configuration**:
   - **Site URL:** `https://USUARIO.github.io/trama/`
   - **Redirect URLs** (adicione uma por linha):

     ```
     https://USUARIO.github.io/trama/**
     http://localhost:5173/**
     https://localhost:5173/**
     https://192.168.0.10:5173/**
     ```

     Na última, troque `192.168.0.10` pelo IP do seu PC na rede (veja abaixo). Se usar a Vercel, adicione também `https://trama-usuario.vercel.app/**`.
3. O app pede o retorno para o endereço do site com o subcaminho (`https://USUARIO.github.io/trama/`). As linhas com `/**` cobrem esse caso.

### Testar no celular pela rede local (`npm run dev:https`)

A câmera só funciona em HTTPS, por isso existe esse modo.

1. Descubra o IP do PC: no Windows, rode `ipconfig` e procure "Endereço IPv4" (ex.: `192.168.0.10`).
2. Rode `npm run dev:https`. O Vite mostra o endereço `https://192.168.0.10:5173`.
3. Abra esse endereço no celular, na mesma rede Wi-Fi. Vai aparecer um aviso de certificado, porque o certificado é local. Aceite em "Avançado → Continuar".
4. Esse endereço precisa estar nas Redirect URLs do Supabase (passo 5). Se o IP mudar, atualize lá.
5. O Google **não aceita IP** como origem JavaScript. Mas como o login passa pelo Supabase, só a URL de callback do Supabase precisa estar no Google, então funciona assim mesmo.

## 6. Testar a instalação

### Android (Chrome)
1. Abra `https://USUARIO.github.io/trama/` no Chrome.
2. Toque no menu ⋮ → **Instalar app** (ou "Adicionar à tela inicial"). Também pode aparecer um banner de instalação.
3. Abra pelo ícone. O app deve abrir em tela cheia, sem barra de endereço, com ícone e fundo escuro.

### iPhone (Safari)
1. Abra `https://USUARIO.github.io/trama/` **no Safari**. Outros navegadores no iOS podem não oferecer a instalação.
2. Toque em **Compartilhar** (quadrado com seta) → **Adicionar à Tela de Início** → **Adicionar**.
3. Abra pelo ícone. O app deve abrir sem a barra do Safari.

## 7. Checklist da Fase 0

Critério: **"Instala e abre no celular; login funciona no celular e no PC"**

- [ ] O workflow "Deploy no GitHub Pages" ficou verde em Actions.
- [ ] O site abre em HTTPS em `https://USUARIO.github.io/trama/` (cadeado no navegador), e recarregar em `/trama/grafo` não dá erro.
- [ ] PC: entrar com Google funciona; ao recarregar a página continuo logado; sair funciona.
- [ ] Android: instala, abre pelo ícone em tela cheia e o ícone aparece certo (não cortado).
- [ ] Android, **no app instalado**: login Google funciona e continuo logado ao fechar e reabrir.
- [ ] iPhone: instala pelo Safari e abre pelo ícone.
- [ ] iPhone, **no app instalado**: o teste de risco abaixo passa.
- [ ] Sem internet, o app instalado ainda abre (a tela carrega do cache).

### Teste específico: login no PWA do iOS (maior risco)

No iPhone, um app instalado na tela inicial pode mandar o login do Google para o Safari, e a sessão acaba ficando no Safari e não no app. Teste assim:

1. Apague o app da tela inicial, se ele já estiver lá. Em **Ajustes → Safari → Avançado → Dados de sites**, remova o site.
2. **Cenário A (login dentro do app):** instale o app, abra pelo ícone e toque em "Entrar com Google".
   - ✅ Passou: depois de escolher a conta, você volta **para o app instalado** já logado.
   - ❌ Falhou: o login termina numa aba do Safari, ou o app fica travado ou em branco, ou volta deslogado.
3. **Cenário B (login antes de instalar):** apague tudo de novo, faça login **no Safari**, depois adicione à tela de início e abra pelo ícone.
   - Desde o iOS 16.7 o iPhone costuma levar a sessão do Safari para o app instalado. Veja se o app abre logado.
4. Feche o app (arraste para cima no seletor de apps), reabra e confira se continua logado.
5. Anote o modelo do iPhone e a versão do iOS (**Ajustes → Geral → Sobre**).

Se o cenário A falhar e o B funcionar, oriente no app: "No iPhone, entre pelo Safari antes de instalar". Se os dois falharem, use o plano B, que já está no app: **código por e-mail** (veja abaixo). Ele funciona dentro do app instalado, sem sair para o Safari.

### Plano B: login com código por e-mail (OTP)

A tela de login tem um botão "Entrar com código por e-mail". Quando o app está instalado no iPhone, o código por e-mail aparece primeiro e o Google fica como alternativa. O app usa `signInWithOtp` e depois `verifyOtp` (tipo `email`), e não precisa de redirecionamento.

Configure no Supabase:

1. **Authentication → Sign In / Providers → Email**: deixe o provider **Email** ativo.
2. **Authentication → Email Templates → Magic Link**: troque o corpo do e-mail para mostrar o código com `{{ .Token }}`. Sem isso, o usuário recebe só um link e não tem código para digitar. Exemplo:

   ```html
   <h2>Seu código do Trama</h2>
   <p>Digite este código no app: <strong>{{ .Token }}</strong></p>
   <p>Ele vale por 1 hora. Se não foi você, ignore este e-mail.</p>
   ```

3. Faça o mesmo no template **Confirm sign up**. O primeiro acesso de um e-mail novo usa esse template, e o app cria a conta na hora (`shouldCreateUser: true`).

Limites atuais (doc do Supabase, conferida em dez/2026):

- Um pedido de código por e-mail a cada **60 s**. O app mostra "Reenviar em N s". O código expira em **1 hora**.
- O **SMTP padrão** do Supabase envia no máximo **2 e-mails por hora** no projeto inteiro, em qualquer plano. Ele também **só entrega para e-mails da equipe do projeto** (Organization → Team). Para outros endereços, o Supabase responde "Email address not authorized" e o app mostra uma mensagem explicando isso.
- Para uso pessoal, adicionar o seu e-mail à equipe basta. Para outras pessoas usarem o código, configure um **SMTP próprio** em **Authentication → Emails → SMTP Settings** (Resend, Brevo, Amazon SES, etc.). Depois disso, ajuste o limite em **Authentication → Rate Limits**.

## 8. Ícones do PWA

Os ícones em `public/` (`pwa-192x192.png`, `pwa-512x512.png`, `maskable-icon-512x512.png`, `apple-touch-icon-180x180.png`, `favicon.ico`) são gerados a partir de `public/favicon.svg`. Se trocar o logo, rode:

```bash
npm run generate-pwa-assets
```

A configuração fica em `pwa-assets.config.ts` (preset `minimal-2023`, fundo `#0b0b10` no maskable e no ícone da Apple).
