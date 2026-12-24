// Edge Function: copiar-capa
// Copia a capa de um livro (Amazon, Google Livros, Open Library...) para o bucket
// público 'capas'. Servida pelo Supabase com CORS liberado, a cópia permite ler os
// pixels no canvas (cor principal) sem bloqueio de CORS.
//
// Entrada (POST, usuário logado):  { "url": "https://...", "isbn13"?: "978..." }
// Saída:                           { "publicUrl": "https://<projeto>.supabase.co/storage/v1/object/public/capas/..." }
//
// Deploy: npx supabase functions deploy copiar-capa   (ver supabase/README.md)

import { createClient } from 'npm:@supabase/supabase-js@2'

/** Hosts aceitos (o próprio domínio ou subdomínios). Evita usar a função como proxy aberto. */
const HOSTS_PERMITIDOS = [
  'ssl-images-amazon.com',
  'books.google.com',
  'googleusercontent.com',
  'covers.openlibrary.org',
  'archive.org',
  'brasilapi.com.br',
]
const TIPOS_PERMITIDOS = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]) // os mesmos do bucket 'capas'
const LIMITE_BYTES = 5 * 1024 * 1024
const MAX_REDIRECIONAMENTOS = 3
const TEMPO_LIMITE_MS = 10_000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function resposta(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

/** Chave secreta: SUPABASE_SERVICE_ROLE_KEY (legado) ou a nova SUPABASE_SECRET_KEYS (JSON). */
function chaveServico(): string | null {
  const legado = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legado) return legado
  const unica = Deno.env.get('SUPABASE_SECRET_KEY')
  if (unica) return unica
  const varias = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (varias) {
    try {
      const obj = JSON.parse(varias) as Record<string, string>
      return obj.default ?? Object.values(obj)[0] ?? null
    } catch { /* formato inesperado */ }
  }
  return null
}

function hostPermitido(url: URL): boolean {
  if (url.protocol !== 'https:') return false
  const host = url.hostname.toLowerCase()
  return HOSTS_PERMITIDOS.some((h) => host === h || host.endsWith(`.${h}`))
}

async function sha256Hex(texto: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Baixa seguindo redirecionamentos só para hosts permitidos, com limite de tamanho. */
async function baixarImagem(inicial: URL): Promise<{ bytes: Uint8Array; tipo: string }> {
  let url = inicial
  for (let i = 0; i <= MAX_REDIRECIONAMENTOS; i++) {
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TEMPO_LIMITE_MS) })
    if (r.status >= 300 && r.status < 400) {
      const destino = r.headers.get('location')
      await r.body?.cancel()
      if (!destino) throw new ErroHttp(502, 'redirecionamento sem destino')
      url = new URL(destino, url)
      if (url.protocol === 'http:') url.protocol = 'https:'
      if (!hostPermitido(url)) throw new ErroHttp(400, 'redirecionamento para host não permitido')
      continue
    }
    if (!r.ok) throw new ErroHttp(502, `origem respondeu ${r.status}`)

    const tipo = (r.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (!TIPOS_PERMITIDOS.has(tipo)) {
      await r.body?.cancel()
      throw new ErroHttp(415, `tipo não aceito: ${tipo || 'desconhecido'}`)
    }
    const declarado = Number(r.headers.get('content-length') ?? 0)
    if (declarado > LIMITE_BYTES) {
      await r.body?.cancel()
      throw new ErroHttp(413, 'imagem maior que 5 MB')
    }

    // Lê com limite real (content-length pode faltar ou mentir)
    const partes: Uint8Array[] = []
    let total = 0
    const leitor = r.body!.getReader()
    for (;;) {
      const { done, value } = await leitor.read()
      if (done) break
      total += value.byteLength
      if (total > LIMITE_BYTES) {
        await leitor.cancel()
        throw new ErroHttp(413, 'imagem maior que 5 MB')
      }
      partes.push(value)
    }
    // Imagens de "sem capa" do Google/Amazon costumam ter poucos bytes
    if (total < 1000) throw new ErroHttp(422, 'imagem pequena demais (provavelmente "sem capa")')
    const bytes = new Uint8Array(total)
    let pos = 0
    for (const p of partes) { bytes.set(p, pos); pos += p.byteLength }
    return { bytes, tipo }
  }
  throw new ErroHttp(508, 'redirecionamentos demais')
}

class ErroHttp extends Error {
  constructor(readonly status: number, mensagem: string) { super(mensagem) }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return resposta(405, { erro: 'use POST' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const chave = chaveServico()
  if (!supabaseUrl || !chave) return resposta(500, { erro: 'função sem configuração do Supabase' })
  const admin = createClient(supabaseUrl, chave, { auth: { persistSession: false, autoRefreshToken: false } })

  // 1. Só usuários logados (além do verify_jwt da plataforma)
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return resposta(401, { erro: 'login necessário' })
  const { data: usuario, error: erroUsuario } = await admin.auth.getUser(token)
  if (erroUsuario || !usuario.user) return resposta(401, { erro: 'sessão inválida' })

  // 2. Entrada
  let corpo: { url?: unknown; isbn13?: unknown }
  try { corpo = await req.json() } catch { return resposta(400, { erro: 'JSON inválido' }) }
  if (typeof corpo.url !== 'string' || corpo.url.length > 2048) return resposta(400, { erro: 'url ausente' })
  let url: URL
  try { url = new URL(corpo.url) } catch { return resposta(400, { erro: 'url inválida' }) }
  if (url.protocol === 'http:') url.protocol = 'https:' // Google Livros às vezes devolve http
  if (!hostPermitido(url)) return resposta(400, { erro: 'host não permitido' })
  const isbn13 = typeof corpo.isbn13 === 'string' && /^\d{13}$/.test(corpo.isbn13) ? corpo.isbn13 : null

  const hash = await sha256Hex(url.toString())
  const chaveCache = `capa:${hash}`
  const urlPublica = (path: string) => admin.storage.from('capas').getPublicUrl(path).data.publicUrl

  // 3. Já copiada? (idempotente)
  const { data: emCache } = await admin.from('book_lookup_cache').select('capa_path').eq('chave', chaveCache).maybeSingle()
  if (emCache?.capa_path) return resposta(200, { publicUrl: urlPublica(emCache.capa_path) })

  // 4. Baixa, envia ao bucket e registra
  try {
    const { bytes, tipo } = await baixarImagem(url)
    const path = `${hash.slice(0, 2)}/${hash}.${TIPOS_PERMITIDOS.get(tipo)}`
    const { error: erroUpload } = await admin.storage.from('capas').upload(path, bytes, {
      contentType: tipo,
      upsert: true,
      cacheControl: '31536000', // 1 ano: a chave muda se a URL de origem mudar
    })
    if (erroUpload) return resposta(500, { erro: `falha ao salvar: ${erroUpload.message}` })

    await admin.from('book_lookup_cache').upsert({
      chave: chaveCache,
      resposta: { origem: url.toString(), isbn13, tipo, bytes: bytes.byteLength },
      capa_path: path,
      atualizado_em: new Date().toISOString(),
    })
    return resposta(200, { publicUrl: urlPublica(path) })
  } catch (e) {
    if (e instanceof ErroHttp) return resposta(e.status, { erro: e.message })
    return resposta(502, { erro: 'não foi possível baixar a capa' })
  }
})
