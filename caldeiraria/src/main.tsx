import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import { ProvedorDados } from './dados'
import './index.css'
import { vigiarErros } from './rede'
import { Portao } from './sessao'

// As telas ficam depois do "#" (/caldeiraria/#/replan): quando o celular recarrega a aba,
// o servidor só precisa entregar /caldeiraria/, e nunca devolve 404.
// Endereços antigos (/caldeiraria/replan) viram o equivalente com "#".
{
  const { pathname, search, hash } = window.location
  const resto = pathname.replace(/^\/caldeiraria\/?/, '')
  if (resto && !hash) window.location.replace(`/caldeiraria/#/${resto}${search}`)
  else if (pathname === '/caldeiraria') window.history.replaceState(null, '', `/caldeiraria/${search}${hash}`)
}

vigiarErros()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <Portao>
        <ProvedorDados>
          <App />
        </ProvedorDados>
      </Portao>
    </HashRouter>
  </StrictMode>,
)
