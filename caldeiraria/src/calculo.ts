// Cálculos da caldeiraria. Funções puras: recebem os dados já carregados e devolvem números.
// Tudo que o painel e o celular mostram de performance, atendimento e risco passa por aqui.

export type Turno = 'DIA' | 'NOITE'

export interface Config {
  horas_dia: number
  horas_noite: number
  meta: number
  virada_dia: string // 'HH:MM' ou 'HH:MM:SS'
  virada_noite: string
  feriados: string[] // 'AAAA-MM-DD'
  dias_extras: string[] // da planilha: valem para todas as células
  programados?: DiaProgramado[] // fim de semana/feriado programado no app
  periodos?: PeriodoTurno[] // aba TURNOS
}

/** Fim de semana ou feriado programado: só as células e o turno escolhidos trabalham. */
export interface DiaProgramado {
  id?: string
  data: string
  turno: Turno | null // null = dia e noite
  celulas: string[] // vazio = todas
  motivo?: string | null
}

/** A célula trabalha neste dia/turno por programação (planilha ou app)? Dias úteis não passam por aqui. */
export function diaProgramado(cfg: Pick<Config, 'programados'>, data: string, turno: Turno, celulaId: string): boolean {
  return (cfg.programados ?? []).some(
    (p) => p.data === data && (!p.turno || p.turno === turno) && (p.celulas.length === 0 || p.celulas.includes(celulaId)),
  )
}

export interface Celula {
  id: string
  nome: string
  equipe_id: string | null
  tipo: 'producao' | 'deck' | 'indiretos'
  ativo: boolean
  ordem: number
}

export interface Equipe {
  id: string
  nome: string
  ordem: number
}

export interface Colaborador {
  id: string
  nome: string
  celula_id: string | null
  turno: Turno
  ativo: boolean
  horas_liquidas: number | null
  posto_funcao: string | null
}

export interface Posto {
  id: string
  celula_id: string
  etapa: string
  nome: string
  so_faz: string[]
  nao_faz: string[]
  ativo: boolean
}

export interface TempoPadrao {
  celula_id: string
  peca: string
  modelo: string
  etapa: number
  operacao: string
  tipo: string
  minutos: number | null
  celula_mao_obra_id: string | null // quem faz a etapa (RAW -> Robôs); null = a própria célula
  ativo: boolean
}

export interface Serie {
  serie: string
  modelo: string
  line_on: string | null
  line_on_replanejado: string | null
  familia_maquina: string | null
  na_tripa: boolean | null
  replan_anterior?: string | null // data que valia antes da última mudança (migração 3)
  replan_mudou_em?: string | null
}

export interface Apontamento {
  id: string
  serie: string
  celula_id: string
  peca: string
  etapa: number
  tipo: 'concluida' | 'retrabalho'
  em: string
  turno: Turno | null
  data_turno: string | null
  minutos: number | null
  celula_mao_obra_id: string | null
  posto_id: string | null
}

export interface Presenca {
  data: string
  turno: Turno
  colaborador_id: string
  status: 'presente' | 'faltou' | 'remanejado'
  remanejado_para_posto: string | null
}

export interface Parada {
  id: string
  celula_id: string
  serie?: string | null // série parada (migração 4); sem a coluna, vem no início da observação
  peca?: string | null
  enquanto?: string | null // o que o operador faz enquanto parado; sem a coluna, vem no fim da observação
  posto_id: string | null
  motivo: string
  inicio: string
  fim: string | null
  data_turno: string | null
  turno: Turno | null
}

// ---------------------------------------------------------------- datas e turnos

const FUSO = 'America/Sao_Paulo'

/** Data e hora locais (São Paulo) de um instante, sem depender do fuso do aparelho. */
export function partesLocais(d: Date): { data: string; minutos: number; diaSemana: number } {
  // Brasília é UTC−3 fixo (sem horário de verão desde 2019): conta direta, bem mais rápida que o Intl
  const t = d.getTime()
  if (Number.isFinite(t)) {
    const x = new Date(t - 3 * 3600000)
    return { data: x.toISOString().slice(0, 10), minutos: x.getUTCHours() * 60 + x.getUTCMinutes(), diaSemana: x.getUTCDay() }
  }
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  const dias: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  return {
    data: `${p.year}-${p.month}-${p.day}`,
    minutos: Number(p.hour) * 60 + Number(p.minute),
    diaSemana: dias[p.weekday as string] ?? 0,
  }
}

function hhmm(v: string): number {
  const [h, m] = v.split(':').map(Number)
  return h * 60 + (m || 0)
}

