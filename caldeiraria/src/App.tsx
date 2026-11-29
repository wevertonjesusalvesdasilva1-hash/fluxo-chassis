import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { useDados } from './dados'
import { sair, useAcesso } from './sessao'
import Apontar from './telas/Apontar'
import Paradas from './telas/Paradas'
import Presenca from './telas/Presenca'
import TurnoAoVivo from './telas/TurnoAoVivo'

const Painel = lazy(() => import('./telas/Painel'))
const Tripa = lazy(() => import('./telas/Tripa'))
const Importar = lazy(() => import('./telas/Importar'))
const Cadastros = lazy(() => import('./telas/Cadastros'))

function Icone({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  )
}
const IC = {
  turno: 'M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  apontar: 'M5 12l5 5L20 7',
  parada: 'M10 9v6M14 9v6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  presenca: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  painel: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
}

function Layout({ children }: { children: ReactNode }) {
  const a = useAcesso()
  const d = useDados()
  const links: { to: string; rotulo: string; icone?: string; so?: 'admin' }[] = [
    { to: '/turno', rotulo: 'Turno', icone: IC.turno },
    { to: '/apontar', rotulo: 'Apontar', icone: IC.apontar },
    { to: '/paradas', rotulo: 'Paradas', icone: IC.parada },
    { to: '/presenca', rotulo: 'Presença', icone: IC.presenca },
    { to: '/painel', rotulo: 'Painel', icone: IC.painel },
    { to: '/tripa', rotulo: 'Tripa' },
    { to: '/cadastros', rotulo: 'Cadastros', so: 'admin' },
    { to: '/importar', rotulo: 'Carregar planilha', so: 'admin' },
  ]
  const visiveis = links.filter((l) => !l.so || a.admin)
  const celular = visiveis.filter((l) => l.icone)
  return (
    <div className="min-h-dvh pb-[calc(env(safe-area-inset-bottom)+5rem)] md:pb-8">
      <header className="sticky top-0 z-30 bg-marinho text-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4">
          <a href="/" className="flex items-center gap-2.5" title="Voltar ao Controle de Produção">
            <img src="/assets/maquina.svg" alt="" className="h-8 w-8 rounded-lg" />
            <span className="leading-tight">
              <span className="block text-[15px] font-semibold">Caldeiraria</span>
              <span className="block text-xs text-white/60">Controle de Produção</span>
            </span>
          </a>
          <nav className="ml-4 hidden items-center gap-1 md:flex" aria-label="Principal">
            {visiveis.map((l) => (
              <NavLink key={l.to} to={l.to}
                className={({ isActive }) => `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-white/15 text-white' : 'text-white/75 hover:text-white'}`}>
                {l.rotulo}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden items-center gap-1.5 text-white/70 sm:flex" title={d.aoVivo ? 'Atualizando em tempo real' : 'Atualiza a cada 30 s'}>
              <span className={`h-2 w-2 rounded-full ${d.aoVivo ? 'bg-verde' : 'bg-ambar'}`} />
              {d.aoVivo ? 'Ao vivo' : '30 s'}
            </span>
            <span className="hidden max-w-40 truncate text-white/80 lg:inline">{a.nome}</span>
            <button className="rounded-lg px-2 py-2 text-white/80 hover:text-white" onClick={sair}>Sair</button>
          </div>
        </div>
        {/* no celular, painel/tripa/cadastros ficam numa faixa abaixo do cabeçalho */}
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2 md:hidden" aria-label="Mais">
          {visiveis.filter((l) => !l.icone || l.to === '/painel').map((l) => (
            <NavLink key={l.to} to={l.to}
              className={({ isActive }) => `shrink-0 rounded-lg px-3 py-1.5 text-sm ${isActive ? 'bg-white/15 text-white' : 'text-white/70'}`}>
              {l.rotulo}
            </NavLink>
          ))}
        </nav>
      </header>
      {d.erro && (
        <div className="mx-auto mt-3 max-w-7xl px-4">
          <p className="rounded-xl border border-vermelho/30 bg-red-50 px-4 py-3 text-sm text-vermelho">
            Não foi possível carregar os dados: {d.erro}
          </p>
        </div>
      )}
      <main className="mx-auto max-w-7xl px-4 pt-4">
        {d.carregado ? <Suspense fallback={<p className="text-slate-500">Carregando…</p>}>{children}</Suspense> : <p className="text-slate-500">Carregando…</p>}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Chão de fábrica">
        {celular.map((l) => (
          <NavLink key={l.to} to={l.to}
            className={({ isActive }) => `flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-medium ${isActive ? 'text-marinho' : 'text-slate-500'}`}>
            <Icone d={l.icone!} />
            {l.rotulo}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

function SoAdmin({ children }: { children: ReactNode }) {
  const a = useAcesso()
  return a.admin ? <>{children}</> : <Navigate to="/painel" replace />
}

export default function App() {
  const a = useAcesso()
  const inicio = a.papel === 'lider' ? '/turno' : '/painel'
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Navigate to={inicio} replace />} />
        <Route path="/turno" element={<TurnoAoVivo />} />
        <Route path="/apontar" element={<Apontar />} />
        <Route path="/paradas" element={<Paradas />} />
        <Route path="/presenca" element={<Presenca />} />
        <Route path="/painel" element={<Painel />} />
        <Route path="/tripa" element={<Tripa />} />
        <Route path="/cadastros" element={<SoAdmin><Cadastros /></SoAdmin>} />
        <Route path="/importar" element={<SoAdmin><Importar /></SoAdmin>} />
        <Route path="*" element={<Navigate to={inicio} replace />} />
      </Routes>
    </Layout>
  )
}
