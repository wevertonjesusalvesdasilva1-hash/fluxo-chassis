import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { somarDias } from '../calculo'
import { TopoAzul } from '../componentes/TopoAzul'
import { dataBR, dataHora, hora, Modal, useAviso } from '../componentes/ui'
import { type ApontamentoRow, useDados } from '../dados'
import {
  analisarKuraire, type Combinacao, decisoesDe, entreguePlano, familiaProcesso, hm, ondeAparece, PARAMETROS_PADRAO, type Processo, PROCESSOS, type Status,
} from '../kuraire'
import { primeiroNome } from '../placar'
import { useAcesso } from '../sessao'
import { erroTexto, sb } from '../supabase'

// Kuraire (Mais → Indicadores): 1 · Entregue (kuraire entregue × plano), 2 · Diferença (tempo padrão × real, decisão do
// supervisor), 3 · Histórico de tempo padrão. Kuraire = só o entregue (tempo padrão das etapas concluídas); o tempo real
// não entra no kuraire nem na performance: serve só para achar diferença.

const AZUL = '#140A9A' // bateu o plano
const AZUL_CLARO = '#8C93D8' // abaixo do plano
const AMARELO = '#FFC20E' // plano
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const ds = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay()
const h1 = (min: number) => `${(min / 60).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`

type Aba = 'entregue' | 'analise' | 'historico'

/** Quantas diferenças esperam decisão do supervisor (contador amarelo em Mais). */
export function useSugestoesKuraire(ativo: boolean) {
  const d = useDados()
  return useMemo(() => {
    if (!ativo) return 0
    return analisarKuraire(d, d.kuraireParametros ?? PARAMETROS_PADRAO, decisoesDe(d)).filter((c) => c.status === 'diferenca').length
  }, [ativo, d.apontamentos, d.tempos, d.paradas, d.kuraireHistorico, d.kuraireParametros, d.acoesParadas]) // eslint-disable-line react-hooks/exhaustive-deps
}

export default function Kuraire() {
  const a = useAcesso()
  const [params, setParams] = useSearchParams()
  const aba = (a.admin ? params.get('aba') as Aba | null : null) ?? 'entregue'
  const setAba = (x: Aba) => setParams(x === 'entregue' ? {} : { aba: x }, { replace: true })
  return (
    <div className="space-y-3">
      <TopoAzul titulo="Kuraire">
        <div className={`mt-1.5 grid gap-1 rounded-xl bg-white/12 p-1 ${a.admin ? 'grid-cols-3' : 'grid-cols-1'}`} role="tablist" aria-label="Kuraire">
          {([['entregue', '1 · Entregue'], ['analise', '2 · Diferença'], ['historico', '3 · Histórico']] as const).filter(([k]) => a.admin || k === 'entregue').map(([k, r]) => (
            <button key={k} role="tab" aria-selected={aba === k} onClick={() => setAba(k)}
              className={`min-h-10 rounded-lg text-[14px] font-extrabold ${aba === k ? 'bg-white text-marinho' : 'text-white'}`}>{r}</button>
          ))}
        </div>
      </TopoAzul>
      {aba === 'entregue' && <Entregue />}
      {aba === 'analise' && a.admin && <Analise />}
      {aba === 'historico' && a.admin && <Historico />}
    </div>
  )
}

// ================================================================== 1 · Entregue

type Quebra = 'dia' | 'turno' | 'equipe' | 'celula'
interface Coluna { k: string; rotulo: string; sub?: string; plano: number; entregue: number; etapas: ApontamentoRow[] }

