import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Aba, dataISO, lerPlanilha, modelosSemTempo } from './planilha'

// Planilha mínima no mesmo formato da real (cabeçalhos com as mesmas palavras).
const d = (s: string) => new Date(`${s}T00:00:00Z`)
const abas: Aba[] = [
  { nome: 'CÉLULAS E EQUIPES', linhas: [
    [null, 'CÉLULAS, EQUIPES E CONTRA-MESTRES'], [],
    [null, 'Célula', 'Equipe', 'Contra-mestre dia', 'Contra-mestre noite', null, 'Equipe', 'Contra-mestres'],
    [null, 'LANÇA', 'Equipe 3', 'ODONEI', 'RONALDO', null, 'Equipe 1', 'Diego / Luiz'],
    [null, 'DECK', 'Sem equipe', null, null, null, 'Equipe 3', 'Odonei / Ronaldo'],
  ] },
  { nome: 'COLABORADORES', linhas: [
    [null, 'COLABORADORES'], [],
    [null, 'Nome', 'Célula', 'Posto / função', 'Turno', 'Ativo?', 'Equipe', 'Horas líquidas/dia', 'Observação'],
    [null, 'ANA', 'LANÇA', 'TW', 'DIA', 'Sim', 'Equipe 3', 8.4, null],
    [null, 'BIA', 'LANÇA', 'SAW', 'NOITE', 'Não', 'Equipe 3', 7.5, 'desligada'],
    [null, 'ANA', 'LANÇA', 'TW', 'DIA', 'Sim', 'Equipe 3', 8.4, null],
  ] },
  { nome: 'POSTOS', linhas: [
    ['CADASTRO DE POSTOS'], [], [null, null, null, 'SÓ FAZ (modelos)', null, null, null, 'NÃO FAZ (modelos)'],
    ['Célula', 'Etapa', 'Posto', '1', '2', '3', '4', '1', '2', '3', 'Ativo?', 'Observação'],
    ['LANÇA', 'TW LANÇA', 'TW LANÇA (MENOS PC500)', null, null, null, null, 'PC500', null, null, 'Sim', null],
    ['LANÇA', 'SAW', 'DLAN01', 'PC210', null, null, null, null, null, null, 'Não', 'parado'],
  ] },
  { nome: 'BASE TEMPO PADRÃO', linhas: [
    ['BASE'], [], [],
    ['Célula', 'Peça', 'Modelo', 'Etapa', 'Operação', 'Tipo', 'Tempo (h:mm)', 'Tempo (min)', 'Postos', 'x', 'y', 'k1', 'k2', 'k3', 'Célula da mão de obra'],
    ['LANÇA', 'LANÇA PC', 'PC210-10M0', 1, 'TW LANÇA', 'TW', null, 110, 1, 0, 'OK', 0, 0, 0, 'LANÇA'],
    ['LANÇA', 'LANÇA PC', 'PC210-10M0', 2, 'RAW', 'RAW', null, null, 1, 0, 'SEM TEMPO', 0, 0, 0, 'ROBÔS (RAW)'],
  ] },
  { nome: 'PC', linhas: [
    [null, 'TRIPA'], [],
    [null, 'MODELO', 'SÉRIE', 'LINE-ON', 'LINE-ON REPLANEJADO'],
    [null, 'PC210-10M0', 'B13292', d('2026-11-23'), d('2026-12-01')],
    [null, 'PC500LC-10M0', 'B10067', d('2026-11-19'), null],
  ] },
  { nome: 'GD', linhas: [
    [null, 'MODELO', 'SÉRIE', 'LINE-ON', 'LINE-ON REPLANEJADO'],
    [null, 'GD655-5', 'B40681', d('2026-11-18'), d('2026-12-02')],
    [null, 'GD655-5', 'B13292', d('2026-11-18'), null],
  ] },
  { nome: 'CARGA × CAPACIDADE', linhas: [
    [null, 'CARGA'], [], [],
    [null, 'Horas líquidas por dia – turno dia', null, 8.4],
    [null, 'Horas líquidas por dia – turno noite', null, 7.5],
    [null, 'Dias úteis do período da tripa', null, 22],
    [null, 'Meta de performance', null, 0.85],
  ] },
  { nome: 'TURNOS', linhas: [
    [null, 'TURNOS'], [],
    [null, 'Período', 'Início', 'Fim', 'Turno', 'Tipo', 'Começa no dia seguinte?'],
    [null, 'Dia – manhã', new Date('1899-12-30T07:30:00Z'), new Date('1899-12-30T12:00:00Z'), 'DIA', 'Normal', 'Não'],
    [null, 'Almoço fora'],
    [null, 'Feriados / dias sem produção', null, 'Sábados ou domingos com produção'],
    [null, d('2026-12-25'), null, d('2026-12-05')],
  ] },
]

