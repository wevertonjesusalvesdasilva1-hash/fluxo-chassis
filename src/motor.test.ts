import { describe, expect, it } from 'vitest'
import { calcularPlano, horaExtra, horasTurno, previsto, statusSerie } from './motor'
import type { Estado } from './tipos'

const base: Pick<Estado, 'etapas' | 'series' | 'apont' | 'tempos'> = {
  etapas: [
    { id: 'p1', familiaId: 'f', nome: 'Peça', tipo: 'peca', ordem: 1, tempo: 0, operadores: 0, responsavel: '' },
    { id: 'a', familiaId: 'f', nome: 'Montar', tipo: 'processo', ordem: 2, tempo: 60, operadores: 2, responsavel: '' },
    { id: 'b', familiaId: 'f', nome: 'Soldar', tipo: 'processo', ordem: 3, tempo: 30, operadores: 2, responsavel: '' },
  ],
  series: [
    { id: 's1', serie: '1', modelo: 'M', familiaId: 'f', dia: '2026-11-16', lineOn: '', prioridade: 1, start: 360 },
    { id: 's2', serie: '2', modelo: 'M', familiaId: 'f', dia: '2026-11-16', lineOn: '', prioridade: 2, start: 360 },
  ],
  apont: {}, tempos: {},
}

describe('motor', () => {
  it('encadeia processos e enfileira séries', () => {
    const p = calcularPlano(base, 'f', '2026-11-16')
    expect(p.s1.a).toBe(360); expect(p.s1.b).toBe(420)
    expect(p.s2.a).toBe(420); expect(p.s2.b).toBe(480)
  })
  it('sem start não há plano', () => {
    const e = { ...base, series: [{ ...base.series[0], start: undefined }] }
    expect(calcularPlano(e, 'f', '2026-11-16').s1.a).toBeUndefined()
  })
  it('correção manual recalcula as seguintes', () => {
    const e = { ...base, apont: { 's1:a': { plano: 400 } } }
    const p = calcularPlano(e, 'f', '2026-11-16')
    expect(p.s1.a).toBe(400); expect(p.s1.b).toBe(460)
  })
  it('tempo por modelo tem prioridade', () => {
    const e = { ...base, tempos: { 'M|Montar': 90 } }
    expect(calcularPlano(e, 'f', '2026-11-16').s1.b).toBe(450)
  })
  it('previsto e hora extra', () => {
    expect(previsto(base.series[0], base.etapas, {})).toBe(1.5)
    const t = { id: 't', nome: 'T1', entrada: '06:00', saida: '15:00', almocoIni: '11:00', almocoFim: '12:00' }
    expect(horasTurno(t)).toBe(8)
    expect(horaExtra(8.5, [t])).toBe(true)
    expect(horaExtra(8, [t])).toBe(false)
  })
  it('atraso conta minutos', () => {
    const p = calcularPlano(base, 'f', '2026-11-16').s1
    const st = statusSerie(base.series[0], base.etapas, p, {}, new Date(2026, 10, 16, 6, 1))
    expect(st.find(x => x.etapa.id === 'a')!.status).toBe('atrasada')
    expect(st.find(x => x.etapa.id === 'b')!.status).toBe('aguardando')
  })
})
