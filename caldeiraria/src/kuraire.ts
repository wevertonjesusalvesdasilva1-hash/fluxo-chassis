// Kuraire = tempo padrão de cada etapa (modelo × célula × peça × etapa, a mesma chave de cal_tempo_padrao).
// - Entregue: soma do kuraire das etapas concluídas (o "minutos" que cada apontamento guardou na hora do ok).
// - Plano: o mesmo do app (horas disponíveis × meta), por dia e turno; no turno em andamento, só a parte já passada.
// - Fixador: tempo real de cada apontamento menos as paradas no posto, mediana dos válidos e a regra de sugestão.
import { minutosProdutivos, resumir, somarDias, type Turno } from './calculo'
import type { ApontamentoRow, Dados, TempoRow } from './dados'

export const PROCESSOS = ['TW', 'SAW', 'RAW', 'Usinagem', 'Outros'] as const
export type Processo = (typeof PROCESSOS)[number]
const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase()
export function familiaProcesso(op: string | null | undefined): Processo {
  const o = norm(op)
  if (!o) return 'Outros'
  if (o.startsWith('TW')) return 'TW'
  if (o.includes('SAW')) return 'SAW'
  if (o.includes('RAW')) return 'RAW'
  if (o.includes('USINAG')) return 'Usinagem'
  return 'Outros'
}

// ------------------------------------------------------------------ entregue × plano

export interface Celula1 {
  data: string
  turno: Turno
  celula: string
  plano: number // minutos
  entregue: number // minutos
  etapas: ApontamentoRow[]
}

/**
 * Plano e entregue por dia × turno × célula. Plano = horas disponíveis × meta (cálculo do app); com processo escolhido,
 * o plano da célula é proporcional ao peso desse processo no tempo padrão da célula.
 */
export function entreguePlano(d: Dados, de: string, ate: string, celulas: Set<string>, processo: Processo | null): Celula1[] {
  const peso = new Map<string, number>()
  if (processo) {
    const tot = new Map<string, number>(), dele = new Map<string, number>()
    for (const t of d.tempos) {
      if (!t.minutos) continue
      tot.set(t.celula_id, (tot.get(t.celula_id) ?? 0) + t.minutos)
      if (familiaProcesso(t.operacao) === processo) dele.set(t.celula_id, (dele.get(t.celula_id) ?? 0) + t.minutos)
    }
    for (const [c, v] of tot) peso.set(c, v > 0 ? (dele.get(c) ?? 0) / v : 0)
  }
  const out: Celula1[] = []
  const base = { agora: d.agora, cfg: d.cfg, celulas: d.celulas, equipes: d.equipes, colaboradores: d.colaboradores, presencas: d.presencas, postos: d.postos, apontamentos: d.apontamentos, paradas: d.paradas, estados: [] }
  const vd = d.cfg.virada_dia.slice(0, 5), vn = d.cfg.virada_noite.slice(0, 5)
  const fimTurno = (dia: string, t: Turno) => new Date(`${t === 'DIA' ? dia : somarDias(dia, 1)}T${t === 'DIA' ? vn : vd}:00-03:00`)
  const iniTurno = (dia: string, t: Turno) => new Date(`${dia}T${t === 'DIA' ? vd : vn}:00-03:00`)
  for (let dia = de; dia <= ate; dia = somarDias(dia, 1)) {
    for (const t of ['DIA', 'NOITE'] as Turno[]) {
      const ini = iniTurno(dia, t), fim = fimTurno(dia, t)
      if (ini > d.agora) continue
      const r = resumir({ ...base, periodo: { de: dia, ate: dia, turno: t } })
      const aps = d.apontamentos.filter((a) => a.tipo === 'concluida' && a.data_turno === dia && a.turno === t && celulas.has(a.celula_mao_obra_id ?? a.celula_id) &&
        (!processo || familiaProcesso(a.operacao) === processo))
      for (const c of r.celulas) {
        if (!celulas.has(c.id)) continue
        // turno em andamento: só a parte já passada do plano (não sobe em intervalo/refeição)
        let fr = 1
        if (d.agora < fim) {
          const total = minutosProdutivos(ini, fim, d.cfg, c.id, true)
          fr = total > 0 ? minutosProdutivos(ini, d.agora, d.cfg, c.id, true) / total : 0
        }
        const plano = c.horasDisponiveis * d.cfg.meta * 60 * fr * (processo ? peso.get(c.id) ?? 0 : 1)
        const etapas = aps.filter((a) => (a.celula_mao_obra_id ?? a.celula_id) === c.id)
        const entregue = etapas.reduce((s, a) => s + (a.minutos ?? 0), 0)
        if (plano > 0 || entregue > 0) out.push({ data: dia, turno: t, celula: c.id, plano, entregue, etapas })
      }
    }
  }
  return out
}

// ------------------------------------------------------------------ fixador

export interface ParametrosKuraire {
  min_validos: number
  tolerancia: number
  mesmo_lado: number
  dias: number
  faixa_min: number
  faixa_max: number
}
export const PARAMETROS_PADRAO: ParametrosKuraire = { min_validos: 8, tolerancia: 0.1, mesmo_lado: 0.7, dias: 30, faixa_min: 0.3, faixa_max: 3 }

