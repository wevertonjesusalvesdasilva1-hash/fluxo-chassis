import { describe, expect, it } from 'vitest'
import {
  type Apontamento, type Celula, type Colaborador, type Config, type Posto, type Serie, type TempoPadrao,
  corDaPerformance, estadoDaPeca, filaDoPosto, horasDisponiveis, indexarConcluidas, inicioDaEtapa, partesLocais, minutosProdutivos, pecasDaTripa,
  somarMinutosProdutivos, toleranciaAtraso,
  postoFazModelo, proximoDiaUtil, resumir, turnoDe,
} from './calculo'

const cfg: Config = {
  horas_dia: 8.4, horas_noite: 7.5, meta: 0.85, virada_dia: '06:35', virada_noite: '18:35',
  feriados: ['2026-12-25'], dias_extras: [],
}

const LANCA = 'cel-lanca'
const ROBOS = 'cel-robos'
const celulas: Celula[] = [
  { id: LANCA, nome: 'LANÇA', equipe_id: 'eq3', tipo: 'producao', ativo: true, ordem: 1 },
  { id: ROBOS, nome: 'ROBÔS (RAW)', equipe_id: null, tipo: 'producao', ativo: true, ordem: 2 },
  { id: 'cel-ind', nome: 'INDIRETOS', equipe_id: null, tipo: 'indiretos', ativo: true, ordem: 3 },
]

const tp = (etapa: number, operacao: string, minutos: number | null, mao: string | null = null): TempoPadrao => ({
  celula_id: LANCA, peca: 'LANÇA PC', modelo: 'PC210-10M0', etapa, operacao, tipo: 'TW', minutos,
  celula_mao_obra_id: mao, ativo: true,
})
// Lança PC210-10M0 com 3 etapas
const tempos: TempoPadrao[] = [tp(1, 'TW LATERAL', 110), tp(2, 'RAW', 47, ROBOS), tp(3, 'SAW', 306)]

const series: Serie[] = [
  { serie: 'B1', modelo: 'PC210-10M0', line_on: '2026-12-01', line_on_replanejado: null, familia_maquina: 'PC', na_tripa: true },
  { serie: 'B2', modelo: 'PC210-10M0', line_on: '2026-11-20', line_on_replanejado: '2026-12-03', familia_maquina: 'PC', na_tripa: true },
  { serie: 'B3', modelo: 'PC500LC-10M0', line_on: '2026-12-01', line_on_replanejado: null, familia_maquina: 'PC', na_tripa: true },
]

let n = 0
const ap = (serie: string, etapa: number, minutos: number, mao: string | null = null, em = '2026-12-01T12:00:00Z'): Apontamento => ({
  id: String(++n), serie, celula_id: LANCA, peca: 'LANÇA PC', etapa, tipo: 'concluida', em,
  turno: 'DIA', data_turno: '2026-12-01', minutos, celula_mao_obra_id: mao ?? LANCA, posto_id: null,
})

describe('turno', () => {
  it('dia, noite e madrugada (pertence à noite anterior)', () => {
    expect(turnoDe(new Date('2026-12-01T10:00:00-03:00'), cfg)).toEqual({ turno: 'DIA', data: '2026-12-01' })
    expect(turnoDe(new Date('2026-12-01T19:00:00-03:00'), cfg)).toEqual({ turno: 'NOITE', data: '2026-12-01' })
    expect(turnoDe(new Date('2026-12-02T03:00:00-03:00'), cfg)).toEqual({ turno: 'NOITE', data: '2026-12-01' })
  })
  it('próximo dia útil pula fim de semana e feriado', () => {
    expect(proximoDiaUtil('2026-12-04', cfg)).toBe('2026-12-07') // sexta -> segunda
    expect(proximoDiaUtil('2026-12-24', cfg)).toBe('2026-12-28') // 25 é feriado
  })
})

