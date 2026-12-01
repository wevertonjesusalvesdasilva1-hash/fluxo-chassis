import { lazy, Suspense, type ReactNode } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { proximoDiaUtil } from './calculo'
import { useDados } from './dados'
import { useAcesso } from './sessao'
import Apontar from './telas/Apontar'
import Paradas from './telas/Paradas'
import Presenca from './telas/Presenca'
import Mais from './telas/Mais'
import Replan from './telas/Replan'
import TurnoAoVivo from './telas/TurnoAoVivo'

const Painel = lazy(() => import('./telas/Painel'))
const Tripa = lazy(() => import('./telas/Tripa'))
const Importar = lazy(() => import('./telas/Importar'))
const Cadastros = lazy(() => import('./telas/Cadastros'))
const Atrasos = lazy(() => import('./telas/Atrasos'))
const Competicao = lazy(() => import('./telas/Competicao'))
const Geral = lazy(() => import('./telas/Geral'))

function Icone({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  )
}
const IC = {
  replan: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 15l2 2 4-4',
  mais: 'M5 12h.01M12 12h.01M19 12h.01',
  ranking: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4',
  turno: 'M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  apontar: 'M5 12l5 5L20 7',
  parada: 'M10 9v6M14 9v6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  presenca: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  painel: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
}

function Layout({ children }: { children: ReactNode }) {
  const d = useDados()
  const telaTurno = useLocation().pathname === '/replan'
  const amanha = proximoDiaUtil(d.hoje, d.cfg)
  const faltam = d.estados.filter((e) => !e.entregueEm && e.peca.lineOn === amanha).length
  const abertas = d.paradas.filter((p) => !p.fim).length
  const qtd: Record<string, number> = { '/replan': faltam, '/paradas': abertas }
  const links = [
    { to: '/replan', rotulo: 'Turno', icone: IC.replan },
    { to: '/paradas', rotulo: 'Paradas', icone: IC.parada },
    { to: '/presenca', rotulo: 'Presença', icone: IC.presenca },
    { to: '/competicao', rotulo: 'Ranking', icone: IC.ranking },
    { to: '/mais', rotulo: 'Mais', icone: IC.mais },
  ]
  const badge = (n: number, cls: string) => n > 0 && <span className={cls}>{n > 99 ? '99+' : n}</span>
  const logo = (
    <Link to="/replan" className="flex items-center gap-3">
      <span className="flex shrink-0 flex-col items-center gap-[3px]">
        <img src="/assets/maquina.webp" alt="" className="h-[38px] w-auto" />
        <img src="/assets/komatsu.webp" alt="Komatsu" className="h-auto w-[62px]" />
      </span>
      <span className="leading-tight">
        <span className="block text-xl font-bold text-slate-900">Produção</span>
        <span className="block text-sm font-medium text-slate-500">Caldeiraria</span>
      </span>
    </Link>
  )
  const status = (
    <span className="flex items-center gap-1.5 text-sm text-slate-500" title={d.aoVivo ? 'Atualizando em tempo real' : 'Atualiza a cada 30 s'}>
      <span className={`h-2 w-2 rounded-full ${d.aoVivo ? 'bg-verde' : 'bg-ambar'}`} />
      <span className="hidden sm:inline lg:inline">{d.aoVivo ? 'Ao vivo' : 'Atualiza a cada 30 s'}</span>
    </span>
  )
  return (
    <div className="min-h-dvh pb-[calc(env(safe-area-inset-bottom)+4.25rem)] lg:pb-8 lg:pl-60">
      {/* celular e tablet: topo com a marca (a tela do turno tem o próprio topo fixo) */}
      <header className={`sticky top-0 z-30 border-b border-slate-200 bg-white lg:hidden ${telaTurno ? 'hidden' : ''}`}>
        <div className="mx-auto flex min-h-16 max-w-5xl items-center gap-3 px-4 py-2">
          {logo}
          <span className="ml-auto">{status}</span>
        </div>
      </header>
      {/* computador: menu na lateral esquerda */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-4 border-r border-slate-200 bg-white px-3 py-4 lg:flex">
        <div className="px-1">{logo}</div>
        <nav className="flex flex-col gap-1" aria-label="Principal">
          {[...links.slice(0, 4), { to: '/geral', rotulo: 'Geral', icone: IC.painel }, links[4]].map((l) => (
            <NavLink key={l.to} to={l.to}
              className={({ isActive }) => `flex min-h-12 items-center gap-3 rounded-xl px-3 text-[16px] font-semibold ${isActive ? 'bg-marinho text-white' : 'text-slate-700 hover:bg-slate-100'}`}>
              <Icone d={l.icone} />
              <span className="flex-1">{l.rotulo}</span>
              {badge(qtd[l.to] ?? 0, 'rounded-full bg-vermelho px-1.5 text-xs font-bold text-white')}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto px-2">{status}</div>
      </aside>
      {d.erro && (
        <div className="mx-auto mt-3 max-w-5xl px-4 lg:max-w-6xl">
          <p className="rounded-xl border border-vermelho/30 bg-red-50 px-4 py-3 text-sm text-vermelho">
            Não foi possível carregar os dados: {d.erro}
          </p>
        </div>
      )}
      <main className="mx-auto max-w-5xl px-4 pt-5 lg:max-w-6xl">
        {d.carregado ? <Suspense fallback={<p className="text-slate-500">Carregando…</p>}>{children}</Suspense> : <p className="text-slate-500">Carregando…</p>}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 rounded-t-3xl border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.06)] lg:hidden" aria-label="Menu">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to}
            className={({ isActive }) => `flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-sm ${isActive ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
            {({ isActive }) => (
              <>
                <span className={`relative grid h-8 w-14 place-items-center rounded-full ${isActive ? 'bg-marinho text-white' : ''}`}>
                  <Icone d={l.icone} />
                  {badge(qtd[l.to] ?? 0, 'absolute -top-1.5 right-0 min-w-5 rounded-full bg-vermelho px-1 text-center text-[11px] leading-5 font-bold text-white ring-2 ring-white')}
                </span>
                {l.rotulo}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

function SoAdmin({ children }: { children: ReactNode }) {
  const a = useAcesso()
  return a.admin ? <>{children}</> : <Navigate to="/replan" replace />
}

export default function App() {
  const inicio = '/replan'
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Navigate to={inicio} replace />} />
        <Route path="/replan" element={<Replan />} />
        <Route path="/mais" element={<Mais />} />
        <Route path="/atrasos" element={<Atrasos />} />
        <Route path="/competicao" element={<Competicao />} />
        <Route path="/geral" element={<Geral />} />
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
