import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BancoTrama, excluir, salvar, salvarFotoLocal } from '../dados/db'
import { exportarJson, exportarMarkdown, nomeDeArquivoSeguro, TABELAS_EXPORTADAS } from './exportar'
import { criarZip, crc32, lerZip } from './zip'

let banco: BancoTrama
beforeEach(() => { banco = new BancoTrama(`teste-exp-${crypto.randomUUID()}`) })
afterEach(async () => { await banco.delete() })

const U = 'u1'
const livroBase = {
  isbn_10: null, isbn_13: '9788535914849', autores: ['Machado de Assis'], editora: 'Garnier',
  total_paginas: 300, capa_url: null, cor_principal: null, status: 'lendo' as const, iniciado_em: '2026-12-01', terminado_em: null,
}

async function cenario() {
  const a = await salvar(banco, 'books', U, { ...livroBase, titulo: 'Memórias: Póstumas / de Brás "Cubas"?' })
  const b = await salvar(banco, 'books', U, { ...livroBase, titulo: 'Dom Casmurro', autores: [] })
  const c1 = await salvar(banco, 'chapters', U, { book_id: a.id, numero: 1, titulo: 'Óbito do autor', ordem: 1 })
  const c2 = await salvar(banco, 'chapters', U, { book_id: a.id, numero: 2, titulo: 'O emplasto #1', ordem: 2 })
  const nb = await salvar(banco, 'notes', U, { book_id: b.id, chapter_id: null, pagina: 7, trecho: 'Capitu, olhos de ressaca.', comentario: null, foto_path: null })
  const n2 = await salvar(banco, 'notes', U, { book_id: a.id, chapter_id: c2.id, pagina: 20, trecho: 'Linha 1\nLinha 2', comentario: null, foto_path: null })
  const n1 = await salvar(banco, 'notes', U, {
    book_id: a.id, chapter_id: c1.id, pagina: 3, trecho: 'Ao verme que primeiro roeu as frias carnes.',
    comentario: `Compare com [[nota:${nb.id}]], com [[nota:${n2.id}]], o [[capitulo:${c2.id}]] e [[livro:${b.id}]]. **Forte**.`,
    foto_path: `${U}/x.webp`,
  })
  const solta = await salvar(banco, 'notes', U, { book_id: a.id, chapter_id: null, pagina: null, trecho: null, comentario: 'Só um comentário', foto_path: null })
  const apagada = await salvar(banco, 'notes', U, { book_id: a.id, chapter_id: c1.id, pagina: 9, trecho: 'apagada', comentario: null, foto_path: null })
  await excluir(banco, 'notes', apagada.id)
  await salvar(banco, 'reading_logs', U, { book_id: a.id, data: '2026-12-20', pagina_inicial: null, pagina_final: 40 })
  await salvar(banco, 'note_links', U, { origem_note_id: n1.id, destino_book_id: b.id, destino_chapter_id: null, destino_note_id: nb.id })
  return { a, b, c1, c2, n1, n2, nb, solta, apagada }
}

describe('zip', () => {
  it('ida e volta com nomes UTF-8 e CRC correto', () => {
    const zip = criarZip([{ nome: 'Trama/Ação é ótima.md', conteudo: 'olá ✓' }, { nome: 'b.txt', conteudo: '' }])
    expect([zip[0], zip[1], zip[2], zip[3]]).toEqual([0x50, 0x4b, 0x03, 0x04])
    expect(lerZip(zip)).toEqual([
      { nome: 'Trama/Ação é ótima.md', texto: 'olá ✓', crcOk: true },
      { nome: 'b.txt', texto: '', crcOk: true },
    ])
  })
  it('crc32 conhecido', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })
})

describe('nomeDeArquivoSeguro', () => {
  it('remove caracteres proibidos e reservados', () => {
    expect(nomeDeArquivoSeguro('Memórias: Póstumas / de Brás "Cubas"?')).toBe('Memórias Póstumas de Brás Cubas')
    expect(nomeDeArquivoSeguro('  ...#[[x]]^|  ')).toBe('x')
    expect(nomeDeArquivoSeguro('CON')).toBe('CON_')
    expect(nomeDeArquivoSeguro('***')).toBe('Sem título')
  })
})