describe('restrição de posto', () => {
  it('vale por parte do código', () => {
    expect(postoFazModelo({ so_faz: [], nao_faz: ['PC500'] }, 'PC500LC-10M0')).toBe(false)
    expect(postoFazModelo({ so_faz: [], nao_faz: ['PC500'] }, 'PC210-10M0')).toBe(true)
    expect(postoFazModelo({ so_faz: ['PC130', 'PC360'], nao_faz: [] }, 'PC360LC-8M2')).toBe(true)
    expect(postoFazModelo({ so_faz: ['PC130', 'PC360'], nao_faz: [] }, 'PC210-10M0')).toBe(false)
  })
})

describe('entrega da peça (kuraire)', () => {
  const pecas = pecasDaTripa(series, tempos)
  it('cada série com tempo padrão gera a peça; sem tempo não gera', () => {
    expect(pecas.map((p) => p.serie)).toEqual(['B1', 'B2'])
    expect(pecas[1].lineOn).toBe('2026-12-03') // replanejado vale
  })
  it('3 etapas apontadas = entregue; horas-padrão somam o tempo padrão', () => {
    const aps = [ap('B1', 1, 110), ap('B1', 2, 47, ROBOS), ap('B1', 3, 306)]
    const est = estadoDaPeca(pecas[0], indexarConcluidas(aps), '2026-12-01')
    expect(est.situacao).toBe('entregue')
    const r = resumir({
      periodo: { de: '2026-12-01', ate: '2026-12-01', turno: null }, agora: new Date('2026-12-01T15:00:00Z'), cfg,
      celulas, equipes: [{ id: 'eq3', nome: 'Equipe 3', ordem: 3 }], colaboradores: [], presencas: [], postos: [],
      apontamentos: aps, paradas: [], estados: [est],
    })
    const lanca = r.celulas.find((c) => c.id === LANCA)!
    const robos = r.celulas.find((c) => c.id === ROBOS)!
    expect(lanca.horasPadrao).toBeCloseTo((110 + 306) / 60)
    expect(robos.horasPadrao).toBeCloseTo(47 / 60) // RAW vai para Robôs
    expect(r.total.horasPadrao).toBeCloseTo((110 + 47 + 306) / 60)
    expect(lanca.entregues).toBe(1)
    expect(lanca.planejadas).toBe(1)
  })
  it('só duas etapas = em andamento; próxima é a 3', () => {
    const est = estadoDaPeca(pecas[0], indexarConcluidas([ap('B1', 1, 110), ap('B1', 2, 47)]), '2026-12-01')
    expect(est.situacao).toBe('andamento')
    expect(est.proxima?.etapa).toBe(3)
  })
  it('passou do line-on sem entregar = atrasada', () => {
    expect(estadoDaPeca(pecas[0], new Map(), '2026-12-02').situacao).toBe('atrasada')
  })
  it('marco zero: atrasada vira OK sem apontamento; entrega real vence o marco', () => {
    const marco = new Map([[pecas[0].chave, '2026-12-02T10:00:00Z']])
    const est = estadoDaPeca(pecas[0], new Map(), '2026-12-02', marco)
    expect(est.situacao).toBe('entregue')
    expect(est.marcoZero).toBe(true)
    expect(est.proxima).toBeNull()
    const real = estadoDaPeca(pecas[0], indexarConcluidas([ap('B1', 1, 110), ap('B1', 2, 47), ap('B1', 3, 306)]), '2026-12-02', marco)
    expect(real.marcoZero).toBeUndefined()
  })
})

describe('fila do posto', () => {
  it('ordem do line-on e só a próxima etapa de cada peça', () => {
    const pecas = pecasDaTripa(series, tempos)
    const concl = indexarConcluidas([ap('B2', 1, 110)])
    const est = pecas.map((p) => estadoDaPeca(p, concl, '2026-11-30'))
    expect(filaDoPosto(est, LANCA, 'TW LATERAL', null).map((e) => e.peca.serie)).toEqual(['B1'])
    expect(filaDoPosto(est, LANCA, 'RAW', null).map((e) => e.peca.serie)).toEqual(['B2'])
    expect(filaDoPosto(est, LANCA, 'TW LATERAL', { so_faz: ['PC500'], nao_faz: [] })).toEqual([])
  })
})

