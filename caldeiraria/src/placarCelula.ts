// Placar da Célula (TV da área): performance do turno por célula, peças do turno, turno anterior e semana.
// Usa o mesmo cálculo do topo da tela do líder (feito ÷ plano até agora do turno).
import {
  type Apontamento, type Celula, type Colaborador, type Config, type Equipe, type EstadoPeca, type Parada, type Posto,
  type Presenca, type Turno, celulaTemNoite, minutosProdutivos, partesLocais, resumir, somarDias,
} from './calculo'

export interface BasePlacar {
  agora: Date
  cfg: Config
  celulas: (Celula & { cm_dia: string | null; cm_noite: string | null })[]
  equipes: Equipe[]
  colaboradores: Colaborador[]
  presencas: Presenca[]
  postos: Posto[]
  apontamentos: Apontamento[]
  paradas: Parada[]
  estados: EstadoPeca[]
}

export interface TurnoRef { data: string; turno: Turno }

export interface FeitoPlano { feito: number; plano: number }

/** Início e fim do turno (horário de Brasília). */
export function janelaDoTurno(cfg: Pick<Config, 'virada_dia' | 'virada_noite'>, data: string, turno: Turno) {
  const vd = cfg.virada_dia.slice(0, 5), vn = cfg.virada_noite.slice(0, 5)
  const ini = new Date(`${data}T${turno === 'DIA' ? vd : vn}:00-03:00`)
  const fim = new Date(`${turno === 'DIA' ? data : somarDias(data, 1)}T${turno === 'DIA' ? vn : vd}:00-03:00`)
  return { ini, fim }
}

/**
 * Feito (horas-padrão) e plano até agora de cada célula num turno — a mesma conta do topo da tela do líder:
 * plano = horas disponíveis × meta × (minutos produtivos decorridos ÷ minutos produtivos do turno).
 * Turno já encerrado: o plano é o do turno inteiro.
 */
export function feitoPlanoDoTurno(b: BasePlacar, data: string, turno: Turno): Map<string, FeitoPlano> {
  const r = resumir({
    periodo: { de: data, ate: data, turno }, agora: b.agora, cfg: b.cfg, celulas: b.celulas, equipes: b.equipes,
    colaboradores: b.colaboradores, presencas: b.presencas, postos: b.postos, apontamentos: b.apontamentos, paradas: b.paradas, estados: b.estados,
  })
  const { ini, fim } = janelaDoTurno(b.cfg, data, turno)
  const m = new Map<string, FeitoPlano>()
  for (const c of r.celulas) {
    const total = minutosProdutivos(ini, fim, b.cfg, c.id, true)
    const decorrido = b.agora <= ini ? 0 : minutosProdutivos(ini, b.agora < fim ? b.agora : fim, b.cfg, c.id, true)
    m.set(c.id, { feito: c.horasPadrao, plano: c.horasDisponiveis * b.cfg.meta * (total > 0 ? decorrido / total : 0) })
  }
  return m
}

/** Turno imediatamente antes (noite → dia do mesmo dia; dia → noite do dia anterior). */
export function turnoAntes(t: TurnoRef): TurnoRef {
  return t.turno === 'NOITE' ? { data: t.data, turno: 'DIA' } : { data: somarDias(t.data, -1), turno: 'NOITE' }
}

export const performance = (x: FeitoPlano | undefined) => (x && x.plano > 0.005 ? x.feito / x.plano : null)

/** Cache de feito/plano por turno, para não refazer a conta em cada cartão. */
export function criarCache(b: BasePlacar) {
  const cache = new Map<string, Map<string, FeitoPlano>>()
  return (t: TurnoRef) => {
    const k = `${t.data}|${t.turno}`
    let m = cache.get(k)
    if (!m) { m = feitoPlanoDoTurno(b, t.data, t.turno); cache.set(k, m) }
    return m
  }
}

