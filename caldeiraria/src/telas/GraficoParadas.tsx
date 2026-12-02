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

      {/* gráfico: barras do maior para o menor */}
      <section className="cartao rounded-2xl p-3.5" aria-label="Gráfico">
        <h2 className="text-[15px] font-bold text-slate-900">
          {medida === 'tempo' ? 'Tempo parado' : 'Quantidade de paradas'} por {({ processo: 'processo', motivo: 'motivo', celula: 'célula', serie: 'série', posto: 'posto' } as const)[grupo]}
          <span className="font-normal text-slate-600"> · do maior para o menor</span>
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