describe('capacidade', () => {
  const cols: Colaborador[] = [
    { id: 'a', nome: 'A', celula_id: LANCA, turno: 'DIA', ativo: true, horas_liquidas: null, posto_funcao: null },
    { id: 'b', nome: 'B', celula_id: LANCA, turno: 'DIA', ativo: true, horas_liquidas: 8.4, posto_funcao: null },
    { id: 'c', nome: 'C', celula_id: LANCA, turno: 'NOITE', ativo: true, horas_liquidas: 7.5, posto_funcao: null },
    { id: 'd', nome: 'D', celula_id: LANCA, turno: 'DIA', ativo: false, horas_liquidas: 8.4, posto_funcao: null },
    { id: 'e', nome: 'E', celula_id: 'cel-ind', turno: 'DIA', ativo: true, horas_liquidas: 8.4, posto_funcao: null },
  ]
  const mapCel = new Map(celulas.map((c) => [c.id, c]))
  const postos = new Map<string, Posto>([['p-robo', { id: 'p-robo', celula_id: ROBOS, etapa: 'RAW', nome: 'R', so_faz: [], nao_faz: [], ativo: true }]])
  it('inativo e INDIRETOS não contam', () => {
    const d = horasDisponiveis('2026-12-01', 'DIA', cols, [], postos, mapCel, cfg)
    expect(d.get(LANCA)?.horas).toBeCloseTo(16.8)
    expect(d.get('cel-ind')).toBeUndefined()
  })
  it('uma falta tira 8,4 h no dia', () => {
    const d = horasDisponiveis('2026-12-01', 'DIA', cols,
      [{ data: '2026-12-01', turno: 'DIA', colaborador_id: 'a', status: 'faltou', remanejado_para_posto: null }],
      postos, mapCel, cfg)
    expect(d.get(LANCA)?.horas).toBeCloseTo(8.4)
    expect(d.get(LANCA)?.faltas).toBe(1)
  })
  it('remanejado conta na célula do posto de destino', () => {
    const d = horasDisponiveis('2026-12-01', 'DIA', cols,
      [{ data: '2026-12-01', turno: 'DIA', colaborador_id: 'a', status: 'remanejado', remanejado_para_posto: 'p-robo' }],
      postos, mapCel, cfg)
    expect(d.get(LANCA)?.horas).toBeCloseTo(8.4)
    expect(d.get(ROBOS)?.horas).toBeCloseTo(8.4)
  })
})

describe('cores da performance', () => {
  it('verde ≥ meta, amarelo entre 70% e meta, vermelho < 70%', () => {
    expect(corDaPerformance(0.9, 0.85)).toBe('verde')
    expect(corDaPerformance(0.85, 0.85)).toBe('verde')
    expect(corDaPerformance(0.75, 0.85)).toBe('amarelo')
    expect(corDaPerformance(0.69, 0.85)).toBe('vermelho')
    expect(corDaPerformance(null, 0.85)).toBe('neutro')
  })
})

describe('equipe = soma das células, dia + noite', () => {
  it('performance da equipe usa as somas, não a média', () => {
    const cols: Colaborador[] = [
      { id: 'a', nome: 'A', celula_id: LANCA, turno: 'DIA', ativo: true, horas_liquidas: null, posto_funcao: null },
      { id: 'c', nome: 'C', celula_id: LANCA, turno: 'NOITE', ativo: true, horas_liquidas: null, posto_funcao: null },
    ]
    const r = resumir({
      periodo: { de: '2026-12-01', ate: '2026-12-01', turno: null }, agora: new Date('2026-12-02T12:00:00Z'), cfg,
      celulas, equipes: [{ id: 'eq3', nome: 'Equipe 3', ordem: 3 }], colaboradores: cols, presencas: [], postos: [],
      apontamentos: [ap('B1', 1, 600)], paradas: [], estados: [],
    })
    const eq = r.equipes.find((e) => e.id === 'eq3')!
    expect(eq.horasDisponiveis).toBeCloseTo(8.4 + 7.5)
    expect(eq.performance).toBeCloseTo(10 / 15.9)
    expect(eq.cor).toBe('vermelho')
  })
})

