// Monta as abas COLABORADORES, POSTOS e CÉLULAS E EQUIPES no mesmo formato da planilha,
// para poderem ser coladas de volta nela ou importadas de novo pelo app.
import type { Celula, Colaborador, Equipe, Posto } from './calculo'

type V = string | number | null
export interface AbaExportada {
  nome: string
  linhas: V[][]
  larguras: number[]
}

const simNao = (b: boolean) => (b ? 'Sim' : 'Não')

export function abasDeCadastro(args: {
  equipes: (Equipe & { contra_mestres: string | null })[]
  celulas: (Celula & { cm_dia: string | null; cm_noite: string | null })[]
  colaboradores: (Colaborador & { obs: string | null })[]
  postos: (Posto & { obs: string | null; ordem: number })[]
  quando: string
}): AbaExportada[] {
  const cel = new Map(args.celulas.map((c) => [c.id, c]))
  const eq = new Map(args.equipes.map((e) => [e.id, e]))
  const equipeDaCelula = (id: string | null) => {
    const c = id ? cel.get(id) : undefined
    return c?.equipe_id ? eq.get(c.equipe_id)?.nome ?? 'Sem equipe' : 'Sem equipe'
  }
  const ordemCel = (id: string | null) => (id ? cel.get(id)?.ordem ?? 999 : 999)

  // CÉLULAS E EQUIPES (INDIRETOS não entra: é implícita pelos colaboradores)
  const celulas = args.celulas.filter((c) => c.tipo !== 'indiretos').sort((a, b) => a.ordem - b.ordem)
  const equipes = [...args.equipes].sort((a, b) => a.ordem - b.ordem)
  const ce: V[][] = [
    [null, 'CÉLULAS, EQUIPES E CONTRA-MESTRES'],
    [null, `Exportado do app em ${args.quando}. Mude a equipe ou o contra-mestre aqui ou no app.`],
    [],
    [null, 'Célula', 'Equipe', 'Contra-mestre dia', 'Contra-mestre noite', null, 'Equipe', 'Contra-mestres'],
  ]
  const n = Math.max(celulas.length, equipes.length)
  for (let i = 0; i < n; i++) {
    const c = celulas[i]
    const e = equipes[i]
    ce.push([
      null,
      c?.nome ?? null, c ? equipeDaCelula(c.id) : null, c?.cm_dia ?? null, c?.cm_noite ?? null,
      null, e?.nome ?? null, e?.contra_mestres ?? null,
    ])
  }

  // COLABORADORES
  const co: V[][] = [
    [null, 'COLABORADORES POR CÉLULA E TURNO'],
    [null, `Exportado do app em ${args.quando}. Ativo "Não" = não conta na capacidade.`],
    [],
    [null, 'Nome', 'Célula', 'Posto / função', 'Turno', 'Ativo?', 'Equipe', 'Horas líquidas/dia', 'Observação'],
  ]
  const cols = [...args.colaboradores].sort((a, b) =>
    ordemCel(a.celula_id) - ordemCel(b.celula_id) || a.turno.localeCompare(b.turno) || a.nome.localeCompare(b.nome))
  for (const c of cols)
    co.push([
      null, c.nome, c.celula_id ? cel.get(c.celula_id)?.nome ?? null : null, c.posto_funcao, c.turno, simNao(c.ativo),
      equipeDaCelula(c.celula_id), c.horas_liquidas, c.obs,
    ])

  // POSTOS
  const po: V[][] = [
    ['CADASTRO DE POSTOS DE TRABALHO'],
    [`Exportado do app em ${args.quando}. "Só faz": em branco = faz todos. Basta parte do código (PC500 vale para PC500LC-10M0).`],
    [null, null, null, 'SÓ FAZ (modelos)', null, null, null, 'NÃO FAZ (modelos)'],
    ['Célula', 'Etapa', 'Posto', '1', '2', '3', '4', '1', '2', '3', 'Ativo?', 'Observação'],
  ]
  const postos = [...args.postos].sort((a, b) => ordemCel(a.celula_id) - ordemCel(b.celula_id) || a.ordem - b.ordem)
  for (const p of postos) {
    const so = [...p.so_faz.slice(0, 4), null, null, null, null].slice(0, 4)
    const nao = [...p.nao_faz.slice(0, 3), null, null, null].slice(0, 3)
    po.push([cel.get(p.celula_id)?.nome ?? null, p.etapa, p.nome, ...so, ...nao, simNao(p.ativo), p.obs])
  }

  return [
    { nome: 'CÉLULAS E EQUIPES', linhas: ce, larguras: [3, 20, 12, 34, 34, 3, 12, 30] },
    { nome: 'COLABORADORES', linhas: co, larguras: [3, 42, 20, 34, 8, 8, 12, 10, 30] },
    { nome: 'POSTOS', linhas: po, larguras: [18, 18, 36, 9, 9, 9, 9, 9, 9, 9, 8, 30] },
  ]
}

/** Gera e baixa o .xlsx no navegador. */
export async function baixarXlsx(abas: AbaExportada[], arquivo: string) {
  const { default: escrever } = await import('write-excel-file/browser')
  const folhas = abas.map((a) => ({
    sheet: a.nome,
    columns: a.larguras.map((width) => ({ width })),
    data: a.linhas.map((l, i) =>
      l.map((v) => (v == null ? null : { value: v, ...(i === 3 ? { fontWeight: 'bold' as const } : {}) })),
    ),
  }))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blob = await (escrever as any)(folhas).toBlob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = arquivo
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
