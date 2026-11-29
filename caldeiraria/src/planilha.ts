// Lê a planilha "TEMPO PADRÃO - PLANO DE PRODUÇÃO.xlsx" (já aberta em abas → linhas) e monta
// o pacote que a função cal_importar do banco recebe. As colunas são achadas pelo cabeçalho,
// não pela posição, para a planilha poder ganhar colunas/linhas sem quebrar a importação.

export type Valor = string | number | boolean | Date | null | undefined
export type Aba = { nome: string; linhas: Valor[][] }

export interface Pacote {
  config?: {
    horas_dia?: number
    horas_noite?: number
    dias_uteis?: number
    meta?: number
    periodos?: { periodo: string; inicio: string; fim: string; turno: string; tipo: string; dia_seguinte: boolean }[]
    feriados?: string[]
    dias_extras?: string[]
  }
  equipes?: { nome: string; contra_mestres: string | null; ordem: number }[]
  celulas?: { nome: string; equipe: string | null; cm_dia: string | null; cm_noite: string | null; tipo: string; ordem: number }[]
  colaboradores?: {
    nome: string; celula: string | null; posto_funcao: string | null; turno: 'DIA' | 'NOITE'
    ativo: boolean; horas_liquidas: number | null; obs: string | null
  }[]
  postos?: { celula: string; etapa: string; nome: string; so_faz: string[]; nao_faz: string[]; ativo: boolean; obs: string | null; ordem: number }[]
  tempo_padrao?: {
    celula: string; peca: string; modelo: string; etapa: number; operacao: string; tipo: string
    minutos: number | null; celula_mao_obra: string | null
  }[]
  tripa?: { serie: string; modelo: string; familia: string; line_on: string | null; line_on_replanejado: string | null }[]
}

export interface Leitura {
  pacote: Pacote
  avisos: string[]
  abasLidas: string[]
}

export const ABAS_TRIPA = ['PC', 'BULLDOZER', 'WA', 'GD'] as const

// ---------------------------------------------------------------- utilidades

const norm = (v: Valor): string =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()

const texto = (v: Valor): string | null => {
  if (v == null) return null
  if (v instanceof Date) return dataISO(v)
  const s = String(v).replace(/\s+/g, ' ').trim()
  return s === '' ? null : s
}

