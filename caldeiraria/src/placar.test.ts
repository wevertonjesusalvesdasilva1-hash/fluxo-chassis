import { describe, expect, it } from 'vitest'
import { type Config, estadoDaPeca, indexarConcluidas, pecasDaTripa } from './calculo'
import { aoVivo, periodoAnterior, placar, pontuar, primeiroNome } from './placar'

const cfg: Config = {
  horas_dia: 8.4, horas_noite: 7.5, meta: 0.85, virada_dia: '06:35', virada_noite: '18:35', feriados: [], dias_extras: [],
}

describe('pontos', () => {
  it('na meta, entregando tudo no prazo, sem parada e sem falta: ~92 pontos', () => {
    const p = pontuar({ performance: 0.85, entregaPrazo: 1, horasParadas: 0, horasDisponiveis: 10, presenca: 1 }, 0.85)
    expect(p.partes).toEqual({ performance: 41.7, entrega: 25, paradas: 15, presenca: 10 })
    expect(p.pontos).toBe(92)
  })
  it('acima da meta soma até 120% da meta (100 pontos)', () => {
    expect(pontuar({ performance: 2, entregaPrazo: 1, horasParadas: 0, horasDisponiveis: 10, presenca: 1 }, 0.85).pontos).toBe(100)
  })
  it('parada e falta tiram pontos', () => {
    const p = pontuar({ performance: 0.85, entregaPrazo: 1, horasParadas: 5, horasDisponiveis: 10, presenca: 0.5 }, 0.85)
    expect(p.partes.paradas).toBe(7.5)
    expect(p.partes.presenca).toBe(5)
  })
  it('sem produção = 0, mesmo sem parada nem falta', () => {
    expect(pontuar({ performance: null, entregaPrazo: null, horasParadas: 0, horasDisponiveis: 0, presenca: null }, 0.85).pontos).toBe(0)
    expect(pontuar({ performance: 0, entregaPrazo: null, horasParadas: 0, horasDisponiveis: 8, presenca: 1 }, 0.85).pontos).toBe(0)
  })
  it('sem entrega no período: os outros itens valem proporcionalmente', () => {
    const com = pontuar({ performance: 0.85, entregaPrazo: 1, horasParadas: 0, horasDisponiveis: 10, presenca: 1 }, 0.85).pontos
    const sem = pontuar({ performance: 0.85, entregaPrazo: null, horasParadas: 0, horasDisponiveis: 10, presenca: 1 }, 0.85).pontos
    expect(sem).toBe(89) // (41,7 + 15 + 10) × 100/75
    expect(com).toBe(92)
  })
  it('nomes e período anterior', () => {
    expect(primeiroNome('ODONEI DONIZETE GODOY')).toBe('Odonei')
    expect(periodoAnterior('2026-12-07', '2026-12-13')).toEqual({ de: '2026-11-30', ate: '2026-12-06' })
  })
})

describe('placar por equipe e contra-mestre', () => {
  const A = 'cel-a', B = 'cel-b'
  const celulas = [
    { id: A, nome: 'LANÇA', equipe_id: 'e1', tipo: 'producao' as const, ativo: true, ordem: 1, cm_dia: 'DIEGO X', cm_noite: 'LUIZ Y' },
    { id: B, nome: 'MESA', equipe_id: 'e2', tipo: 'producao' as const, ativo: true, ordem: 2, cm_dia: 'ALEXANDRE Z', cm_noite: null },
  ]
  const equipes = [{ id: 'e1', nome: 'Equipe 1', ordem: 1, contra_mestres: 'Diego / Luiz' }, { id: 'e2', nome: 'Equipe 2', ordem: 2, contra_mestres: null }]
  const col = (id: string, cel: string, turno: 'DIA' | 'NOITE') => ({ id, nome: id, celula_id: cel, turno, ativo: true, horas_liquidas: null, posto_funcao: null })
  const colaboradores = [col('a1', A, 'DIA'), col('a2', A, 'NOITE'), col('b1', B, 'DIA')]
  const tempos = [
    { celula_id: A, peca: 'P', modelo: 'M', etapa: 1, operacao: 'TW', tipo: 'TW', minutos: 420, celula_mao_obra_id: null, ativo: true },
    { celula_id: B, peca: 'Q', modelo: 'M', etapa: 1, operacao: 'TW', tipo: 'TW', minutos: 60, celula_mao_obra_id: null, ativo: true },
  ]
  const series = [{ serie: 'S1', modelo: 'M', line_on: '2026-12-01', line_on_replanejado: null, familia_maquina: 'PC', na_tripa: true }]
  const aps = [{
    id: '1', serie: 'S1', celula_id: A, peca: 'P', etapa: 1, tipo: 'concluida' as const, em: '2026-12-01T15:00:00Z',
    turno: 'DIA' as const, data_turno: '2026-12-01', minutos: 420, celula_mao_obra_id: A, posto_id: null,
  }]
  const estados = pecasDaTripa(series, tempos).map((p) => estadoDaPeca(p, indexarConcluidas(aps), '2026-12-01'))
  const base = {
    de: '2026-12-01', ate: '2026-12-01', agora: new Date('2026-12-01T20:00:00Z'), cfg, celulas, equipes, colaboradores,
    presencas: [{ data: '2026-12-01', turno: 'DIA' as const, colaborador_id: 'b1', status: 'faltou' as const, remanejado_para_posto: null }],
    postos: [], apontamentos: aps, paradas: [], estados,
  }
  const r = placar(base)
  it('equipe com produção fica na frente; faltas e entregas contadas', () => {
    expect(r.equipes.map((e) => e.nome)).toEqual(['Equipe 1', 'Equipe 2'])
    const e1 = r.equipes[0]
    expect(e1.detalhe).toBe('Diego / Luiz')
    expect(e1.horasPadrao).toBe(7)
    expect(e1.horasDisponiveis).toBeCloseTo(8.4 + 7.5)
    expect(e1.entregues).toBe(1)
    expect(e1.entregaPrazo).toBe(1)
    expect(r.equipes[1].faltas).toBe(1)
  })
  it('contra-mestres: um por equipe × turno com gente, nome do contra-mestre', () => {
    expect(r.contraMestres.map((c) => `${c.nome}|${c.detalhe}`)).toEqual(['Diego|Equipe 1 · dia', 'Luiz|Equipe 1 · noite', 'Alexandre|Equipe 2 · dia'])
    expect(r.contraMestres[0].performance).toBeCloseTo(7 / 8.4)
    expect(r.contraMestres[0].entregues).toBe(1)
    expect(r.contraMestres[1].entregues).toBe(0)
  })
  it('ao vivo: ritmo do turno até agora e células sem apontar', () => {
    // terça 01/12 às 14:00: do turno dia (07:30–16:30, 8 h de turno) passaram 5,5 h
    const v = aoVivo({ ...base, agora: new Date('2026-12-01T14:00:00-03:00'), turno: 'DIA', data: '2026-12-01', presencas: [] })
    const e1 = v.find((x) => x.nome === 'Diego')!
    expect(e1.esperadas).toBeCloseTo(8.4 * 0.85 * (5.5 / 8))
    expect(e1.ritmo).toBeCloseTo(7 / (8.4 * 0.85 * (5.5 / 8)))
    const e2 = v.find((x) => x.nome === 'Alexandre')!
    expect(e2.ritmo).toBe(0)
    expect(e2.semApontar[0]).toEqual({ celula: 'MESA', minutos: 330 })
  })
})
