import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'

const formatar = (t?: string | null) => (t ? `${t} · Trama` : 'Trama')

/**
 * Título dinâmico de uma tela (nome do livro, da nota…).
 * Usa useEffect, que roda depois do useLayoutEffect do título fixo da rota, então prevalece.
 */
export function useTitulo(titulo?: string | null) {
  useEffect(() => {
    if (titulo) document.title = formatar(titulo)
  }, [titulo])
}

/** Envolve o elemento da rota com o título fixo da página. */
export function ComTitulo({ titulo, children }: { titulo: string; children: ReactNode }) {
  useLayoutEffect(() => { document.title = formatar(titulo) }, [titulo])
  return children
}

/** Anuncia a nova página para leitores de tela depois de cada navegação. */
export function AnuncioDeRota() {
  const { pathname } = useLocation()
  const [texto, setTexto] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => setTexto(document.title.replace(/ · Trama$/, '')), 400)
    return () => clearTimeout(t)
  }, [pathname])
  return <p className="sr-only" aria-live="polite" aria-atomic="true">{texto}</p>
}
