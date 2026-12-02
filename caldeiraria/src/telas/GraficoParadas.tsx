import { useMemo, useState } from 'react'
import { serieDaParada, somarDias } from '../calculo'
import { TopoAzul } from '../componentes/TopoAzul'
import { dataBR, duracao, hora } from '../componentes/ui'
import { useDados } from '../dados'
import { ICONE_MOTIVO } from '../paradas'

// Gráfico das paradas: barras horizontais do maior para o menor no período escolhido,
// Pareto dos motivos de parada no período, com filtro por processo (do que mais para ao que menos para) e o extrato.

type Periodo = 'hoje' | '7d' | 'mes' | 'livre'
type Medida = 'tempo' | 'qtd'
const JANELA = 120 // dias carregados no app
const COR_BARRA = '#E24B4A' // paradas (validado com a linha: daltonismo e contraste)
const COR_LINHA = '#3D3BC8' // acumulado (azul da família Komatsu, mais claro para o gráfico)

/**
 * Pareto: barras (% de cada item no total) do maior para o menor + linha do acumulado,
 * num eixo só de 0 a 100%, com a referência dos 80%. Mais de 8 itens: o resto vira "Outros".
 */
function Pareto({ linhas, total, fmt, selecionado, aoTocar }: {
  linhas: { k: string; v: number }[]
  total: number
  fmt: (v: number) => string
  selecionado: string | null
  aoTocar: (k: string) => void
}) {
  const MAX = 8
  const itens = linhas.length > MAX
    ? [...linhas.slice(0, MAX - 1), { k: `Outros (${linhas.length - MAX + 1})`, v: linhas.slice(MAX - 1).reduce((s, x) => s + x.v, 0) }]
    : linhas
  const W = 340, H = 262, L = 44, R = 8, T = 18, B = 74
  const pw = W - L - R, ph = H - T - B
  const y = (p: number) => T + ph * (1 - p / 100)
  const bw = pw / itens.length
  let acc = 0
  const pts = itens.map((x, i) => {
    acc += x.v
    const pct = (x.v / total) * 100
    return { ...x, i, pct, acum: (acc / total) * 100, cx: L + bw * i + bw / 2 }
  })
  const cruza80 = pts.findIndex((p) => p.acum >= 80 - 1e-9)
  const curto = (s: string) => (s.length > 12 ? `${s.slice(0, 11)}…` : s)
  /** "18h01", "45m", "3×" — curto para caber em cima da barra */
  const compacto = (v: number, txt: string) => (txt.endsWith('×') ? txt : v >= 60 ? `${Math.floor(v / 60)}h${String(Math.round(v % 60)).padStart(2, '0')}` : `${Math.round(v)}m`)
  const sel = pts.find((p) => p.k === selecionado)
  return (
    <div>
      {/* legenda */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-700">
        <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm" style={{ background: COR_BARRA }} />% do total</span>
        <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-4" style={{ background: COR_LINHA }} /><span className="inline-block h-2.5 w-2.5 -ml-2.5 rounded-full" style={{ background: COR_LINHA }} />&nbsp;acumulado</span>
        <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2 border-dashed border-slate-400" />80%</span>
      </div>
      {/* leitura do item tocado */}
      <p className="mt-1 min-h-5 text-[13px] text-slate-800" aria-live="polite">
        {sel ? <><b>{sel.k}</b> · {fmt(sel.v)} · {Math.round(sel.pct)}% · acumulado {Math.round(sel.acum)}%</>
          : cruza80 >= 0 ? <><b>{cruza80 + 1} de {pts.length}</b> {cruza80 === 0 ? 'item faz' : 'itens fazem'} 80% {cruza80 === 0 ? '' : 'ou mais '}do total. Toque numa barra.</> : null}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto mt-1 block w-full max-w-[560px]" role="img" aria-label={`Pareto: ${pts.map((p) => `${p.k} ${fmt(p.v)} (${Math.round(p.pct)}%, acumulado ${Math.round(p.acum)}%)`).join('; ')}`}>
        {/* grade e eixo (discretos) */}
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke={g === 0 ? '#94A3B8' : '#E2E8F0'} strokeWidth="1" />
            <text x={L - 5} y={y(g) + 3.5} textAnchor="end" fontSize="10" fill="#64748B">{g}%</text>
          </g>
        ))}
        {/* barras */}
        {pts.map((p) => {
          const x = L + bw * p.i + Math.min(6, bw * 0.12)
          const w = Math.max(4, bw - 2 * Math.min(6, bw * 0.12))
          const topo = y(p.pct), base = y(0), r = Math.min(4, w / 2, base - topo)
          const d = base - topo < 1 ? '' : `M${x},${base} V${topo + r} Q${x},${topo} ${x + r},${topo} H${x + w - r} Q${x + w},${topo} ${x + w},${topo + r} V${base} Z`
          const on = p.k === selecionado
          return (
            <g key={p.k} className="cursor-pointer" onClick={() => !p.k.startsWith('Outros (') && aoTocar(p.k)}>
              <rect x={L + bw * p.i} y={T} width={bw} height={ph + B} fill="transparent" />
              {d && <path d={d} fill={COR_BARRA} opacity={selecionado && !on ? 0.45 : 1} stroke={on ? '#0F172A' : 'none'} strokeWidth={on ? 1.5 : 0} />}
              <title>{`${p.k}: ${fmt(p.v)} · ${Math.round(p.pct)}% · acumulado ${Math.round(p.acum)}%`}</title>
              <text transform={`translate(${p.cx + 3},${H - B + 9}) rotate(-40)`} textAnchor="end" fontSize="10" fontWeight="700" fill="#0F172A">{curto(p.k)}</text>
              {p.v > 0 && (base - topo > 18
                ? <text x={p.cx} y={topo + 15} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#fff">{compacto(p.v, fmt(p.v))}</text>
                : <text x={p.cx} y={topo - 4} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#334155">{compacto(p.v, fmt(p.v))}</text>)}
            </g>
          )
        })}
        {/* 80% */}
        <line x1={L} x2={W - R} y1={y(80)} y2={y(80)} stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="5 4" />
        {/* acumulado */}
        <polyline points={pts.map((p) => `${p.cx},${y(p.acum)}`).join(' ')} fill="none" stroke={COR_LINHA} strokeWidth="2" strokeLinejoin="round" />
        {pts.map((p) => (
          <g key={`a-${p.k}`} pointerEvents="none">
            <circle cx={p.cx} cy={y(p.acum)} r="4.5" fill={COR_LINHA} stroke="#fff" strokeWidth="2" />
            {(p.i === cruza80 || p.i === pts.length - 1 || pts.length <= 5) && (
              <text x={p.cx} y={y(p.acum) - 8} textAnchor="middle" fontSize="10" fontWeight="700" fill="#1E293B">{Math.round(p.acum)}%</text>
            )}
          </g>
        ))}
      </svg>
    </div>
  )
}