function Entregue() {
  const d = useDados()
  const a = useAcesso()
  const hoje = d.turnoAtual.data
  const [proc, setProc] = useState<Processo | null>(null)
  const [periodo, setPeriodo] = useState<'mes' | 'semana' | 'anterior' | 'intervalo'>('mes')
  const [de, setDe] = useState(`${hoje.slice(0, 8)}01`)
  const [ate, setAte] = useState(hoje)
  const [quebra, setQuebra] = useState<Quebra>('dia')
  const [sel, setSel] = useState<string | null>(null)

  const mesAnt = somarDias(`${hoje.slice(0, 8)}01`, -1)
  const iv = periodo === 'mes' ? { de: `${hoje.slice(0, 8)}01`, ate: hoje }
    : periodo === 'semana' ? { de: somarDias(hoje, -((ds(hoje) + 6) % 7)), ate: hoje }
    : periodo === 'anterior' ? { de: `${mesAnt.slice(0, 8)}01`, ate: mesAnt }
    : { de: de <= ate ? de : ate, ate: de <= ate ? ate : de }

  // escopo: o líder vê só a própria equipe
  const lider = a.papel === 'lider'
  const prod = d.celulas.filter((c) => c.ativo && c.tipo === 'producao')
  const minhasEq = new Set(prod.filter((c) => a.celulas.some((m) => m.id === c.id)).map((c) => c.equipe_id))
  const escopo = useMemo(() => new Set(prod.filter((c) => !lider || minhasEq.has(c.equipe_id)).map((c) => c.id)), [d.celulas, lider, a.celulas]) // eslint-disable-line react-hooks/exhaustive-deps

  const linhas = useMemo(() => entreguePlano(d, iv.de, iv.ate, escopo, proc),
    [iv.de, iv.ate, escopo, proc, d.apontamentos, d.presencas, d.colaboradores, d.cfg, d.tempos, Math.floor(d.agora.getTime() / 60000)]) // eslint-disable-line react-hooks/exhaustive-deps

  const agrupar = (chave: (l: (typeof linhas)[number]) => string, rotulo: (k: string) => { r: string; sub?: string }, ordem?: (a: string, b: string) => number) => {
    const m = new Map<string, Coluna>()
    for (const l of linhas) {
      const k = chave(l)
      const c = m.get(k) ?? { k, ...{ rotulo: rotulo(k).r, sub: rotulo(k).sub }, plano: 0, entregue: 0, etapas: [] }
      c.plano += l.plano; c.entregue += l.entregue; c.etapas.push(...l.etapas)
      m.set(k, c)
    }
    return [...m.values()].sort((x, y) => (ordem ? ordem(x.k, y.k) : x.k.localeCompare(y.k)))
  }
  const eqDe = (cel: string) => d.mapaCelulas.get(cel)?.equipe_id ?? '—'
  const nomeEq = (id: string) => d.equipes.find((q) => q.id === id)?.nome ?? 'Sem equipe'
  const porDia = agrupar((l) => l.data, (k) => ({ r: `${+k.slice(8)}`, sub: SEM[ds(k)] }))
  const colunas = quebra === 'dia' ? porDia
    : quebra === 'turno' ? agrupar((l) => `${l.data}|${l.turno}`, (k) => ({ r: `${+k.slice(8, 10)}`, sub: k.endsWith('DIA') ? 'D' : 'N' }))
    : quebra === 'equipe' ? agrupar((l) => eqDe(l.celula), (k) => ({ r: nomeEq(k) }), (x, y) => nomeEq(x).localeCompare(nomeEq(y), 'pt-BR', { numeric: true }))
    : agrupar((l) => l.celula, (k) => ({ r: d.mapaCelulas.get(k)?.nome ?? '—' }), (x, y) => (d.mapaCelulas.get(x)?.ordem ?? 0) - (d.mapaCelulas.get(y)?.ordem ?? 0))
  const porEquipe = agrupar((l) => eqDe(l.celula), (k) => ({ r: nomeEq(k) }), (x, y) => nomeEq(x).localeCompare(nomeEq(y), 'pt-BR', { numeric: true }))
  const entregue = linhas.reduce((s, l) => s + l.entregue, 0)
  const plano = linhas.reduce((s, l) => s + l.plano, 0)
  const atend = plano > 0 ? entregue / plano : null
  const diasComPlano = porDia.filter((x) => x.plano > 0)
  const bateram = diasComPlano.filter((x) => x.entregue >= x.plano).length
  const selCol = colunas.find((c) => c.k === sel)

  const chip = (on: boolean) => `min-h-10 shrink-0 rounded-full border px-3.5 text-[14px] font-bold ${on ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-800'}`
  return (
    <div className="space-y-3">
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4" role="group" aria-label="Processo">
        {[...PROCESSOS.filter((x) => x !== 'Outros'), 'Todos'].map((x) => (
          <button key={x} aria-pressed={x === 'Todos' ? !proc : proc === x} className={chip(x === 'Todos' ? !proc : proc === x)} onClick={() => { setProc(x === 'Todos' ? null : x as Processo); setSel(null) }}>{x}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className="campo w-auto" value={periodo} onChange={(e) => { setPeriodo(e.target.value as typeof periodo); setSel(null) }} aria-label="Período">
          <option value="mes">Este mês</option>
          <option value="semana">Esta semana</option>
          <option value="anterior">Mês anterior</option>
          <option value="intervalo">Intervalo…</option>
        </select>
        {periodo === 'intervalo' && <>
          <input type="date" className="campo w-auto" value={de} max={hoje} onChange={(e) => e.target.value && setDe(e.target.value)} aria-label="De" />
          <input type="date" className="campo w-auto" value={ate} max={hoje} onChange={(e) => e.target.value && setAte(e.target.value)} aria-label="Até" />
        </>}
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-200/70 p-1" role="group" aria-label="Quebra">
          {([['dia', 'Por dia'], ['turno', 'Por turno'], ['equipe', 'Por equipe'], ['celula', 'Por célula']] as const).map(([k, r]) => (
            <button key={k} aria-pressed={quebra === k} onClick={() => { setQuebra(k); setSel(null) }}
              className={`min-h-10 rounded-lg px-2 text-[13px] font-bold whitespace-nowrap ${quebra === k ? 'bg-white text-marinho shadow-sm' : 'text-slate-700'}`}>{r}</button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 tab:grid-cols-4">
        <Numero rotulo="Kuraire entregue" valor={h1(entregue)} />
        <Numero rotulo="Plano" valor={h1(plano)} />
        <Numero rotulo="Atendimento" valor={atend == null ? '—' : `${Math.round(atend * 100)}%`} cor={atend == null ? undefined : atend >= 1 ? 'text-concluir' : 'text-atraso-forte'} />
        <Numero rotulo="Dias que bateram o plano" valor={diasComPlano.length ? `${bateram} de ${diasComPlano.length}` : '—'} />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[2fr_1fr]">
        <section className="cartao min-w-0 rounded-2xl p-3.5" aria-label="Entregue × plano">
          <h2 className="text-[15px] font-bold text-slate-900">Kuraire entregue × plano <span className="font-normal text-slate-600">· {({ dia: 'por dia', turno: 'por turno', equipe: 'por equipe', celula: 'por célula' } as const)[quebra]}</span></h2>
          <Legenda />
          {colunas.length === 0 ? <p className="mt-2 text-[14px] text-slate-600">Sem dados no período.</p>
            : <Colunas colunas={colunas} sel={sel} aoTocar={(k) => setSel(sel === k ? null : k)} rolarAoFim={quebra === 'dia' || quebra === 'turno'} />}
        </section>
        <section className="cartao min-w-0 rounded-2xl p-3.5" aria-label="Por equipe">
          <h2 className="text-[15px] font-bold text-slate-900">Por equipe</h2>
          {porEquipe.length === 0 ? <p className="mt-2 text-[14px] text-slate-600">Sem dados.</p> : <Colunas colunas={porEquipe} sel={null} aoTocar={() => {}} rodape />}
        </section>
      </div>

      {selCol && (
        <section className="cartao rounded-2xl p-3.5" aria-label="Etapas concluídas">
          <h2 className="text-[15px] font-bold text-slate-900">
            {quebra === 'dia' ? dataBR(selCol.k) : quebra === 'turno' ? `${dataBR(selCol.k.slice(0, 10))} · ${selCol.k.endsWith('DIA') ? 'dia' : 'noite'}` : selCol.rotulo}
            <span className="font-normal text-slate-600"> · {h1(selCol.entregue)} de {h1(selCol.plano)} · {selCol.etapas.length} etapa{selCol.etapas.length === 1 ? '' : 's'}</span>
          </h2>
          <ul className="mt-1.5 divide-y divide-slate-100">
            {[...selCol.etapas].sort((x, y) => y.em.localeCompare(x.em)).slice(0, 200).map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-2 py-1.5 text-[13px]">
                <span className="min-w-0"><b>{x.serie}</b> · {x.operacao} · {d.mapaCelulas.get(x.celula_id)?.nome}<span className="block text-slate-600">{dataBR(x.data_turno)} {hora(x.em)} · {x.contra_mestre ? primeiroNome(String(x.contra_mestre)) : ''}</span></span>
                <b className="shrink-0 tabular-nums">{hm(x.minutos)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-[12px] text-slate-500">
        Entregue = soma do kuraire das etapas concluídas (o tempo padrão vigente na hora do ok; é o mesmo valor de "horas produzidas"). Plano = horas disponíveis × meta, o mesmo cálculo do app; no turno em andamento, só a parte já passada.
        {proc && ' Com um processo escolhido, o plano da célula é proporcional ao peso dele no tempo padrão.'}
      </p>
    </div>
  )
}

function Numero({ rotulo, valor, cor }: { rotulo: string; valor: string; cor?: string }) {
  return (
    <div className="cartao rounded-2xl px-3 py-2.5">
      <div className="text-[13px] font-semibold text-slate-600">{rotulo}</div>
      <div className={`text-[24px] leading-8 font-extrabold tabular-nums ${cor ?? 'text-slate-900'}`}>{valor}</div>
    </div>
  )
}

function Legenda() {
  return (
    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-slate-700">
      <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm" style={{ background: AZUL }} />bateu o plano</span>
      <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm" style={{ background: AZUL_CLARO }} />abaixo do plano</span>
      <span className="flex items-center gap-1"><span className="inline-block h-[3px] w-4 rounded" style={{ background: AMARELO }} />plano</span>
    </div>
  )
}

/** Colunas: altura = entregue; azul escuro se bateu o plano, azul claro se ficou abaixo; traço amarelo = plano. Eixo começa em 0. */
function Colunas({ colunas, sel, aoTocar, rolarAoFim, rodape }: { colunas: Coluna[]; sel: string | null; aoTocar: (k: string) => void; rolarAoFim?: boolean; rodape?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (rolarAoFim && ref.current) ref.current.scrollLeft = ref.current.scrollWidth }, [rolarAoFim, colunas.length])
  const larg = rodape ? 72 : 30
  const W = Math.max(colunas.length * larg + 8, 280), H = rodape ? 180 : 170, T = 18, B = rodape ? 50 : 30
  const max = Math.max(1, ...colunas.flatMap((c) => [c.entregue, c.plano])) * 1.08
  const y = (v: number) => T + (H - T - B) * (1 - v / max)
  return (
    <div ref={ref} className="mt-1.5 overflow-x-auto pb-1">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" role="img"
        aria-label={colunas.map((c) => `${c.rotulo}: entregue ${h1(c.entregue)}, plano ${h1(c.plano)}`).join('; ')}>
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#CBD5E1" />
        {colunas.map((c, i) => {
          const x = 4 + i * larg, w = larg - (rodape ? 22 : 8), cx = x + w / 2
          const bateu = c.plano > 0 && c.entregue >= c.plano
          const top = y(c.entregue)
          const ultima = i === colunas.length - 1
          return (
            <g key={c.k} className="cursor-pointer" onClick={() => aoTocar(c.k)}>
              <title>{`${c.rotulo}${c.sub ? ` ${c.sub}` : ''}: entregue ${h1(c.entregue)} · plano ${h1(c.plano)} · atendimento ${c.plano > 0 ? Math.round((c.entregue / c.plano) * 100) + '%' : '—'} · ${c.etapas.length} etapas`}</title>
              <rect x={x - 3} y={T} width={larg} height={H - T} fill="transparent" />
              {c.entregue > 0 && (
                <path d={`M${x},${y(0)} V${top + 3} Q${x},${top} ${x + 3},${top} H${x + w - 3} Q${x + w},${top} ${x + w},${top + 3} V${y(0)} Z`}
                  fill={bateu ? AZUL : AZUL_CLARO} opacity={sel && sel !== c.k ? 0.4 : 1} />
              )}
              {c.plano > 0 && <line x1={x - 2} x2={x + w + 2} y1={y(c.plano)} y2={y(c.plano)} stroke={AMARELO} strokeWidth="3" strokeLinecap="round" />}
              {(ultima || rodape) && !rodape && <text x={cx} y={Math.min(top, y(c.plano)) - 5} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">{(c.entregue / 60).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}h</text>}
              {rodape ? (
                <>
                  <text x={cx} y={H - B + 15} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">{c.rotulo}</text>
                  <text x={cx} y={H - B + 29} textAnchor="middle" fontSize="11" fill="#0F172A">{h1(c.entregue)}</text>
                  <text x={cx} y={H - B + 43} textAnchor="middle" fontSize="10" fill="#64748B">plano {(c.plano / 60).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}</text>
                </>
              ) : (
                <>
                  <text x={cx} y={H - B + 13} textAnchor="middle" fontSize="10" fontWeight="700" fill={sel === c.k ? AZUL : '#334155'}>{c.rotulo}</text>
                  {c.sub && <text x={cx} y={H - B + 25} textAnchor="middle" fontSize="9" fill="#64748B">{c.sub}</text>}
                </>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

// ================================================================== 2 · Diferença (tempo padrão × real)

const ROT_STATUS: Record<Status, string> = { diferenca: '⚑ Diferença', ok: '✓ Tempo ok', variavel: '↔ Varia (não se repete)', poucos: '… Poucos dados', sem: '— Sem dados', tratando: '🛠 Em ação' }
const COR_STATUS: Record<Status, string> = { diferenca: 'bg-[#FFF4CC] text-slate-900 border-komatsu', ok: 'bg-concluir/12 text-[#146c34] border-concluir/40', variavel: 'bg-slate-100 text-slate-700 border-slate-300', poucos: 'bg-slate-100 text-slate-600 border-slate-300', sem: 'bg-white text-slate-500 border-slate-200', tratando: 'bg-[#E8E6FA] text-marinho border-marinho/30' }
const pctTxt = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`)

function Analise() {
  const d = useDados()
  const { aviso, avisar } = useAviso()
  const p = d.kuraireParametros ?? PARAMETROS_PADRAO
  const [proc, setProc] = useState<Processo | null>(null)
  const [cel, setCel] = useState<string>('*')
  const [soDif, setSoDif] = useState(false)
  const [aberta, setAberta] = useState<string | null>(null)
  const [analisar, setAnalisar] = useState<Combinacao | null>(null)

  const combos = useMemo(() => analisarKuraire(d, p, decisoesDe(d)),
    [d.apontamentos, d.tempos, d.paradas, d.kuraireHistorico, d.acoesParadas, p]) // eslint-disable-line react-hooks/exhaustive-deps
  const doFiltro = combos.filter((c) => c.pontos.length > 0 && (!proc || familiaProcesso(c.tp.operacao) === proc) && (cel === '*' || c.tp.celula_id === cel))
  const ordemSt: Record<Status, number> = { diferenca: 0, variavel: 1, tratando: 2, ok: 3, poucos: 4, sem: 5 }
  const lista = doFiltro.filter((c) => !soDif || c.status === 'diferenca')
    .sort((x, y) => ordemSt[x.status] - ordemSt[y.status] || Math.abs(y.dif ?? 0) - Math.abs(x.dif ?? 0) || y.pontos.length - x.pontos.length)
  const conta = (s: Status[]) => doFiltro.filter((c) => s.includes(c.status)).length
  const celulas = d.celulas.filter((c) => c.ativo && c.tipo === 'producao').sort((x, y) => x.ordem - y.ordem)
  const chip = (on: boolean) => `min-h-10 shrink-0 rounded-full border px-3.5 text-[14px] font-bold ${on ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-800'}`

  return (
    <div className="space-y-3">
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4" role="group" aria-label="Processo">
        {[...PROCESSOS.filter((x) => x !== 'Outros'), 'Todos'].map((x) => (
          <button key={x} aria-pressed={x === 'Todos' ? !proc : proc === x} className={chip(x === 'Todos' ? !proc : proc === x)} onClick={() => setProc(x === 'Todos' ? null : x as Processo)}>{x}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className="campo w-auto min-w-0 flex-1" value={cel} onChange={(e) => setCel(e.target.value)} aria-label="Célula">
          <option value="*">Todas as células</option>
          {celulas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
        <label className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-[14px] font-semibold">
          <input type="checkbox" className="h-5 w-5" checked={soDif} onChange={(e) => setSoDif(e.target.checked)} /> Só diferença
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2 tab:grid-cols-4">
        <Numero rotulo="Analisadas" valor={String(doFiltro.length)} />
        <Numero rotulo="Com diferença" valor={String(conta(['diferenca']))} cor={conta(['diferenca']) ? 'text-[#8a6400]' : undefined} />
        <Numero rotulo="Tempo ok" valor={String(conta(['ok']))} cor="text-concluir" />
        <Numero rotulo="Poucos / sem dados" valor={String(conta(['poucos', 'sem', 'variavel']))} />
      </div>
      <p className="text-[12px] text-slate-600">
        O tempo real não entra no kuraire nem na performance: serve só para achar diferença. Últimos {p.dias} dias · real = "levando Xh" do apontamento menos as paradas no posto ·
        válido entre {Math.round(p.faixa_min * 100)}% e {Math.round(p.faixa_max * 100)}% do tempo padrão · diferença com ≥ {p.min_validos} válidos, mediana fora de ±{Math.round(p.tolerancia * 100)}% e ≥ {Math.round(p.mesmo_lado * 100)}% do mesmo lado.
      </p>
      {lista.length === 0 ? <p className="cartao rounded-2xl p-3.5 text-[14px] text-slate-600">Nenhuma combinação com apontamentos neste filtro.</p> : (
        <ul className="space-y-2">
          {lista.slice(0, 200).map((c) => <LinhaCombo key={c.tp.id} c={c} aberta={aberta === c.tp.id} aoTocar={() => setAberta(aberta === c.tp.id ? null : c.tp.id)} aoAnalisar={() => setAnalisar(c)} />)}
        </ul>
      )}
      {analisar && <Decidir c={analisar} aoFechar={() => setAnalisar(null)} aoFeito={async (t) => { setAnalisar(null); await d.recarregar(['tempos', 'kuraire', 'painel']); avisar({ texto: t, tom: 'ok' }) }} />}
      {aviso}
    </div>
  )
}

function LinhaCombo({ c, aberta, aoTocar, aoAnalisar }: { c: Combinacao; aberta: boolean; aoTocar: () => void; aoAnalisar: () => void }) {
  const d = useDados()
  const difCor = c.dif == null ? 'text-slate-500' : c.dif > 0.1 ? 'text-atraso-forte' : c.dif < -0.1 ? 'text-concluir' : 'text-slate-800'
  return (
    <li className="cartao rounded-2xl p-3">
      <div className="grid grid-cols-1 items-center gap-2 lg:grid-cols-[minmax(0,2.2fr)_repeat(3,minmax(0,0.7fr))_minmax(0,2fr)_auto]">
        <button className="min-w-0 text-left" onClick={aoTocar} aria-expanded={aberta}>
          <div className="text-[15px] font-extrabold text-slate-900">{c.tp.modelo}</div>
          <div className="text-[13px] text-slate-600">{c.tp.operacao} · {d.mapaCelulas.get(c.tp.celula_id)?.nome} · {c.tp.peca}</div>
        </button>
        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] lg:contents">
          <div><span className="text-slate-500 lg:hidden">Tempo padrão </span><b className="text-[15px] tabular-nums">{hm(c.kuraire)}</b></div>
          <div><span className="text-slate-500 lg:hidden">Real (mediana) </span><b className="text-[15px] tabular-nums">{hm(c.mediana)}</b></div>
          <div><span className="text-slate-500 lg:hidden">Diferença </span><b className={`text-[15px] tabular-nums ${difCor}`}>{pctTxt(c.dif)}</b></div>
        </div>
        <Faixa c={c} />
        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <span className="text-[12px] text-slate-600 tabular-nums">{c.n} de {c.pontos.length} apont.</span>
          <span className={`rounded-full border px-2 py-0.5 text-[12px] font-bold ${COR_STATUS[c.status]}`}>{ROT_STATUS[c.status]}{c.status === 'tratando' && c.decisao?.prazo ? ` até ${dataBR(c.decisao.prazo)}` : ''}</span>
          {c.n > 0 && <button className="min-h-10 rounded-xl bg-marinho px-3 text-[14px] font-bold text-white" onClick={aoAnalisar}>Analisar</button>}
        </div>
      </div>
      {aberta && (
        <ul className="mt-2 divide-y divide-slate-100 rounded-xl bg-slate-50 px-2.5">
          {[...c.pontos].sort((x, y) => y.ap.em.localeCompare(x.ap.em)).map((x) => (
            <li key={x.ap.id} className="flex items-center justify-between gap-2 py-1.5 text-[13px]">
              <span className="min-w-0"><b>{dataBR(x.ap.data_turno)}</b> · {x.ap.serie} · {x.ap.contra_mestre ? primeiroNome(String(x.ap.contra_mestre)) : '—'} · {x.ap.turno === 'NOITE' ? 'noite' : 'dia'} · {x.ap.posto_id ? d.mapaPostos.get(x.ap.posto_id)?.nome : 'sem posto'}
                {x.parado > 0 && <span className="text-slate-600"> · parada descontada {hm(x.parado)}</span>}
                <span className={x.valido ? 'text-concluir' : 'text-atraso-forte'}> · {x.valido ? 'válido' : `excluído (${x.excluido})`}</span>
              </span>
              <b className="shrink-0 tabular-nums">{hm(x.real ?? x.bruto)}</b>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/** Um ponto por apontamento válido; risca azul no tempo padrão. Vermelho > +tol, cinza dentro, verde < −tol. */
function Faixa({ c }: { c: Combinacao }) {
  const d = useDados()
  const tol = (d.kuraireParametros ?? PARAMETROS_PADRAO).tolerancia
  const v = c.pontos.filter((x) => x.valido)
  const max = Math.max(c.kuraire * 2, ...v.map((x) => x.real!)) * 1.05
  const W = 220, H = 26, x = (m: number) => 4 + (W - 8) * (m / max)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[26px] w-full max-w-[260px]" role="img" aria-label={`${v.length} apontamentos válidos; tempo padrão ${hm(c.kuraire)}`}>
      <line x1={4} x2={W - 4} y1={H / 2} y2={H / 2} stroke="#E2E8F0" strokeWidth="2" />
      <line x1={x(c.kuraire)} x2={x(c.kuraire)} y1={2} y2={H - 2} stroke="#3D3BC8" strokeWidth="2.5" />
      {v.map((p, i) => {
        const r = p.real! / c.kuraire - 1
        return <circle key={i} cx={x(p.real!)} cy={H / 2 + ((i % 3) - 1) * 4} r="3.2" fill={r > tol ? '#E24B4A' : r < -tol ? '#1E9E4A' : '#94A3B8'} opacity="0.85" />
      })}
    </svg>
  )
}

const TIPOS_ACAO = ['Treinamento', 'Método', 'Posto/equipamento', 'Outro'] as const

/** "Diferença · o que é?": onde aparece, dica automática e a decisão do supervisor. */
function Decidir({ c, aoFechar, aoFeito }: { c: Combinacao; aoFechar: () => void; aoFeito: (t: string) => void }) {
  const d = useDados()
  const onde = useMemo(() => ondeAparece(d, c), [d, c])
  const [decisao, setDecisao] = useState<'tempo' | 'eficiencia' | null>(null)
  const [novo, setNovo] = useState(String(c.sugestao ?? Math.round(c.kuraire)))
  const [motivo, setMotivo] = useState('')
  const [tipo, setTipo] = useState<(typeof TIPOS_ACAO)[number]>('Treinamento')
  const [acao, setAcao] = useState('')
  const [resp, setResp] = useState('')
  const [prazo, setPrazo] = useState(somarDias(d.hoje, 14))
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const n = Number(novo.replace(',', '.'))
  const semMig7 = d.kuraireHistorico == null, semMig6 = d.acoesParadas == null
  const pode = decisao === 'tempo' ? Number.isFinite(n) && n > 0 && n < 10000 && motivo.trim().length >= 3 && !semMig7
    : decisao === 'eficiencia' ? resp.trim().length >= 2 && !!prazo && !semMig7 && !semMig6 : false
  async function confirmar() {
    setSalvando(true); setErro(null)
    const { error } = decisao === 'tempo'
      ? await sb.rpc('cal_fixar_kuraire', { p_tempo_padrao_id: c.tp.id, p_minutos: n, p_motivo: motivo.trim(), p_n: c.n })
      : await sb.rpc('cal_decidir_eficiencia', { p_tempo_padrao_id: c.tp.id, p_tipo_acao: tipo, p_acao: acao.trim() || null, p_responsavel: resp.trim(), p_prazo: prazo, p_motivo: `Baixa eficiência · ${tipo}${motivo.trim() ? ` · ${motivo.trim()}` : ''}`, p_n: c.n })
    setSalvando(false)
    if (error) return setErro(erroTexto(error))
    aoFeito(decisao === 'tempo' ? `Tempo padrão atualizado: ${c.tp.modelo} ${c.tp.operacao} ${hm(c.kuraire)} → ${hm(n)}` : `Baixa eficiência: ação criada (${tipo}, ${resp.trim()}, até ${dataBR(prazo)})`)
  }
  const tabelaGrupo = (titulo: string, l: { nome: string; n: number; dif: number | null }[]) => (
    <div>
      <div className="mb-1 text-[13px] font-bold text-slate-700">{titulo}</div>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {l.map((g) => (
          <li key={g.nome} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[14px]">
            <span className="min-w-0">{g.nome} <span className="text-[12px] text-slate-500">· {g.n} apont.</span></span>
            <b className={`tabular-nums ${g.dif == null ? '' : g.dif > 0.1 ? 'text-atraso-forte' : g.dif < -0.1 ? 'text-concluir' : 'text-slate-800'}`}>{pctTxt(g.dif)}</b>
          </li>
        ))}
      </ul>
    </div>
  )
  return (
    <Modal titulo="Diferença · o que é?" aoFechar={aoFechar}>
      <p className="text-[15px] font-bold text-slate-900">{c.tp.modelo} · {c.tp.operacao}</p>
      <p className="text-[13px] text-slate-600">{d.mapaCelulas.get(c.tp.celula_id)?.nome} · {c.tp.peca} · {c.n} apontamentos válidos{c.pontos.length - c.n ? ` (${c.pontos.length - c.n} excluídos)` : ''}</p>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-slate-50 p-2"><div className="text-[12px] text-slate-600">Tempo padrão</div><div className="text-[18px] font-extrabold tabular-nums">{hm(c.kuraire)}</div></div>
        <div className="rounded-xl bg-slate-50 p-2"><div className="text-[12px] text-slate-600">Real (mediana)</div><div className="text-[18px] font-extrabold tabular-nums">{hm(c.mediana)}</div></div>
        <div className="rounded-xl bg-slate-50 p-2"><div className="text-[12px] text-slate-600">Diferença</div><div className={`text-[18px] font-extrabold tabular-nums ${(c.dif ?? 0) > 0.1 ? 'text-atraso-forte' : (c.dif ?? 0) < -0.1 ? 'text-concluir' : ''}`}>{pctTxt(c.dif)}</div></div>
      </div>
      <div className="mt-3 space-y-2">
        <div className="text-[14px] font-bold text-slate-900">Onde a diferença aparece</div>
        {tabelaGrupo('Por turno / contra-mestre', onde.turno)}
        {tabelaGrupo('Por posto', onde.posto)}
        <p className="text-[12px] text-slate-500">Por operador: o apontamento não registra o operador, então não dá para separar.</p>
      </div>
      <p className={`mt-3 rounded-xl px-3 py-2 text-[14px] ${onde.dica.tipo ? 'bg-[#FFF4CC] text-slate-900' : 'bg-slate-100 text-slate-700'}`}>
        💡 {onde.dica.texto} <span className="text-slate-600">A dica só ajuda; quem decide é o supervisor.</span>
      </p>

      <div className="mt-3 text-[14px] font-bold text-slate-900">Decisão do supervisor</div>
      <div className="mt-1.5 grid grid-cols-1 gap-2 tab:grid-cols-2" role="radiogroup" aria-label="Decisão">
        {([['tempo', '1. Atualizar tempo padrão', 'O tempo cadastrado está desatualizado'], ['eficiencia', '2. É baixa eficiência', 'Mantém o tempo e cria uma ação']] as const).map(([k, r, t]) => (
          <button key={k} role="radio" aria-checked={decisao === k} onClick={() => setDecisao(k)}
            className={`min-h-14 rounded-xl border-2 px-3 py-2 text-left ${decisao === k ? 'border-marinho bg-[#E8E6FA]' : 'border-slate-200 bg-white'}`}>
            <span className="block text-[15px] font-bold text-slate-900">{r}</span><span className="block text-[12px] text-slate-600">{t}</span>
          </button>
        ))}
      </div>
      {decisao === 'tempo' && (
        <div className="mt-3 space-y-3">
          <label className="block"><span className="rotulo">Novo tempo padrão (minutos) · {Number.isFinite(n) ? hm(n) : '—'}</span>
            <input className="campo text-lg font-bold" inputMode="decimal" value={novo} onChange={(e) => setNovo(e.target.value.replace(/[^\d,.]/g, ''))} />
          </label>
          <label className="block"><span className="rotulo">Motivo (obrigatório)</span>
            <input className="campo" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: mudança de processo, novo dispositivo" />
          </label>
          <p className="rounded-xl bg-slate-100 px-3 py-2 text-[13px] text-slate-800">Vale daqui para frente. O kuraire entregue e a performance de dias anteriores continuam com o tempo padrão da época.</p>
        </div>
      )}
      {decisao === 'eficiencia' && (
        <div className="mt-3 space-y-3">
          <div><span className="rotulo">Tipo de ação</span>
            <div className="grid grid-cols-2 gap-2">{TIPOS_ACAO.map((x) => <button key={x} className={tipo === x ? 'chip-on justify-center' : 'chip-off justify-center'} onClick={() => setTipo(x)}>{x}</button>)}</div>
          </div>
          <label className="block"><span className="rotulo">Ação (opcional)</span><input className="campo" value={acao} maxLength={200} onChange={(e) => setAcao(e.target.value)} placeholder="Ex.: treinar o turno da noite no SAW" /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="rotulo">Responsável</span><input className="campo" value={resp} onChange={(e) => setResp(e.target.value)} /></label>
            <label className="block"><span className="rotulo">Prazo</span><input type="date" className="campo" value={prazo} min={d.hoje} onChange={(e) => setPrazo(e.target.value)} /></label>
          </div>
          <label className="block"><span className="rotulo">Observação (opcional)</span><input className="campo" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} /></label>
          <p className="rounded-xl bg-slate-100 px-3 py-2 text-[13px] text-slate-800">O tempo padrão não muda. A ação vai para as Principais ações (Painel de paradas). Se a diferença continuar depois do prazo, a linha volta a aparecer.</p>
          {semMig6 && <p className="text-[13px] text-ambar">Falta rodar a migração 6 no Supabase (Principais ações).</p>}
        </div>
      )}
      {semMig7 && <p className="mt-2 text-[13px] text-ambar">Falta rodar a migração 7 no Supabase para gravar a decisão.</p>}
      {erro && <p className="mt-2 text-[13px] text-atraso-forte">{erro}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button className="btn-sec" onClick={aoFechar}>Cancelar</button>
        <button className="btn-pri" disabled={!pode || salvando} onClick={confirmar}>{salvando ? 'Salvando…' : 'Confirmar decisão'}</button>
      </div>
    </Modal>
  )
}

// ================================================================== 3 · Histórico de tempo padrão

function Historico() {
  const d = useDados()
  const { aviso, avisar } = useAviso()
  const [salvando, setSalvando] = useState<string | null>(null)
  if (d.kuraireHistorico == null) return <p className="rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-ambar">Falta rodar a migração 7 no Supabase para guardar o histórico de tempo padrão.</p>
  const nome = (u: string | null) => (u ? primeiroNome(d.colaboradores.find((c) => c.user_id === u)?.nome) : '—')
  const acoes = new Map((d.acoesParadas ?? []).map((a) => [a.id, a]))
  const ultimoTempo = new Map<string, string>()
  for (const h of d.kuraireHistorico) if (h.tempo_padrao_id && (h.tipo ?? 'tempo') === 'tempo' && !ultimoTempo.has(h.tempo_padrao_id)) ultimoTempo.set(h.tempo_padrao_id, h.id)
  async function voltar(id: string, tp: string, min: number) {
    setSalvando(id)
    const { error } = await sb.rpc('cal_fixar_kuraire', { p_tempo_padrao_id: tp, p_minutos: min, p_motivo: `Voltou ao valor anterior (${hm(min)})`, p_n: null })
    setSalvando(null)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    await d.recarregar(['tempos', 'kuraire'])
    avisar({ texto: `Voltou para ${hm(min)}`, tom: 'ok' })
  }
  return (
    <div className="space-y-2">
      {d.kuraireHistorico.length === 0 ? <p className="cartao rounded-2xl p-3.5 text-[14px] text-slate-600">Nenhuma decisão ainda.</p> : d.kuraireHistorico.map((h) => {
        const ef = h.tipo === 'eficiencia'
        const ac = h.acao_id ? acoes.get(h.acao_id) : undefined
        return (
          <article key={h.id} className="cartao rounded-2xl p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[15px] font-extrabold text-slate-900">{h.modelo} · {h.operacao}</span>
              {ef ? <span className="rounded-full border border-marinho/30 bg-[#E8E6FA] px-2 text-[12px] font-bold text-marinho">baixa eficiência · tempo mantido {hm(h.minutos_novos)}</span>
                : <span className="text-[15px] font-bold tabular-nums">{hm(h.minutos_antes)} → <span className="text-marinho">{hm(h.minutos_novos)}</span></span>}
            </div>
            <div className="text-[13px] text-slate-600">{h.celula_id ? d.mapaCelulas.get(h.celula_id)?.nome : ''} · {h.peca} · {dataHora(h.vigente_desde)} · por {nome(h.created_by)}{h.n_apontamentos != null ? ` · ${h.n_apontamentos} apontamentos` : ''}</div>
            <div className="mt-0.5 text-[14px] text-slate-800">Motivo: {h.motivo}</div>
            {ef && ac && <div className="mt-0.5 text-[13px] text-slate-700">Ação: {ac.acao} · {ac.responsavel ?? '—'} · prazo {ac.prazo ? dataBR(ac.prazo) : '—'} · {ac.status === 'concluida' ? 'concluída' : ac.prazo && ac.prazo < d.hoje ? 'prazo vencido' : 'em andamento'}</div>}
            {!ef && h.tempo_padrao_id && h.minutos_antes != null && ultimoTempo.get(h.tempo_padrao_id) === h.id && (
              <button className="btn-sec mt-2 min-h-10 text-[14px]" disabled={salvando === h.id} onClick={() => voltar(h.id, h.tempo_padrao_id!, h.minutos_antes!)}>
                ↩ Voltar ao valor anterior ({hm(h.minutos_antes)})
              </button>
            )}
          </article>
        )
      })}
      {aviso}
      <p className="text-[12px] text-slate-500">Cada atualização vale a partir da data mostrada; voltar ao valor anterior também gera um registro. Nada do passado é recalculado.</p>
    </div>
  )
}