describe('sábado trabalhado', () => {
  it('dia fora do calendário conta capacidade quando houve apontamento', () => {
    const cols: Colaborador[] = [{ id: 'a', nome: 'A', celula_id: LANCA, turno: 'DIA', ativo: true, horas_liquidas: null, posto_funcao: null }]
    const base = {
      periodo: { de: '2026-11-28', ate: '2026-11-28', turno: null }, agora: new Date('2026-11-28T20:00:00Z'), cfg,
      celulas, equipes: [], colaboradores: cols, presencas: [], postos: [], paradas: [], estados: [],
    }
    expect(resumir({ ...base, apontamentos: [] }).total.horasDisponiveis).toBe(0)
    const sab = { ...ap('B1', 1, 60), data_turno: '2026-11-28' }
    expect(resumir({ ...base, apontamentos: [sab] }).total.horasDisponiveis).toBeCloseTo(8.4)
  })
})

describe('fim de semana programado', () => {
  const cols: Colaborador[] = [
    { id: 'a', nome: 'A', celula_id: LANCA, turno: 'DIA', ativo: true, horas_liquidas: null, posto_funcao: null },
    { id: 'n', nome: 'N', celula_id: LANCA, turno: 'NOITE', ativo: true, horas_liquidas: null, posto_funcao: null },
    { id: 'r', nome: 'R', celula_id: ROBOS, turno: 'DIA', ativo: true, horas_liquidas: null, posto_funcao: null },
  ]
  const base = {
    periodo: { de: '2026-12-05', ate: '2026-12-05', turno: null }, agora: new Date('2026-12-06T12:00:00Z'),
    celulas, equipes: [], colaboradores: cols, presencas: [], postos: [], apontamentos: [], paradas: [], estados: [],
  }
  const disp = (r: ReturnType<typeof resumir>, id: string) => r.celulas.find((c) => c.id === id)!.horasDisponiveis
  it('sábado sem programação não tem capacidade', () => {
    const r = resumir({ ...base, cfg })
    expect(disp(r, LANCA)).toBe(0)
    expect(disp(r, ROBOS)).toBe(0)
  })
  it('sábado programado só para a LANÇA no turno dia', () => {
    const r = resumir({ ...base, cfg: { ...cfg, programados: [{ data: '2026-12-05', turno: 'DIA', celulas: [LANCA] }] } })
    expect(disp(r, LANCA)).toBeCloseTo(8.4) // só o dia
    expect(disp(r, ROBOS)).toBe(0)
  })
  it('programado para todas as células, dia e noite', () => {
    const r = resumir({ ...base, cfg: { ...cfg, programados: [{ data: '2026-12-05', turno: null, celulas: [] }] } })
    expect(disp(r, LANCA)).toBeCloseTo(8.4 + 7.5)
    expect(disp(r, ROBOS)).toBeCloseTo(8.4)
  })
})

