import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { Docs, Privacidade } from './docs'
import { Atrasos, Config, Indicadores, Planejamento, Producao, Series } from './paginas'
import { Provedor } from './store'

const links: [string, string][] = [['/', 'Produção'], ['/planejamento', 'Planejamento'], ['/atrasos', 'Atrasos'],
  ['/indicadores', 'Indicadores'], ['/series', 'Séries'], ['/config', 'Configurações']]

export default function App() {
  return (
    <BrowserRouter>
      <Provedor>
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
            <Route path="/docs" element={<Docs />} />
            <Route path="/privacidade" element={<Privacidade />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <footer>Dados de demonstração salvos neste navegador · <NavLink to="/privacidade">Privacidade</NavLink></footer>
      </Provedor>
    </BrowserRouter>
  )
}
