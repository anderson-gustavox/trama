import { supabase } from '../../auth/supabase'

/**
 * Pede à Edge Function `copiar-capa` uma cópia da capa no bucket público 'capas'
 * (servida com CORS, permite extrair a cor no canvas).
 * Devolve a URL pública, ou null se a função não estiver publicada, o usuário não
 * estiver logado, o host não for aceito ou qualquer outro erro.
 */
export async function copiarCapaParaNuvem(url: string, isbn13?: string | null): Promise<string | null> {
  if (!supabase || !url) return null
  try {
    const { data, error } = await supabase.functions.invoke<{ publicUrl?: string }>('copiar-capa', {
      body: isbn13 ? { url, isbn13 } : { url },
    })
    if (error || !data?.publicUrl) return null
    return data.publicUrl
  } catch {
    return null
  }
}
