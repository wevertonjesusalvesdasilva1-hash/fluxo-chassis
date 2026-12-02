import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  type Apontamento, type Celula, type DiaProgramado, type Colaborador, type Config, type Equipe, type EstadoPeca, type Parada,
  type Posto, type Presenca, type Serie, type TempoPadrao,
  celulaTemNoite, estadoDaPeca, indexarApontamentos, indexarConcluidas, type IndiceApontamentos, minutosParados, partesLocais, pecasDaTripa, somarDias, turnoDe,
} from './calculo'
import { sb, todas } from './supabase'

export interface CelulaRow extends Celula {
  cm_dia: string | null
  cm_noite: string | null
}
export interface EquipeRow extends Equipe {
  contra_mestres: string | null
  ativo: boolean
}
export interface ColaboradorRow extends Colaborador {
  obs: string | null
  user_id: string | null
}
export interface PostoRow extends Posto {
  obs: string | null
  ordem: number
}
export interface TempoRow extends TempoPadrao {
  id: string
}
export interface ParadaRow extends Parada {
  obs: string | null
  created_by: string | null
}
export interface ApontamentoRow extends Apontamento {
  inicio_em?: string | null
  previsto_em?: string | null
  minutos_reais?: number | null
  minutos_atraso?: number | null
  motivo_atraso?: string | null
  obs_atraso?: string | null
  operacao: string | null
  modelo: string | null
  obs: string | null
  created_by: string | null
  created_at: string
}

export interface Dados {
  carregado: boolean
  erro: string | null
  cfg: Config & { dias_uteis: number }
  equipes: EquipeRow[]
  celulas: CelulaRow[]
  colaboradores: ColaboradorRow[]
  postos: PostoRow[]
  tempos: TempoRow[]
  series: Serie[]
  apontamentos: ApontamentoRow[]
  paradas: ParadaRow[]
  presencas: (Presenca & { id: string })[]
  /** "Soldando acima do tempo padrão": tempos informados pelo contra-mestre (migração 5). null = tabela ainda não existe */
  temposInformados: TempoInformado[] | null
  /** Metas do painel de paradas por processo ('*' = todos). null = migração 6 não rodada */
  metasParadas: MetaParada[] | null
  /** Principais ações contra paradas. null = migração 6 não rodada */
  acoesParadas: AcaoParada[] | null
  estados: EstadoPeca[]
  agora: Date
  hoje: string
  turnoAtual: { turno: 'DIA' | 'NOITE'; data: string }
  aoVivo: boolean
  recarregar: (quais?: Tabela[]) => Promise<void>
  mapaCelulas: Map<string, CelulaRow>
  mapaPostos: Map<string, PostoRow>
  /** Apontamentos indexados por peça/operação (previsto rápido). */
  idxAp: IndiceApontamentos
  /** Minutos parados contando só as horas de turno (sem troca de turno, almoço, janta). */
  minParada: (p: Parada) => number
}

export type Tabela = 'config' | 'cadastros' | 'tempos' | 'series' | 'apontamentos' | 'paradas' | 'presencas' | 'informados' | 'painel'

export interface MetaParada {
  processo: string
  parada_h_mes: number | null
  disponibilidade: number | null
  medio_h: number | null
}
export interface AcaoParada {
  id: string
  motivo: string
  acao: string
  responsavel: string | null
  prazo: string | null
  status: 'andamento' | 'concluida'
  processo: string | null
  created_at: string
}

export interface TempoInformado {
  id: string
  serie: string
  celula_id: string
  peca: string
  etapa: number
  operacao: string | null
  minutos: number
  minutos_padrao: number | null
  obs: string | null
  em: string
  created_by: string | null
}

const CFG_PADRAO: Dados['cfg'] = {
  horas_dia: 8.4, horas_noite: 7.5, meta: 0.85, virada_dia: '06:35', virada_noite: '18:35',
  feriados: [], dias_extras: [], dias_uteis: 22,
}