const numero = (v: Valor): number | null => {
  if (v == null || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

const simNao = (v: Valor, padrao = true): boolean => {
  const s = norm(v)
  if (s === '') return padrao
  return !['NAO', 'N', 'FALSE', '0', 'INATIVO'].includes(s)
}

/** Datas do Excel chegam como meia-noite UTC; usa as partes em UTC para não "voltar um dia". */
export function dataISO(v: Valor): string | null {
  if (v == null || v === '') return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10)
  if (typeof v === 'number') {
    // número de série do Excel
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000)
    return d.toISOString().slice(0, 10)
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (m) {
    const ano = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${ano}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  return null
}

function horaHHMM(v: Valor): string | null {
  if (v instanceof Date) return v.toISOString().slice(11, 16)
  if (typeof v === 'number') {
    const min = Math.round((v % 1) * 1440)
    return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
  }
  const m = String(v ?? '').match(/^(\d{1,2}):(\d{2})/)
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null
}

function acharAba(abas: Aba[], nome: string): Aba | undefined {
  const n = norm(nome)
  return abas.find((a) => norm(a.nome) === n)
}

/** Acha a linha de cabeçalho que tem todas as colunas pedidas; devolve o índice de cada uma. */
function cabecalho(aba: Aba, colunas: Record<string, string[]>, obrigatorias: string[]) {
  for (let i = 0; i < Math.min(aba.linhas.length, 30); i++) {
    const linha = aba.linhas[i].map(norm)
    const idx: Record<string, number> = {}
    for (const [chave, nomes] of Object.entries(colunas)) {
      const j = linha.findIndex((c) => nomes.some((n) => c === norm(n)))
      if (j >= 0) idx[chave] = j
    }
    if (obrigatorias.every((k) => idx[k] != null)) return { linha: i, idx }
  }
  return null
}

// ---------------------------------------------------------------- leitura

export function lerPlanilha(abas: Aba[]): Leitura {
  const pacote: Pacote = {}
  const avisos: string[] = []
  const abasLidas: string[] = []

  // CÉLULAS E EQUIPES
  const ce = acharAba(abas, 'CÉLULAS E EQUIPES')
  if (ce) {
    const h = cabecalho(ce, {
      celula: ['Célula'], equipe: ['Equipe'], cm_dia: ['Contra-mestre dia'], cm_noite: ['Contra-mestre noite'],
    }, ['celula', 'equipe'])
    if (!h) avisos.push('CÉLULAS E EQUIPES: cabeçalho Célula / Equipe não encontrado.')
    else {
      const celulas: NonNullable<Pacote['celulas']> = []
      const equipes = new Map<string, { nome: string; contra_mestres: string | null; ordem: number }>()
      // quadro lateral "Equipe | Contra-mestres" (à direita)
      const linhaCab = ce.linhas[h.linha].map(norm)
      const jEq2 = linhaCab.findIndex((c, j) => c === 'EQUIPE' && j > h.idx.cm_noite)
      const jCm2 = linhaCab.findIndex((c) => c === 'CONTRA-MESTRES')
      for (const l of ce.linhas.slice(h.linha + 1)) {
        const nome = texto(l[h.idx.celula])
        if (nome) {
          const eq = texto(l[h.idx.equipe])
          const ehSem = !eq || norm(eq) === 'SEM EQUIPE'
          if (eq && !ehSem && !equipes.has(eq)) equipes.set(eq, { nome: eq, contra_mestres: null, ordem: equipes.size + 1 })
          const n = norm(nome)
          celulas.push({
            nome,
            equipe: ehSem ? null : eq,
            cm_dia: texto(l[h.idx.cm_dia]),
            cm_noite: texto(l[h.idx.cm_noite]),
            tipo: n === 'DECK' ? 'deck' : n === 'INDIRETOS' ? 'indiretos' : 'producao',
            ordem: celulas.length + 1,
          })
        }
        if (jEq2 >= 0 && jCm2 >= 0) {
          const eq2 = texto(l[jEq2])
          if (eq2 && norm(eq2) !== 'SEM EQUIPE') {
            const e = equipes.get(eq2) ?? { nome: eq2, contra_mestres: null, ordem: 0 }
            e.contra_mestres = texto(l[jCm2])
            equipes.set(eq2, e)
          }
        }
      }
      const ordenadas = [...equipes.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))
      ordenadas.forEach((e, i) => (e.ordem = i + 1))
      pacote.equipes = ordenadas
      pacote.celulas = celulas
      abasLidas.push(ce.nome)
    }
  } else avisos.push('Aba CÉLULAS E EQUIPES não encontrada.')

  // COLABORADORES
  const co = acharAba(abas, 'COLABORADORES')
  if (co) {
    const h = cabecalho(co, {
      nome: ['Nome'], celula: ['Célula'], posto: ['Posto / função', 'Posto/função', 'Posto'], turno: ['Turno'],
      ativo: ['Ativo?', 'Ativo'], horas: ['Horas líquidas/dia', 'Horas liquidas/dia'], obs: ['Observação'],
    }, ['nome', 'celula', 'turno'])
    if (!h) avisos.push('COLABORADORES: cabeçalho Nome / Célula / Turno não encontrado.')
    else {
      const lista: NonNullable<Pacote['colaboradores']> = []
      const vistos = new Set<string>()
      for (const l of co.linhas.slice(h.linha + 1)) {
        const nome = texto(l[h.idx.nome])
        if (!nome) continue
        if (vistos.has(norm(nome))) {
          avisos.push(`COLABORADORES: "${nome}" aparece mais de uma vez; ficou a primeira linha.`)
          continue
        }
        vistos.add(norm(nome))
        const t = norm(l[h.idx.turno])
        lista.push({
          nome,
          celula: texto(l[h.idx.celula]),
          posto_funcao: h.idx.posto != null ? texto(l[h.idx.posto]) : null,
          turno: t.startsWith('NOIT') ? 'NOITE' : 'DIA',
          ativo: h.idx.ativo != null ? simNao(l[h.idx.ativo]) : true,
          horas_liquidas: h.idx.horas != null ? numero(l[h.idx.horas]) : null,
          obs: h.idx.obs != null ? texto(l[h.idx.obs]) : null,
        })
      }
      pacote.colaboradores = lista
      abasLidas.push(co.nome)
    }
  } else avisos.push('Aba COLABORADORES não encontrada.')

  // POSTOS: Célula | Etapa | Posto | só faz 1..4 | não faz 1..3 | Ativo? | Observação
  const po = acharAba(abas, 'POSTOS')
  if (po) {
    const h = cabecalho(po, {
      celula: ['Célula'], etapa: ['Etapa'], posto: ['Posto'], ativo: ['Ativo?', 'Ativo'], obs: ['Observação'],
    }, ['celula', 'etapa', 'posto'])
    if (!h) avisos.push('POSTOS: cabeçalho Célula / Etapa / Posto não encontrado.')
    else {
      const ini = h.idx.posto + 1
      const fimSo = ini + 4
      const fimNao = fimSo + 3
      const lista: NonNullable<Pacote['postos']> = []
      const vistos = new Set<string>()
      for (const l of po.linhas.slice(h.linha + 1)) {
        const celula = texto(l[h.idx.celula])
        const etapa = texto(l[h.idx.etapa])
        const nome = texto(l[h.idx.posto])
        if (!celula || !etapa || !nome) continue
        const k = `${norm(celula)}|${norm(etapa)}|${norm(nome)}`
        if (vistos.has(k)) continue
        vistos.add(k)
        const pega = (a: number, b: number) =>
          l.slice(a, b).map(texto).filter((x): x is string => !!x)
        lista.push({
          celula, etapa, nome,
          so_faz: pega(ini, fimSo),
          nao_faz: pega(fimSo, fimNao),
          ativo: h.idx.ativo != null ? simNao(l[h.idx.ativo]) : true,
          obs: h.idx.obs != null ? texto(l[h.idx.obs]) : null,
          ordem: lista.length + 1,
        })
      }
      pacote.postos = lista
      abasLidas.push(po.nome)
    }
  } else avisos.push('Aba POSTOS não encontrada.')

  // BASE TEMPO PADRÃO
  const bt = acharAba(abas, 'BASE TEMPO PADRÃO')
  if (bt) {
    const h = cabecalho(bt, {
      celula: ['Célula'], peca: ['Peça'], modelo: ['Modelo'], etapa: ['Etapa'], operacao: ['Operação'],
      tipo: ['Tipo'], minutos: ['Tempo (min)'], mao: ['Célula da mão de obra'],
    }, ['celula', 'peca', 'modelo', 'etapa', 'operacao', 'minutos'])
    if (!h) avisos.push('BASE TEMPO PADRÃO: cabeçalho Célula / Peça / Modelo / Etapa / Operação / Tempo (min) não encontrado.')
    else {
      const tipos = new Set(['TW', 'SAW', 'RAW', 'USINAGEM', 'OUTRO'])
      const lista: NonNullable<Pacote['tempo_padrao']> = []
      const vistos = new Set<string>()
      for (const l of bt.linhas.slice(h.linha + 1)) {
        const celula = texto(l[h.idx.celula])
        const peca = texto(l[h.idx.peca])
        const modelo = texto(l[h.idx.modelo])
        const etapa = numero(l[h.idx.etapa])
        const operacao = texto(l[h.idx.operacao])
        if (!celula || !peca || !modelo || etapa == null || !operacao) continue
        const k = `${celula}|${peca}|${modelo}|${etapa}`
        if (vistos.has(k)) continue
        vistos.add(k)
        const tipo = norm(h.idx.tipo != null ? l[h.idx.tipo] : '')
        const min = numero(l[h.idx.minutos])
        lista.push({
          celula, peca, modelo, etapa: Math.round(etapa), operacao,
          tipo: tipos.has(tipo) ? tipo : 'OUTRO',
          minutos: min != null && min > 0 ? min : null,
          celula_mao_obra: h.idx.mao != null ? texto(l[h.idx.mao]) : null,
        })
      }
      pacote.tempo_padrao = lista
      abasLidas.push(bt.nome)
    }
  } else avisos.push('Aba BASE TEMPO PADRÃO não encontrada.')

  // TRIPA: PC, BULLDOZER, WA, GD
  const tripa: NonNullable<Pacote['tripa']> = []
  const series = new Set<string>()
  for (const fam of ABAS_TRIPA) {
    const a = acharAba(abas, fam)
    if (!a) continue
    const h = cabecalho(a, {
      modelo: ['Modelo'], serie: ['Série'], line_on: ['LINE-ON', 'LINE ON'],
      replan: ['LINE-ON REPLANEJADO', 'LINE ON REPLANEJADO'],
    }, ['modelo', 'serie'])
    if (!h) {
      avisos.push(`${a.nome}: cabeçalho Modelo / Série não encontrado.`)
      continue
    }
    for (const l of a.linhas.slice(h.linha + 1)) {
      const serie = texto(l[h.idx.serie])
      const modelo = texto(l[h.idx.modelo])
      if (!serie || !modelo) continue
      if (series.has(serie)) {
        avisos.push(`Tripa: a série ${serie} aparece mais de uma vez; ficou a primeira.`)
        continue
      }
      series.add(serie)
      tripa.push({
        serie, modelo, familia: fam,
        line_on: h.idx.line_on != null ? dataISO(l[h.idx.line_on]) : null,
        line_on_replanejado: h.idx.replan != null ? dataISO(l[h.idx.replan]) : null,
      })
    }
    abasLidas.push(a.nome)
  }
  if (tripa.length) pacote.tripa = tripa
  else avisos.push('Nenhuma aba da tripa (PC, BULLDOZER, WA, GD) com séries.')

  // CARGA × CAPACIDADE (D4..D7) — procurado pelo rótulo, com o valor na coluna D
  const cc = acharAba(abas, 'CARGA × CAPACIDADE') ?? acharAba(abas, 'CARGA X CAPACIDADE')
  const cfg: NonNullable<Pacote['config']> = {}
  if (cc) {
    const rotulo = (r: string) => {
      const l = cc.linhas.find((x) => x.some((c) => norm(c).startsWith(norm(r))))
      return l ? numero(l[3]) ?? l.map(numero).find((n) => n != null) ?? null : null
    }
    const hd = rotulo('Horas líquidas por dia – turno dia')
    const hn = rotulo('Horas líquidas por dia – turno noite')
    const du = rotulo('Dias úteis')
    const meta = rotulo('Meta de performance')
    if (hd != null) cfg.horas_dia = hd
    if (hn != null) cfg.horas_noite = hn
    if (du != null) cfg.dias_uteis = Math.round(du)
    if (meta != null) cfg.meta = meta > 1.5 ? meta / 100 : meta
    abasLidas.push(cc.nome)
  }

  // TURNOS: períodos, feriados (coluna B) e sábados/domingos com produção (coluna D)
  const tu = acharAba(abas, 'TURNOS')
  if (tu) {
    const h = cabecalho(tu, { periodo: ['Período'], inicio: ['Início'], fim: ['Fim'], turno: ['Turno'], tipo: ['Tipo'], seg: ['Começa no dia seguinte?'] }, ['periodo', 'inicio', 'fim', 'turno'])
    if (h) {
      const periodos: NonNullable<NonNullable<Pacote['config']>['periodos']> = []
      for (const l of tu.linhas.slice(h.linha + 1)) {
        const p = texto(l[h.idx.periodo])
        const ini = horaHHMM(l[h.idx.inicio])
        const fim = horaHHMM(l[h.idx.fim])
        if (!p || !ini || !fim) break
        periodos.push({
          periodo: p, inicio: ini, fim, turno: norm(l[h.idx.turno]),
          tipo: h.idx.tipo != null ? texto(l[h.idx.tipo]) ?? '' : '',
          dia_seguinte: h.idx.seg != null ? simNao(l[h.idx.seg], false) : false,
        })
      }
      if (periodos.length) cfg.periodos = periodos
    }
    const iFer = tu.linhas.findIndex((l) => l.some((c) => norm(c).startsWith('FERIADOS')))
    if (iFer >= 0) {
      const cab = tu.linhas[iFer].map(norm)
      const jF = cab.findIndex((c) => c.startsWith('FERIADOS'))
      const jE = cab.findIndex((c) => c.startsWith('SABADOS'))
      const fer: string[] = []
      const ext: string[] = []
      for (const l of tu.linhas.slice(iFer + 1)) {
        const f = l[jF] instanceof Date || typeof l[jF] === 'number' ? dataISO(l[jF]) : null
        const e = jE >= 0 && (l[jE] instanceof Date || typeof l[jE] === 'number') ? dataISO(l[jE]) : null
        if (f) fer.push(f)
        if (e) ext.push(e)
      }
      cfg.feriados = fer
      cfg.dias_extras = ext
    }
    abasLidas.push(tu.nome)
  }
  if (Object.keys(cfg).length) pacote.config = cfg

  return { pacote, avisos, abasLidas }
}

/** Modelos da tripa que não têm nenhuma linha de tempo padrão (casamento por texto exato). */
export function modelosSemTempo(p: Pacote, temposExistentes: string[] = []): string[] {
  const com = new Set([...(p.tempo_padrao ?? []).map((t) => t.modelo), ...temposExistentes])
  return [...new Set((p.tripa ?? []).map((t) => t.modelo))].filter((m) => !com.has(m)).sort()
}

export interface MudancaReplan {
  serie: string
  modelo: string
  de: string | null // replan (ou line-on) que estava no sistema
  para: string | null // o que vem na planilha
  dias: number | null // positivo = empurrou para frente
}

/** O que a tripa da planilha muda em relação ao que está no sistema (antes de carregar). */
export function diferencasTripa(
  tripa: NonNullable<Pacote['tripa']>,
  atuais: { serie: string; modelo: string; line_on: string | null; line_on_replanejado: string | null; familia_maquina: string | null; na_tripa: boolean | null }[],
) {
  const efetivo = (lo: string | null, rp: string | null) => rp ?? lo
  const dias = (a: string | null, b: string | null) =>
    a && b ? Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86400000) : null
  const mapa = new Map(atuais.map((s) => [s.serie, s]))
  const novas: typeof tripa = []
  const mudaram: MudancaReplan[] = []
  const voltam: string[] = []
  for (const t of tripa) {
    const s = mapa.get(t.serie)
    if (!s || s.na_tripa == null) { novas.push(t); continue }
    if (s.na_tripa === false) voltam.push(t.serie)
    const de = efetivo(s.line_on, s.line_on_replanejado)
    const para = efetivo(t.line_on, t.line_on_replanejado)
    if (de !== para) mudaram.push({ serie: t.serie, modelo: t.modelo, de, para, dias: dias(de, para) })
  }
  const naPlanilha = new Set(tripa.map((t) => t.serie))
  const familias = new Set(tripa.map((t) => t.familia))
  const saem = atuais.filter((s) => s.na_tripa && s.familia_maquina && familias.has(s.familia_maquina) && !naPlanilha.has(s.serie))
  mudaram.sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0) || a.serie.localeCompare(b.serie))
  return { novas, mudaram, saem, voltam }
}