describe('exportarJson', () => {
  it('a contagem de cada tabela bate com o banco, inclusive excluídos', async () => {
    const { apagada } = await cenario()
    const json = await exportarJson(banco)
    expect(json.formato).toBe('trama-exportacao')
    expect(json.versao).toBe(1)
    for (const t of TABELAS_EXPORTADAS) {
      expect(json.contagem[t]).toBe(await banco.table(t).count())
      expect(json.tabelas[t]).toHaveLength(await banco.table(t).count())
    }
    expect(json.contagem.notes).toBe(5)
    const exc = json.tabelas.notes.find((n) => n.id === apagada.id)!
    expect(exc.excluido).toBe(true)
    expect(exc.deleted_at).not.toBeNull()
    expect(json.tabelas.notes.filter((n) => !n.excluido)).toHaveLength(4)
    // serializável
    expect(JSON.parse(JSON.stringify(json)).contagem).toEqual(json.contagem)
  })

  it('fotos: só o caminho por padrão; base64 com a opção', async () => {
    await salvarFotoLocal(banco, `${U}/x.webp`, new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/webp' }))
    const sem = await exportarJson(banco)
    expect(sem.fotos).toEqual([{ path: `${U}/x.webp`, tipo: 'image/webp', tamanho: 4, enviada: false }])
    const com = await exportarJson(banco, { incluirFotos: true })
    expect(com.fotos[0]!.base64).toBe(btoa(String.fromCharCode(1, 2, 3, 250)))
  })
})

describe('exportarMarkdown', () => {
  it('um .md por livro, com capítulos, citação, página e wiki-links', async () => {
    const { nb, n2, c2 } = await cenario()
    const arquivos = lerZip(await exportarMarkdown(banco))
    expect(arquivos.map((a) => a.nome).sort()).toEqual(['Trama/Dom Casmurro.md', 'Trama/Memórias Póstumas de Brás Cubas.md'])
    expect(arquivos.every((a) => a.crcOk)).toBe(true)
    const md = arquivos.find((a) => a.nome.includes('Memórias'))!.texto

    // front-matter
    expect(md.startsWith('---\ntitulo: "Memórias: Póstumas / de Brás \\"Cubas\\"?"\n')).toBe(true)
    expect(md).toContain('autores: ["Machado de Assis"]')
    expect(md).toContain('paginas: 300')
    // capítulos na ordem, "#" removido do título da seção, "Sem capítulo" no fim
    const i1 = md.indexOf('## Capítulo 1 · Óbito do autor')
    const i2 = md.indexOf('## Capítulo 2 · O emplasto 1')
    const iSem = md.indexOf('## Sem capítulo')
    expect(i1).toBeGreaterThan(0)
    expect(i2).toBeGreaterThan(i1)
    expect(iSem).toBeGreaterThan(i2)
    // trecho como citação (multilinha), página, bloco ^id
    expect(md).toContain('### p. 3\n\n> Ao verme que primeiro roeu as frias carnes.\n\n^nota-')
    expect(md).toContain('> Linha 1\n> Linha 2')
    expect(md).toContain('Só um comentário\n\n^nota-')
    // excluída não aparece
    expect(md).not.toContain('apagada')
    // ligações legíveis, por ID (block reference / seção / arquivo)
    const bloco = (id: string) => `nota-${id.replace(/-/g, '').slice(0, 8)}`
    expect(md).toContain(`[[Dom Casmurro#^${bloco(nb.id)}|Dom Casmurro › Capitu, olhos de ressaca.]]`)
    expect(md).toContain(`[[Memórias Póstumas de Brás Cubas#^${bloco(n2.id)}|`)
    expect(md).toContain(`^${bloco(n2.id)}`)
    expect(md).toContain('[[Memórias Póstumas de Brás Cubas#Capítulo 2 · O emplasto 1|')
    expect(md).toContain('[[Dom Casmurro|Dom Casmurro]]')
    expect(md).not.toMatch(/\[\[(nota|capitulo|livro):/)
    expect(md).toContain('**Forte**')
    expect(md).not.toContain(c2.id)
    // registros
    expect(md).toContain('| 2026-12-20 | 0–40 |')
  })

  it('títulos iguais geram arquivos distintos e ligação para alvo excluído é marcada', async () => {
    const a = await salvar(banco, 'books', U, { ...livroBase, titulo: 'Igual' })
    const b = await salvar(banco, 'books', U, { ...livroBase, titulo: 'igual' })
    const alvo = await salvar(banco, 'notes', U, { book_id: b.id, chapter_id: null, pagina: 1, trecho: 'x', comentario: null, foto_path: null })
    await salvar(banco, 'notes', U, { book_id: a.id, chapter_id: null, pagina: 1, trecho: 'y', comentario: `ver [[nota:${alvo.id}]]`, foto_path: null })
    await excluir(banco, 'notes', alvo.id)
    const arquivos = lerZip(await exportarMarkdown(banco))
    expect(arquivos.map((x) => x.nome).sort()).toEqual(['Trama/Igual.md', 'Trama/igual (2).md'].sort())
    expect(arquivos.map((x) => x.texto).join('\n')).toContain('ver *(ligação removida)*')
  })
})