describe('lerPlanilha', () => {
  const { pacote, avisos } = lerPlanilha(abas)
  it('células, equipes e contra-mestres', () => {
    expect(pacote.celulas).toEqual([
      { nome: 'LANÇA', equipe: 'Equipe 3', cm_dia: 'ODONEI', cm_noite: 'RONALDO', tipo: 'producao', ordem: 1 },
      { nome: 'DECK', equipe: null, cm_dia: null, cm_noite: null, tipo: 'deck', ordem: 2 },
    ])
    expect(pacote.equipes?.find((e) => e.nome === 'Equipe 3')?.contra_mestres).toBe('Odonei / Ronaldo')
  })
  it('colaboradores: ativo Sim/Não, turno, horas; duplicado vira aviso', () => {
    expect(pacote.colaboradores).toHaveLength(2)
    expect(pacote.colaboradores?.[1]).toMatchObject({ nome: 'BIA', turno: 'NOITE', ativo: false, horas_liquidas: 7.5 })
    expect(avisos.some((a) => a.includes('ANA'))).toBe(true)
  })
  it('postos com só faz / não faz', () => {
    expect(pacote.postos?.[0]).toMatchObject({ nome: 'TW LANÇA (MENOS PC500)', so_faz: [], nao_faz: ['PC500'], ativo: true })
    expect(pacote.postos?.[1]).toMatchObject({ so_faz: ['PC210'], nao_faz: [], ativo: false })
  })
  it('tempo padrão: vazio = sem tempo; célula da mão de obra', () => {
    expect(pacote.tempo_padrao?.[0]).toMatchObject({ minutos: 110, celula_mao_obra: 'LANÇA' })
    expect(pacote.tempo_padrao?.[1]).toMatchObject({ minutos: null, tipo: 'RAW', celula_mao_obra: 'ROBÔS (RAW)' })
  })
  it('tripa: chave é a série, datas sem fuso, família pela aba', () => {
    expect(pacote.tripa).toEqual([
      { serie: 'B13292', modelo: 'PC210-10M0', familia: 'PC', line_on: '2026-11-23', line_on_replanejado: '2026-12-01' },
      { serie: 'B10067', modelo: 'PC500LC-10M0', familia: 'PC', line_on: '2026-11-19', line_on_replanejado: null },
      { serie: 'B40681', modelo: 'GD655-5', familia: 'GD', line_on: '2026-11-18', line_on_replanejado: '2026-12-02' },
    ])
    expect(avisos.some((a) => a.includes('B13292'))).toBe(true)
  })
  it('parâmetros e calendário', () => {
    expect(pacote.config).toMatchObject({ horas_dia: 8.4, horas_noite: 7.5, dias_uteis: 22, meta: 0.85,
      feriados: ['2026-12-25'], dias_extras: ['2026-12-05'] })
    expect(pacote.config?.periodos?.[0]).toMatchObject({ inicio: '07:30', fim: '12:00', turno: 'DIA' })
  })
  it('modelos da tripa sem tempo padrão', () => {
    expect(modelosSemTempo(pacote)).toEqual(['GD655-5', 'PC500LC-10M0'])
  })
  it('datas em texto dd/mm/aaaa', () => {
    expect(dataISO('01/12/2026')).toBe('2026-12-01')
  })
})

// Com a planilha real (fora do repositório, tem nomes de pessoas): PLANILHA=/caminho.xlsx npm test
const real = process.env.PLANILHA
describe.skipIf(!real || !existsSync(real))('planilha real', () => {
  it('lê todas as abas e só GD fica sem tempo', async () => {
    const { default: ler } = await import('read-excel-file/node')
    const folhas = await ler(real!)
    const { pacote, avisos } = lerPlanilha(folhas.map((f) => ({ nome: f.sheet, linhas: f.data as Aba['linhas'] })))
    expect(pacote.tripa?.length).toBe(239) // 243 linhas, 4 séries repetidas na própria planilha
    expect(pacote.tempo_padrao?.length).toBe(427)
    expect(pacote.colaboradores?.length).toBe(133)
    expect(pacote.postos?.length).toBe(49)
    expect(modelosSemTempo(pacote)).toEqual(['GD535-5', 'GD655-5'])
    console.log('avisos:', avisos)
  })
})

