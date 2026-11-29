import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { sb } from './supabase'

export type Papel = 'leitura' | 'lider' | 'admin'

export interface Acesso {
  papel: Papel
  nome: string | null
  colaborador_id: string | null
  colaborador_nome: string | null
  celulas: { id: string; turno: 'DIA' | 'NOITE' }[]
  podeEscrever: boolean
  admin: boolean
}

const Ctx = createContext<Acesso | null>(null)

export function useAcesso(): Acesso {
  const a = useContext(Ctx)
  if (!a) throw new Error('useAcesso fora do Portao')
  return a
}

/** Volta para o login do app (que cuida de senha, 2º fator e dispositivo confiável). */
function irParaLogin() {
  window.location.replace('/')
}

const CHAVE_ATIVIDADE = 'ultima-atividade' // a mesma do app principal

/**
 * Portão: nenhuma tela do módulo abre sem sessão válida.
 * O papel vem do banco (cal_meu_acesso usa a mesma regra das policies: conta ativa, senha em dia, 2º fator).
 */
export function Portao({ children }: { children: ReactNode }) {
  const [acesso, setAcesso] = useState<Acesso | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const minutosInatividade = useRef(10)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data } = await sb.auth.getSession()
      if (!data.session) return irParaLogin()
      const [{ data: cal, error }, { data: meu }] = await Promise.all([
        sb.rpc('cal_meu_acesso'),
        sb.rpc('meu_acesso'),
      ])
      if (!vivo) return
      if (error) {
        setErro(error.message)
        return
      }
      if (!cal) return irParaLogin() // sem perfil, senha vencida ou 2º fator pendente
      minutosInatividade.current = Number(meu?.minutos_inatividade ?? 10)
      const papel = cal.papel as Papel
      setAcesso({
        papel,
        nome: cal.nome,
        colaborador_id: cal.colaborador_id,
        colaborador_nome: cal.colaborador_nome,
        celulas: cal.celulas ?? [],
        podeEscrever: papel === 'admin' || papel === 'lider',
        admin: papel === 'admin',
      })
    })().catch((e) => vivo && setErro(String(e?.message ?? e)))
    const { data: sub } = sb.auth.onAuthStateChange((ev) => {
      if (ev === 'SIGNED_OUT') irParaLogin()
    })
    return () => {
      vivo = false
      sub.subscription.unsubscribe()
    }
  }, [])

  // Saída por inatividade, igual ao app principal (compartilha o carimbo de última atividade).
  useEffect(() => {
    if (!acesso) return
    const marcar = () => {
      try {
        localStorage.setItem(CHAVE_ATIVIDADE, String(Date.now()))
      } catch {
        /* sem armazenamento: só não compartilha o carimbo */
      }
    }
    let ultimo = Date.now()
    let saindo = false
    const onAtividade = () => {
      if (Date.now() - ultimo > 5000) {
        ultimo = Date.now()
        marcar()
      }
    }
    marcar()
    const eventos = ['pointerdown', 'keydown', 'scroll', 'touchstart']
    eventos.forEach((e) => window.addEventListener(e, onAtividade, { passive: true }))
    const t = window.setInterval(async () => {
      const lim = minutosInatividade.current
      if (!lim || saindo) return
      let ref = ultimo
      try {
        ref = Math.max(ultimo, Number(localStorage.getItem(CHAVE_ATIVIDADE)) || 0)
      } catch {
        /* ignora */
      }
      if (Date.now() - ref > lim * 60000) {
        saindo = true
        await sb.rpc('registrar_evento', { p_acao: 'LOGOUT_INATIVIDADE' }).then(() => undefined, () => undefined)
        await sb.auth.signOut()
        irParaLogin()
      }
    }, 15000)
    return () => {
      eventos.forEach((e) => window.removeEventListener(e, onAtividade))
      window.clearInterval(t)
    }
  }, [acesso])

  if (erro)
    return (
      <div className="min-h-dvh grid place-items-center p-6 text-center">
        <div>
          <p className="text-lg font-semibold text-marinho">Não foi possível abrir a caldeiraria.</p>
          <p className="mt-2 text-sm text-slate-600">{erro}</p>
          <a className="btn-pri mt-6 inline-flex" href="/">Voltar ao início</a>
        </div>
      </div>
    )
  if (!acesso)
    return (
      <div className="min-h-dvh grid place-items-center text-slate-500" aria-busy="true">
        Carregando…
      </div>
    )
  return <Ctx.Provider value={acesso}>{children}</Ctx.Provider>
}

export async function sair() {
  await sb.rpc('registrar_evento', { p_acao: 'LOGOUT' }).then(() => undefined, () => undefined)
  await sb.auth.signOut()
  irParaLogin()
}
