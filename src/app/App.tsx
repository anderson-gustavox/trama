import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, Outlet, RouterProvider } from 'react-router'
import { useSessao } from '../auth/sessao'
import { TelaLogin } from '../auth/TelaLogin'
import { Biblioteca } from '../livros/Biblioteca'
import { Grafo, GrafoDoLivro } from '../grafo/Grafo'
import { Layout } from './Layout'
import { AvisoAtualizacao } from './AvisoAtualizacao'
import { CadastroLivro } from '../livros/CadastroLivro'
import { PaginaLivro } from '../livros/PaginaLivro'
import { SyncAtivo } from './SyncAtivo'

// Telas pesadas (editor, OCR) carregam sob demanda
const NovaNota = lazy(() => import('../notas/NovaNota').then((m) => ({ default: m.NovaNota })))
const TelaConta = lazy(() => import('../conta/TelaConta').then((m) => ({ default: m.TelaConta })))
const TelaNota = lazy(() => import('../notas/TelaNota').then((m) => ({ default: m.TelaNota })))

const carregando = <div className="p-10 text-texto-suave" aria-busy="true">Carregando…</div>
const sob = (el: ReactNode) => <Suspense fallback={carregando}>{el}</Suspense>

function Protegida() {
  const { sessao, carregando } = useSessao()
  if (carregando) return <div className="min-h-full fundo-ambiente" aria-busy="true" />
  if (!sessao) return <Navigate to="/entrar" replace />
  return <SyncAtivo userId={sessao.user.id}><Outlet /></SyncAtivo>
}

function SomenteDeslogado() {
  const { sessao, carregando } = useSessao()
  if (carregando) return <div className="min-h-full fundo-ambiente" aria-busy="true" />
  if (sessao) return <Navigate to="/" replace />
  return <TelaLogin />
}

const roteador = createBrowserRouter([
  { path: '/entrar', element: <SomenteDeslogado /> },
  {
    element: <Protegida />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: <Biblioteca /> },
          { path: 'grafo', element: <Grafo /> },
          { path: 'adicionar/livro', element: <CadastroLivro /> },
          { path: 'livro/:id', element: <PaginaLivro /> },
          { path: 'livro/:id/grafo', element: <GrafoDoLivro /> },
          { path: 'livro/:bookId/nota/nova', element: sob(<NovaNota />) },
          { path: 'nota/:id', element: sob(<TelaNota />) },
          { path: 'conta', element: sob(<TelaConta />) },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
], { basename: import.meta.env.BASE_URL })

export function App() {
  return (
    <>
      <RouterProvider router={roteador} />
      <AvisoAtualizacao />
    </>
  )
}