export interface Ponto {
  ap: ApontamentoRow
  bruto: number | null // minutos de turno do apontamento ("levando Xh")
  parado: number // minutos de parada descontados
  real: number | null
  kuraire: number // kuraire vigente no ok
  valido: boolean
  excluido?: string
}
export type Status = 'ajuste' | 'ok' | 'variavel' | 'poucos' | 'sem'
export interface Combinacao {
  tp: TempoRow
  chave: string
  kuraire: number
  pontos: Ponto[]
  n: number // válidos
  mediana: number | null
  q1: number | null
  q3: number | null
  acima: number
  abaixo: number
  dif: number | null // (mediana − kuraire) ÷ kuraire
  status: Status
  sugestao: number | null // mediana arredondada para 5 min
  desde: string | null // última fixação (só conta o que veio depois)
}

const quantil = (v: number[], q: number) => {
  if (!v.length) return null
  const s = [...v].sort((a, b) => a - b)
  const p = (s.length - 1) * q, i = Math.floor(p)
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (p - i)
}

export function analisarKuraire(d: Dados, p: ParametrosKuraire, fixadoEm: Map<string, string>): Combinacao[] {
  const limite = d.agora.getTime() - p.dias * 86400000
  const porChave = new Map<string, ApontamentoRow[]>()
  for (const a of d.apontamentos) {
    if (a.tipo !== 'concluida' || !a.modelo || new Date(a.em).getTime() < limite) continue
    const k = `${a.modelo}|${a.celula_id}|${a.peca}|${a.etapa}`
    const l = porChave.get(k)
    if (l) l.push(a)
    else porChave.set(k, [a])
  }
  const temNoite = (cel: string) => d.colaboradores.some((c) => c.ativo && c.turno === 'NOITE' && c.celula_id === cel)
  const out: Combinacao[] = []
  for (const tp of d.tempos) {
    if (!tp.minutos) continue
    const chave = `${tp.modelo}|${tp.celula_id}|${tp.peca}|${tp.etapa}`
    const desde = fixadoEm.get(tp.id) ?? null
    const aps = (porChave.get(chave) ?? []).filter((a) => !desde || a.em > desde)
    const pontos: Ponto[] = aps.map((a) => {
      const kuraire = a.minutos ?? tp.minutos!
      const bruto = a.minutos_reais ?? null
      if (bruto == null || !a.inicio_em) return { ap: a, bruto, parado: 0, real: null, kuraire, valido: false, excluido: 'sem tempo real' }
      const ini = new Date(a.inicio_em).getTime(), fim = new Date(a.em).getTime()
      let parado = 0, aberta = false
      for (const x of d.paradas) {
        if (x.celula_id !== a.celula_id) continue
        if (x.posto_id && a.posto_id && x.posto_id !== a.posto_id) continue
        const xs = (x as { serie?: string | null }).serie
        if (xs && xs !== a.serie) continue
        const xi = new Date(x.inicio).getTime(), xf = x.fim ? new Date(x.fim).getTime() : Infinity
        if (xf <= ini || xi >= fim) continue
        if (!x.fim) { aberta = true; continue }
        parado += minutosProdutivos(new Date(Math.max(xi, ini)), new Date(Math.min(xf, fim)), d.cfg, a.celula_id, temNoite(a.celula_id))
      }
      const real = Math.max(0, bruto - parado)
      if (aberta) return { ap: a, bruto, parado, real, kuraire, valido: false, excluido: 'parada aberta' }
      const valido = real >= p.faixa_min * kuraire && real <= p.faixa_max * kuraire
      return { ap: a, bruto, parado, real, kuraire, valido, excluido: valido ? undefined : `fora de ${Math.round(p.faixa_min * 100)}–${Math.round(p.faixa_max * 100)}% do kuraire` }
    })
    const v = pontos.filter((x) => x.valido).map((x) => x.real!)
    const k = tp.minutos
    const mediana = quantil(v, 0.5)
    const acima = v.filter((x) => x > k).length, abaixo = v.filter((x) => x < k).length
    const dif = mediana == null ? null : (mediana - k) / k
    let status: Status = 'sem'
    if (v.length === 0) status = 'sem'
    else if (v.length < p.min_validos) status = 'poucos'
    else if (Math.abs(dif!) <= p.tolerancia) status = 'ok'
    else if ((dif! > 0 ? acima : abaixo) / v.length >= p.mesmo_lado) status = 'ajuste'
    else status = 'variavel'
    out.push({
      tp, chave, kuraire: k, pontos, n: v.length, mediana, q1: quantil(v, 0.25), q3: quantil(v, 0.75), acima, abaixo, dif, status,
      sugestao: mediana == null ? null : Math.max(5, Math.round(mediana / 5) * 5), desde,
    })
  }
  return out
}

/** "2h50" / "45min" */
export const hm = (min: number | null | undefined) => {
  if (min == null || !Number.isFinite(min)) return '—'
  const m = Math.round(min)
  return m < 60 ? `${m}min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`
}