describe('tempo produtivo, previsto e atraso', () => {
  const c = { ...cfg, programados: [] }
  const t = (s: string) => new Date(`${s}-03:00`)
  it('conta só os períodos do turno (sem almoço)', () => {
    // terça 01/12: 11:00 → 14:00 = 60 (até 12:00) + 60 (13:00→14:00)
    expect(minutosProdutivos(t('2026-12-01T11:00:00'), t('2026-12-01T14:00:00'), c, LANCA, true)).toBe(120)
  })
  it('noite atravessa a meia-noite e pula a janta', () => {
    // 23:00 → 02:00 = 60 (até 00:00) + 60 (01:00→02:00)
    expect(minutosProdutivos(t('2026-12-01T23:00:00'), t('2026-12-02T02:00:00'), c, LANCA, true)).toBe(120)
  })
  it('célula sem turno da noite: a noite não conta', () => {
    // terça 16:00 → quarta 08:00 = 30 (16:00→16:30) + 30 (07:30→08:00)
    expect(minutosProdutivos(t('2026-12-01T16:00:00'), t('2026-12-02T08:00:00'), c, LANCA, false)).toBe(60)
  })
  it('fim de semana sem programação não conta; programado conta', () => {
    const sexta = t('2026-12-04T16:00:00')
    const segunda = t('2026-12-07T08:00:00')
    expect(minutosProdutivos(sexta, segunda, c, LANCA, false)).toBe(60)
    const prog = { ...c, programados: [{ data: '2026-12-05', turno: 'DIA' as const, celulas: [LANCA] }] }
    expect(minutosProdutivos(sexta, segunda, prog, LANCA, false)).toBe(60 + 480)
  })
  it('previsto: soma o padrão pulando almoço', () => {
    // 11:00 + 120 min produtivos = 14:00 (almoço 12–13 fora)
    expect(somarMinutosProdutivos(t('2026-12-01T11:00:00'), 120, c, LANCA, true).toISOString()).toBe(t('2026-12-01T14:00:00').toISOString())
  })
  it('início da etapa: fim da etapa anterior ou da peça anterior no mesmo posto', () => {
    const pecas = pecasDaTripa(series, tempos)
    const aps = [
      { ...ap('B1', 1, 110, null, '2026-12-01T13:00:00Z'), operacao: 'TW LATERAL' },
      { ...ap('B2', 1, 110, null, '2026-12-01T15:00:00Z'), operacao: 'TW LATERAL' },
    ]
    const concl = indexarConcluidas(aps)
    const b1 = estadoDaPeca(pecas[0], concl, '2026-12-01')
    // B1 etapa 2 (RAW): começa quando a etapa 1 de B1 terminou (nenhum RAW anterior na célula)
    expect(inicioDaEtapa(b1, aps, 1, new Date('2026-12-01T18:00:00Z'))?.toISOString()).toBe('2026-12-01T13:00:00.000Z')
    // uma terceira peça na etapa 1 começa quando o posto (1 posto) terminou a anterior (B2)
    const b3 = estadoDaPeca({ ...pecas[0], serie: 'B9', chave: 'B9|x' }, concl, '2026-12-01')
    expect(inicioDaEtapa(b3, aps, 1, new Date('2026-12-01T18:00:00Z'))?.toISOString()).toBe('2026-12-01T15:00:00.000Z')
    // com 2 postos na etapa, conta a 2ª conclusão mais recente
    expect(inicioDaEtapa(b3, aps, 2, new Date('2026-12-01T18:00:00Z'))?.toISOString()).toBe('2026-12-01T13:00:00.000Z')
  })
  it('tolerância: 10% do padrão, no mínimo 10 min', () => {
    expect(toleranciaAtraso(60)).toBe(10)
    expect(toleranciaAtraso(300)).toBe(30)
  })
})

