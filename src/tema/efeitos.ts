export interface InfoAparelho {
  nucleos?: number
  memoriaGb?: number
  economiaDados?: boolean
}

/** Decide se o desfoque deve ser reduzido em aparelhos mais fracos. */
export function deveReduzirEfeitos({ nucleos, memoriaGb, economiaDados }: InfoAparelho): boolean {
  if (economiaDados) return true
  if (memoriaGb !== undefined && memoriaGb <= 2) return true
  // Limite baixo: o Safari pode limitar o valor informado, e iPhones são rápidos
  if (nucleos !== undefined && nucleos <= 2) return true
  return false
}

export function aplicarPreferenciaDeEfeitos(): void {
  const nav = navigator as Navigator & {
    deviceMemory?: number
    connection?: { saveData?: boolean }
  }
  const reduzir = deveReduzirEfeitos({
    nucleos: nav.hardwareConcurrency,
    memoriaGb: nav.deviceMemory,
    economiaDados: nav.connection?.saveData,
  })
  document.documentElement.classList.toggle('efeitos-reduzidos', reduzir)
}
