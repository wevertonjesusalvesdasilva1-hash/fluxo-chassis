// Regras do chão de fábrica usadas pelas telas do contra-mestre.
import { useEffect, useMemo, useState } from 'react'
import { type Turno } from './calculo'
import type { ColaboradorRow, Dados, PostoRow } from './dados'
import type { Acesso } from './sessao'

const norm = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase()

/** Etapas da célula na ordem do roteiro (pelo tempo padrão). */
export function etapasDaCelula(d: Dados, celulaId: string): string[] {
  const m = new Map<string, number>()
  for (const t of d.tempos) if (t.celula_id === celulaId) m.set(t.operacao, Math.min(m.get(t.operacao) ?? 99, t.etapa))
  return [...m.entries()].sort((a, b) => a[1] - b[1]).map(([op]) => op)
}

export interface PostoVirtual {
  id: string // id do posto, ou "etapa:<operação>" quando a etapa não tem posto cadastrado
  real: PostoRow | null
  etapa: string
  nome: string
}

/** Postos ativos da célula em ordem de etapa; etapa sem posto (RAW, usinagem) vira um posto "virtual". */
export function postosDaCelula(d: Dados, celulaId: string): PostoVirtual[] {
  const etapas = etapasDaCelula(d, celulaId)
  const ativos = d.postos.filter((p) => p.celula_id === celulaId && p.ativo)
  const out: PostoVirtual[] = []
  for (const e of etapas) {
    const ps = ativos.filter((p) => norm(p.etapa) === norm(e))
    if (ps.length) for (const p of ps) out.push({ id: p.id, real: p, etapa: e, nome: p.nome })
    else out.push({ id: `etapa:${e}`, real: null, etapa: e, nome: e })
  }
  // postos cuja etapa não está no roteiro (nome diferente na planilha) aparecem no fim
  for (const p of ativos) if (!out.some((o) => o.id === p.id)) out.push({ id: p.id, real: p, etapa: p.etapa, nome: p.nome })
  return out
}

export type StatusPosto = 'produzindo' | 'parado' | 'sem operador'

export interface InfoPosto {
  posto: PostoVirtual
  status: StatusPosto
  operadores: ColaboradorRow[] // previstos no posto neste turno
  presentes: ColaboradorRow[]
  cobertura: ColaboradorRow[] // remanejados para o posto
}

/** Situação de cada posto no turno: parado (parada aberta), sem operador (todos faltaram) ou produzindo. */
export function situacaoDosPostos(d: Dados, celulaId: string, data: string, turno: Turno): InfoPosto[] {
  const pres = new Map(d.presencas.filter((p) => p.data === data && p.turno === turno).map((p) => [p.colaborador_id, p]))
  const abertas = new Set(d.paradas.filter((p) => !p.fim && p.celula_id === celulaId && p.posto_id).map((p) => p.posto_id!))
  return postosDaCelula(d, celulaId).map((posto) => {
    const operadores = d.colaboradores.filter(
      (c) => c.ativo && c.turno === turno && c.celula_id === celulaId && norm(c.posto_funcao) === norm(posto.nome),
    )
    const presentes = operadores.filter((c) => {
      const p = pres.get(c.id)
      return !p || p.status === 'presente' || (p.status === 'remanejado' && p.remanejado_para_posto === posto.id)
    })
    const cobertura = d.colaboradores.filter((c) => {
      const p = pres.get(c.id)
      return p?.status === 'remanejado' && p.remanejado_para_posto === posto.id && !operadores.includes(c)
    })
    let status: StatusPosto = 'produzindo'
    if (abertas.has(posto.id)) status = 'parado'
    else if (operadores.length > 0 && presentes.length === 0 && cobertura.length === 0) status = 'sem operador'
    return { posto, status, operadores, presentes, cobertura }
  })
}

/** Células que o usuário pode escolher no celular: as dele no turno atual primeiro; admin vê todas. */
export function celulasDoUsuario(d: Dados, a: Acesso, turno: Turno) {
  const prod = d.celulas.filter((c) => c.ativo && c.tipo === 'producao')
  const minhas = a.celulas.filter((c) => c.turno === turno).map((c) => c.id)
  const qualquerTurno = a.celulas.map((c) => c.id)
  const ids = minhas.length ? minhas : qualquerTurno
  const minhasCel = prod.filter((c) => ids.includes(c.id))
  return { minhas: minhasCel, todas: prod }
}

const CHAVE = 'cal-celula'

/** Célula escolhida no celular (lembrada no aparelho). */
export function useCelulaEscolhida(d: Dados, a: Acesso) {
  const { minhas, todas } = useMemo(() => celulasDoUsuario(d, a, d.turnoAtual.turno), [d, a])
  const [id, setId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(CHAVE)
    } catch {
      return null
    }
  })
  const valida = todas.some((c) => c.id === id)
  const atual = valida ? id : minhas[0]?.id ?? todas[0]?.id ?? null
  useEffect(() => {
    if (!atual) return
    try {
      localStorage.setItem(CHAVE, atual)
    } catch {
      /* ignora */
    }
  }, [atual])
  return { celulaId: atual, setCelulaId: setId, minhas, todas }
}