describe('replan antecipado ou adiado', () => {
  it('antecipada em cima da hora é cobrada pela data antiga', async () => {
    const { prazoDaPeca } = await import('./calculo')
    // puxada de quinta 03/12 para terça 01/12, mudança feita segunda 30/11 (dia útil anterior) -> cobra 03/12
    expect(prazoDaPeca({ lineOn: '2026-12-01', anterior: '2026-12-03', mudouEm: '2026-11-30T15:00:00-03:00' }, cfg)).toBe('2026-12-03')
    // mudança no próprio dia -> cobra 03/12
    expect(prazoDaPeca({ lineOn: '2026-12-01', anterior: '2026-12-03', mudouEm: '2026-12-01T08:00:00-03:00' }, cfg)).toBe('2026-12-03')
    // mudança com folga (sexta 27/11) -> vale a nova data
    expect(prazoDaPeca({ lineOn: '2026-12-01', anterior: '2026-12-03', mudouEm: '2026-11-27T10:00:00-03:00' }, cfg)).toBe('2026-12-01')
    // segunda 07/12 antecipada, mudança na sexta 04/12 (dia útil anterior, fim de semana no meio) -> cobra a antiga
    expect(prazoDaPeca({ lineOn: '2026-12-07', anterior: '2026-12-09', mudouEm: '2026-12-04T16:00:00-03:00' }, cfg)).toBe('2026-12-09')
    // adiada: sempre a data nova
    expect(prazoDaPeca({ lineOn: '2026-12-05', anterior: '2026-12-01', mudouEm: '2026-12-01T08:00:00-03:00' }, cfg)).toBe('2026-12-05')
    // sem histórico
    expect(prazoDaPeca({ lineOn: '2026-12-01', anterior: null, mudouEm: null }, cfg)).toBe('2026-12-01')
  })
})

describe('prioridade e peça errada', () => {
  it('marca atrasada, hoje e próximo dia útil; o resto não', async () => {
    const { prioridadeDa } = await import('./calculo')
    const p = (lineOn: string, entregueEm: string | null = null) => ({ entregueEm, peca: { lineOn } as never })
    expect(prioridadeDa(p('2026-12-02'), '2026-12-03', '2026-12-04')).toBe('atrasada')
    expect(prioridadeDa(p('2026-12-03'), '2026-12-03', '2026-12-04')).toBe('hoje')
    expect(prioridadeDa(p('2026-12-04'), '2026-12-03', '2026-12-04')).toBe('proximo')
    expect(prioridadeDa(p('2026-12-08'), '2026-12-03', '2026-12-04')).toBe(null)
    expect(prioridadeDa(p('2026-12-04', '2026-12-03T10:00:00Z'), '2026-12-03', '2026-12-04')).toBe(null)
  })
  it('avisa quando há peça de sexta esperando a mesma operação', async () => {
    const { furaFila } = await import('./calculo')
    const ss: Serie[] = [
      { serie: 'SEXTA', modelo: 'PC210-10M0', line_on: '2026-12-04', line_on_replanejado: null, familia_maquina: 'PC', na_tripa: true },
      { serie: 'TERCA', modelo: 'PC210-10M0', line_on: '2026-12-08', line_on_replanejado: null, familia_maquina: 'PC', na_tripa: true },
      { serie: 'SEXTA2', modelo: 'PC210-10M0', line_on: '2026-12-04', line_on_replanejado: null, familia_maquina: 'PC', na_tripa: true },
    ]
    // SEXTA2 já passou da etapa 1 (está no RAW): não disputa o TW LATERAL
    const concl = indexarConcluidas([{ ...ap('SEXTA2', 1, 110), serie: 'SEXTA2' }])
    const est = pecasDaTripa(ss, tempos).map((x) => estadoDaPeca(x, concl, '2026-12-03'))
    const terca = est.find((x) => x.peca.serie === 'TERCA')!
    expect(furaFila(terca, est, '2026-12-03', '2026-12-04').map((x) => x.peca.serie)).toEqual(['SEXTA'])
    const sexta = est.find((x) => x.peca.serie === 'SEXTA')!
    expect(furaFila(sexta, est, '2026-12-03', '2026-12-04')).toEqual([])
  })
})

