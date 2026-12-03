// Placar da competição: indicadores e pontos por equipe e por contra-mestre (equipe × turno).
import {
  type Apontamento, type Celula, type Colaborador, type Config, type Equipe, type EstadoPeca, type Parada,
  type Posto, type Presenca, type Turno, minutosProdutivos, partesLocais, prazoDaPeca, resumir, somarDias,
} from './calculo'

export interface Indicadores {
  id: string // equipe.id ou `${equipe.id}|DIA`
  equipeId: string
  turno: Turno | null // null = equipe inteira (dia + noite)
  nome: string // "Equipe 3" ou "Odonei"
  detalhe: string // contra-mestres da equipe ou "Equipe 3 · noite"
  performance: number | null
  horasPadrao: number
  horasDisponiveis: number
  entregues: number // peças entregues no período (pela equipe/turno)
  noPrazo: number // dessas, entregues até o dia do replan
  previstas: number // peças com replan no período (só equipe inteira)
  entregaPrazo: number | null // noPrazo / entregues
  horasParadas: number
  paradas: number
  faltas: number
  presentes: number
  presenca: number | null // presentes / (presentes + faltas)
  horasAtraso: number
  atrasosSemMotivo: number
  pontos: number
  partes: { performance: number; entrega: number; paradas: number; presenca: number }
}

/**
 * Pontos de 0 a 100. Performance pesa mais; quem passa da meta continua somando até 120% da meta.
 * Sem produção no período não há pontos (não vale ganhar por "não parou" sem ter produzido).
 * Sem nenhuma entrega no período (peça ainda no meio), a entrega não conta e os outros itens valem proporcionalmente.
 */
export function pontuar(i: Pick<Indicadores, 'performance' | 'entregaPrazo' | 'horasParadas' | 'horasDisponiveis' | 'presenca'>, meta: number) {
  const zero = { partes: { performance: 0, entrega: 0, paradas: 0, presenca: 0 }, pontos: 0 }
  if (!i.performance || i.performance <= 0) return zero
  const perf = Math.min(i.performance / meta, 1.2) / 1.2
  const parado = i.horasDisponiveis > 0 ? Math.min(1, i.horasParadas / i.horasDisponiveis) : 0
  // sem entrega no período, os 75 pontos restantes viram 100
  const escala = i.entregaPrazo == null ? 100 / 75 : 1
  const r = (v: number) => Math.round(v * escala * 10) / 10
  const partes = {
    performance: r(50 * perf),
    entrega: i.entregaPrazo == null ? 0 : r(25 * i.entregaPrazo),
    paradas: r(15 * (1 - parado)),
    presenca: r(10 * (i.presenca ?? 1)),
  }
  return { partes, pontos: Math.round(partes.performance + partes.entrega + partes.paradas + partes.presenca) }
}

export const primeiroNome = (s: string | null | undefined) => {
  const p = (s ?? '').trim().split(/\s+/)[0] ?? ''
  return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : '—'
}

interface Base {
  de: string
  ate: string
  agora: Date
  cfg: Config
  celulas: (Celula & { cm_dia: string | null; cm_noite: string | null })[]
  equipes: (Equipe & { contra_mestres: string | null })[]
  colaboradores: Colaborador[]
  presencas: Presenca[]
  postos: Posto[]
  apontamentos: (Apontamento & { minutos_atraso?: number | null; motivo_atraso?: string | null })[]
  paradas: Parada[]
  estados: EstadoPeca[]
}

