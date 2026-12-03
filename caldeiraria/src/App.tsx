import { lazy, Suspense, type ReactNode } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { proximoDiaUtil } from './calculo'
import { useDados } from './dados'
import { useFilaQualidade } from './qualidade'
import { useAcesso } from './sessao'
import Apontar from './telas/Apontar'
import Presenca from './telas/Presenca'
import Mais from './telas/Mais'
import Paradas from './telas/Paradas'
import Replan from './telas/Replan'
import TurnoAoVivo from './telas/TurnoAoVivo'

const Painel = lazy(() => import('./telas/Painel'))
const Tripa = lazy(() => import('./telas/Tripa'))
const Importar = lazy(() => import('./telas/Importar'))
const Cadastros = lazy(() => import('./telas/Cadastros'))
const Atrasos = lazy(() => import('./telas/Atrasos'))
const Competicao = lazy(() => import('./telas/Competicao'))
const Geral = lazy(() => import('./telas/Geral'))
const PainelParadas = lazy(() => import('./telas/PainelParadas'))
const Kuraire = lazy(() => import('./telas/Kuraire'))
const Erros = lazy(() => import('./telas/Erros'))
const PlacarCelula = lazy(() => import('./telas/PlacarCelula'))
const Qualidade = lazy(() => import('./telas/Qualidade'))
const MarcoZero = lazy(() => import('./telas/MarcoZero'))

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
  const filaQ = useFilaQualidade()
  const telaTurno = ['/replan', '/paradas', '/presenca', '/competicao', '/mais', '/painel-paradas', '/kuraire', '/erros', '/placar-celula', '/qualidade'].includes(useLocation().pathname)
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
      <span className="hidden sm:inline">{d.aoVivo ? 'Ao vivo' : 'Atualiza a cada 30 s'}</span>
    </span>
  )
  return (
    <div className="min-h-dvh pb-[calc(env(safe-area-inset-bottom)+4.25rem)] lg:pb-8">
      {/* topo com a marca; no celular/tablet a tela do turno usa o próprio topo azul */}
      <header className={`sticky top-0 z-30 border-b border-slate-200 bg-white ${telaTurno ? 'hidden lg:block' : ''}`}>
        <div className="mx-auto flex min-h-16 max-w-5xl items-center gap-3 px-4 py-2 lg:max-w-6xl">
          {logo}
          <nav className="ml-6 hidden items-center gap-1 lg:flex" aria-label="Principal">
            {[...links.slice(0, 4), { to: '/tripa', rotulo: 'Tripa', icone: IC.painel }, { to: '/geral', rotulo: 'Geral', icone: IC.painel }, links[4]].map((l) => (
              <NavLink key={l.to} to={l.to}
                className={({ isActive }) => `rounded-lg px-3 py-2 text-[15px] font-medium ${isActive ? 'bg-marinho text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                {l.rotulo}
                {badge(qtd[l.to] ?? 0, 'ml-1.5 rounded-full bg-vermelho px-1.5 text-xs font-bold text-white')}
              </NavLink>
            ))}
          </nav>
          <span className="ml-auto">{status}</span>
        </div>
      </header>
      {/* avisos de rede: não bloqueiam a tela */}
      <div className="fixed inset-x-0 top-0 z-40 space-y-1 px-2 pt-[calc(env(safe-area-inset-top)+0.25rem)] lg:left-auto lg:w-[420px]" aria-live="polite">
        {d.erro && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-atraso-forte px-3 py-2 text-[14px] text-white shadow-lg">
            <span className="min-w-0">Não foi possível atualizar{d.dadosAntigos ? ' · mostrando os últimos dados' : ''}</span>
            <button className="min-h-10 shrink-0 rounded-lg bg-white/20 px-3 font-bold" onClick={() => d.recarregar()}>Tentar de novo</button>
          </div>
        )}
        {d.fila.length > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-komatsu px-3 py-2 text-[14px] text-slate-900 shadow-lg">
            <span className="min-w-0">⏳ <b>{d.fila.length}</b> apontamento{d.fila.length > 1 ? 's' : ''} aguardando sinal</span>
            <button className="min-h-10 shrink-0 rounded-lg bg-white/60 px-3 font-bold" onClick={() => d.enviarFila()}>Enviar agora</button>
          </div>
        )}
        {filaQ.n > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-komatsu px-3 py-2 text-[14px] text-slate-900 shadow-lg">
            <span className="min-w-0">📷 <b>{filaQ.n}</b> registro{filaQ.n > 1 ? 's' : ''} de qualidade aguardando sinal</span>
            <button className="min-h-10 shrink-0 rounded-lg bg-white/60 px-3 font-bold" onClick={() => filaQ.enviarAgora()}>Enviar agora</button>
          </div>
        )}
        {d.avisoFila.length > 0 && (
          <div className="flex items-start justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[14px] text-slate-900 shadow-lg ring-1 ring-slate-200">
            <span className="min-w-0">{d.avisoFila.map((x) => <span key={x} className="block">⚠ {x}</span>)}</span>
            <button className="min-h-10 shrink-0 rounded-lg px-2 font-bold text-marinho" onClick={d.limparAvisoFila}>OK</button>
          </div>
        )}
      </div>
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
        <Route path="/kuraire" element={<Kuraire />} />
        <Route path="/placar-celula" element={<PlacarCelula />} />
        <Route path="/qualidade" element={<Qualidade />} />
        <Route path="/erros" element={<SoAdmin><Erros /></SoAdmin>} />
        <Route path="/marco-zero" element={<SoAdmin><MarcoZero /></SoAdmin>} />
        <Route path="/painel-paradas" element={<SoAdmin><PainelParadas /></SoAdmin>} />
        <Route path="/grafico-paradas" element={<Navigate to="/painel-paradas" replace />} />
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
