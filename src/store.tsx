import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { onAuthStateChanged, signOut, type User } from 'firebase/auth'
import { doc, onSnapshot, setDoc } from 'firebase/firestore'
import { estadoInicial } from './dados'
import { auth, db } from './firebase'
import { calcularPlano, hojeISO, type PlanoSerie } from './motor'
import type { Estado, Perfil, Serie } from './tipos'

type Filtros = { familiaId: string; dia: string; modelo: string }
export type PerfilDoc = { nome: string; email: string; perfil: Perfil; ativo: boolean }

type Ctx = {
  est: Estado; set: (f: (e: Estado) => Estado) => void
  filtros: Filtros; setFiltros: (f: Partial<Filtros>) => void
  podeEditar: boolean; perfil: Perfil; admin: boolean; agora: Date
  planos: Record<string, PlanoSerie>
  user: User; sair: () => void; reiniciar: () => void
}
const C = createContext<Ctx>(null as never)
export const useApp = () => useContext(C)

type Sessao = { fase: 'carregando' } | { fase: 'deslogado' } | { fase: 'sem-perfil'; user: User } | { fase: 'inativo'; user: User } | { fase: 'ok'; user: User; perfil: PerfilDoc }
const SessaoCtx = createContext<{ sessao: Sessao }>({ sessao: { fase: 'carregando' } })
export const useSessao = () => useContext(SessaoCtx).sessao

/** Cuida do login e do perfil; só mostra o app a quem tem conta ativa. */
export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Sessao>({ fase: 'carregando' })
  useEffect(() => {
    let offPerfil = () => {}
    const offAuth = onAuthStateChanged(auth, user => {
      offPerfil()
      if (!user) { setSessao({ fase: 'deslogado' }); return }
      setSessao({ fase: 'carregando' })
      offPerfil = onSnapshot(doc(db, 'perfis', user.uid),
        s => {
          if (!s.exists()) setSessao({ fase: 'sem-perfil', user })
          else { const p = s.data() as PerfilDoc; setSessao(p.ativo ? { fase: 'ok', user, perfil: p } : { fase: 'inativo', user }) }
        },
        () => setSessao({ fase: 'sem-perfil', user }))
    })
    return () => { offAuth(); offPerfil() }
  }, [])
  return <SessaoCtx.Provider value={{ sessao }}>{children}</SessaoCtx.Provider>
}

export function Provedor({ user, perfil, children }: { user: User; perfil: Perfil; children: ReactNode }) {
  const [est, setEst] = useState<Estado | null>(null)
  const [filtros, setF] = useState<Filtros>({ familiaId: '', dia: hojeISO(), modelo: '' })
  const [agora, setAgora] = useState(new Date())
  const [erro, setErro] = useState('')
  const timer = useRef<number | undefined>(undefined)
  const ref = useMemo(() => doc(db, 'estado', 'principal'), [])

  useEffect(() => onSnapshot(ref, s => {
    if (s.exists()) setEst(s.data() as Estado)
    else if (perfil === 'admin') { const ini = estadoInicial(); setEst(ini); setDoc(ref, ini).catch(e => setErro(String(e))) }
    else setErro('Ainda não há dados de produção. Peça ao administrador para abrir o sistema uma vez.')
  }, e => setErro(e.message)), [ref, perfil])
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 30000); return () => clearInterval(t) }, [])

  const set = useCallback((f: (e: Estado) => Estado) => {
    setEst(atual => {
      if (!atual) return atual
      const novo = f(atual)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => { setDoc(ref, JSON.parse(JSON.stringify(novo))).catch(e => setErro(String(e))) }, 400)
      return novo
    })
  }, [ref])
  const setFiltros = useCallback((p: Partial<Filtros>) => setF(x => ({ ...x, ...p })), [])
  const planos = useMemo(() => {
    const out: Record<string, PlanoSerie> = {}
    if (!est) return out
    new Set(est.series.map(s => `${s.familiaId}|${s.dia}`)).forEach(p => { const [f, d] = p.split('|'); Object.assign(out, calcularPlano(est, f, d)) })
    return out
  }, [est])

  if (!est) return <p className="vazio">{erro || 'Carregando dados…'}</p>
  return <C.Provider value={{
    est, set, filtros, setFiltros, perfil, admin: perfil === 'admin', podeEditar: perfil !== 'leitura', agora, planos, user,
    sair: () => { signOut(auth) }, reiniciar: () => set(() => estadoInicial()),
  }}>{erro && <p className="aviso">{erro}</p>}{children}</C.Provider>
}

export const novoId = () => Math.random().toString(36).slice(2, 9)

export function seriesFiltradas(est: Estado, f: Filtros): Serie[] {
  return est.series.filter(s => (!f.familiaId || s.familiaId === f.familiaId) && (!f.dia || s.dia === f.dia) && (!f.modelo || s.modelo === f.modelo))
    .sort((a, b) => a.familiaId.localeCompare(b.familiaId) || a.prioridade - b.prioridade)
}
