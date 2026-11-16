import { hojeISO } from './motor'
import type { Estado, Etapa } from './tipos'

const dia = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return hojeISO(d) }

function etapasDe(familiaId: string, defs: [string, 'peca' | 'processo', number, string][]): Etapa[] {
  return defs.map(([nome, tipo, tempo, resp], i) => ({
    id: `${familiaId}-${i + 1}`, familiaId, nome, tipo, ordem: i + 1, tempo, operadores: tipo === 'peca' ? 0 : 2, responsavel: resp,
  }))
}

export function estadoInicial(): Estado {
  const etapas = [
    ...etapasDe('tf', [
      ['Chapa lateral', 'peca', 0, 'Corte'], ['Montagem', 'processo', 60, 'Carlos'],
      ['Solda 1', 'processo', 90, 'Marta'], ['Solda 2', 'processo', 60, 'Marta'], ['Inspeção', 'processo', 30, 'Bruno'],
    ]),
    ...etapasDe('mf', [
      ['Viga principal', 'peca', 0, 'Corte'], ['Pré-montagem', 'processo', 45, 'Carlos'],
      ['Solda', 'processo', 120, 'Marta'], ['Usinagem', 'processo', 75, 'Paulo'], ['Pintura', 'processo', 60, 'Bruno'],
    ]),
  ]
  const modelos = ['PC200', 'PC300', 'D65']
  const series = ['tf', 'mf'].flatMap((f, fi) =>
    [0, 1, 2, 3].map(i => ({
      id: `${f}-s${i}`, serie: String(41000 + fi * 100 + i), modelo: modelos[(i + fi) % 3], familiaId: f,
      dia: dia(i < 3 ? 0 : 1), lineOn: dia(2 + i), prioridade: i + 1,
      start: i === 0 ? 6 * 60 : undefined,
    })))
  return {
    familias: [{ id: 'tf', nome: 'T.FRAME' }, { id: 'mf', nome: 'MAIN FRAME' }],
    etapas, series, apont: {}, tempos: { 'D65|Solda 1': 110 },
    turnos: [
      { id: 't1', nome: 'Turno 1', entrada: '06:00', saida: '15:00', almocoIni: '11:00', almocoFim: '12:00' },
      { id: 't2', nome: 'Turno 2', entrada: '15:00', saida: '23:48', almocoIni: '19:00', almocoFim: '20:00' },
    ],
    responsaveis: ['Carlos', 'Marta', 'Bruno', 'Paulo', 'Corte'], motivos: {}, perfil: 'admin',
  }
}
