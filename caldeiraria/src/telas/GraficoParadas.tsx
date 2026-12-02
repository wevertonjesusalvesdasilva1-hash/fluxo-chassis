import { useMemo, useState } from 'react'
import { serieDaParada, somarDias } from '../calculo'
import { TopoAzul } from '../componentes/TopoAzul'
import { dataBR, duracao, hora } from '../componentes/ui'
import { type ParadaRow, useDados } from '../dados'
import { ICONE_MOTIVO } from '../paradas'

// Gráfico das paradas: barras horizontais do maior para o menor no período escolhido,
// agrupadas por processo (etapa), motivo, célula, série ou posto, em tempo parado ou quantidade.

type Periodo = 'hoje' | '7d' | 'mes' | 'livre'
type Grupo = 'processo' | 'motivo' | 'celula' | 'serie' | 'posto'
type Medida = 'tempo' | 'qtd'
const JANELA = 120 // dias carregados no app
const NOME_GRUPO = { processo: 'processo', motivo: 'motivo', celula: 'célula', serie: 'série', posto: 'posto' } as const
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
  const W = 340, H = 262, L = 34, R = 8, T = 18, B = 74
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
  const curto = (s: string) => (s.length > 13 ? `${s.slice(0, 12)}…` : s)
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
  const [grupo, setGrupo] = useState<Grupo>('processo')
  const [medida, setMedida] = useState<Medida>('tempo')
  const [cel, setCel] = useState<string>('*')
  const [aberto, setAberto] = useState<string | null>(null)

  const intervalo = periodo === 'hoje' ? { de: hoje, ate: hoje }
    : periodo === '7d' ? { de: somarDias(hoje, -6), ate: hoje }
    : periodo === 'mes' ? { de: `${hoje.slice(0, 8)}01`, ate: hoje }
    : { de: de <= ate ? de : ate, ate: de <= ate ? ate : de }
  const limite = somarDias(hoje, -JANELA)

  const paradas = useMemo(() => d.paradas.filter((p) => p.data_turno && p.data_turno >= intervalo.de && p.data_turno <= intervalo.ate &&
    (cel === '*' || p.celula_id === cel)), [d.paradas, intervalo.de, intervalo.ate, cel])

  // processo (etapa) em que a parada aconteceu: o do posto; sem posto, a etapa em que a peça estava naquela hora
  const etapasPorPeca = useMemo(() => new Map(d.estados.map((e) => [e.peca.chave, e.peca.etapas])), [d.estados])
  const processoDa = (p: ParadaRow): string => {
    if (p.posto_id) { const et = d.mapaPostos.get(p.posto_id)?.etapa; if (et) return et }
    const m = (p.obs ?? '').match(/Etapa ([^·]+)/)
    if (m) return m[1].trim()
    const sp = serieDaParada(p)
    if (sp.serie && sp.peca) {
      const k = `${sp.serie}|${p.celula_id}|${sp.peca}`
      const etapas = etapasPorPeca.get(k)
      if (etapas?.length) {
        const ini = new Date(p.inicio).getTime()
        const feitas = new Set((d.idxAp.porPeca.get(k) ?? []).filter((a) => new Date(a.em).getTime() <= ini).map((a) => a.etapa))
        const t = etapas.find((x) => !feitas.has(x.etapa))
        if (t) return t.operacao
      }
    }
    return 'Sem processo (célula inteira)'
  }
  const chave = (p: ParadaRow) => {
    if (grupo === 'processo') return processoDa(p)
    if (grupo === 'motivo') return p.motivo
    if (grupo === 'celula') return d.mapaCelulas.get(p.celula_id)?.nome ?? '—'
    if (grupo === 'serie') return serieDaParada(p).serie ?? 'Sem série'
    return p.posto_id ? d.mapaPostos.get(p.posto_id)?.nome ?? '—' : `${d.mapaCelulas.get(p.celula_id)?.nome ?? ''} · célula inteira`
  }
  const linhas = useMemo(() => {
    const m = new Map<string, { min: number; n: number; lista: ParadaRow[]; motivos: Map<string, number> }>()
    for (const p of paradas) {
      const k = chave(p)
      const x = m.get(k) ?? { min: 0, n: 0, lista: [] as ParadaRow[], motivos: new Map<string, number>() }
      const mm = d.minParada(p)
      x.min += mm; x.n += 1; x.lista.push(p)
      x.motivos.set(p.motivo, (x.motivos.get(p.motivo) ?? 0) + (medida === 'tempo' ? mm : 1))
      m.set(k, x)
    }
    const valor = (x: { min: number; n: number }) => (medida === 'tempo' ? x.min : x.n)
    return [...m.entries()].map(([k, x]) => {
      const v = valor(x)
      const [mot, mv] = [...x.motivos.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
      return { k, ...x, v, principal: mot, principalPct: v ? Math.round((mv / v) * 100) : 0 }
    }).sort((a, b) => b.v - a.v || a.k.localeCompare(b.k))
  }, [paradas, grupo, medida, d]) // eslint-disable-line react-hooks/exhaustive-deps
  const total = linhas.reduce((s, x) => s + x.v, 0)
  const max = Math.max(1, ...linhas.map((x) => x.v))
  const fmt = (v: number) => (medida === 'tempo' ? duracao(v) : `${v}×`)
  const totalMin = paradas.reduce((s, p) => s + d.minParada(p), 0)
  let acumulado = 0

  const seg = (on: boolean) => `min-h-10 rounded-lg text-[14px] font-extrabold ${on ? 'bg-white text-marinho' : 'text-white'}`
  const chip = (on: boolean) => `min-h-10 shrink-0 rounded-full border px-3 text-[14px] font-bold ${on ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-800'}`
  const celulas = d.celulas.filter((c) => c.ativo && c.tipo === 'producao').sort((x, y) => x.ordem - y.ordem)

  return (
    <div className="space-y-3">
      <TopoAzul titulo="Gráfico das paradas">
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

      {/* filtros numa linha */}
      <div className="space-y-2">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4" role="group" aria-label="Agrupar por">
          <span className="self-center pr-1 text-[13px] font-semibold text-slate-600">Por:</span>
          {([['processo', 'Processo'], ['motivo', 'Motivo'], ['celula', 'Célula'], ['serie', 'Série'], ['posto', 'Posto']] as const).map(([k, r]) => (
            <button key={k} aria-pressed={grupo === k} className={chip(grupo === k)} onClick={() => { setGrupo(k); setAberto(null) }}>{r}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1" role="group" aria-label="Medida">
            {([['tempo', 'Tempo parado'], ['qtd', 'Quantidade']] as const).map(([k, r]) => (
              <button key={k} aria-pressed={medida === k} onClick={() => setMedida(k)}
                className={`min-h-10 rounded-lg px-3 text-[14px] font-bold ${medida === k ? 'bg-white text-marinho shadow-sm' : 'text-slate-700'}`}>{r}</button>
            ))}
          </div>
          <select value={cel} onChange={(e) => { setCel(e.target.value); setAberto(null) }} aria-label="Célula"
            className="min-h-11 w-full min-w-0 basis-full rounded-xl border border-slate-300 bg-white px-2 text-[15px] font-semibold text-slate-900 tab:basis-auto tab:flex-1">
            <option value="*">Todas as células</option>
            {celulas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </div>
      </div>

      {/* destaque: a maior */}
      {linhas.length > 0 && total > 0 && (
        <section className="cartao rounded-2xl border-l-[6px] border-[#E24B4A] p-3.5" aria-label="Maior parada">
          <div className="text-[13px] font-bold tracking-wide text-slate-600 uppercase">
            Onde mais para{grupo === 'processo' ? ' no processo' : grupo === 'motivo' ? ' (motivo)' : grupo === 'celula' ? ' (célula)' : grupo === 'serie' ? ' (série)' : ' (posto)'}
          </div>
          <div className="mt-0.5 text-[26px] leading-8 font-extrabold break-words text-slate-900">{grupo === 'motivo' && <span aria-hidden>{ICONE_MOTIVO[linhas[0].k] ?? ''} </span>}{linhas[0].k}</div>
          <div className="text-[15px] text-slate-800">
            <b className="text-atraso-forte">{fmt(linhas[0].v)}</b> · <b>{Math.round((linhas[0].v / total) * 100)}%</b> {medida === 'tempo' ? 'do tempo parado' : 'das paradas'}
            {grupo !== 'motivo' && linhas[0].principal && <> · principalmente <b>{linhas[0].principal}</b></>}
          </div>
          {linhas.length > 1 && (
            <div className="mt-1 text-[13px] text-slate-600">
              Depois: {linhas.slice(1, 3).map((x) => `${x.k} (${fmt(x.v)})`).join(' · ')}
            </div>
          )}
        </section>
      )}

      {/* Pareto */}
      {linhas.length > 0 && total > 0 && (
        <section className="cartao rounded-2xl p-3.5" aria-label="Pareto">
          <h2 className="text-[15px] font-bold text-slate-900">
            Pareto · {medida === 'tempo' ? 'tempo parado' : 'quantidade'} por {NOME_GRUPO[grupo]}
          </h2>
          <Pareto linhas={linhas} total={total} fmt={fmt} selecionado={aberto} aoTocar={(k) => setAberto(aberto === k ? null : k)} />
        </section>
      )}

      {/* lista: barras do maior para o menor, com detalhe */}
      <section className="cartao rounded-2xl p-3.5" aria-label="Gráfico">
        <h2 className="text-[15px] font-bold text-slate-900">
          {medida === 'tempo' ? 'Tempo parado' : 'Quantidade de paradas'} por {NOME_GRUPO[grupo]}
          <span className="font-normal text-slate-600"> · toque para ver as paradas</span>
        </h2>
        {linhas.length === 0 ? (
          <p className="mt-2 text-[14px] text-slate-600">Nenhuma parada neste período.</p>
        ) : (
          <ol className="mt-2.5 space-y-2.5">
            {linhas.map((x, i) => {
              acumulado += x.v
              const pct = total ? Math.round((x.v / total) * 100) : 0
              const acum = total ? Math.round((acumulado / total) * 100) : 0
              const on = aberto === x.k
              return (
                <li key={x.k}>
                  <button className="block w-full text-left" onClick={() => setAberto(on ? null : x.k)} aria-expanded={on}
                    title={`${x.k}: ${duracao(x.min)} · ${x.n} parada${x.n === 1 ? '' : 's'} · ${pct}% do total · acumulado ${acum}%`}>
                    <div className="flex items-baseline justify-between gap-2 text-[14px]">
                      <span className="min-w-0 font-bold break-words text-slate-900">
                        <span className="mr-1 inline-block w-5 text-right font-semibold text-slate-500 tabular-nums">{i + 1}</span>
                        {grupo === 'motivo' && <span aria-hidden>{ICONE_MOTIVO[x.k] ?? '•'} </span>}{x.k}
                      </span>
                      <b className="shrink-0 tabular-nums text-slate-900">{fmt(x.v)}</b>
                    </div>
                    <div className="mt-1 ml-6 h-3.5 overflow-hidden rounded-r bg-slate-100">
                      <div className="h-full rounded-r bg-[#E24B4A] transition-[width] duration-500" style={{ width: `${Math.max(1.5, (x.v / max) * 100)}%` }} />
                    </div>
                    <div className="mt-0.5 ml-6 flex justify-between text-[12px] text-slate-600 tabular-nums">
                      <span>{pct}% do total · {medida === 'tempo' ? `${x.n} parada${x.n === 1 ? '' : 's'}` : duracao(x.min)}{grupo !== 'motivo' && x.principal ? ` · ${ICONE_MOTIVO[x.principal] ?? ''} ${x.principal}${x.principalPct < 100 ? ` ${x.principalPct}%` : ''}` : ''}</span>
                      <span>acumulado {acum}%</span>
                    </div>
                  </button>
                  {on && (
                    <ul className="mt-1.5 ml-6 divide-y divide-slate-100 rounded-xl bg-slate-50 px-2.5">
                      {[...x.lista].sort((a, b) => b.inicio.localeCompare(a.inicio)).slice(0, 40).map((p) => {
                        const sp = serieDaParada(p)
                        return (
                          <li key={p.id} className="flex items-center justify-between gap-2 py-1.5 text-[13px]">
                            <span className="min-w-0 text-slate-800">
                              <b>{dataBR(p.data_turno)}</b> {hora(p.inicio)}{p.fim ? `–${hora(p.fim)}` : ' (aberta)'} · {d.mapaCelulas.get(p.celula_id)?.nome}
                              {sp.serie ? ` · ${sp.serie}` : ''}{grupo !== 'motivo' ? ` · ${p.motivo}` : ''}{sp.texto ? `: ${sp.texto}` : ''}
                            </span>
                            <b className="shrink-0 tabular-nums">{duracao(d.minParada(p))}</b>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </li>
              )
            })}
          </ol>
        )}
        <p className="mt-3 text-[12px] text-slate-500">
          Tempo parado conta só as horas de turno (sem troca de turno, almoço e janta). Toque numa barra para ver as paradas.
          O app guarda os últimos {JANELA} dias.
        </p>
      </section>
    </div>
  )
}