/** Igualdade profunda com saída antecipada (sem montar texto JSON). */
function igual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    const y = b as unknown[]
    if (a.length !== y.length) return false
    for (let i = 0; i < a.length; i++) if (!igual(a[i], y[i])) return false
    return true
  }
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  const ks = Object.keys(x)
  if (ks.length !== Object.keys(y).length) return false
  for (const k of ks) if (!(k in y) || !igual(x[k], y[k])) return false
  return true
}

/** Devolve o valor antigo (mesma referência) quando nada mudou; em listas, reaproveita cada linha igual. */
function reaproveitar<T>(antigo: T, novo: T): T {
  if (Array.isArray(antigo) && Array.isArray(novo)) {
    let tudoIgual = antigo.length === novo.length
    const saida = novo.map((linha, i) => {
      const velha = antigo[i]
      if (velha !== undefined && igual(velha, linha)) return velha
      tudoIgual = false
      return linha
    })
    return (tudoIgual ? antigo : saida) as T
  }
  return igual(antigo, novo) ? antigo : novo
}

const Ctx = createContext<Dados | null>(null)
export function useDados(): Dados {
  const d = useContext(Ctx)
  if (!d) throw new Error('useDados fora do provedor')
  return d
}

/** Quantos dias para trás os apontamentos/paradas/presenças ficam carregados. */
const JANELA_DIAS = 120

