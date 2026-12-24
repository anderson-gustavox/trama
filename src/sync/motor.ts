import Dexie from 'dexie'
import { atualizarCampos, excluir, salvar, type BancoTrama } from '../dados/db'
import { ORDEM_SYNC, type Base, type BaseServidor, type ItemFila, type NomeTabela } from '../dados/tipos'
import { comoErroRemoto, ErroRemoto, type ClienteRemoto, type CursorPull, type RegistroRemoto, type ResultadoUpsert } from './remoto'

/** Ciclo de sincronização: fotos → push (ordem fixa) → pull incremental. Ver docs/sincronizacao.md. */

export interface ContextoSync {
  banco: BancoTrama
  remoto: ClienteRemoto
  userId: string
  /** Linhas por página do pull (padrão 500). */
  limitePull?: number
  /** Registros por chamada da RPC (padrão 200). */
  tamanhoLote?: number
}

export interface ResultadoCiclo {
  ok: boolean
  /** Erro que interrompeu o ciclo (rede, sessão, servidor). */
  erro: ErroRemoto | null
  enviados: number
  recebidos: number
  conflitos: number
  /** Itens da fila com erro definitivo. */
  itensComErro: number
}

/** Tentativas de um erro "item" (ex.: FK 23503) antes de virar definitivo. */
export const MAX_TENTATIVAS_ITEM = 10
/** Margem do cursor: commits podem chegar um pouco fora de ordem. */
export const MARGEM_PULL_MS = 5000

const CAMPOS_DATA = ['created_at', 'updated_at', 'deleted_at', 'detectado_em'] as const

type Registro = Base & Record<string, unknown>

// ------------------------------------------------------------------ utilidades
/** Datas do servidor ("+00:00", microssegundos) → ISO do JS ("Z", ms). sincronizado_em fica como veio. */
export function normalizar(r: RegistroRemoto): Registro {
  const saida: Record<string, unknown> = { ...r }
  for (const c of CAMPOS_DATA) {
    const v = saida[c]
    if (typeof v === 'string') saida[c] = new Date(v).toISOString()
  }
  return saida as Registro
}

function paraEnvio(r: Registro): RegistroRemoto {
  const { sincronizado_em: _ignorado, ...resto } = r as Registro & { sincronizado_em?: string }
  return resto as RegistroRemoto
}

function conteudoDifere(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return (a.trecho ?? null) !== (b.trecho ?? null) || (a.comentario ?? null) !== (b.comentario ?? null)
}

function baseDe(tabela: NomeTabela, r: Record<string, unknown>): BaseServidor {
  const base: BaseServidor = { tabela, id: String(r.id), updated_at: String(r.updated_at) }
  if (tabela === 'notes') {
    base.trecho = (r.trecho as string | null) ?? null
    base.comentario = (r.comentario as string | null) ?? null
  }
  return base
}

function itensDaTabela(banco: BancoTrama, tabela: NomeTabela) {
  return banco.fila_sync.where('[tabela+registro_id]').between([tabela, Dexie.minKey], [tabela, Dexie.maxKey]).toArray()
}

/** Tabelas tocadas ao aplicar um resultado (sem repetir note_conflicts). */
function tabelasDaTransacao(banco: BancoTrama, tbl: Dexie.Table) {
  return [...new Set([tbl, banco.note_conflicts, banco.fila_sync, banco.bases])] as Dexie.Table[]
}

const ehDefinitivo = (i: ItemFila) => Boolean(i.ultimo_erro?.startsWith('definitivo'))

/** Guarda uma versão perdedora de nota em note_conflicts (sobe para a nuvem como qualquer registro). */
async function registrarConflito(ctx: ContextoSync, perdedora: Record<string, unknown>) {
  await salvar(ctx.banco, 'note_conflicts', ctx.userId, {
    note_id: String(perdedora.id),
    trecho: (perdedora.trecho as string | null) ?? null,
    comentario: (perdedora.comentario as string | null) ?? null,
    versao_original: perdedora,
    detectado_em: new Date().toISOString(),
  })
}