/** Último turno trabalhado da célula antes de `t` (pula fim de semana, feriado e noite sem equipe). */
export function turnoAnteriorDaCelula(b: BasePlacar, fp: ReturnType<typeof criarCache>, celulaId: string, t: TurnoRef): TurnoRef | null {
  const temNoite = celulaTemNoite(b.colaboradores, celulaId)
  let x = turnoAntes(t)
  for (let i = 0; i < 30; i++, x = turnoAntes(x)) {
    if (x.turno === 'NOITE' && !temNoite) continue
    if ((fp(x).get(celulaId)?.plano ?? 0) > 0.005) return x
  }
  return null
}

/** Rótulo do turno anterior em relação ao atual: "Noite passada", "Dia anterior", "Turno do dia". */
export function rotuloAnterior(atual: TurnoRef, ant: TurnoRef): string {
  if (ant.turno === 'NOITE') return 'Noite passada'
  return ant.data === atual.data ? 'Turno do dia' : 'Dia anterior'
}

/**
 * Peças do turno: entregues no turno ÷ planejadas no turno.
 * Planejadas = peças da célula com line-on até o dia do turno ainda não entregues quando o turno começou,
 * mais as que foram entregues no turno (adiantadas também contam).
 */
export function pecasDoTurno(b: BasePlacar, entregaDe: Map<string, Apontamento>, celulaId: string, t: TurnoRef) {
  const { ini, fim } = janelaDoTurno(b.cfg, t.data, t.turno)
  let entregues = 0, planejadas = 0
  for (const e of b.estados) {
    if (e.peca.celula_id !== celulaId) continue
    // marco zero feito neste turno: a peça sai da conta (nem planejada, nem entregue)
    if (e.marcoZero && e.entregueEm && new Date(e.entregueEm) >= ini && new Date(e.entregueEm) < fim) continue
    const ap = e.entregueEm ? entregaDe.get(e.peca.chave) : undefined
    const noTurno = !!ap && ap.data_turno === t.data && ap.turno === t.turno
    if (noTurno) { entregues++; planejadas++; continue }
    if (e.peca.lineOn && e.peca.lineOn <= t.data && (!e.entregueEm || new Date(e.entregueEm) >= ini)) planejadas++
  }
  return { entregues, planejadas }
}

/** Apontamento da última etapa de cada peça entregue (serie|celula|peca). */
export function indexarEntregas(estados: EstadoPeca[], apontamentos: Apontamento[]): Map<string, Apontamento> {
  const ultimaDe = new Map<string, number>()
  for (const e of estados) if (e.entregueEm) ultimaDe.set(e.peca.chave, e.peca.etapas[e.peca.etapas.length - 1].etapa)
  const m = new Map<string, Apontamento>()
  for (const a of apontamentos) {
    if (a.tipo !== 'concluida') continue
    const k = `${a.serie}|${a.celula_id}|${a.peca}`
    if (ultimaDe.get(k) === a.etapa) m.set(k, a)
  }
  return m
}

/** Parada aberta mais antiga da célula. */
export function paradaAberta(paradas: Parada[], celulaId: string): Parada | null {
  let p: Parada | null = null
  for (const x of paradas) if (!x.fim && x.celula_id === celulaId && (!p || x.inicio < p.inicio)) p = x
  return p
}

/** Turnos da semana (segunda até o turno atual), na ordem. */
export function turnosDaSemana(atual: TurnoRef): TurnoRef[] {
  const ds = new Date(`${atual.data}T12:00:00-03:00`).getUTCDay() // 0 = domingo
  const seg = somarDias(atual.data, -((ds + 6) % 7))
  const r: TurnoRef[] = []
  for (let d = seg; d <= atual.data; d = somarDias(d, 1)) {
    r.push({ data: d, turno: 'DIA' })
    if (d < atual.data || atual.turno === 'NOITE') r.push({ data: d, turno: 'NOITE' })
  }
  return r
}

export const hojeDe = (agora: Date) => partesLocais(agora).data
