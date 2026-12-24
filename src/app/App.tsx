import { createBrowserRouter, Navigate, Outlet, RouterProvider } from 'react-router'
import { useSessao } from '../auth/sessao'
import { TelaLogin } from '../auth/TelaLogin'
import { Biblioteca } from '../livros/Biblioteca'
import { Grafo } from '../grafo/Grafo'
import { Layout } from './Layout'
import { AvisoAtualizacao } from './AvisoAtualizacao'

function Protegida() {
  const { sessao, carregando } = useSessao()
  if (carregando) return <div className="min-h-full fundo-ambiente" aria-busy="true" />
  if (!sessao) return <Navigate to="/entrar" replace />
  return <Outlet />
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