async function marcarErro(ctx: ContextoSync, item: ItemFila, e: ErroRemoto) {
  const tentativas = item.tentativas + 1
  const tipo = e.tipo === 'item' && tentativas >= MAX_TENTATIVAS_ITEM ? 'definitivo' : e.tipo
  await ctx.banco.fila_sync.update(item.seq!, {
    tentativas,
    ultimo_erro: `${tipo}: ${e.codigo ? e.codigo + ' ' : ''}${e.message}`,
  })
}

// ------------------------------------------------------------------ fotos
async function enviarFotos(ctx: ContextoSync): Promise<number> {
  const pendentes = await ctx.banco.fotos.where('enviada').equals(0).toArray()
  let comErro = 0
  for (const foto of pendentes) {
    if (!foto.path.startsWith(`${ctx.userId}/`)) { comErro++; continue }
    try {
      await ctx.remoto.enviarFoto(foto.path, foto.blob)
      await ctx.banco.fotos.update(foto.path, { enviada: 1 })
    } catch (err) {
      const e = comoErroRemoto(err)
      if (e.tipo === 'definitivo' || e.tipo === 'item') { comErro++; continue }
      throw e
    }
  }
  return comErro
}

// ------------------------------------------------------------------ push
interface Estatisticas { enviados: number; conflitos: number }

async function processarResultado(
  ctx: ContextoSync,
  tabela: NomeTabela,
  enviado: Registro,
  resultado: ResultadoUpsert,
  servidorAntes: Registro | undefined,
  base: BaseServidor | undefined,
  est: Estatisticas,
) {
  const { banco } = ctx
  const tbl = banco.table<Registro, string>(tabela)
  await banco.transaction('rw', tabelasDaTransacao(banco, tbl), async () => {
    const item = await banco.fila_sync.where('[tabela+registro_id]').equals([tabela, enviado.id]).first()
    const local = await tbl.get(enviado.id)
    const semEdicaoNova = local?.updated_at === enviado.updated_at

    if (resultado.aceito) {
      // Gravamos por cima de uma versão do servidor que este aparelho nunca viu?
      if (
        tabela === 'notes' && servidorAntes &&
        servidorAntes.updated_at !== enviado.updated_at &&
        servidorAntes.updated_at !== base?.updated_at &&
        conteudoDifere(servidorAntes, enviado)
      ) {
        await registrarConflito(ctx, servidorAntes)
        est.conflitos++
      }
      await banco.bases.put(baseDe(tabela, enviado))
      if (item && semEdicaoNova) await banco.fila_sync.delete(item.seq!)
      est.enviados++
      return
    }

    // Rejeitado: o servidor tem versão mais nova.
    if (!resultado.versao_servidor) return
    const vencedora = normalizar(resultado.versao_servidor)
    if (tabela === 'notes' && conteudoDifere(vencedora, enviado)) {
      await registrarConflito(ctx, enviado)
      est.conflitos++
    }
    await banco.bases.put(baseDe(tabela, vencedora))
    if (semEdicaoNova) {
      await tbl.put(vencedora)
      if (item) await banco.fila_sync.delete(item.seq!)
    }
  })
}

