/**
 * Pequena (320px, ~15-25 KB) porque vai no campo capa_url e trafega na sincronização.
 * Melhoria futura: guardar no Storage e manter só o caminho.
 */
/** Redimensiona uma imagem enviada pelo usuário e devolve data URL JPEG (capa manual). */
export async function arquivoParaCapa(arquivo: Blob, larguraMax = 320): Promise<string> {
  const bmp = await createImageBitmap(arquivo, { imageOrientation: 'from-image' })
  const escala = Math.min(1, larguraMax / bmp.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * escala)
  canvas.height = Math.round(bmp.height * escala)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return canvas.toDataURL('image/jpeg', 0.72)
}
