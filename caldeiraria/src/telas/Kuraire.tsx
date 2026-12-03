import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { somarDias } from '../calculo'
import { TopoAzul } from '../componentes/TopoAzul'
import { dataBR, dataHora, hora, Modal, useAviso } from '../componentes/ui'
import { type ApontamentoRow, useDados } from '../dados'
import {
  analisarKuraire, type Combinacao, entreguePlano, familiaProcesso, hm, PARAMETROS_PADRAO, type Processo, PROCESSOS, type Status,
} from '../kuraire'
import { primeiroNome } from '../placar'
import { useAcesso } from '../sessao'
import { erroTexto, sb } from '../supabase'

// Kuraire (Mais → Indicadores): 1 · Entregue (colunas entregue × plano), 2 · Análise (fixador), 3 · Histórico.

const AZUL = '#140A9A' // bateu o plano
const AZUL_CLARO = '#8C93D8' // abaixo do plano
const AMARELO = '#FFC20E' // plano
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const ds = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay()
const h1 = (min: number) => `${(min / 60).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`

type Aba = 'entregue' | 'analise' | 'historico'

/** Quantas combinações pedem ajuste (contador amarelo em Mais). */
export function useSugestoesKuraire(ativo: boolean) {
  const d = useDados()
  return useMemo(() => {
    if (!ativo) return 0
    const fix = new Map<string, string>()
    for (const h of d.kuraireHistorico ?? []) if (h.tempo_padrao_id && !fix.has(h.tempo_padrao_id)) fix.set(h.tempo_padrao_id, h.vigente_desde)
    return analisarKuraire(d, d.kuraireParametros ?? PARAMETROS_PADRAO, fix).filter((c) => c.status === 'ajuste').length
  }, [ativo, d.apontamentos, d.tempos, d.paradas, d.kuraireHistorico, d.kuraireParametros]) // eslint-disable-line react-hooks/exhaustive-deps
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
          {([['entregue', '1 · Entregue'], ['analise', '2 · Análise'], ['historico', '3 · Histórico']] as const).filter(([k]) => a.admin || k === 'entregue').map(([k, r]) => (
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
        <Numero rotulo="Entregue" valor={h1(entregue)} />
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

// ================================================================== 2 · Análise (fixador)

const ROT_STATUS: Record<Status, string> = { ajuste: '⚑ Sugerir ajuste', ok: '✓ Kuraire ok', variavel: '↔ Varia (não se repete)', poucos: '… Poucos dados', sem: '— Sem dados' }
const COR_STATUS: Record<Status, string> = { ajuste: 'bg-[#FFF4CC] text-slate-900 border-komatsu', ok: 'bg-concluir/12 text-[#146c34] border-concluir/40', variavel: 'bg-slate-100 text-slate-700 border-slate-300', poucos: 'bg-slate-100 text-slate-600 border-slate-300', sem: 'bg-white text-slate-500 border-slate-200' }

function Analise() {
  const d = useDados()
  const { aviso, avisar } = useAviso()
  const p = d.kuraireParametros ?? PARAMETROS_PADRAO
  const [proc, setProc] = useState<Processo | null>(null)
  const [cel, setCel] = useState<string>('*')
  const [soAjuste, setSoAjuste] = useState(false)
  const [aberta, setAberta] = useState<string | null>(null)
  const [fixar, setFixar] = useState<Combinacao | null>(null)

  const combos = useMemo(() => {
    const fix = new Map<string, string>()
    for (const h of d.kuraireHistorico ?? []) if (h.tempo_padrao_id && !fix.has(h.tempo_padrao_id)) fix.set(h.tempo_padrao_id, h.vigente_desde)
    return analisarKuraire(d, p, fix)
  }, [d.apontamentos, d.tempos, d.paradas, d.kuraireHistorico, p]) // eslint-disable-line react-hooks/exhaustive-deps
  const doFiltro = combos.filter((c) => c.pontos.length > 0 && (!proc || familiaProcesso(c.tp.operacao) === proc) && (cel === '*' || c.tp.celula_id === cel))
  const ordemSt: Record<Status, number> = { ajuste: 0, variavel: 1, ok: 2, poucos: 3, sem: 4 }
  const lista = doFiltro.filter((c) => !soAjuste || c.status === 'ajuste')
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
          <input type="checkbox" className="h-5 w-5" checked={soAjuste} onChange={(e) => setSoAjuste(e.target.checked)} /> Só sugerir ajuste
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2 tab:grid-cols-4">
        <Numero rotulo="Analisadas" valor={String(doFiltro.length)} />
        <Numero rotulo="Sugerir ajuste" valor={String(conta(['ajuste']))} cor={conta(['ajuste']) ? 'text-[#8a6400]' : undefined} />
        <Numero rotulo="Kuraire ok" valor={String(conta(['ok']))} cor="text-concluir" />
        <Numero rotulo="Poucos / sem dados" valor={String(conta(['poucos', 'sem', 'variavel']))} />
      </div>
      <p className="text-[12px] text-slate-600">
        Últimos {p.dias} dias · tempo real = "levando Xh" do apontamento menos as paradas no posto · válido entre {Math.round(p.faixa_min * 100)}% e {Math.round(p.faixa_max * 100)}% do kuraire ·
        sugerir ajuste com ≥ {p.min_validos} válidos, mediana fora de ±{Math.round(p.tolerancia * 100)}% e ≥ {Math.round(p.mesmo_lado * 100)}% do mesmo lado.
      </p>
      {lista.length === 0 ? <p className="cartao rounded-2xl p-3.5 text-[14px] text-slate-600">Nenhuma combinação com apontamentos neste filtro.</p> : (
        <ul className="space-y-2">
          {lista.slice(0, 200).map((c) => <LinhaCombo key={c.tp.id} c={c} aberta={aberta === c.tp.id} aoTocar={() => setAberta(aberta === c.tp.id ? null : c.tp.id)} aoFixar={() => setFixar(c)} />)}
        </ul>
      )}
      {fixar && <Fixar c={fixar} aoFechar={() => setFixar(null)} aoFeito={async (t) => { setFixar(null); await d.recarregar(['tempos', 'kuraire']); avisar({ texto: t, tom: 'ok' }) }} />}
      {aviso}
    </div>
  )
}

function LinhaCombo({ c, aberta, aoTocar, aoFixar }: { c: Combinacao; aberta: boolean; aoTocar: () => void; aoFixar: () => void }) {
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
          <div><span className="text-slate-500 lg:hidden">Kuraire </span><b className="text-[15px] tabular-nums">{hm(c.kuraire)}</b></div>
          <div><span className="text-slate-500 lg:hidden">Real (mediana) </span><b className="text-[15px] tabular-nums">{hm(c.mediana)}</b></div>
          <div><span className="text-slate-500 lg:hidden">Diferença </span><b className={`text-[15px] tabular-nums ${difCor}`}>{c.dif == null ? '—' : `${c.dif > 0 ? '+' : ''}${Math.round(c.dif * 100)}%`}</b></div>
        </div>
        <Faixa c={c} />
        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <span className="text-[12px] text-slate-600 tabular-nums">{c.n} de {c.pontos.length} apont.</span>
          <span className={`rounded-full border px-2 py-0.5 text-[12px] font-bold ${COR_STATUS[c.status]}`}>{ROT_STATUS[c.status]}</span>
          {c.sugestao != null && c.n > 0 && (
            <button className="min-h-10 rounded-xl bg-marinho px-3 text-[14px] font-bold text-white" onClick={aoFixar}>Fixar {hm(c.status === 'ajuste' ? c.sugestao : c.kuraire)}</button>
          )}
        </div>
      </div>
      {aberta && (
        <ul className="mt-2 divide-y divide-slate-100 rounded-xl bg-slate-50 px-2.5">
          {[...c.pontos].sort((x, y) => y.ap.em.localeCompare(x.ap.em)).map((x) => (
            <li key={x.ap.id} className="flex items-center justify-between gap-2 py-1.5 text-[13px]">
              <span className="min-w-0"><b>{dataBR(x.ap.data_turno)}</b> · {x.ap.serie} · {x.ap.contra_mestre ? primeiroNome(String(x.ap.contra_mestre)) : '—'}
                {x.parado > 0 && <span className="text-slate-600"> · parada descontada {hm(x.parado)}</span>}
                {!x.valido && <span className="text-atraso-forte"> · excluído ({x.excluido})</span>}
              </span>
              <b className="shrink-0 tabular-nums">{hm(x.real ?? x.bruto)}</b>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/** Um ponto por apontamento válido; risca azul no kuraire. Vermelho > +tol, cinza dentro, verde < −tol. */
function Faixa({ c }: { c: Combinacao }) {
  const d = useDados()
  const tol = (d.kuraireParametros ?? PARAMETROS_PADRAO).tolerancia
  const v = c.pontos.filter((x) => x.valido)
  const max = Math.max(c.kuraire * 2, ...v.map((x) => x.real!)) * 1.05
  const W = 220, H = 26, x = (m: number) => 4 + (W - 8) * (m / max)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[26px] w-full max-w-[260px]" role="img" aria-label={`${v.length} apontamentos válidos; kuraire ${hm(c.kuraire)}`}>
      <line x1={4} x2={W - 4} y1={H / 2} y2={H / 2} stroke="#E2E8F0" strokeWidth="2" />
      <line x1={x(c.kuraire)} x2={x(c.kuraire)} y1={2} y2={H - 2} stroke="#3D3BC8" strokeWidth="2.5" />
      {v.map((p, i) => {
        const r = p.real! / c.kuraire - 1
        return <circle key={i} cx={x(p.real!)} cy={H / 2 + ((i % 3) - 1) * 4} r="3.2" fill={r > tol ? '#E24B4A' : r < -tol ? '#1E9E4A' : '#94A3B8'} opacity="0.85" />
      })}
    </svg>
  )
}

function Fixar({ c, aoFechar, aoFeito }: { c: Combinacao; aoFechar: () => void; aoFeito: (t: string) => void }) {
  const d = useDados()
  const [novo, setNovo] = useState(String(Math.round(c.status === 'ajuste' ? c.sugestao! : c.kuraire)))
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const n = Number(novo.replace(',', '.'))
  const ok = Number.isFinite(n) && n > 0 && n < 10000 && motivo.trim().length >= 3 && d.kuraireHistorico != null
  const excl = c.pontos.length - c.n
  async function fixar() {
    setSalvando(true); setErro(null)
    const { error } = await sb.rpc('cal_fixar_kuraire', { p_tempo_padrao_id: c.tp.id, p_minutos: n, p_motivo: motivo.trim(), p_n: c.n })
    setSalvando(false)
    if (error) return setErro(erroTexto(error))
    aoFeito(`Kuraire fixado: ${c.tp.modelo} ${c.tp.operacao} ${hm(c.kuraire)} → ${hm(n)}`)
  }
  return (
    <Modal titulo="Fixar novo kuraire" aoFechar={aoFechar}>
      <p className="text-[15px] font-bold text-slate-900">{c.tp.modelo} · {c.tp.operacao}</p>
      <p className="text-[13px] text-slate-600">{d.mapaCelulas.get(c.tp.celula_id)?.nome} · {c.tp.peca}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl bg-slate-50 p-3 text-[14px]">
        <dt className="text-slate-600">Kuraire atual</dt><dd className="font-bold tabular-nums">{hm(c.kuraire)}</dd>
        <dt className="text-slate-600">Real (mediana)</dt><dd className="font-bold tabular-nums">{hm(c.mediana)}</dd>
        <dt className="text-slate-600">Faixa 25%–75%</dt><dd className="font-bold tabular-nums">{hm(c.q1)} – {hm(c.q3)}</dd>
        <dt className="text-slate-600">Acima do kuraire</dt><dd className="font-bold tabular-nums">{c.acima} de {c.n} ({c.n ? Math.round((c.acima / c.n) * 100) : 0}%)</dd>
        <dt className="text-slate-600">Excluídos</dt><dd className="font-bold tabular-nums">{excl}</dd>
      </dl>
      <label className="mt-3 block"><span className="rotulo">Novo kuraire (minutos) · {Number.isFinite(n) ? hm(n) : '—'}</span>
        <input className="campo text-lg font-bold" inputMode="decimal" value={novo} onChange={(e) => setNovo(e.target.value.replace(/[^\d,.]/g, ''))} />
      </label>
      <label className="mt-3 block"><span className="rotulo">Motivo (obrigatório)</span>
        <input className="campo" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: mudança de processo, novo dispositivo" />
      </label>
      <p className="mt-3 rounded-xl bg-[#FFF4CC] px-3 py-2 text-[13px] text-slate-900">
        Vale a partir de agora: o plano de hoje (etapas ainda não concluídas) e dos próximos dias usa o valor novo. Nada do passado é recalculado, e a análise recomeça com os apontamentos novos.
      </p>
      {d.kuraireHistorico == null && <p className="mt-2 text-[13px] text-ambar">Falta rodar a migração 7 no Supabase para fixar o kuraire.</p>}
      {erro && <p className="mt-2 text-[13px] text-atraso-forte">{erro}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button className="btn-sec" onClick={aoFechar}>Cancelar</button>
        <button className="btn-pri" disabled={!ok || salvando} onClick={fixar}>{salvando ? 'Fixando…' : 'Fixar'}</button>
      </div>
    </Modal>
  )
}

// ================================================================== 3 · Histórico

function Historico() {
  const d = useDados()
  const { aviso, avisar } = useAviso()
  const [salvando, setSalvando] = useState<string | null>(null)
  if (d.kuraireHistorico == null) return <p className="rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-ambar">Falta rodar a migração 7 no Supabase para guardar o histórico do kuraire.</p>
  const nome = (u: string | null) => (u ? primeiroNome(d.colaboradores.find((c) => c.user_id === u)?.nome) : '—')
  const ultimoDe = new Map<string, string>()
  for (const h of d.kuraireHistorico) if (h.tempo_padrao_id && !ultimoDe.has(h.tempo_padrao_id)) ultimoDe.set(h.tempo_padrao_id, h.id)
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
      {d.kuraireHistorico.length === 0 ? <p className="cartao rounded-2xl p-3.5 text-[14px] text-slate-600">Nenhum kuraire fixado ainda.</p> : d.kuraireHistorico.map((h) => (
        <article key={h.id} className="cartao rounded-2xl p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[15px] font-extrabold text-slate-900">{h.modelo} · {h.operacao}</span>
            <span className="text-[15px] font-bold tabular-nums">{hm(h.minutos_antes)} → <span className="text-marinho">{hm(h.minutos_novos)}</span></span>
          </div>
          <div className="text-[13px] text-slate-600">{h.celula_id ? d.mapaCelulas.get(h.celula_id)?.nome : ''} · {h.peca} · desde {dataHora(h.vigente_desde)} · por {nome(h.created_by)}{h.n_apontamentos != null ? ` · ${h.n_apontamentos} apontamentos` : ''}</div>
          <div className="mt-0.5 text-[14px] text-slate-800">Motivo: {h.motivo}</div>
          {h.tempo_padrao_id && h.minutos_antes != null && ultimoDe.get(h.tempo_padrao_id) === h.id && (
            <button className="btn-sec mt-2 min-h-10 text-[14px]" disabled={salvando === h.id} onClick={() => voltar(h.id, h.tempo_padrao_id!, h.minutos_antes!)}>
              ↩ Voltar ao valor anterior ({hm(h.minutos_antes)})
            </button>
          )}
        </article>
      ))}
      {aviso}
      <p className="text-[12px] text-slate-500">Cada fixação vale a partir da data mostrada; voltar ao valor anterior também gera um registro.</p>
    </div>
  )
}
