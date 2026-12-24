/** Recorte, rotação e compressão de fotos no navegador (canvas). */

export interface AreaPixels { x: number; y: number; width: number; height: number }

export const LADO_MAXIMO_FOTO = 1600

function canvasDe(largura: number, altura: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(largura))
  c.height = Math.max(1, Math.round(altura))
  return c
}

function paraBlob(canvas: HTMLCanvasElement, tipo: string, qualidade?: number): Promise<Blob> {
  return new Promise((ok, erro) =>
    canvas.toBlob((b) => (b ? ok(b) : erro(new Error('Não foi possível gerar a imagem.'))), tipo, qualidade),
  )
}

/**
 * Aplica rotação e recorte como o react-easy-crop calcula (`croppedAreaPixels` é relativo
 * à imagem já girada). Devolve PNG sem perdas, para o OCR.
 */
export async function recortarImagem(foto: Blob, area: AreaPixels | null, rotacao = 0): Promise<Blob> {
  const bitmap = await createImageBitmap(foto, { imageOrientation: 'from-image' })
  const rad = (rotacao * Math.PI) / 180
  const sen = Math.abs(Math.sin(rad)), cos = Math.abs(Math.cos(rad))
  const larguraGirada = bitmap.width * cos + bitmap.height * sen
  const alturaGirada = bitmap.width * sen + bitmap.height * cos

  const girado = canvasDe(larguraGirada, alturaGirada)
  const ctx = girado.getContext('2d')!
  ctx.translate(girado.width / 2, girado.height / 2)
  ctx.rotate(rad)
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  bitmap.close()

  const a = area ?? { x: 0, y: 0, width: girado.width, height: girado.height }
  const saida = canvasDe(a.width, a.height)
  saida.getContext('2d')!.drawImage(girado, a.x, a.y, a.width, a.height, 0, 0, saida.width, saida.height)
  return paraBlob(saida, 'image/png')
}

/** WebP com no máximo `ladoMaximo` px (cai para JPEG se o navegador não gerar WebP). */
export async function comprimirParaWebp(foto: Blob, ladoMaximo = LADO_MAXIMO_FOTO, qualidade = 0.8): Promise<Blob> {
  const bitmap = await createImageBitmap(foto, { imageOrientation: 'from-image' })
  const escala = Math.min(1, ladoMaximo / Math.max(bitmap.width, bitmap.height))
  const c = canvasDe(bitmap.width * escala, bitmap.height * escala)
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, c.width, c.height)
  bitmap.close()
  const webp = await paraBlob(c, 'image/webp', qualidade)
  return webp.type === 'image/webp' ? webp : paraBlob(c, 'image/jpeg', qualidade)
}