/** Contra-mestre do turno na equipe: o nome que mais aparece nas células dela. */
function cmDaEquipe(celulas: Base['celulas'], equipeId: string, turno: Turno): string | null {
  const conta = new Map<string, number>()
  for (const c of celulas) if (c.equipe_id === equipeId) {
    const n = turno === 'DIA' ? c.cm_dia : c.cm_noite
    if (n) conta.set(n, (conta.get(n) ?? 0) + 1)
  }
  return [...conta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/** Indicadores e pontos por equipe (dia + noite) e por contra-mestre (equipe × turno), ordenados por pontos. */
export function placar(b: Base): { equipes: Indicadores[]; contraMestres: Indicadores[] } {
  const equipes = b.equipes.filter((e) => b.celulas.some((c) => c.equipe_id === e.id && c.tipo === 'producao' && c.ativo))
  const celDaEquipe = new Map(equipes.map((e) => [e.id, new Set(b.celulas.filter((c) => c.equipe_id === e.id).map((c) => c.id))]))
  const res = (turno: Turno | null) => resumir({
    periodo: { de: b.de, ate: b.ate, turno }, agora: b.agora, cfg: b.cfg, celulas: b.celulas, equipes: b.equipes,
    colaboradores: b.colaboradores, presencas: b.presencas, postos: b.postos, apontamentos: b.apontamentos,
    paradas: b.paradas, estados: [],
  })
  const resumos = { AMBOS: res(null), DIA: res('DIA'), NOITE: res('NOITE') }
  const noPeriodo = (d: string | null | undefined) => !!d && d >= b.de && d <= b.ate

  // apontamento que entregou cada peça (última etapa), para saber o turno e o prazo
  const entregas: { celula: string; turno: Turno | null; data: string; noPrazo: boolean }[] = []
  for (const e of b.estados) {
    if (!e.entregueEm || e.marcoZero) continue // marco zero não é entrega
    const ultima = e.peca.etapas[e.peca.etapas.length - 1].etapa
    const ap = b.apontamentos.find((a) => a.tipo === 'concluida' && a.serie === e.peca.serie && a.celula_id === e.peca.celula_id &&
      a.peca === e.peca.peca && a.etapa === ultima)
    const data = ap?.data_turno ?? partesLocais(new Date(e.entregueEm)).data
    if (!noPeriodo(data)) continue
    entregas.push({
      celula: e.peca.celula_id, turno: ap?.turno ?? null, data,
      // antecipada em cima da hora é cobrada pela data antiga
      noPrazo: !!e.peca.lineOn && partesLocais(new Date(e.entregueEm)).data <= prazoDaPeca(e.peca, b.cfg)!,
    })
  }

  const montar = (eq: Base['equipes'][number], turno: Turno | null): Indicadores => {
    const cels = celDaEquipe.get(eq.id)!
    const r = resumos[turno ?? 'AMBOS']
    const linha = r.equipes.find((x) => x.id === eq.id)
    const ents = entregas.filter((x) => cels.has(x.celula) && (!turno || x.turno === turno))
    const previstas = turno ? 0 : b.estados.filter((e) => cels.has(e.peca.celula_id) && noPeriodo(e.peca.lineOn)).length
    const aps = b.apontamentos.filter((a) => cels.has(a.celula_id) && noPeriodo(a.data_turno) && (!turno || a.turno === turno))
    const atrasos = aps.filter((a) => (a.minutos_atraso ?? 0) > 0)
    const pars = b.paradas.filter((p) => cels.has(p.celula_id) && noPeriodo(p.data_turno) && (!turno || p.turno === turno))
    const presentes = linha?.presentes ?? 0
    const faltas = linha?.faltas ?? 0
    const cm = turno ? cmDaEquipe(b.celulas, eq.id, turno) : null
    const base = {
      id: turno ? `${eq.id}|${turno}` : eq.id,
      equipeId: eq.id,
      turno,
      nome: turno ? primeiroNome(cm) : eq.nome,
      detalhe: turno ? `${eq.nome} · ${turno === 'DIA' ? 'dia' : 'noite'}` : (eq.contra_mestres ?? [cmDaEquipe(b.celulas, eq.id, 'DIA'), cmDaEquipe(b.celulas, eq.id, 'NOITE')].filter(Boolean).map(primeiroNome).join(' / ')),
      performance: linha?.performance ?? null,
      horasPadrao: linha?.horasPadrao ?? 0,
      horasDisponiveis: linha?.horasDisponiveis ?? 0,
      entregues: ents.length,
      noPrazo: ents.filter((x) => x.noPrazo).length,
      previstas,
      entregaPrazo: ents.length ? ents.filter((x) => x.noPrazo).length / ents.length : null,
      horasParadas: linha?.horasParadas ?? 0,
      paradas: pars.length,
      faltas,
      presentes,
      presenca: presentes + faltas > 0 ? presentes / (presentes + faltas) : null,
      horasAtraso: atrasos.reduce((s, a) => s + (a.minutos_atraso ?? 0), 0) / 60,
      atrasosSemMotivo: atrasos.filter((a) => !a.motivo_atraso).length,
    }
    return { ...base, ...pontuar(base, b.cfg.meta) }
  }

  const ordenar = (l: Indicadores[]) => l.sort((x, y) => y.pontos - x.pontos || (y.performance ?? 0) - (x.performance ?? 0))
  return {
    equipes: ordenar(equipes.map((e) => montar(e, null))),
    contraMestres: ordenar(equipes.flatMap((e) =>
      (['DIA', 'NOITE'] as const)
        .filter((t) => b.colaboradores.some((c) => c.ativo && c.turno === t && c.celula_id && celDaEquipe.get(e.id)!.has(c.celula_id)))
        .map((t) => montar(e, t)))),
  }
}

/** Mesmo intervalo de dias, imediatamente antes (para a seta de subiu/caiu). */
export function periodoAnterior(de: string, ate: string): { de: string; ate: string } {
  const n = Math.round((new Date(`${ate}T12:00:00Z`).getTime() - new Date(`${de}T12:00:00Z`).getTime()) / 86400000) + 1
  return { de: somarDias(de, -n), ate: somarDias(de, -1) }
}

// ---------------------------------------------------------------- ao vivo (turno atual)

export interface AoVivo {
  id: string // equipe|turno
  nome: string
  detalhe: string
  ritmo: number | null // realizado ÷ esperado até agora
  feitas: number // horas-padrão no turno até agora
  esperadas: number // horas-padrão esperadas até agora (meta × disponíveis × fração do turno)
  semApontar: { celula: string; minutos: number }[] // células da equipe e há quanto tempo (de turno) não apontam
  paradasAbertas: number
  faltas: number
}

/**
 * Ritmo do turno atual por contra-mestre: horas-padrão feitas até agora contra as esperadas até agora
 * (horas disponíveis × meta × fração do turno já decorrida em horas de turno).
 */
export function aoVivo(b: Base & { turno: Turno; data: string }): AoVivo[] {
  const r = resumir({
    periodo: { de: b.data, ate: b.data, turno: b.turno }, agora: b.agora, cfg: b.cfg, celulas: b.celulas, equipes: b.equipes,
    colaboradores: b.colaboradores, presencas: b.presencas, postos: b.postos, apontamentos: b.apontamentos, paradas: b.paradas, estados: [],
  })
  const vd = b.cfg.virada_dia.slice(0, 5)
  const vn = b.cfg.virada_noite.slice(0, 5)
  const ini = new Date(`${b.data}T${b.turno === 'DIA' ? vd : vn}:00-03:00`)
  const fim = new Date(`${b.turno === 'DIA' ? b.data : somarDias(b.data, 1)}T${b.turno === 'DIA' ? vn : vd}:00-03:00`)
  const out: AoVivo[] = []
  for (const eq of r.equipes) {
    if (eq.id === 'sem-equipe' || eq.horasDisponiveis === 0) continue
    const cel0 = eq.celulas[0]?.id ?? ''
    const total = minutosProdutivos(ini, fim, b.cfg, cel0, true)
    const decorrido = minutosProdutivos(ini, b.agora < fim ? b.agora : fim, b.cfg, cel0, true)
    const fracao = total > 0 ? decorrido / total : 0
    const esperadas = eq.horasDisponiveis * b.cfg.meta * fracao
    const semApontar = eq.celulas.filter((c) => c.horasDisponiveis > 0).map((c) => {
      const ult = b.apontamentos.filter((a) => a.celula_id === c.id && a.data_turno === b.data && a.turno === b.turno)
        .reduce((m, a) => Math.max(m, new Date(a.em).getTime()), ini.getTime())
      return { celula: c.nome, minutos: minutosProdutivos(new Date(ult), b.agora, b.cfg, c.id, true) }
    }).sort((x, y) => y.minutos - x.minutos)
    const cm = cmDaEquipe(b.celulas, eq.id, b.turno)
    out.push({
      id: `${eq.id}|${b.turno}`,
      nome: primeiroNome(cm),
      detalhe: eq.nome,
      ritmo: esperadas > 0.05 ? eq.horasPadrao / esperadas : null,
      feitas: eq.horasPadrao,
      esperadas,
      semApontar,
      paradasAbertas: eq.paradasAbertas,
      faltas: eq.faltas,
    })
  }
  return out.sort((x, y) => (y.ritmo ?? -1) - (x.ritmo ?? -1))
}