export default function GraficoParadas() {
  const d = useDados()
  const hoje = d.turnoAtual.data
  const [periodo, setPeriodo] = useState<Periodo>('7d')
  const [de, setDe] = useState(somarDias(hoje, -6))
  const [ate, setAte] = useState(hoje)
  const [medida, setMedida] = useState<Medida>('tempo')
  const [cel, setCel] = useState<string>('*')
  const [proc, setProc] = useState<string | null>(null) // processo escolhido (null = todos)
  const [motivoSel, setMotivoSel] = useState<string | null>(null) // barra do Pareto tocada

  const intervalo = periodo === 'hoje' ? { de: hoje, ate: hoje }
    : periodo === '7d' ? { de: somarDias(hoje, -6), ate: hoje }
    : periodo === 'mes' ? { de: `${hoje.slice(0, 8)}01`, ate: hoje }
    : { de: de <= ate ? de : ate, ate: de <= ate ? ate : de }
  const limite = somarDias(hoje, -JANELA)

  const doPeriodo = useMemo(() => d.paradas.filter((p) => p.data_turno && p.data_turno >= intervalo.de && p.data_turno <= intervalo.ate &&
    (cel === '*' || p.celula_id === cel)), [d.paradas, intervalo.de, intervalo.ate, cel])

  // processo (etapa) em que a parada aconteceu: o do posto; sem posto, a etapa em que a peça estava naquela hora
  const etapasPorPeca = useMemo(() => new Map(d.estados.map((e) => [e.peca.chave, e.peca.etapas])), [d.estados])
  const processoDe = useMemo(() => {
    const m = new Map<string, string>()
    for (const p of doPeriodo) {
      let r: string | null = null
      if (p.posto_id) r = d.mapaPostos.get(p.posto_id)?.etapa ?? null
      if (!r) { const x = (p.obs ?? '').match(/Etapa ([^·]+)/); if (x) r = x[1].trim() }
      if (!r) {
        const sp = serieDaParada(p)
        if (sp.serie && sp.peca) {
          const k = `${sp.serie}|${p.celula_id}|${sp.peca}`
          const etapas = etapasPorPeca.get(k)
          if (etapas?.length) {
            const ini = new Date(p.inicio).getTime()
            const feitas = new Set((d.idxAp.porPeca.get(k) ?? []).filter((a) => new Date(a.em).getTime() <= ini).map((a) => a.etapa))
            r = etapas.find((t) => !feitas.has(t.etapa))?.operacao ?? null
          }
        }
      }
      m.set(p.id, r ?? 'Sem processo')
    }
    return m
  }, [doPeriodo, d.mapaPostos, d.idxAp, etapasPorPeca])

  const valorDe = (min: number, n: number) => (medida === 'tempo' ? min : n)
  const fmt = (v: number) => (medida === 'tempo' ? duracao(v) : `${v}×`)

  // processos do que mais para ao que menos para (filtro)
  const processos = useMemo(() => {
    const m = new Map<string, { min: number; n: number }>()
    for (const p of doPeriodo) {
      const k = processoDe.get(p.id) ?? 'Sem processo'
      const x = m.get(k) ?? { min: 0, n: 0 }
      x.min += d.minParada(p); x.n += 1
      m.set(k, x)
    }
    return [...m.entries()].map(([k, x]) => ({ k, ...x, v: valorDe(x.min, x.n) })).sort((a, b) => b.v - a.v || a.k.localeCompare(b.k))
  }, [doPeriodo, processoDe, medida, d]) // eslint-disable-line react-hooks/exhaustive-deps
  const procValido = proc && processos.some((x) => x.k === proc) ? proc : null
  const paradas = procValido ? doPeriodo.filter((p) => processoDe.get(p.id) === procValido) : doPeriodo

  // Pareto por motivo
  const linhas = useMemo(() => {
    const m = new Map<string, { min: number; n: number }>()
    for (const p of paradas) {
      const x = m.get(p.motivo) ?? { min: 0, n: 0 }
      x.min += d.minParada(p); x.n += 1
      m.set(p.motivo, x)
    }
    return [...m.entries()].map(([k, x]) => ({ k, ...x, v: valorDe(x.min, x.n) })).sort((a, b) => b.v - a.v || a.k.localeCompare(b.k))
  }, [paradas, medida, d]) // eslint-disable-line react-hooks/exhaustive-deps
  const total = linhas.reduce((s, x) => s + x.v, 0)
  const totalMin = paradas.reduce((s, p) => s + d.minParada(p), 0)
  const totalProc = processos.reduce((s, x) => s + x.v, 0)
  const motivoValido = motivoSel && linhas.some((x) => x.k === motivoSel) ? motivoSel : null
  const extrato = (motivoValido ? paradas.filter((p) => p.motivo === motivoValido) : paradas).slice().sort((x, y) => y.inicio.localeCompare(x.inicio))
  const extratoMin = extrato.reduce((s, p) => s + d.minParada(p), 0)

  const seg = (on: boolean) => `min-h-10 rounded-lg text-[14px] font-extrabold ${on ? 'bg-white text-marinho' : 'text-white'}`
  const chip = (on: boolean) => `flex min-h-11 shrink-0 flex-col items-start justify-center rounded-xl border px-3 py-1 text-left ${on ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-900'}`
  const celulas = d.celulas.filter((c) => c.ativo && c.tipo === 'producao').sort((x, y) => x.ordem - y.ordem)

  return (
    <div className="space-y-3">
      <TopoAzul titulo="Pareto das paradas">
        <div className="mt-1.5 grid grid-cols-4 gap-1 rounded-xl bg-white/12 p-1" role="group" aria-label="Período">
          {([['hoje', 'Hoje'], ['7d', '7 dias'], ['mes', 'Mês'], ['livre', 'De/Até']] as const).map(([k, r]) => (
            <button key={k} aria-pressed={periodo === k} className={seg(periodo === k)} onClick={() => setPeriodo(k)}>{r}</button>
          ))}
        </div>
        {periodo === 'livre' && (
          <div className="mt-1.5 grid grid-cols-2 gap-2 text-[13px]">
            <label className="block">De
              <input type="date" className="mt-0.5 block min-h-10 w-full rounded-lg bg-white px-2 text-[15px] text-slate-900" value={de} min={limite} max={hoje} onChange={(e) => e.target.value && setDe(e.target.value)} />
            </label>
            <label className="block">Até
              <input type="date" className="mt-0.5 block min-h-10 w-full rounded-lg bg-white px-2 text-[15px] text-slate-900" value={ate} min={limite} max={hoje} onChange={(e) => e.target.value && setAte(e.target.value)} />
            </label>
          </div>
        )}
        <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-xl bg-white/12 px-1 py-1"><div className="text-[20px] leading-6 font-extrabold tabular-nums">{paradas.length}</div><div className="text-[12px] text-white/90">paradas</div></div>
          <div className="rounded-xl bg-white/12 px-1 py-1"><div className="text-[20px] leading-6 font-extrabold tabular-nums">{duracao(totalMin)}</div><div className="text-[12px] text-white/90">tempo parado</div></div>
          <div className="rounded-xl bg-white/12 px-1 py-1"><div className="text-[15px] leading-6 font-extrabold tabular-nums">{dataBR(intervalo.de)}{intervalo.de !== intervalo.ate ? `–${dataBR(intervalo.ate)}` : ''}</div><div className="text-[12px] text-white/90">período</div></div>
        </div>
      </TopoAzul>

      {/* medida e célula */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1" role="group" aria-label="Medida">
          {([['tempo', 'Tempo parado'], ['qtd', 'Quantidade']] as const).map(([k, r]) => (
            <button key={k} aria-pressed={medida === k} onClick={() => setMedida(k)}
              className={`min-h-10 rounded-lg px-3 text-[14px] font-bold ${medida === k ? 'bg-white text-marinho shadow-sm' : 'text-slate-700'}`}>{r}</button>
          ))}
        </div>
        <select value={cel} onChange={(e) => { setCel(e.target.value); setProc(null); setMotivoSel(null) }} aria-label="Célula"
          className="min-h-11 w-full min-w-0 basis-full rounded-xl border border-slate-300 bg-white px-2 text-[15px] font-semibold text-slate-900 tab:basis-auto tab:flex-1">
          <option value="*">Todas as células</option>
          {celulas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
      </div>

      {/* filtro de processo: do que mais para ao que menos para */}
      <section aria-label="Processo">
        <div className="mb-1 text-[14px] font-bold text-slate-900">Processo <span className="font-normal text-slate-600">· do que mais para ao que menos para</span></div>
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Filtrar processo">
          <button aria-pressed={!procValido} className={chip(!procValido)} onClick={() => { setProc(null); setMotivoSel(null) }}>
            <span className="text-[14px] font-extrabold">Todos</span><span className="text-[12px] opacity-80 tabular-nums">{fmt(totalProc)}</span>
          </button>
          {processos.map((x, i) => (
            <button key={x.k} aria-pressed={procValido === x.k} className={chip(procValido === x.k)} onClick={() => { setProc(procValido === x.k ? null : x.k); setMotivoSel(null) }}>
              <span className="text-[14px] font-extrabold whitespace-nowrap"><span className="opacity-60">{i + 1}º</span> {x.k}</span>
              <span className="text-[12px] opacity-80 tabular-nums">{fmt(x.v)}{totalProc ? ` · ${Math.round((x.v / totalProc) * 100)}%` : ''}</span>
            </button>
          ))}
        </div>
      </section>

      {/* destaque */}
      {linhas.length > 0 && total > 0 && (
        <section className="cartao rounded-2xl border-l-[6px] border-[#E24B4A] p-3.5" aria-label="Maior parada">
          <div className="text-[13px] font-bold tracking-wide text-slate-600 uppercase">Maior motivo{procValido ? ` no ${procValido}` : ''}</div>
          <div className="mt-0.5 text-[24px] leading-8 font-extrabold break-words text-slate-900"><span aria-hidden>{ICONE_MOTIVO[linhas[0].k] ?? ''} </span>{linhas[0].k}</div>
          <div className="text-[15px] text-slate-800">
            <b className="text-atraso-forte">{fmt(linhas[0].v)}</b> · <b>{Math.round((linhas[0].v / total) * 100)}%</b> {medida === 'tempo' ? 'do tempo parado' : 'das paradas'}
          </div>
          {linhas.length > 1 && <div className="mt-1 text-[13px] text-slate-600">Depois: {linhas.slice(1, 3).map((x) => `${x.k} (${fmt(x.v)})`).join(' · ')}</div>}
        </section>
      )}

      {/* Pareto por motivo */}
      {linhas.length === 0 || total === 0 ? (
        <p className="cartao rounded-2xl p-3.5 text-[14px] text-slate-600">Nenhuma parada neste período{procValido ? ` no ${procValido}` : ''}.</p>
      ) : (
        <section className="cartao rounded-2xl p-3.5" aria-label="Pareto">
          <h2 className="text-[15px] font-bold text-slate-900">
            Pareto dos motivos{procValido ? ` · ${procValido}` : ''} <span className="font-normal text-slate-600">· {medida === 'tempo' ? 'tempo parado' : 'quantidade'}</span>
          </h2>
          <Pareto linhas={linhas} total={total} fmt={fmt} selecionado={motivoValido} aoTocar={(k) => setMotivoSel(motivoValido === k ? null : k)} />
        </section>
      )}

      {/* extrato */}
      <section className="cartao rounded-2xl p-3.5" aria-label="Extrato">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <h2 className="text-[15px] font-bold text-slate-900">
            Extrato · {procValido ?? 'todos os processos'}{motivoValido ? ` · ${motivoValido}` : ''}
          </h2>
          <span className="text-[13px] text-slate-700 tabular-nums">{extrato.length} parada{extrato.length === 1 ? '' : 's'} · <b>{duracao(extratoMin)}</b></span>
        </div>
        {motivoValido && (
          <button className="mt-1 min-h-9 rounded-full border border-slate-300 px-3 text-[13px] font-bold text-marinho" onClick={() => setMotivoSel(null)}>✕ tirar o filtro do motivo</button>
        )}
        {extrato.length === 0 ? <p className="mt-2 text-[14px] text-slate-600">Nenhuma parada.</p> : (
          <ul className="mt-1.5 divide-y divide-slate-100">
            {extrato.slice(0, 300).map((p) => {
              const sp = serieDaParada(p)
              return (
                <li key={p.id} className="flex items-start justify-between gap-2 py-2">
                  <span className="min-w-0 text-[13px] leading-snug text-slate-700">
                    <b className="text-slate-900">{dataBR(p.data_turno)} · {hora(p.inicio)}{p.fim ? `–${hora(p.fim)}` : ' (aberta)'}</b>
                    <span className="block">{d.mapaCelulas.get(p.celula_id)?.nome}{sp.serie ? ` · ${sp.serie}` : ''} · {processoDe.get(p.id)}{p.posto_id ? ` (${d.mapaPostos.get(p.posto_id)?.nome ?? ''})` : ''}</span>
                    <span className="block font-semibold text-slate-900"><span aria-hidden>{ICONE_MOTIVO[p.motivo] ?? '•'}</span> {p.motivo}{sp.texto ? <span className="font-normal text-atraso-forte">: {sp.texto}</span> : null}</span>
                    {sp.enquanto && <span className="block text-slate-600">Operador: {sp.enquanto}</span>}
                  </span>
                  <b className="shrink-0 text-[14px] tabular-nums text-slate-900">{duracao(d.minParada(p))}</b>
                </li>
              )
            })}
          </ul>
        )}
        <p className="mt-2 text-[12px] text-slate-500">
          Processo: o do posto da parada; sem posto, a etapa em que a peça estava. Tempo parado conta só as horas de turno. O app guarda os últimos {JANELA} dias.
        </p>
      </section>
    </div>
  )
}
