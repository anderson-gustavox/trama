// Mensagens de erro amigáveis, em português, para as falhas mais comuns do app.

export const MENSAGENS = {
  cameraNegada: 'O navegador bloqueou a câmera. Toque no cadeado ao lado do endereço, permita a câmera e tente de novo. Você também pode digitar o ISBN.',
  cameraIndisponivel: 'Não encontramos uma câmera disponível. Digite o ISBN ou busque pelo título.',
  semInternetBusca: 'Sem internet no momento, então não dá para buscar o livro. Você pode cadastrá-lo à mão agora e corrigir os dados depois.',
  ocrFalhou: 'Não foi possível ler o texto da foto. Tente outro recorte, com mais luz, ou digite o trecho abaixo.',
  ocrSemInternet: 'O leitor de texto precisa de internet no primeiro uso (para baixar cerca de 6 MB). Conecte-se e tente de novo, ou digite o trecho abaixo.',
  bancoIndisponivel: 'Este navegador não permite guardar dados neste modo (por exemplo, numa janela anônima ou privada). Abra o Trama numa janela normal para usar o app.',
  cota: 'O espaço de armazenamento do aparelho acabou. Libere espaço, ou salve sem guardar a foto, e tente de novo.',
  chunk: 'Não foi possível carregar esta parte do app. Verifique a internet e recarregue a página.',
  generico: 'Algo deu errado. Tente de novo.',
} as const

function nomes(e: unknown): string[] {
  const saida: string[] = []
  let atual: unknown = e
  // Dexie embrulha o erro original em `inner`
  for (let i = 0; i < 4 && atual && typeof atual === 'object'; i++) {
    const o = atual as { name?: unknown; message?: unknown; inner?: unknown }
    if (typeof o.name === 'string') saida.push(o.name)
    if (typeof o.message === 'string') saida.push(o.message)
    atual = o.inner
  }
  return saida
}

export function ehErroDeCota(e: unknown): boolean {
  return nomes(e).some((n) => /QuotaExceeded|quota/i.test(n))
}

export function ehBancoIndisponivel(e: unknown): boolean {
  return nomes(e).some((n) =>
    /^(MissingAPIError|InvalidStateError|OpenFailedError|DatabaseClosedError|UnknownError)$/.test(n) ||
    /indexedDB (API )?(missing|not found)|mutation operation|backing store/i.test(n))
}

export function ehErroDeCarregamento(e: unknown): boolean {
  return nomes(e).some((n) =>
    /ChunkLoadError|dynamically imported module|Importing a module script failed|error loading dynamically/i.test(n))
}

export function ehCameraNegada(e: unknown): boolean {
  return nomes(e).some((n) => /^(NotAllowedError|SecurityError|PermissionDeniedError)$/.test(n))
}

export function estaOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/** Mensagem amigável para um erro ao salvar dados ou carregar telas. */
export function mensagemDeErro(e: unknown, padrao: string = MENSAGENS.generico): string {
  if (ehErroDeCota(e)) return MENSAGENS.cota
  if (ehBancoIndisponivel(e)) return MENSAGENS.bancoIndisponivel
  if (ehErroDeCarregamento(e)) return MENSAGENS.chunk
  return padrao
}