export function ProvedorDados({ children }: { children: ReactNode }) {
  const [st, setSt] = useState(() => ({
    carregado: false,
    erro: null as string | null,
    cfg: CFG_PADRAO,
    equipes: [] as EquipeRow[],
    celulas: [] as CelulaRow[],
    colaboradores: [] as ColaboradorRow[],
    postos: [] as PostoRow[],
    tempos: [] as TempoRow[],
    series: [] as Serie[],
    apontamentos: [] as ApontamentoRow[],
    paradas: [] as ParadaRow[],
    presencas: [] as (Presenca & { id: string })[],
    temposInformados: [] as TempoInformado[] | null,
    metasParadas: null as MetaParada[] | null,
    acoesParadas: null as AcaoParada[] | null,
  }))
  const [agora, setAgora] = useState(() => new Date())
  const [aoVivo, setAoVivo] = useState(false)
  const desde = useMemo(() => somarDias(partesLocais(new Date()).data, -JANELA_DIAS), [])

  const carregar = useCallback(async (quais: Tabela[]) => {
    const tem = (t: Tabela) => quais.includes(t)
    const novo: Partial<typeof st> = {}
    const tarefas: Promise<void>[] = []
    if (tem('config'))
      tarefas.push((async () => {
        const [{ data, error }, prog] = await Promise.all([
          sb.from('cal_config').select('*').maybeSingle(),
          sb.from('cal_dias_extras').select('id,data,turno,celulas,motivo').gte('data', desde).order('data'),
        ])
        if (error) throw error
        if (prog.error) throw prog.error
        novo.cfg = {
          ...(data
            ? {
                horas_dia: Number(data.horas_dia), horas_noite: Number(data.horas_noite), meta: Number(data.meta),
                virada_dia: data.virada_dia, virada_noite: data.virada_noite,
                feriados: data.feriados ?? [], dias_extras: data.dias_extras ?? [], dias_uteis: data.dias_uteis,
                periodos: Array.isArray(data.periodos) ? data.periodos : [],
              }
            : CFG_PADRAO),
          programados: (prog.data ?? []) as DiaProgramado[],
        }
      })())
    if (tem('cadastros'))
      tarefas.push((async () => {
        const [eq, ce, co, po] = await Promise.all([
          sb.from('cal_equipes').select('*').order('ordem'),
          sb.from('cal_celulas').select('*').order('ordem'),
          todas<ColaboradorRow>((a, b) => sb.from('cal_colaboradores').select('*').order('nome').range(a, b)),
          todas<PostoRow>((a, b) => sb.from('cal_postos').select('*').order('ordem').range(a, b)),
        ])
        if (eq.error) throw eq.error
        if (ce.error) throw ce.error
        novo.equipes = eq.data as EquipeRow[]
        novo.celulas = ce.data as CelulaRow[]
        novo.colaboradores = co.map((c) => ({ ...c, horas_liquidas: c.horas_liquidas == null ? null : Number(c.horas_liquidas) }))
        novo.postos = po
      })())
    if (tem('tempos'))
      tarefas.push((async () => {
        const t = await todas<TempoRow>((a, b) => sb.from('cal_tempo_padrao').select('*').eq('ativo', true).range(a, b))
        novo.tempos = t.map((x) => ({ ...x, minutos: x.minutos == null ? null : Number(x.minutos) }))
      })())
    if (tem('series'))
      tarefas.push((async () => {
        const base = 'serie,modelo,line_on,line_on_replanejado,familia_maquina,na_tripa'
        const ler = (cols: string) => todas<Serie>((a, b) =>
          sb.from('series').select(cols).not('na_tripa', 'is', null).order('serie').range(a, b) as unknown as PromiseLike<{ data: Serie[] | null; error: unknown }>)
        // colunas do histórico do replan vêm da migração 3; sem ela, segue sem o histórico
        novo.series = await ler(`${base},replan_anterior,replan_mudou_em`).catch(() => ler(base))
      })())
    if (tem('apontamentos'))
      tarefas.push((async () => {
        const a = await todas<ApontamentoRow>((x, y) =>
          sb.from('cal_apontamentos').select('*').gte('data_turno', desde).order('em').range(x, y))
        novo.apontamentos = a.map((x) => ({
          ...x, minutos: x.minutos == null ? null : Number(x.minutos),
          minutos_reais: x.minutos_reais == null ? null : Number(x.minutos_reais),
          minutos_atraso: x.minutos_atraso == null ? null : Number(x.minutos_atraso),
        }))
      })())
    if (tem('paradas'))
      tarefas.push((async () => {
        novo.paradas = await todas<ParadaRow>((x, y) =>
          sb.from('cal_paradas').select('*').or(`data_turno.gte.${desde},fim.is.null`).order('inicio').range(x, y))
      })())
    if (tem('informados'))
      tarefas.push((async () => {
        // sem a migração 5 a tabela não existe: segue sem os tempos informados
        const { data, error } = await sb.from('cal_tempos_informados').select('*').gte('em', `${desde}T00:00:00Z`).order('em')
        novo.temposInformados = error ? null : (data ?? []).map((x) => ({
          ...x, minutos: Number(x.minutos), minutos_padrao: x.minutos_padrao == null ? null : Number(x.minutos_padrao),
        })) as TempoInformado[]
      })())
    if (tem('painel'))
      tarefas.push((async () => {
        // sem a migração 6 as tabelas não existem: segue com as metas iniciais e sem ações
        const [m, ac] = await Promise.all([
          sb.from('cal_metas_paradas').select('processo,parada_h_mes,disponibilidade,medio_h'),
          sb.from('cal_acoes_paradas').select('id,motivo,acao,responsavel,prazo,status,processo,created_at').order('created_at'),
        ])
        novo.metasParadas = m.error ? null : (m.data ?? []).map((x) => ({
          processo: x.processo, parada_h_mes: x.parada_h_mes == null ? null : Number(x.parada_h_mes),
          disponibilidade: x.disponibilidade == null ? null : Number(x.disponibilidade), medio_h: x.medio_h == null ? null : Number(x.medio_h),
        }))
        novo.acoesParadas = ac.error ? null : (ac.data ?? []) as AcaoParada[]
      })())
    if (tem('presencas'))
      tarefas.push((async () => {
        novo.presencas = await todas<Presenca & { id: string }>((x, y) =>
          sb.from('cal_presencas').select('id,data,turno,colaborador_id,status,remanejado_para_posto').gte('data', desde).range(x, y))
      })())
    try {
      await Promise.all(tarefas)
      setSt((s) => {
        const mudou: Partial<typeof st> = {}
        for (const [k, v] of Object.entries(novo) as [keyof typeof st, unknown][]) {
          const r = reaproveitar(s[k] as unknown, v)
          if (r !== s[k]) (mudou as Record<string, unknown>)[k] = r
        }
        return Object.keys(mudou).length || !s.carregado || s.erro ? { ...s, ...mudou, carregado: true, erro: null } : s
      })
    } catch (e) {
      setSt((s) => ({ ...s, carregado: true, erro: (e as Error).message ?? String(e) }))
    }
    setAgora(new Date())
  }, [desde])

  // carga inicial
  useEffect(() => {
    carregar(['config', 'cadastros', 'tempos', 'series', 'apontamentos', 'paradas', 'presencas', 'informados', 'painel'])
  }, [carregar])

  // tempo real: qualquer mudança recarrega a tabela (com uma pequena espera para juntar rajadas)
  const pendentes = useRef(new Set<Tabela>())
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    const agenda = (t: Tabela) => {
      pendentes.current.add(t)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        const q = [...pendentes.current]
        pendentes.current.clear()
        carregar(q)
      }, 600)
    }
    const mapa: Record<string, Tabela> = {
      cal_apontamentos: 'apontamentos', cal_paradas: 'paradas', cal_presencas: 'presencas', cal_tempos_informados: 'informados',
      cal_colaboradores: 'cadastros', cal_postos: 'cadastros', cal_celulas: 'cadastros', series: 'series',
      cal_dias_extras: 'config', cal_metas_paradas: 'painel', cal_acoes_paradas: 'painel',
    }
    let canal = sb.channel('caldeiraria')
    for (const tabela of Object.keys(mapa))
      canal = canal.on('postgres_changes', { event: '*', schema: 'fluxo_chassis', table: tabela }, () => agenda(mapa[tabela]))
    let conectado = false
    canal.subscribe((s) => { conectado = s === 'SUBSCRIBED'; setAoVivo(conectado) })
    // garantia: sem o tempo real, a cada 30 s atualiza o que muda no chão de fábrica;
    // com ele ligado, só confere a cada 5 min (as mudanças já chegam sozinhas)
    let ultima = Date.now()
    const t = window.setInterval(() => {
      if (document.hidden) return
      if (conectado && Date.now() - ultima < 5 * 60000) return
      ultima = Date.now()
      carregar(['apontamentos', 'paradas', 'presencas'])
    }, 30000)
    // ao voltar para o app (celular desbloqueado, aba de volta), atualiza na hora
    const voltar = () => { if (!document.hidden) { ultima = Date.now(); carregar(['apontamentos', 'paradas', 'presencas', 'informados']) } }
    document.addEventListener('visibilitychange', voltar)
    // relógio (timers de parada, turno atual)
    const r = window.setInterval(() => setAgora((a) => {
      const n = new Date()
      return Math.floor(n.getTime() / 60000) === Math.floor(a.getTime() / 60000) ? a : n
    }), 15000)
    return () => {
      sb.removeChannel(canal)
      window.clearInterval(t)
      window.clearInterval(r)
      document.removeEventListener('visibilitychange', voltar)
      window.clearTimeout(timer.current)
    }
  }, [carregar])

  const hoje = partesLocais(agora).data
  const estados = useMemo(() => {
    const ativas = st.series.filter((s) => s.na_tripa)
    const concl = indexarConcluidas(st.apontamentos)
    return pecasDaTripa(ativas, st.tempos).map((p) => estadoDaPeca(p, concl, hoje))
  }, [st.series, st.tempos, st.apontamentos, hoje])

  const idxAp = useMemo(() => indexarApontamentos(st.apontamentos), [st.apontamentos])
  const mapaCelulas = useMemo(() => new Map(st.celulas.map((c) => [c.id, c])), [st.celulas])
  const mapaPostos = useMemo(() => new Map(st.postos.map((p) => [p.id, p])), [st.postos])
  const valor: Dados = useMemo(() => ({
    ...st,
    estados,
    agora,
    hoje,
    turnoAtual: turnoDe(agora, st.cfg),
    aoVivo,
    recarregar: (q?: Tabela[]) => carregar(q ?? ['config', 'cadastros', 'tempos', 'series', 'apontamentos', 'paradas', 'presencas', 'informados', 'painel']),
    idxAp,
    mapaCelulas,
    mapaPostos,
    minParada: (p: Parada) => minutosParados(p, agora, st.cfg, celulaTemNoite(st.colaboradores, p.celula_id)),
  }), [st, estados, agora, hoje, aoVivo, carregar, idxAp, mapaCelulas, mapaPostos])

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}