describe('exportar para Excel e importar de novo', () => {
  it('as três abas exportadas voltam iguais pela importação', async () => {
    const { abasDeCadastro } = await import('./exportar')
    const abas = abasDeCadastro({
      quando: '29/11 10:00',
      equipes: [{ id: 'e1', nome: 'Equipe 1', ordem: 1, contra_mestres: 'Diego / Luiz' }],
      celulas: [
        { id: 'c1', nome: 'LANÇA', equipe_id: 'e1', tipo: 'producao', ativo: true, ordem: 1, cm_dia: 'ODONEI', cm_noite: null },
        { id: 'c2', nome: 'INDIRETOS', equipe_id: null, tipo: 'indiretos', ativo: true, ordem: 9, cm_dia: null, cm_noite: null },
      ],
      colaboradores: [
        { id: 'a', nome: 'ANA', celula_id: 'c1', turno: 'NOITE', ativo: false, horas_liquidas: 7.5, posto_funcao: 'TW', obs: 'x' },
        { id: 'b', nome: 'BETO', celula_id: 'c2', turno: 'DIA', ativo: true, horas_liquidas: null, posto_funcao: null, obs: null },
      ],
      postos: [{ id: 'p', celula_id: 'c1', etapa: 'TW LANÇA', nome: 'TW LANÇA (MENOS PC500)', so_faz: ['PC210', 'PC200'], nao_faz: ['PC500'], ativo: true, obs: null, ordem: 1 }],
    })
    const { pacote } = lerPlanilha(abas.map((a) => ({ nome: a.nome, linhas: a.linhas })))
    expect(pacote.celulas).toEqual([{ nome: 'LANÇA', equipe: 'Equipe 1', cm_dia: 'ODONEI', cm_noite: null, tipo: 'producao', ordem: 1 }])
    expect(pacote.equipes).toEqual([{ nome: 'Equipe 1', contra_mestres: 'Diego / Luiz', ordem: 1 }])
    expect(pacote.colaboradores).toEqual([
      { nome: 'ANA', celula: 'LANÇA', posto_funcao: 'TW', turno: 'NOITE', ativo: false, horas_liquidas: 7.5, obs: 'x' },
      { nome: 'BETO', celula: 'INDIRETOS', posto_funcao: null, turno: 'DIA', ativo: true, horas_liquidas: null, obs: null },
    ])
    expect(pacote.postos).toEqual([{ celula: 'LANÇA', etapa: 'TW LANÇA', nome: 'TW LANÇA (MENOS PC500)', so_faz: ['PC210', 'PC200'], nao_faz: ['PC500'], ativo: true, obs: null, ordem: 1 }])
  })
})

describe('diferenças da tripa (replan do dia)', () => {
  it('novas, replan mudado (em dias), saem e voltam', async () => {
    const { diferencasTripa } = await import('./planilha')
    const atuais = [
      { serie: 'A', modelo: 'M', line_on: '2026-11-20', line_on_replanejado: '2026-12-01', familia_maquina: 'PC', na_tripa: true },
      { serie: 'B', modelo: 'M', line_on: '2026-12-02', line_on_replanejado: null, familia_maquina: 'PC', na_tripa: true },
      { serie: 'C', modelo: 'M', line_on: '2026-12-03', line_on_replanejado: null, familia_maquina: 'PC', na_tripa: true },
      { serie: 'D', modelo: 'M', line_on: '2026-12-03', line_on_replanejado: null, familia_maquina: 'WA', na_tripa: true },
      { serie: 'E', modelo: 'M', line_on: '2026-12-04', line_on_replanejado: null, familia_maquina: 'PC', na_tripa: false },
      { serie: 'X', modelo: 'M', line_on: null, line_on_replanejado: null, familia_maquina: null, na_tripa: null },
    ]
    const r = diferencasTripa([
      { serie: 'A', modelo: 'M', familia: 'PC', line_on: '2026-11-20', line_on_replanejado: '2026-12-04' }, // +3
      { serie: 'B', modelo: 'M', familia: 'PC', line_on: '2026-12-02', line_on_replanejado: null }, // igual
      { serie: 'E', modelo: 'M', familia: 'PC', line_on: '2026-12-04', line_on_replanejado: null }, // volta
      { serie: 'N', modelo: 'M', familia: 'PC', line_on: '2026-12-09', line_on_replanejado: null }, // nova
      { serie: 'X', modelo: 'M', familia: 'PC', line_on: '2026-12-09', line_on_replanejado: null }, // existia fora da tripa (app antigo) = nova
    ], atuais)
    expect(r.novas.map((x) => x.serie)).toEqual(['N', 'X'])
    expect(r.mudaram).toEqual([{ serie: 'A', modelo: 'M', de: '2026-12-01', para: '2026-12-04', dias: 3 }])
    expect(r.saem.map((x) => x.serie)).toEqual(['C']) // D é WA: a planilha não trouxe WA
    expect(r.voltam).toEqual(['E'])
  })
})