export function somarDias(data: string, n: number): string {
  const d = new Date(`${data}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function diaSemanaDe(data: string): number {
  return new Date(`${data}T12:00:00Z`).getUTCDay()
}

/** Turno e data do turno de um instante (mesma regra do banco: noite pertence à data em que começou). */
export function turnoDe(em: Date, cfg: Pick<Config, 'virada_dia' | 'virada_noite'>): { turno: Turno; data: string } {
  const { data, minutos } = partesLocais(em)
  const vd = hhmm(cfg.virada_dia)
  const vn = hhmm(cfg.virada_noite)
  if (minutos >= vd && minutos < vn) return { turno: 'DIA', data }
  if (minutos >= vn) return { turno: 'NOITE', data }
  return { turno: 'NOITE', data: somarDias(data, -1) }
}

export function ehDiaUtil(data: string, cfg: Pick<Config, 'feriados' | 'dias_extras'>): boolean {
  if (cfg.feriados.includes(data)) return false
  if (cfg.dias_extras.includes(data)) return true
  const ds = diaSemanaDe(data)
  return ds !== 0 && ds !== 6
}

/** Próximo dia útil depois de `data`. */
export function proximoDiaUtil(data: string, cfg: Pick<Config, 'feriados' | 'dias_extras'>): string {
  let d = somarDias(data, 1)
  for (let i = 0; i < 15 && !ehDiaUtil(d, cfg); i++) d = somarDias(d, 1)
  return d
}

/** Dia útil imediatamente antes de `data`. */
export function diaUtilAnterior(data: string, cfg: Pick<Config, 'feriados' | 'dias_extras'>): string {
  let d = somarDias(data, -1)
  for (let i = 0; i < 15 && !ehDiaUtil(d, cfg); i++) d = somarDias(d, -1)
  return d
}

/**
 * Prazo para cobrar a entrega: o replan (ou line-on). Se a máquina foi antecipada em cima da hora
 * (mudou no dia útil anterior à nova data, ou depois), cobra pela data antiga.
 */
export function prazoDaPeca(p: Pick<Peca, 'lineOn' | 'anterior' | 'mudouEm'>, cfg: Pick<Config, 'feriados' | 'dias_extras'>): string | null {
  if (!p.lineOn) return null
  if (p.anterior && p.mudouEm && p.anterior > p.lineOn) {
    const mudou = partesLocais(new Date(p.mudouEm)).data
    if (mudou >= diaUtilAnterior(p.lineOn, cfg)) return p.anterior
  }
  return p.lineOn
}

/** Dias úteis entre duas datas, inclusive. */
export function diasUteis(de: string, ate: string, cfg: Pick<Config, 'feriados' | 'dias_extras'>): string[] {
  const out: string[] = []
  for (let d = de; d <= ate; d = somarDias(d, 1)) if (ehDiaUtil(d, cfg)) out.push(d)
  return out
}

// ---------------------------------------------------------------- restrição de posto

/** O posto pode fazer este modelo? "Só faz" e "não faz" valem por parte do código (PC500 vale para PC500LC-10M0). */
export function postoFazModelo(posto: Pick<Posto, 'so_faz' | 'nao_faz'>, modelo: string): boolean {
  const m = modelo.toUpperCase().replace(/\s+/g, '')
  const casa = (r: string) => r.trim() !== '' && m.includes(r.toUpperCase().replace(/\s+/g, ''))
  const so = posto.so_faz.filter((x) => x && x.trim())
  if (so.length && !so.some(casa)) return false
  if (posto.nao_faz.some(casa)) return false
  return true
}

// ---------------------------------------------------------------- roteiro e entregas

export interface Peca {
  chave: string // serie|celula|peca
  serie: string
  modelo: string
  celula_id: string
  peca: string
  etapas: TempoPadrao[] // em ordem
  lineOn: string | null // replanejado quando houver
  anterior: string | null // replan anterior (antecipada se anterior > lineOn, adiada se <)
  mudouEm: string | null
}

/** Line-on que vale: o replanejado quando houver. */
export function lineOnEfetivo(s: Pick<Serie, 'line_on' | 'line_on_replanejado'>): string | null {
  return s.line_on_replanejado ?? s.line_on
}

/** Índice do tempo padrão por modelo (só linhas ativas). */
export function indexarTempos(tempos: TempoPadrao[]): Map<string, TempoPadrao[]> {
  const porModelo = new Map<string, TempoPadrao[]>()
  for (const t of tempos) {
    if (!t.ativo) continue
    const l = porModelo.get(t.modelo) ?? []
    l.push(t)
    porModelo.set(t.modelo, l)
  }
  return porModelo
}

/** Peças que cada série da tripa gera: uma por (célula, peça) que tem tempo padrão para o modelo. */
export function pecasDaTripa(series: Serie[], tempos: TempoPadrao[]): Peca[] {
  const porModelo = indexarTempos(tempos)
  const out: Peca[] = []
  for (const s of series) {
    const linhas = porModelo.get(s.modelo)
    if (!linhas) continue
    const grupos = new Map<string, TempoPadrao[]>()
    for (const t of linhas) {
      const k = `${t.celula_id}|${t.peca}`
      const g = grupos.get(k) ?? []
      g.push(t)
      grupos.set(k, g)
    }
    for (const [k, etapas] of grupos) {
      etapas.sort((a, b) => a.etapa - b.etapa)
      out.push({
        chave: `${s.serie}|${k}`,
        serie: s.serie,
        modelo: s.modelo,
        celula_id: etapas[0].celula_id,
        peca: etapas[0].peca,
        etapas,
        lineOn: lineOnEfetivo(s),
        anterior: s.replan_anterior ?? null,
        mudouEm: s.replan_mudou_em ?? null,
      })
    }
  }
  return out
}

export type Situacao = 'entregue' | 'andamento' | 'pendente' | 'atrasada'

export interface EstadoPeca {
  peca: Peca
  feitas: Set<number> // etapas concluídas
  entregueEm: string | null // instante da conclusão da última etapa (kuraire)
  proxima: TempoPadrao | null // próxima etapa a fazer
  situacao: Situacao
  /** Marcada como OK no marco zero (sem apontamento): conta como entregue, mas não como entrega do turno. */
  marcoZero?: boolean
}

/** Índice de apontamentos concluídos: serie|celula|peca -> etapa -> apontamento. */
export function indexarConcluidas(aps: Apontamento[]): Map<string, Map<number, Apontamento>> {
  const idx = new Map<string, Map<number, Apontamento>>()
  for (const a of aps) {
    if (a.tipo !== 'concluida') continue
    const k = `${a.serie}|${a.celula_id}|${a.peca}`
    const m = idx.get(k) ?? new Map<number, Apontamento>()
    m.set(a.etapa, a)
    idx.set(k, m)
  }
  return idx
}

/** Peça entregue (kuraire) = última etapa da célula concluída para aquela série. */
export function estadoDaPeca(p: Peca, concl: Map<string, Map<number, Apontamento>>, hoje: string, marco?: Map<string, string>): EstadoPeca {
  const m = concl.get(p.chave)
  const feitas = new Set<number>(m ? [...m.keys()] : [])
  const ultima = p.etapas[p.etapas.length - 1]
  const entregueEm = m?.get(ultima.etapa)?.em ?? null
  // marco zero: peça atrasada marcada como OK pelo administrador (só vale se ainda não foi entregue de verdade)
  const marcoEm = entregueEm ? undefined : marco?.get(p.chave)
  if (marcoEm) return { peca: p, feitas: new Set(p.etapas.map((e) => e.etapa)), entregueEm: marcoEm, proxima: null, situacao: 'entregue', marcoZero: true }
  const proxima = entregueEm ? null : p.etapas.find((e) => !feitas.has(e.etapa)) ?? null
  let situacao: Situacao
  if (entregueEm) situacao = 'entregue'
  else if (p.lineOn && p.lineOn < hoje) situacao = 'atrasada'
  else if (feitas.size > 0) situacao = 'andamento'
  else situacao = 'pendente'
  return { peca: p, feitas, entregueEm, proxima, situacao }
}

/** Próximas peças para um posto: ordem do line-on, respeitando restrições e a sequência de etapas. */
export function filaDoPosto(
  estados: EstadoPeca[],
  celulaId: string,
  etapaNome: string,
  posto: Pick<Posto, 'so_faz' | 'nao_faz'> | null,
): EstadoPeca[] {
  return estados
    .filter((e) => e.peca.celula_id === celulaId && e.proxima && e.proxima.operacao === etapaNome)
    .filter((e) => !posto || postoFazModelo(posto, e.peca.modelo))
    .sort((a, b) =>
      (a.peca.lineOn ?? '9999').localeCompare(b.peca.lineOn ?? '9999') || a.peca.serie.localeCompare(b.peca.serie),
    )
}

// ---------------------------------------------------------------- capacidade e performance

export function horasDoTurno(cfg: Pick<Config, 'horas_dia' | 'horas_noite'>, turno: Turno): number {
  return turno === 'DIA' ? cfg.horas_dia : cfg.horas_noite
}

/** Colaboradores que contam na capacidade: ativo e de célula que não é INDIRETOS. */
export function contaNaCapacidade(c: Colaborador, celulas: Map<string, Celula>): boolean {
  if (!c.ativo || !c.celula_id) return false
  const cel = celulas.get(c.celula_id)
  return !!cel && cel.tipo !== 'indiretos'
}

/**
 * Horas disponíveis por célula num turno de uma data.
 * Presença sem registro = presente. Faltou = sai. Remanejado = conta na célula do posto de destino.
 */
export function horasDisponiveis(
  data: string,
  turno: Turno,
  colaboradores: Colaborador[],
  presencas: Presenca[],
  postos: Map<string, Posto>,
  celulas: Map<string, Celula>,
  cfg: Pick<Config, 'horas_dia' | 'horas_noite'>,
): Map<string, { horas: number; presentes: number; faltas: number }> {
  const doTurno = new Map<string, Presenca>()
  for (const p of presencas) if (p.data === data && p.turno === turno) doTurno.set(p.colaborador_id, p)
  const out = new Map<string, { horas: number; presentes: number; faltas: number }>()
  const soma = (cel: string, h: number, presente: boolean) => {
    const o = out.get(cel) ?? { horas: 0, presentes: 0, faltas: 0 }
    if (presente) {
      o.horas += h
      o.presentes += 1
    } else o.faltas += 1
    out.set(cel, o)
  }
  for (const c of colaboradores) {
    if (c.turno !== turno || !contaNaCapacidade(c, celulas)) continue
    const h = c.horas_liquidas ?? horasDoTurno(cfg, turno)
    const p = doTurno.get(c.id)
    if (!p || p.status === 'presente') soma(c.celula_id!, h, true)
    else if (p.status === 'faltou') soma(c.celula_id!, h, false)
    else {
      const destino = p.remanejado_para_posto ? postos.get(p.remanejado_para_posto)?.celula_id : undefined
      const alvo = destino && celulas.get(destino)?.tipo !== 'indiretos' ? destino : c.celula_id!
      soma(alvo, h, true)
    }
  }
  return out
}

export type Cor = 'verde' | 'amarelo' | 'vermelho' | 'neutro'

export function corDaPerformance(perf: number | null, meta: number): Cor {
  if (perf == null || !Number.isFinite(perf)) return 'neutro'
  if (perf >= meta) return 'verde'
  if (perf >= 0.7) return 'amarelo'
  return 'vermelho'
}

export interface Periodo {
  de: string // data do turno inicial (inclusive)
  ate: string // data do turno final (inclusive)
  turno: Turno | null // null = dia + noite
}

export interface Linha {
  id: string
  nome: string
  horasPadrao: number
  horasDisponiveis: number
  performance: number | null
  planejadas: number
  entregues: number
  atendimento: number | null
  presentes: number
  faltas: number
  horasParadas: number
  paradasAbertas: number
  risco: number
  cor: Cor
}

export interface Resumo {
  celulas: Linha[]
  equipes: (Linha & { celulas: Linha[] })[]
  total: Linha
  risco: EstadoPeca[]
}

function linhaVazia(id: string, nome: string): Linha {
  return {
    id, nome, horasPadrao: 0, horasDisponiveis: 0, performance: null, planejadas: 0, entregues: 0,
    atendimento: null, presentes: 0, faltas: 0, horasParadas: 0, paradasAbertas: 0, risco: 0, cor: 'neutro',
  }
}

function fechar(l: Linha, meta: number): Linha {
  l.performance = l.horasDisponiveis > 0 ? l.horasPadrao / l.horasDisponiveis : null
  l.atendimento = l.planejadas > 0 ? l.entregues / l.planejadas : null
  l.cor = corDaPerformance(l.performance, meta)
  return l
}

function somar(a: Linha, b: Linha) {
  a.horasPadrao += b.horasPadrao
  a.horasDisponiveis += b.horasDisponiveis
  a.planejadas += b.planejadas
  a.entregues += b.entregues
  a.presentes += b.presentes
  a.faltas += b.faltas
  a.horasParadas += b.horasParadas
  a.paradasAbertas += b.paradasAbertas
  a.risco += b.risco
}

/**
 * Minutos de uma parada (aberta conta até agora). Com `cfg`, conta só as horas de turno
 * (inclusive hora extra): troca de turno, almoço, janta e fim de semana não programado não contam.
 */
export function minutosParados(
  p: Pick<Parada, 'inicio' | 'fim' | 'celula_id'>, agora: Date,
  cfg?: Pick<Config, 'feriados' | 'dias_extras' | 'programados'> & { periodos?: PeriodoTurno[] }, temNoite = true,
): number {
  const ini = new Date(p.inicio)
  const fim = p.fim ? new Date(p.fim) : agora
  if (fim <= ini) return 0
  if (!cfg) return (fim.getTime() - ini.getTime()) / 60000
  return minutosProdutivos(ini, fim, cfg, p.celula_id, temNoite, true)
}

/** A célula tem gente no turno da noite? (a noite só conta para quem trabalha nela) */
export function celulaTemNoite(colaboradores: Pick<Colaborador, 'ativo' | 'turno' | 'celula_id'>[], celulaId: string): boolean {
  return colaboradores.some((c) => c.ativo && c.turno === 'NOITE' && c.celula_id === celulaId)
}

/**
 * Resumo por célula e por equipe.
 * - Horas-padrão = soma dos minutos de tempo padrão das etapas concluídas no período ÷ 60,
 *   creditadas à célula da mão de obra da etapa.
 * - Horas disponíveis = presentes × horas líquidas do turno, em cada dia útil (e turno) do período até hoje.
 * - Performance = horas-padrão ÷ horas disponíveis. Paradas não descontam: aparecem ao lado.
 * - Atendimento = peças entregues ÷ peças com line-on (ou replanejado) até a data final.
 * - Risco = peça não entregue com line-on em até 1 dia útil.
 */
export function resumir(args: {
  periodo: Periodo
  agora: Date
  cfg: Config
  celulas: Celula[]
  equipes: Equipe[]
  colaboradores: Colaborador[]
  presencas: Presenca[]
  postos: Posto[]
  apontamentos: Apontamento[]
  paradas: Parada[]
  estados: EstadoPeca[]
}): Resumo {
  const { periodo, agora, cfg } = args
  const hoje = partesLocais(agora).data
  const mapaCel = new Map(args.celulas.map((c) => [c.id, c]))
  const mapaPosto = new Map(args.postos.map((p) => [p.id, p]))
  const linhas = new Map<string, Linha>()
  const linha = (id: string) => {
    let l = linhas.get(id)
    if (!l) {
      l = linhaVazia(id, mapaCel.get(id)?.nome ?? '?')
      linhas.set(id, l)
    }
    return l
  }
  const turnos: Turno[] = periodo.turno ? [periodo.turno] : ['DIA', 'NOITE']
  const noPeriodo = (data: string | null, turno: Turno | null) =>
    !!data && data >= periodo.de && data <= periodo.ate && (!periodo.turno || turno === periodo.turno)

  // horas-padrão produzidas: vão para a célula da mão de obra (RAW -> Robôs, usinagem -> Usinagem)
  for (const a of args.apontamentos) {
    if (a.tipo !== 'concluida' || !noPeriodo(a.data_turno, a.turno)) continue
    linha(a.celula_mao_obra_id ?? a.celula_id).horasPadrao += (a.minutos ?? 0) / 60
  }

  // horas disponíveis: dias úteis do período até hoje. Fim de semana/feriado só conta para a célula e o
  // turno programados, ou onde houve apontamento/presença registrada (trabalhou sem programar).
  const ultimo = periodo.ate < hoje ? periodo.ate : hoje
  const trabalhados = new Set<string>()
  for (const a of args.apontamentos) if (a.data_turno && a.turno) {
    trabalhados.add(`${a.data_turno}|${a.turno}|${a.celula_id}`)
    if (a.celula_mao_obra_id) trabalhados.add(`${a.data_turno}|${a.turno}|${a.celula_mao_obra_id}`)
  }
  const colabCel = new Map(args.colaboradores.map((c) => [c.id, c.celula_id]))
  for (const p of args.presencas) {
    const destino = p.remanejado_para_posto ? mapaPosto.get(p.remanejado_para_posto)?.celula_id : colabCel.get(p.colaborador_id)
    if (destino) trabalhados.add(`${p.data}|${p.turno}|${destino}`)
  }
  for (let d = periodo.de; d <= ultimo; d = somarDias(d, 1)) {
    const util = ehDiaUtil(d, cfg)
    for (const t of turnos) {
      const disp = horasDisponiveis(d, t, args.colaboradores, args.presencas, mapaPosto, mapaCel, cfg)
      for (const [cel, v] of disp) {
        if (!util && !diaProgramado(cfg, d, t, cel) && !trabalhados.has(`${d}|${t}|${cel}`)) continue
        const l = linha(cel)
        l.horasDisponiveis += v.horas
        l.presentes += v.presentes
        l.faltas += v.faltas
      }
    }
  }

  // paradas
  for (const p of args.paradas) {
    if (!noPeriodo(p.data_turno, p.turno) && p.fim) continue
    const l = linha(p.celula_id)
    if (noPeriodo(p.data_turno, p.turno)) l.horasParadas += minutosParados(p, agora, cfg, celulaTemNoite(args.colaboradores, p.celula_id)) / 60
    if (!p.fim) l.paradasAbertas += 1
  }

  // atendimento do plano e risco
  const limiteRisco = proximoDiaUtil(hoje, cfg)
  const risco: EstadoPeca[] = []
  for (const e of args.estados) {
    const l = linha(e.peca.celula_id)
    if (e.peca.lineOn && e.peca.lineOn <= periodo.ate) {
      l.planejadas += 1
      if (e.entregueEm && partesLocais(new Date(e.entregueEm)).data <= periodo.ate) l.entregues += 1
    }
    if (!e.entregueEm && e.peca.lineOn && e.peca.lineOn <= limiteRisco) {
      l.risco += 1
      risco.push(e)
    }
  }
  risco.sort((a, b) => (a.peca.lineOn ?? '').localeCompare(b.peca.lineOn ?? ''))

  // só células de produção aparecem nas tabelas
  const celulasProd = args.celulas
    .filter((c) => c.tipo === 'producao' && c.ativo)
    .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
  const celLinhas = celulasProd.map((c) => fechar(linha(c.id), cfg.meta))

  const equipes = [...args.equipes].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
  const eqLinhas = equipes
    .map((eq) => {
      const l = { ...linhaVazia(eq.id, eq.nome), celulas: [] as Linha[] }
      for (const c of celulasProd) if (c.equipe_id === eq.id) {
        const lc = linha(c.id)
        l.celulas.push(lc)
        somar(l, lc)
      }
      return Object.assign(fechar(l, cfg.meta), { celulas: l.celulas })
    })
    .filter((e) => e.celulas.length > 0)
  const semEquipe = celulasProd.filter((c) => !c.equipe_id || !equipes.some((e) => e.id === c.equipe_id))
  if (semEquipe.length) {
    const l = { ...linhaVazia('sem-equipe', 'Sem equipe'), celulas: [] as Linha[] }
    for (const c of semEquipe) {
      const lc = linha(c.id)
      l.celulas.push(lc)
      somar(l, lc)
    }
    eqLinhas.push(Object.assign(fechar(l, cfg.meta), { celulas: l.celulas }))
  }

  const total = linhaVazia('total', 'Total')
  for (const l of celLinhas) somar(total, l)
  fechar(total, cfg.meta)

  return { celulas: celLinhas, equipes: eqLinhas, total, risco }
}

// ---------------------------------------------------------------- tempo produtivo, previsto e atraso

export interface PeriodoTurno {
  periodo?: string
  inicio: string // 'HH:MM'
  fim: string
  turno: string // 'DIA' | 'NOITE'
  tipo?: string // 'Normal' | 'HE dia' | ...
  dia_seguinte?: boolean
}

/** Períodos produtivos padrão (aba TURNOS), usados se a planilha não trouxer. */
export const PERIODOS_PADRAO: PeriodoTurno[] = [
  { inicio: '07:30', fim: '12:00', turno: 'DIA', tipo: 'Normal' },
  { inicio: '13:00', fim: '16:30', turno: 'DIA', tipo: 'Normal' },
  { inicio: '20:40', fim: '00:00', turno: 'NOITE', tipo: 'Normal' },
  { inicio: '01:00', fim: '05:40', turno: 'NOITE', tipo: 'Normal', dia_seguinte: true },
]
/** Hora extra padrão (aba TURNOS): entra só na contagem de paradas. */
export const PERIODOS_HE_PADRAO: PeriodoTurno[] = [
  { inicio: '16:30', fim: '18:30', turno: 'DIA', tipo: 'HE dia' },
  { inicio: '18:40', fim: '20:40', turno: 'NOITE', tipo: 'HE noite' },
]

const MIN = 60000
// São Paulo não tem horário de verão desde 2019: -03:00 fixo.
const instante = (data: string, hhmm: string) => new Date(`${data}T${hhmm.slice(0, 5)}:00-03:00`).getTime()

/**
 * Janelas produtivas (início, fim em ms) entre dois instantes, para uma célula.
 * Conta só períodos "Normal" (hora extra varia por dia e não entra no padrão), só nos dias úteis
 * ou programados, e o turno da noite só se a célula tem gente na noite.
 */
export function janelasProdutivas(
  de: number, ate: number,
  cfg: Pick<Config, 'feriados' | 'dias_extras' | 'programados'> & { periodos?: PeriodoTurno[] },
  celulaId: string, temNoite: boolean, incluirHoraExtra = false,
): [number, number][] {
  const todos = cfg.periodos?.length ? cfg.periodos : [...PERIODOS_PADRAO, ...PERIODOS_HE_PADRAO]
  const periodos = todos.filter((p) => incluirHoraExtra || !p.tipo || /normal/i.test(p.tipo))
  const out: [number, number][] = []
  let dia = somarDias(partesLocais(new Date(de)).data, -1)
  const ultimo = partesLocais(new Date(ate)).data
  for (let i = 0; dia <= ultimo && i < 400; i++, dia = somarDias(dia, 1)) {
    const util = ehDiaUtil(dia, cfg)
    for (const p of periodos) {
      const turno = (p.turno || '').toUpperCase().startsWith('NOIT') ? 'NOITE' : 'DIA'
      if (turno === 'NOITE' && !temNoite) continue
      if (!util && !diaProgramado(cfg, dia, turno, celulaId)) continue
      // o período "começa no dia seguinte" pertence ao turno da noite que começou em `dia`
      const base = p.dia_seguinte ? somarDias(dia, 1) : dia
      const ini = instante(base, p.inicio)
      let fim = instante(base, p.fim)
      if (fim <= ini) fim += 24 * 60 * MIN
      const a = Math.max(ini, de)
      const b = Math.min(fim, ate)
      if (b > a) out.push([a, b])
    }
  }
  return out.sort((x, y) => x[0] - y[0])
}

/** Minutos produtivos entre dois instantes (hora extra só se pedido, como nas paradas). */
export function minutosProdutivos(de: Date, ate: Date, cfg: Parameters<typeof janelasProdutivas>[2], celulaId: string, temNoite: boolean, incluirHoraExtra = false): number {
  if (ate <= de) return 0
  // janelas que se sobrepõem (períodos sobrepostos na planilha) contam uma vez só
  let total = 0
  let ate0 = -Infinity
  for (const [a, b] of janelasProdutivas(de.getTime(), ate.getTime(), cfg, celulaId, temNoite, incluirHoraExtra)) {
    const ini = Math.max(a, ate0)
    if (b > ini) total += (b - ini) / MIN
    ate0 = Math.max(ate0, b)
  }
  return total
}

/** Instante em que se completam `minutos` produtivos a partir de `de`. */
export function somarMinutosProdutivos(de: Date, minutos: number, cfg: Parameters<typeof janelasProdutivas>[2], celulaId: string, temNoite: boolean): Date {
  let resta = minutos
  let ini = de.getTime()
  for (let semana = 0; semana < 8; semana++) {
    const fimBusca = ini + 7 * 24 * 60 * MIN
    for (const [a, b] of janelasProdutivas(ini, fimBusca, cfg, celulaId, temNoite)) {
      const dur = (b - a) / MIN
      if (dur >= resta) return new Date(a + resta * MIN)
      resta -= dur
    }
    ini = fimBusca
  }
  return new Date(ini)
}

/**
 * De onde a etapa começa a contar: o mais tarde entre o fim da etapa anterior desta peça e o
 * k-ésimo fim mais recente da mesma operação na célula (k = postos dessa etapa: o posto estava
 * ocupado com a peça anterior). Sem nenhum dos dois, não há previsto.
 */
/** Apontamentos concluídos indexados por peça e por operação da célula (para o previsto de muitas peças de uma vez). */
export interface IndiceApontamentos {
  porPeca: Map<string, Apontamento[]> // serie|celula|peca
  porOperacao: Map<string, number[]> // celula|operação -> instantes, do mais recente para o mais antigo
}
export function indexarApontamentos(aps: Apontamento[]): IndiceApontamentos {
  const porPeca = new Map<string, Apontamento[]>()
  const porOperacao = new Map<string, number[]>()
  for (const a of aps) {
    if (a.tipo !== 'concluida') continue
    const k = `${a.serie}|${a.celula_id}|${a.peca}`
    const l = porPeca.get(k)
    if (l) l.push(a)
    else porPeca.set(k, [a])
    const op = (a as { operacao?: string | null }).operacao
    if (op != null) {
      const ko = `${a.celula_id}|${op}`
      const t = porOperacao.get(ko)
      if (t) t.push(new Date(a.em).getTime())
      else porOperacao.set(ko, [new Date(a.em).getTime()])
    }
  }
  for (const t of porOperacao.values()) t.sort((x, y) => y - x)
  return { porPeca, porOperacao }
}

export function inicioDaEtapa(
  e: EstadoPeca, apontamentos: Apontamento[], postosNaEtapa: number, antesDe: Date, idx?: IndiceApontamentos,
): Date | null {
  if (!e.proxima) return null
  const etapa = e.proxima.etapa
  let ref: number | null = null
  const anteriores = (idx ? idx.porPeca.get(`${e.peca.serie}|${e.peca.celula_id}|${e.peca.peca}`) ?? [] : apontamentos)
    .filter((a) => a.tipo === 'concluida' && a.serie === e.peca.serie && a.celula_id === e.peca.celula_id && a.peca === e.peca.peca && a.etapa < etapa)
  for (const a of anteriores) ref = Math.max(ref ?? 0, new Date(a.em).getTime())
  const op = e.proxima.operacao
  const ate = antesDe.getTime()
  const mesmos = idx
    ? (idx.porOperacao.get(`${e.peca.celula_id}|${op}`) ?? []).filter((t) => t <= ate)
    : apontamentos
      .filter((a) => a.tipo === 'concluida' && a.celula_id === e.peca.celula_id && (a as { operacao?: string | null }).operacao === op &&
        new Date(a.em).getTime() <= ate)
      .map((a) => new Date(a.em).getTime())
      .sort((x, y) => y - x)
  const k = Math.max(1, postosNaEtapa)
  if (mesmos.length >= k) ref = Math.max(ref ?? 0, mesmos[k - 1])
  return ref == null ? null : new Date(ref)
}

/** Tolerância antes de pedir motivo: 10% do padrão, no mínimo 10 min. */
export const toleranciaAtraso = (padrao: number) => Math.max(10, padrao * 0.1)

// ---------------------------------------------------------------- prioridade do replan

export type Prioridade = 'atrasada' | 'hoje' | 'proximo' | null

/** Peça que precisa sair primeiro: atrasada, do replan de hoje ou do próximo dia útil. */
export function prioridadeDa(e: Pick<EstadoPeca, 'entregueEm' | 'peca'>, hoje: string, proximo: string): Prioridade {
  if (e.entregueEm || !e.peca.lineOn) return null
  if (e.peca.lineOn < hoje) return 'atrasada'
  if (e.peca.lineOn === hoje) return 'hoje'
  if (e.peca.lineOn <= proximo) return 'proximo'
  return null
}

/**
 * Peças com prioridade que esperam a MESMA operação na mesma célula e têm replan antes desta.
 * Se houver, concluir esta seria "puxar a peça errada".
 */
export function furaFila(e: EstadoPeca, estados: EstadoPeca[], hoje: string, proximo: string): EstadoPeca[] {
  if (!e.proxima || !e.peca.lineOn) return []
  const op = e.proxima.operacao
  return estados
    .filter((x) => x !== e && x.peca.celula_id === e.peca.celula_id && x.proxima?.operacao === op &&
      prioridadeDa(x, hoje, proximo) && x.peca.lineOn! < e.peca.lineOn!)
    .sort((a, b) => a.peca.lineOn!.localeCompare(b.peca.lineOn!) || a.peca.serie.localeCompare(b.peca.serie))
}

// ---------------------------------------------------------------- série da parada

const PREFIXO = /^Série (\S+)(?: · ([^·]+?))?(?: · (.*))?$/

const OPERADOR = ' · Operador: '

/** Série, peça, "o que falta" e o que o operador faz, de uma parada (das colunas ou do texto da observação). */
export function serieDaParada(p: { serie?: string | null; peca?: string | null; obs?: string | null; enquanto?: string | null }): {
  serie: string | null; peca: string | null; texto: string | null; enquanto: string | null
} {
  let obs = p.obs ?? ''
  let enquanto = p.enquanto ?? null
  const i = obs.indexOf(OPERADOR)
  if (i >= 0) {
    enquanto = enquanto ?? (obs.slice(i + OPERADOR.length).trim() || null)
    obs = obs.slice(0, i)
  }
  if (obs.startsWith('Operador: ')) {
    enquanto = enquanto ?? (obs.slice(10).trim() || null)
    obs = ''
  }
  if (p.serie) return { serie: p.serie, peca: p.peca ?? null, texto: obs || null, enquanto }
  const m = obs.match(PREFIXO)
  if (m) return { serie: m[1], peca: m[2]?.trim() ?? null, texto: m[3]?.trim() || null, enquanto }
  return { serie: null, peca: null, texto: obs || null, enquanto }
}

/** Observação com o que o operador faz no fim, para quando a coluna `enquanto` ainda não existe. */
export function obsComOperador(obs: string | null, enquanto: string | null): string | null {
  if (!enquanto) return obs
  return obs ? `${obs}${OPERADOR}${enquanto}` : `Operador: ${enquanto}`
}

/** Observação com a série na frente, para quando a coluna `serie` ainda não existe. */
export function obsComSerie(serie: string, peca: string | null, texto: string | null): string {
  return ['Série ' + serie, peca, texto].filter(Boolean).join(' · ')
}
