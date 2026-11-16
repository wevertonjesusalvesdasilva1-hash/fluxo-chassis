import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { Docs, Privacidade } from './docs'
import { Atrasos, Config, Indicadores, Planejamento, Producao, Series } from './paginas'
import { Login, SemAcesso } from './acesso'
import { Provedor, ProvedorSessao, useSessao } from './store'

const links: [string, string][] = [['/', 'Produção'], ['/planejamento', 'Planejamento'], ['/atrasos', 'Atrasos'],
  ['/indicadores', 'Indicadores'], ['/series', 'Séries'], ['/config', 'Configurações']]

function Privado() {
  const s = useSessao()
  if (s.fase === 'carregando') return <p className="vazio">Carregando…</p>
  if (s.fase === 'deslogado') return <Login />
  if (s.fase !== 'ok') return <SemAcesso />
  return (
    <Provedor user={s.user} perfil={s.perfil.perfil}>
      <header className="topo">
        <strong>Fluxo Chassis</strong>
        <nav>{links.map(([to, n]) => <NavLink key={to} to={to} end={to === '/'}>{n}</NavLink>)}</nav>
        <NavLink to="/docs" className="docs">Docs</NavLink>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Producao />} />
          <Route path="/planejamento" element={<Planejamento />} />
          <Route path="/atrasos" element={<Atrasos />} />
          <Route path="/indicadores" element={<Indicadores />} />
          <Route path="/series" element={<Series />} />
          <Route path="/config" element={<Config />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer>Confidencial · uso interno · <NavLink to="/privacidade">Privacidade</NavLink> · <NavLink to="/docs">Docs</NavLink></footer>
    </Provedor>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ProvedorSessao>
        <Routes>
          <Route path="/docs" element={<main><Docs /></main>} />
          <Route path="/privacidade" element={<main><Privacidade /></main>} />
          <Route path="*" element={<Privado />} />
        </Routes>
      </ProvedorSessao>
    </BrowserRouter>
  )
}
