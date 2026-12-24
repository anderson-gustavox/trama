/**
 * ZIP mínimo no modo "store" (sem compressão), sem dependências.
 * Suficiente para exportar arquivos de texto; nomes em UTF-8 (bit 11).
 */

const TABELA_CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(dados: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < dados.length; i++) c = TABELA_CRC[(c ^ dados[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export interface ArquivoZip { nome: string; conteudo: string | Uint8Array; data?: Date }

function dataDos(d: Date) {
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)
  const dia = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return { hora, dia }
}

export function criarZip(arquivos: ArquivoZip[]): Uint8Array {
  const enc = new TextEncoder()
  const partes: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const a of arquivos) {
    const nome = enc.encode(a.nome)
    const dados = typeof a.conteudo === 'string' ? enc.encode(a.conteudo) : a.conteudo
    const crc = crc32(dados)
    const { hora, dia } = dataDos(a.data ?? new Date())

    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)          // versão necessária
    local.setUint16(6, 0x0800, true)      // UTF-8
    local.setUint16(8, 0, true)           // store
    local.setUint16(10, hora, true)
    local.setUint16(12, dia, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, dados.length, true)
    local.setUint32(22, dados.length, true)
    local.setUint16(26, nome.length, true)
    local.setUint16(28, 0, true)
    partes.push(new Uint8Array(local.buffer), nome, dados)

    const cd = new DataView(new ArrayBuffer(46))
    cd.setUint32(0, 0x02014b50, true)
    cd.setUint16(4, 20, true)
    cd.setUint16(6, 20, true)
    cd.setUint16(8, 0x0800, true)
    cd.setUint16(10, 0, true)
    cd.setUint16(12, hora, true)
    cd.setUint16(14, dia, true)
    cd.setUint32(16, crc, true)
    cd.setUint32(20, dados.length, true)
    cd.setUint32(24, dados.length, true)
    cd.setUint16(28, nome.length, true)
    cd.setUint32(42, offset, true)
    central.push(new Uint8Array(cd.buffer), nome)

    offset += 30 + nome.length + dados.length
  }
  const tamanhoCentral = central.reduce((s, p) => s + p.length, 0)
  const fim = new DataView(new ArrayBuffer(22))
  fim.setUint32(0, 0x06054b50, true)
  fim.setUint16(8, arquivos.length, true)
  fim.setUint16(10, arquivos.length, true)
  fim.setUint32(12, tamanhoCentral, true)
  fim.setUint32(16, offset, true)

  const todas = [...partes, ...central, new Uint8Array(fim.buffer)]
  const saida = new Uint8Array(todas.reduce((s, p) => s + p.length, 0))
  let pos = 0
  for (const p of todas) { saida.set(p, pos); pos += p.length }
  return saida
}

/** Leitor do mesmo formato (store), para testes e para conferir uma exportação. */
export function lerZip(zip: Uint8Array): Array<{ nome: string; texto: string; crcOk: boolean }> {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const dec = new TextDecoder()
  let fim = zip.length - 22
  while (fim >= 0 && dv.getUint32(fim, true) !== 0x06054b50) fim--
  if (fim < 0) throw new Error('ZIP inválido')
  const total = dv.getUint16(fim + 10, true)
  let p = dv.getUint32(fim + 16, true)
  const saida = []
  for (let i = 0; i < total; i++) {
    const crc = dv.getUint32(p + 16, true)
    const tam = dv.getUint32(p + 24, true)
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true)
    const ofs = dv.getUint32(p + 42, true)
    const nome = dec.decode(zip.subarray(p + 46, p + 46 + nl))
    const inicio = ofs + 30 + dv.getUint16(ofs + 26, true) + dv.getUint16(ofs + 28, true)
    const dados = zip.subarray(inicio, inicio + tam)
    saida.push({ nome, texto: dec.decode(dados), crcOk: crc32(dados) === crc })
    p += 46 + nl + el + cl
  }
  return saida
}
