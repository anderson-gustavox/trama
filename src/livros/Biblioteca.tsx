import { useSessao } from '../auth/sessao'

export function Biblioteca() {
  const { sessao, sair } = useSessao()
  const nome = (sessao?.user.user_metadata?.full_name as string | undefined)?.split(' ')[0]

  return (
    <div className="px-5 pt-[calc(env(safe-area-inset-top)+24px)] md:px-10 md:pt-10 max-w-5xl">
      <header className="flex items-start justify-between gap-4 mb-8">
        <div>
          <p className="text-texto-suave">{nome ? `Olá, ${nome}` : 'Olá'}</p>
          <h1 className="titulo-grande">Biblioteca</h1>
        </div>
        <button type="button" onClick={sair} className="md:hidden min-h-toque px-3 text-sm text-texto-suave">Sair</button>
      </header>

      <section className="vidro rounded-g p-8 text-center">
        <p className="text-lg font-semibold mb-1">Nenhum livro ainda</p>
        <p className="text-texto-suave">Toque em <span aria-hidden>＋</span> para cadastrar o primeiro.</p>
      </section>
    </div>
  )
}
