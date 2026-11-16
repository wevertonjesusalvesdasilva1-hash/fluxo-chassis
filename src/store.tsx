import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { estadoInicial } from './dados'
import { calcularPlano, hojeISO, type PlanoSerie } from './motor'
import type { Estado, Serie } from './tipos'

const CHAVE = 'fluxo-chassis-v1'
type Filtros = { familiaId: string; dia: string; modelo: string }

type Ctx = {
  est: Estado; set: (f: (e: Estado) => Estado) => void
  filtros: Filtros; setFiltros: (f: Partial<Filtros>) => void
  podeEditar: boolean; agora: Date
  planos: Record<string, PlanoSerie>
  reiniciar: () => void
}
const C = createContext<Ctx>(null as never)
export const useApp = () => useContext(C)

function carregar(): Estado {
  try { const s = localStorage.getItem(CHAVE); if (s) return JSON.parse(s) } catch { /* ignora */ }
  return estadoInicial()
}

export function Provedor({ children }: { children: ReactNode }) {
  const [est, setEst] = useState<Estado>(carregar)
  const [filtros, setF] = useState<Filtros>({ familiaId: '', dia: hojeISO(), modelo: '' })
  const [agora, setAgora] = useState(new Date())
  useEffect(() => { try { localStorage.setItem(CHAVE, JSON.stringify(est)) } catch { /* ignora */ } }, [est])
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 30000); return () => clearInterval(t) }, [])
  const set = useCallback((f: (e: Estado) => Estado) => setEst(f), [])
  const setFiltros = useCallback((p: Partial<Filtros>) => setF(x => ({ ...x, ...p })), [])
  const planos = useMemo(() => {
    const out: Record<string, PlanoSerie> = {}
    const pares = new Set(est.series.map(s => `${s.familiaId}|${s.dia}`))
    pares.forEach(p => { const [f, d] = p.split('|'); Object.assign(out, calcularPlano(est, f, d)) })
    return out
  }, [est])
  const reiniciar = () => setEst(estadoInicial())
  return <C.Provider value={{ est, set, filtros, setFiltros, podeEditar: est.perfil !== 'leitura', agora, planos, reiniciar }}>{children}</C.Provider>
}

export const novoId = () => Math.random().toString(36).slice(2, 9)

export function seriesFiltradas(est: Estado, f: Filtros): Serie[] {
  return est.series.filter(s => (!f.familiaId || s.familiaId === f.familiaId) && (!f.dia || s.dia === f.dia) && (!f.modelo || s.modelo === f.modelo))
    .sort((a, b) => a.familiaId.localeCompare(b.familiaId) || a.prioridade - b.prioridade)
}