describe('série da parada', () => {
  it('lê da coluna ou do texto da observação', async () => {
    const { serieDaParada, obsComSerie } = await import('./calculo')
    expect(serieDaParada({ serie: 'B1', peca: 'LANÇA PC', obs: 'Scase', enquanto: '5S' })).toEqual({ serie: 'B1', peca: 'LANÇA PC', texto: 'Scase', enquanto: '5S' })
    const obs = obsComSerie('B13296', 'LANÇA PC', 'chapa 12,7')
    expect(obs).toBe('Série B13296 · LANÇA PC · chapa 12,7')
    expect(serieDaParada({ obs })).toEqual({ serie: 'B13296', peca: 'LANÇA PC', texto: 'chapa 12,7', enquanto: null })
    expect(serieDaParada({ obs: 'Falta Scase' })).toEqual({ serie: null, peca: null, texto: 'Falta Scase', enquanto: null })
    // sem as colunas: série na frente e o que o operador faz no fim
    const { obsComOperador } = await import('./calculo')
    const tudo = obsComOperador(obsComSerie('B1', 'LANÇA PC', 'Scase'), 'Treinamento: SAW')
    expect(tudo).toBe('Série B1 · LANÇA PC · Scase · Operador: Treinamento: SAW')
    expect(serieDaParada({ obs: tudo })).toEqual({ serie: 'B1', peca: 'LANÇA PC', texto: 'Scase', enquanto: 'Treinamento: SAW' })
    expect(serieDaParada({ obs: obsComOperador(null, '5S') })).toEqual({ serie: null, peca: null, texto: null, enquanto: '5S' })
  })
})

describe('parada conta só as horas de turno', () => {
  const t = (s: string) => `${s}-03:00`
  const par = (ini: string, fim: string | null) => ({ inicio: t(ini), fim: fim ? t(fim) : null, celula_id: LANCA })
  it('dentro do turno (com hora extra) conta tudo', async () => {
    const { minutosParados } = await import('./calculo')
    expect(minutosParados(par('2026-12-01T17:00:00', '2026-12-01T17:35:00'), new Date(), cfg, false)).toBe(35)
  })
  it('pula a troca de turno e volta a contar no início do turno seguinte', async () => {
    const { minutosParados } = await import('./calculo')
    // parou 17:00 de terça, chegou 08:00 de quarta. Sem noite: 17:00–18:30 (90) + 07:30–08:00 (30)
    expect(minutosParados(par('2026-12-01T17:00:00', '2026-12-02T08:00:00'), new Date(), cfg, false)).toBe(120)
    // com turno da noite: + 18:40–00:00 (320) + 01:00–05:40 (280)
    expect(minutosParados(par('2026-12-01T17:00:00', '2026-12-02T08:00:00'), new Date(), cfg, true)).toBe(720)
  })
  it('almoço e fim de semana não contam', async () => {
    const { minutosParados } = await import('./calculo')
    expect(minutosParados(par('2026-12-01T11:30:00', '2026-12-01T13:30:00'), new Date(), cfg, false)).toBe(60)
    // sexta 16:00 até segunda 08:00, sem noite: 16:00–18:30 (150) + 07:30–08:00 (30)
    expect(minutosParados(par('2026-12-04T16:00:00', '2026-12-07T08:00:00'), new Date(), cfg, false)).toBe(180)
  })
  it('parada aberta conta até agora; sem cfg é o relógio corrido', async () => {
    const { minutosParados } = await import('./calculo')
    expect(minutosParados(par('2026-12-01T10:00:00', null), new Date(t('2026-12-01T10:45:00')), cfg, false)).toBe(45)
    expect(minutosParados(par('2026-12-01T17:00:00', '2026-12-02T08:00:00'), new Date())).toBe(900)
  })
})

describe('partesLocais (conta direta UTC−3)', () => {
  it('dá o mesmo que o Intl em America/Sao_Paulo de 2020 a 2030', () => {
    const f = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
    })
    const dias: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
    const ini = Date.parse('2020-01-01T00:00:00Z'), fim = Date.parse('2030-12-31T00:00:00Z')
    for (let i = 0; i < 5000; i++) {
      const d = new Date(ini + Math.floor(((i * 7919) % 5000) / 5000 * (fim - ini)) + i * 61000)
      const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
      expect(partesLocais(d)).toEqual({ data: `${p.year}-${p.month}-${p.day}`, minutos: Number(p.hour) * 60 + Number(p.minute), diaSemana: dias[p.weekday] })
    }
  })
})
