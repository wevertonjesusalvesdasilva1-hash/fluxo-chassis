import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { ProvedorDados } from './dados'
import './index.css'
import { Portao } from './sessao'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/caldeiraria">
      <Portao>
        <ProvedorDados>
          <App />
        </ProvedorDados>
      </Portao>
    </BrowserRouter>
  </StrictMode>,
)
