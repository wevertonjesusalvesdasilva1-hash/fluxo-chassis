import type { Apontamento, Estado, Etapa, Serie, Turno } from './tipos'

export const hm = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m }
export const fmt = (min?: number) =>
  min == null ? '—' : `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

export const tempoEtapa = (e: Etapa, modelo: string, tempos: Estado['tempos']) =>
  tempos[`${modelo}|${e.nome}`] ?? e.tempo

export const horasTurno = (t: Turno) =>
  (hm(t.saida) - hm(t.entrada) - (hm(t.almocoFim) - hm(t.almocoIni))) / 60

export const previsto = (s: Serie, etapas: Etapa[], tempos: Estado['tempos']) =>
  etapas.filter(e => e.familiaId === s.familiaId && e.tipo === 'processo')
    .reduce((a, e) => a + tempoEtapa(e, s.modelo, tempos), 0) / 60

export const horaExtra = (prev: number, turnos: Turno[]) =>
  turnos.length > 0 && prev > Math.max(...turnos.map(horasTurno))

type Base = Pick<Estado, 'etapas' | 'series' | 'apont' | 'tempos'>
export type PlanoSerie = Record<string, number | undefined>

/** Plano (minutos do dia) de cada etapa das séries do mesmo conjunto e dia, em fila por prioridade. */
export function calcularPlano(est: Base, familiaId: string, dia: string) {
  const etapas = est.etapas.filter(e => e.familiaId === familiaId).sort((a, b) => a.ordem - b.ordem)
  const fila = est.series.filter(s => s.familiaId === familiaId && s.dia === dia)
    .sort((a, b) => a.prioridade - b.prioridade)
  const plano: Record<string, PlanoSerie> = {}
  const fimAnterior: Record<string, number | undefined> = {}
  for (const s of fila) {
    const p: PlanoSerie = {}
    let prevFim: number | undefined
    let primeiro = true
    let ultimaPeca: number | undefined
    for (const e of etapas) {
      const dig = est.apont[`${s.id}:${e.id}`]?.plano
      const dur = tempoEtapa(e, s.modelo, est.tempos)
      if (e.tipo === 'peca') {
        p[e.id] = dig
        if (dig != null) ultimaPeca = Math.max(ultimaPeca ?? 0, dig)
        continue
      }
      let v: number | undefined
      if (dig != null) v = dig
      else {
        const base = primeiro ? s.start : prevFim
        if (base != null) {
          const c = [base]
          if (ultimaPeca != null) c.push(ultimaPeca)
          const fa = fimAnterior[e.id]
          if (fa != null) c.push(fa)
          v = Math.max(...c)
        }
      }
      p[e.id] = v
      primeiro = false
      prevFim = v == null ? undefined : v + dur
      if (v != null) fimAnterior[e.id] = v + dur
    }
    plano[s.id] = p
  }
  return plano
}

export type StatusEtapa = 'entregue' | 'atrasada' | 'pode' | 'aguardando'
export type EtapaStatus = { etapa: Etapa; plano?: number; real?: string; status: StatusEtapa }

export const hojeISO = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function statusSerie(s: Serie, etapas: Etapa[], plano: PlanoSerie,
  apont: Record<string, Apontamento>, agora: Date): EtapaStatus[] {
  const hoje = hojeISO(agora)
  const minAgora = agora.getHours() * 60 + agora.getMinutes()
  const lista = etapas.filter(e => e.familiaId === s.familiaId).sort((a, b) => a.ordem - b.ordem)
  let anteriorOk = true
  return lista.map(e => {
    const real = apont[`${s.id}:${e.id}`]?.real
    const pl = plano[e.id]
    let status: StatusEtapa
    if (real) status = 'entregue'
    else {
      const venceu = s.dia < hoje || (s.dia === hoje && pl != null && minAgora > pl)
      status = venceu ? 'atrasada' : anteriorOk ? 'pode' : 'aguardando'
    }
    if (!real) anteriorOk = false
    return { etapa: e, plano: pl, real, status }
  })
}

/** O motivo só é pedido uma vez, na última etapa, e só se alguma etapa atrasou. */
export function etapasAtrasadas(lista: EtapaStatus[]) {
  return lista.filter(x => x.status === 'atrasada' ||
    (x.real && x.plano != null && x.real.length >= 16 && hm(x.real.slice(11, 16)) > x.plano))
}
