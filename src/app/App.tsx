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
import { AvisoArmazenamento, ErroDeRota, LimiteDeErro } from './LimiteDeErro'
import { ComTitulo } from './titulo'

// Telas pesadas (editor, OCR) carregam sob demanda
const NovaNota = lazy(() => import('../notas/NovaNota').then((m) => ({ default: m.NovaNota })))
const TelaConta = lazy(() => import('../conta/TelaConta').then((m) => ({ default: m.TelaConta })))
const TelaNota = lazy(() => import('../notas/TelaNota').then((m) => ({ default: m.TelaNota })))

const carregando = <div className="p-10 text-texto-suave" aria-busy="true">Carregando…</div>
const sob = (el: ReactNode) => <Suspense fallback={carregando}>{el}</Suspense>
// Cada rota: título da página + limite de erro próprio ("Algo deu errado")
const tela = (titulo: string, el: ReactNode) => (
  <ComTitulo titulo={titulo}><LimiteDeErro>{el}</LimiteDeErro></ComTitulo>
)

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
  { path: '/entrar', element: tela('Entrar', <SomenteDeslogado />), errorElement: <ErroDeRota /> },
  {
    element: <Protegida />,
    errorElement: <ErroDeRota />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: tela('Biblioteca', <Biblioteca />) },
          { path: 'grafo', element: tela('Grafo', <Grafo />) },
          { path: 'adicionar/livro', element: tela('Novo livro', <CadastroLivro />) },
          { path: 'livro/:id', element: tela('Livro', <PaginaLivro />) },
          { path: 'livro/:id/grafo', element: tela('Grafo do livro', <GrafoDoLivro />) },
          { path: 'livro/:bookId/nota/nova', element: tela('Nova nota', sob(<NovaNota />)) },
          { path: 'nota/:id', element: tela('Nota', sob(<TelaNota />)) },
          { path: 'conta', element: tela('Conta e exportação', sob(<TelaConta />)) },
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
      <AvisoArmazenamento />
    </>
  )
}