async function enviarTabela(ctx: ContextoSync, tabela: NomeTabela, est: Estatisticas) {
  const { banco, remoto } = ctx
  const tbl = banco.table<Registro, string>(tabela)
  const itens = (await itensDaTabela(banco, tabela)).filter((i) => !ehDefinitivo(i))
  if (!itens.length) return

  const registros = await tbl.bulkGet(itens.map((i) => i.registro_id))
  const validos: { item: ItemFila; reg: Registro }[] = []
  for (const [n, item] of itens.entries()) {
    const reg = registros[n]
    if (!reg) { await banco.fila_sync.delete(item.seq!); continue }
    if (reg.user_id !== ctx.userId) {
      await marcarErro(ctx, item, new ErroRemoto('registro de outro usuário', { codigo: '42501' }))
      continue
    }
    validos.push({ item, reg })
  }
  if (!validos.length) return

  // Notas: versão atual do servidor e base conhecida, para detectar conflitos.
  const servidor = new Map<string, Registro>()
  const bases = new Map<string, BaseServidor>()
  if (tabela === 'notes') {
    for (const r of await remoto.buscarNotas(validos.map((v) => v.reg.id))) servidor.set(r.id, normalizar(r))
    const bs = await banco.bases.bulkGet(validos.map((v) => [tabela, v.reg.id] as [NomeTabela, string]))
    for (const b of bs) if (b) bases.set(b.id, b)
  }

  const processar = async (lote: typeof validos, resultados: ResultadoUpsert[]) => {
    const porId = new Map(resultados.map((r) => [r.id, r]))
    for (const { reg } of lote) {
      const res = porId.get(reg.id)
      if (res) await processarResultado(ctx, tabela, reg, res, servidor.get(reg.id), bases.get(reg.id), est)
    }
  }

  const tamanho = ctx.tamanhoLote ?? 200
  for (let i = 0; i < validos.length; i += tamanho) {
    const lote = validos.slice(i, i + tamanho)
    try {
      await processar(lote, await remoto.upsert(tabela, lote.map((v) => paraEnvio(v.reg))))
    } catch (err) {
      const e = comoErroRemoto(err)
      if (e.tipo === 'rede' || e.tipo === 'sessao' || e.tipo === 'servidor') throw e
      // Erro de dado: tenta um a um para isolar o registro com problema.
      for (const v of lote) {
        try {
          await processar([v], await remoto.upsert(tabela, [paraEnvio(v.reg)]))
        } catch (err2) {
          const e2 = comoErroRemoto(err2)
          if (e2.tipo === 'rede' || e2.tipo === 'sessao' || e2.tipo === 'servidor') throw e2
          if (tabela === 'books' && e2.codigo === '23505' && await unirLivroDuplicado(ctx, v.reg)) continue
          await marcarErro(ctx, v.item, e2)
        }
      }
    }
  }
}

// ------------------------------------------------------------------ livro duplicado (23505)
/**
 * O mesmo ISBN-13 foi cadastrado em dois aparelhos sem internet: o servidor já tem
 * um livro vivo com esse ISBN (índice único parcial). Une as cópias:
 *  - o livro do servidor passa a existir localmente;
 *  - capítulos, notas, registros de leitura e ligações (destino_book_id) que
 *    apontam para a cópia local passam a apontar para o id do servidor (e voltam
 *    para a fila, com tentativas zeradas);
 *  - a cópia local recebe exclusão lógica (o tombstone sobe sem conflito, pois o
 *    índice único ignora linhas excluídas).
 * Fotos não precisam mudar: o caminho usa o id da nota, não o do livro.
 * Idempotente: rodar de novo não encontra mais nada apontando para a cópia local.
 * Retorna false se não achar o livro do servidor (o item vira erro definitivo).
 */
export async function unirLivroDuplicado(ctx: ContextoSync, local: Registro): Promise<boolean> {
  const isbn = local.isbn_13 as string | null | undefined
  if (!isbn) return false
  const bruto = await ctx.remoto.buscarLivroPorIsbn13(isbn)
  if (!bruto || bruto.id === local.id) return false
  const servidor = normalizar(bruto)
  const { banco } = ctx
  const novoId = servidor.id

  await banco.transaction('rw',
    [banco.books, banco.chapters, banco.notes, banco.reading_logs, banco.note_links, banco.fila_sync, banco.bases],
    async () => {
      const ja = await banco.books.get(novoId)
      if (!ja || ja.updated_at < servidor.updated_at) await banco.books.put(servidor as never)
      await banco.bases.put(baseDe('books', servidor))

      for (const tabela of ['chapters', 'notes', 'reading_logs'] as const) {
        const filhos = await banco.table<Registro, string>(tabela).where('book_id').equals(local.id).toArray()
        for (const f of filhos) await atualizarCampos(banco, tabela, f.id, { book_id: novoId } as never)
      }
      const ligacoes = await banco.note_links.where('destino_book_id').equals(local.id).toArray()
      for (const l of ligacoes) await atualizarCampos(banco, 'note_links', l.id, { destino_book_id: novoId })

      if (!local.deleted_at) await excluir(banco, 'books', local.id)
      // a exclusão zera o erro do item (registro mudou) e o tombstone sobe no próximo envio
    })
  return true
}

