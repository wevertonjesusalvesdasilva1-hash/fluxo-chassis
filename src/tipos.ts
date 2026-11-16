export type Familia = { id: string; nome: string }
export type Etapa = {
  id: string; familiaId: string; nome: string; tipo: 'peca' | 'processo'
  ordem: number; tempo: number; operadores: number; responsavel: string
}
export type Serie = {
  id: string; serie: string; modelo: string; familiaId: string
  dia: string; lineOn: string; prioridade: number; start?: number
}
export type Apontamento = { plano?: number; real?: string; nota?: string }
export type Turno = { id: string; nome: string; entrada: string; saida: string; almocoIni: string; almocoFim: string }
export type Perfil = 'leitura' | 'lider' | 'admin'
export type Estado = {
  familias: Familia[]; etapas: Etapa[]; series: Serie[]
  apont: Record<string, Apontamento>
  tempos: Record<string, number> // `${modelo}|${etapaNome}` -> min
  turnos: Turno[]; responsaveis: string[]
  motivos: Record<string, string> // serieId -> motivo do atraso
  perfil: Perfil
}