// ------------------------------------------------------------------ pull
async function aplicarRecebidos(ctx: ContextoSync, tabela: NomeTabela, linhas: RegistroRemoto[], est: Estatisticas) {
  const { banco } = ctx
  const tbl = banco.table<Registro, string>(tabela)
  await banco.transaction('rw', tabelasDaTransacao(banco, tbl), async () => {
    for (const bruto of linhas) {
      const remoto = normalizar(bruto)
      const local = await tbl.get(remoto.id)
      const item = await banco.fila_sync.where('[tabela+registro_id]').equals([tabela, remoto.id]).first()

      if (!local) {
        await tbl.put(remoto)
        await banco.bases.put(baseDe(tabela, remoto))
        continue
      }
      if (remoto.updated_at > local.updated_at) {
        if (item && tabela === 'notes' && conteudoDifere(remoto, local)) {
          await registrarConflito(ctx, local) // alteração local pendente perdeu
          est.conflitos++
        }
        await tbl.put(remoto)
        if (item) await banco.fila_sync.delete(item.seq!)
        await banco.bases.put(baseDe(tabela, remoto))
      } else if (remoto.updated_at === local.updated_at) {
        // eco do nosso próprio envio: só guarda sincronizado_em e a base
        await tbl.put({ ...local, sincronizado_em: remoto.sincronizado_em } as Registro)
        await banco.bases.put(baseDe(tabela, remoto))
      } else {
        // local mais novo: será enviado; a base passa a ser a versão que acabamos de ver
        await banco.bases.put(baseDe(tabela, remoto))
      }
    }
  })
}

async function puxarTabela(ctx: ContextoSync, tabela: NomeTabela, est: Estatisticas): Promise<number> {
  const { banco, remoto } = ctx
  const limite = ctx.limitePull ?? 500
  const chave = `cursor:${tabela}`
  const salvo = (await banco.meta.get(chave))?.valor as CursorPull | undefined
  let desde: CursorPull | null = salvo
    ? { em: new Date(new Date(salvo.em).getTime() - MARGEM_PULL_MS).toISOString(), id: '' }
    : null
  let recebidos = 0

  for (;;) {
    const linhas = await remoto.puxar(tabela, desde, limite)
    if (linhas.length) {
      await aplicarRecebidos(ctx, tabela, linhas, est)
      recebidos += linhas.length
      const ultima = linhas[linhas.length - 1]!
      const cursor: CursorPull = { em: String(ultima.sincronizado_em), id: ultima.id }
      await banco.meta.put({ chave, valor: cursor })
      if (linhas.length < limite || cursor.em === desde?.em) break // fim (ou página inteira no mesmo instante)
      desde = cursor
    } else {
      break
    }
  }
  return recebidos
}

// ------------------------------------------------------------------ ciclo
export async function executarCiclo(ctx: ContextoSync): Promise<ResultadoCiclo> {
  const est: Estatisticas = { enviados: 0, conflitos: 0 }
  let recebidos = 0
  let fotosComErro = 0
  let erro: ErroRemoto | null = null
  try {
    fotosComErro = await enviarFotos(ctx)
    for (const tabela of ORDEM_SYNC) await enviarTabela(ctx, tabela, est)
    for (const tabela of ORDEM_SYNC) recebidos += await puxarTabela(ctx, tabela, est)
  } catch (err) {
    erro = comoErroRemoto(err)
  }
  const itensComErro = (await ctx.banco.fila_sync.toArray()).filter(ehDefinitivo).length + fotosComErro
  return { ok: !erro, erro, enviados: est.enviados, recebidos, conflitos: est.conflitos, itensComErro }
}
