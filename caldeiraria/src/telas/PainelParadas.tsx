import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { diaProgramado, ehDiaUtil, resumir, serieDaParada, somarDias, type Turno } from '../calculo'
import { useCelulaEscolhida } from '../chao'
import { dataBR, duracao, hora, Modal, useAviso } from '../componentes/ui'
import { type AcaoParada, type MetaParada, type ParadaRow, useDados } from '../dados'
import { encerrarParada, ICONE_MOTIVO, MOTIVOS, registrarParada } from '../paradas'
import { primeiroNome } from '../placar'
import { useAcesso } from '../sessao'
import { erroTexto, sb } from '../supabase'
import { NovaParada } from './Paradas'
import { ehQualidade, useQualidade } from '../qualidade'

// Painel de paradas (tema escuro): quanto parou, por quê, onde, quando, qual equipe, o que está parado agora
// e as ações. Só usa as paradas que os líderes já apontam no app.

const C = {
  fundo: '#0B1228', cartao: '#111A33', borda: '#22305A', sec: '#8E9AB8',
  dado: '#3B82F6', apagado: '#33456F', amarelo: '#FFC20E', vermelho: '#E24B4A', vermelhoClaro: '#FF8A8A', verde: '#4ADE80',
}
/** escala de um azul só (escuro = pouco, claro = muito), 5 faixas */
const ESCALA = ['#1E3A7A', '#2554B3', '#3B82F6', '#7DB0FA', '#C5DCFD']
const PROCESSOS = ['TW', 'SAW', 'RAW', 'Usinagem', 'Outros'] as const
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const JANELA = 120
const META_INICIAL: MetaParada[] = [
  { processo: '*', parada_h_mes: null, disponibilidade: 0.88, medio_h: 2.6 },
  { processo: 'TW', parada_h_mes: 24, disponibilidade: 0.88, medio_h: 2.6 },
]

const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase()
/** Família do processo pela operação: TW, SAW, RAW, Usinagem ou Outros. */
export function familiaProcesso(op: string | null | undefined): (typeof PROCESSOS)[number] {
  const o = norm(op)
  if (!o) return 'Outros'
  if (o.startsWith('TW')) return 'TW'
  if (o.includes('SAW')) return 'SAW'
  if (o.includes('RAW')) return 'RAW'
  if (o.includes('USINAG')) return 'Usinagem'
  return 'Outros'
}
const h1 = (min: number) => `${(min / 60).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`
const pct1 = (v: number) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
const fimDoMes = (ym: string) => somarDias(`${somarDias(`${ym}-28`, 4).slice(0, 7)}-01`, -1)
const ymMenos = (ym: string, n: number) => { const [a, m] = ym.split('-').map(Number); const t = a * 12 + (m - 1) - n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}` }

type Periodo = 'hoje' | 'semana' | 'mes' | 'intervalo'

export default function PainelParadas() {
  const d = useDados()
  const a = useAcesso()
  const { aviso, avisar } = useAviso()
  const hoje = d.turnoAtual.data
  const desde = somarDias(hoje, -JANELA)
  const lider = a.papel === 'lider'

  // ---------------- filtros
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [de, setDe] = useState(`${hoje.slice(0, 8)}01`)
  const [ate, setAte] = useState(hoje)
  const [proc, setProc] = useState<string | null>(null)
  const [equipeSel, setEquipeSel] = useState<string | null>(null)
  const [celSel, setCelSel] = useState<string | null>(null)
  const [posto, setPosto] = useState<string | null>(null)
  const [motivo, setMotivo] = useState<string | null>(null)
  const [quadro, setQuadro] = useState<{ data: string; turno: Turno } | null>(null)
  const [tv, setTv] = useState(false)
  const [nova, setNova] = useState(false)
  const [editAcao, setEditAcao] = useState<AcaoParada | 'nova' | null>(null)
  const { celulaId, setCelulaId, minhas, todas } = useCelulaEscolhida(d, a)

  const intervalo = periodo === 'hoje' ? { de: hoje, ate: hoje }
    : periodo === 'semana' ? { de: somarDias(hoje, -((new Date(`${hoje}T12:00:00Z`).getUTCDay() + 6) % 7)), ate: hoje }
    : periodo === 'mes' ? { de: `${hoje.slice(0, 8)}01`, ate: hoje }
    : { de: de <= ate ? de : ate, ate: de <= ate ? ate : de }
  const rotuloPeriodo = periodo === 'hoje' ? `hoje ${dataBR(hoje)}` : periodo === 'semana' ? 'semana' : periodo === 'mes' ? `${MESES[+hoje.slice(5, 7) - 1]}/${hoje.slice(2, 4)}` : `${dataBR(intervalo.de)} a ${dataBR(intervalo.ate)}`

  // ---------------- escopo: equipes e células (o líder só vê a própria equipe)
  const celulasProd = useMemo(() => d.celulas.filter((c) => c.ativo && c.tipo === 'producao').sort((x, y) => x.ordem - y.ordem), [d.celulas])
  const minhasEquipes = useMemo(() => new Set(celulasProd.filter((c) => a.celulas.some((m) => m.id === c.id)).map((c) => c.equipe_id).filter(Boolean) as string[]), [celulasProd, a.celulas])
  const equipesVisiveis = d.equipes.filter((q) => q.ativo && (!lider || minhasEquipes.has(q.id))).sort((x, y) => x.ordem - y.ordem)
  const celulasVisiveis = celulasProd.filter((c) => (!lider || (c.equipe_id && minhasEquipes.has(c.equipe_id))) && (!equipeSel || c.equipe_id === equipeSel))
  const escopo = new Set(celulasVisiveis.filter((c) => !celSel || c.id === celSel).map((c) => c.id))

  // ---------------- processo de cada parada (o do posto; sem posto, a etapa em que a peça estava)
  const etapasPorPeca = useMemo(() => new Map(d.estados.map((e) => [e.peca.chave, e.peca.etapas])), [d.estados])
  const processoDe = useMemo(() => {
    const m = new Map<string, { op: string | null; fam: (typeof PROCESSOS)[number] }>()
    for (const p of d.paradas) {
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
            const feitas = new Set((d.idxAp.porPeca.get(k) ?? []).filter((x) => new Date(x.em).getTime() <= ini).map((x) => x.etapa))
            r = etapas.find((t) => !feitas.has(t.etapa))?.operacao ?? null
          }
        }
      }
      m.set(p.id, { op: r, fam: familiaProcesso(r) })
    }
    return m
  }, [d.paradas, d.mapaPostos, d.idxAp, etapasPorPeca])
  const postoChave = (p: ParadaRow) => p.posto_id ?? `cel:${p.celula_id}`
  const postoNome = (k: string) => (k.startsWith('cel:') ? `${d.mapaCelulas.get(k.slice(4))?.nome ?? ''} (célula inteira)` : d.mapaPostos.get(k)?.nome ?? '—')
  const liderDa = (p: ParadaRow) => {
    const col = p.created_by ? d.colaboradores.find((c) => c.user_id === p.created_by) : undefined
    if (col) return primeiroNome(col.nome)
    const cel = d.mapaCelulas.get(p.celula_id)
    return primeiroNome(p.turno === 'NOITE' ? cel?.cm_noite : cel?.cm_dia)
  }

  // filtros que valem para tudo (menos o período)
  const noEscopo = (p: ParadaRow, semMotivo = false) => escopo.has(p.celula_id) && (!proc || processoDe.get(p.id)?.fam === proc) &&
    (!posto || postoChave(p) === posto) && (semMotivo || !motivo || p.motivo === motivo)
  const noPeriodo = (p: ParadaRow, de0: string, ate0: string) => !!p.data_turno && p.data_turno >= de0 && p.data_turno <= ate0
  const paradasF = d.paradas.filter((p) => noPeriodo(p, intervalo.de, intervalo.ate) && noEscopo(p))
  const paradasParaPareto = d.paradas.filter((p) => noPeriodo(p, intervalo.de, intervalo.ate) && noEscopo(p, true))
  const minDe = (l: ParadaRow[]) => l.reduce((s, p) => s + d.minParada(p), 0)

  // ---------------- metas
  const metas = d.metasParadas ?? META_INICIAL
  const meta = metas.find((m) => m.processo === (proc ?? '*')) ?? metas.find((m) => m.processo === '*') ?? META_INICIAL[0]
  const diasPeriodo = Math.round((Date.parse(`${intervalo.ate}T12:00:00Z`) - Date.parse(`${intervalo.de}T12:00:00Z`)) / 86400000) + 1
  const metaParadaMin = meta.parada_h_mes == null ? null : meta.parada_h_mes * 60 * (periodo === 'mes' ? 1 : Math.min(1, diasPeriodo / 30))

  // ---------------- capacidade e horas-padrão (mesma base do app)
  const base = { agora: d.agora, cfg: d.cfg, celulas: d.celulas, equipes: d.equipes, colaboradores: d.colaboradores, presencas: d.presencas, postos: d.postos, apontamentos: d.apontamentos, paradas: d.paradas, estados: d.estados }
  const escopoKey = [...escopo].sort().join(',')
  const capPeriodo = useMemo(() => resumir({ ...base, periodo: { de: intervalo.de, ate: intervalo.ate, turno: null } }),
    [intervalo.de, intervalo.ate, d.apontamentos, d.presencas, d.colaboradores, d.cfg, d.celulas, d.postos]) // eslint-disable-line react-hooks/exhaustive-deps
  const somaCel = (r: ReturnType<typeof resumir>, campo: 'horasDisponiveis' | 'horasPadrao', ids = escopo) =>
    r.celulas.filter((c) => ids.has(c.id)).reduce((s, c) => s + c[campo], 0)

  // ---------------- indicadores do período
  const totalMin = minDe(paradasF)
  const qtd = paradasF.length
  const dispH = somaCel(capPeriodo, 'horasDisponiveis')
  const disponibilidade = dispH > 0 ? Math.max(0, (dispH - totalMin / 60) / dispH) : null
  const medioMin = qtd ? totalMin / qtd : null
  const produzidas = somaCel(capPeriodo, 'horasPadrao')
  const abertas = d.paradas.filter((p) => !p.fim && noEscopo(p)).sort((x, y) => d.minParada(y) - d.minParada(x))
  const abertasMin = minDe(abertas)

  // ---------------- últimos 6 meses (sparklines e evolução)
  const mesFim = intervalo.ate.slice(0, 7)
  const meses = useMemo(() => [5, 4, 3, 2, 1, 0].map((n) => ymMenos(mesFim, n)), [mesFim])
  const porMes = useMemo(() => meses.map((ym) => {
    const ini = `${ym}-01`, fim = fimDoMes(ym) < hoje ? fimDoMes(ym) : hoje
    if (fim < desde) return { ym, min: null as number | null, n: 0, disp: null as number | null, prod: null as number | null }
    const l = d.paradas.filter((p) => noPeriodo(p, ini, fim) && noEscopo(p))
    const min = minDe(l)
    const r = resumir({ ...base, periodo: { de: ini, ate: fim, turno: null } })
    const cap = somaCel(r, 'horasDisponiveis')
    return { ym, min, n: l.length, disp: cap > 0 ? Math.max(0, (cap - min / 60) / cap) : null, prod: somaCel(r, 'horasPadrao') }
  }), [meses, d.paradas, d.apontamentos, d.presencas, escopoKey, proc, posto, motivo, hoje]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------- Pareto dos motivos
  const motivos = (() => {
    const m = new Map<string, { min: number; n: number }>()
    for (const p of paradasParaPareto) { const x = m.get(p.motivo) ?? { min: 0, n: 0 }; x.min += d.minParada(p); x.n += 1; m.set(p.motivo, x) }
    const tot = [...m.values()].reduce((s, x) => s + x.min, 0)
    let acc = 0, corte = -1
    const l = [...m.entries()].map(([k, x]) => ({ k, ...x })).sort((x, y) => y.min - x.min || y.n - x.n)
    return { tot, linhas: l.map((x, i) => { const antes = acc; acc += x.min; const ac = tot ? acc / tot : 0; if (corte < 0 && tot && ac >= 0.8 - 1e-9) corte = i; return { ...x, pct: tot ? x.min / tot : 0, acum: ac, forte: tot ? antes / tot < 0.8 - 1e-9 : false } }), corte }
  })()

  // ---------------- equipes, postos, mapa
  const porEquipe = equipesVisiveis.map((q) => {
    const ids = new Set(celulasProd.filter((c) => c.equipe_id === q.id && (!celSel || c.id === celSel)).map((c) => c.id))
    const l = d.paradas.filter((p) => noPeriodo(p, intervalo.de, intervalo.ate) && ids.has(p.celula_id) && (!proc || processoDe.get(p.id)?.fam === proc) && (!posto || postoChave(p) === posto) && (!motivo || p.motivo === motivo))
    const min = minDe(l)
    const cap = somaCel(capPeriodo, 'horasDisponiveis', ids)
    const cms = [...new Set(celulasProd.filter((c) => c.equipe_id === q.id).flatMap((c) => [c.cm_dia, c.cm_noite]).filter(Boolean).map((x) => primeiroNome(x)))].slice(0, 2)
    return { id: q.id, nome: q.nome, cms, min, disp: cap > 0 ? Math.max(0, (cap - min / 60) / cap) : null }
  }).filter((x) => !equipeSel || x.id === equipeSel || true).sort((x, y) => y.min - x.min)
  const maxEquipe = Math.max(1, ...porEquipe.map((x) => x.min))
  const topPostos = (() => {
    const m = new Map<string, number>()
    for (const p of paradasF) m.set(postoChave(p), (m.get(postoChave(p)) ?? 0) + d.minParada(p))
    return [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5)
  })()
  const mesMapa = intervalo.ate.slice(0, 7)
  const diasMapa = Array.from({ length: +fimDoMes(mesMapa).slice(8, 10) }, (_, i) => `${mesMapa}-${String(i + 1).padStart(2, '0')}`)
  const mapa = new Map<string, number>()
  for (const p of paradasF) if (p.data_turno?.startsWith(mesMapa)) { const k = `${p.data_turno}|${p.turno ?? 'DIA'}`; mapa.set(k, (mapa.get(k) ?? 0) + d.minParada(p)) }
  const maxMapa = Math.max(0, ...mapa.values())
  const temTurno = (dia: string, t: Turno) => (t === 'DIA' ? ehDiaUtil(dia, d.cfg) : ehDiaUtil(dia, d.cfg)) || [...escopo].some((id) => diaProgramado(d.cfg, dia, t, id))

  // ---------------- modo TV: tela cheia, sem menu, atualiza a cada 1 min
  useEffect(() => {
    document.body.classList.toggle('modo-tv', tv)
    if (!tv) return
    const t = window.setInterval(() => d.recarregar(['paradas', 'apontamentos', 'presencas']), 60000)
    return () => { window.clearInterval(t); document.body.classList.remove('modo-tv') }
  }, [tv]) // eslint-disable-line react-hooks/exhaustive-deps
  async function alternarTv() {
    const novo = !tv
    setTv(novo)
    try {
      if (novo && !document.fullscreenElement) await document.documentElement.requestFullscreen?.()
      if (!novo && document.fullscreenElement) await document.exitFullscreen?.()
    } catch { /* navegador sem tela cheia: segue só sem o menu */ }
  }

  async function encerrar(id: string) {
    const erro = await encerrarParada(id)
    if (erro) return avisar({ texto: erro, tom: 'erro' })
    await d.recarregar(['paradas'])
    avisar({ texto: 'Parada encerrada', tom: 'ok' })
  }

  const titulo = `Paradas ${proc ? `do processo – ${proc}` : '– todos os processos'}`
  const filtroAtivo = [motivo && `motivo ${motivo}`, posto && `posto ${postoNome(posto)}`, equipeSel && `equipe ${d.equipes.find((q) => q.id === equipeSel)?.nome ?? ''}`].filter(Boolean)
  const sel = 'min-h-11 rounded-xl border px-2.5 text-[14px] font-semibold text-white'
  const selStyle = { background: C.cartao, borderColor: C.borda }

  return (
    <div className="-mx-4 -mt-5 min-h-dvh px-3 pt-3 pb-6 text-white lg:mx-0 lg:mt-0 lg:rounded-2xl lg:px-5" style={{ background: C.fundo }}>
      {/* 1. topo */}
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <div>
              <img src="/assets/komatsu.webp" alt="Komatsu" className="h-3.5 w-auto brightness-0 invert" />
              <div className="mt-1 h-[3px] w-12 rounded-full" style={{ background: C.amarelo }} />
            </div>
            <div className="flex items-center gap-2 lg:hidden">
              <SelPeriodo periodo={periodo} setPeriodo={setPeriodo} cls={sel} st={selStyle} />
            </div>
          </div>
          <h1 className="mt-2 text-[22px] leading-7 font-extrabold lg:text-[26px]">{titulo}</h1>
          <p className="text-[13px]" style={{ color: C.sec }}>Caldeiraria · {rotuloPeriodo} · atualizado {hora(d.agora)}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:justify-end">
          <span className="hidden lg:inline"><SelPeriodo periodo={periodo} setPeriodo={setPeriodo} cls={sel} st={selStyle} /></span>
          <div className="-mx-3 flex w-[calc(100%+1.5rem)] gap-1.5 overflow-x-auto px-3 lg:mx-0 lg:w-auto lg:px-0" role="group" aria-label="Processo">
            {[...PROCESSOS.filter((x) => x !== 'Outros'), 'Todos'].map((x) => {
              const on = x === 'Todos' ? !proc : proc === x
              return (
                <button key={x} aria-pressed={on} onClick={() => setProc(x === 'Todos' ? null : x)}
                  className="min-h-10 shrink-0 rounded-full border px-3.5 text-[14px] font-bold"
                  style={on ? { background: C.amarelo, color: '#111', borderColor: C.amarelo } : { borderColor: C.borda, color: '#fff', background: C.cartao }}>{x}</button>
              )
            })}
          </div>
          {!lider && (
            <select className={sel} style={selStyle} value={equipeSel ?? '*'} onChange={(e) => { setEquipeSel(e.target.value === '*' ? null : e.target.value); setCelSel(null) }} aria-label="Equipe">
              <option value="*">Todas as equipes</option>
              {equipesVisiveis.map((q) => <option key={q.id} value={q.id}>{q.nome}</option>)}
            </select>
          )}
          {lider && <span className="rounded-xl border px-2.5 py-2 text-[14px] font-semibold" style={selStyle}>{equipesVisiveis.map((q) => q.nome).join(', ') || 'Sua equipe'}</span>}
          <select className={sel} style={selStyle} value={celSel ?? '*'} onChange={(e) => setCelSel(e.target.value === '*' ? null : e.target.value)} aria-label="Célula">
            <option value="*">Todas as células</option>
            {celulasVisiveis.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
          <button onClick={alternarTv} className={`${sel} hidden lg:inline-flex lg:items-center`} style={selStyle}>{tv ? '✕ Sair da tela cheia' : '⛶ Tela cheia (TV)'}</button>
        </div>
        {periodo === 'intervalo' && (
          <div className="flex w-full flex-wrap gap-2 text-[13px]" style={{ color: C.sec }}>
            <label>De <input type="date" className={sel} style={selStyle} value={de} min={desde} max={hoje} onChange={(e) => e.target.value && setDe(e.target.value)} /></label>
            <label>Até <input type="date" className={sel} style={selStyle} value={ate} min={desde} max={hoje} onChange={(e) => e.target.value && setAte(e.target.value)} /></label>
          </div>
        )}
        {filtroAtivo.length > 0 && (
          <div className="flex w-full flex-wrap items-center gap-2 text-[13px]">
            <span style={{ color: C.sec }}>Filtro:</span>
            {filtroAtivo.map((f) => <span key={f as string} className="rounded-full px-2.5 py-0.5 font-bold" style={{ background: C.amarelo, color: '#111' }}>{f}</span>)}
            <button className="min-h-8 font-semibold underline underline-offset-2" style={{ color: C.amarelo }} onClick={() => { setMotivo(null); setPosto(null); setEquipeSel(null) }}>limpar</button>
          </div>
        )}
      </header>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* 2. indicadores */}
        <div className="order-1 grid grid-cols-2 gap-2.5 tab:grid-cols-3 lg:col-span-12 lg:grid-cols-5">
          <Indicador icone="⏱" titulo="Parada total" valor={h1(totalMin)}
            comp={metaParadaMin == null ? <span style={{ color: C.sec }}>{qtd} parada{qtd === 1 ? '' : 's'}</span>
              : totalMin > metaParadaMin ? <span style={{ color: C.vermelhoClaro }}>↑ {pct1(totalMin / metaParadaMin - 1).replace('%', '')}% acima da meta ({h1(metaParadaMin)})</span>
              : <span style={{ color: C.verde }}>✓ dentro da meta ({h1(metaParadaMin)})</span>}
            serie={porMes.map((x) => x.min)} ruimSeSobe />
          <Indicador icone="⚙" titulo="Disponibilidade" valor={disponibilidade == null ? '—' : pct1(disponibilidade)}
            comp={(() => {
              const ant = porMes[porMes.length - 2]?.disp
              const pp = disponibilidade != null && ant != null ? (disponibilidade - ant) * 100 : null
              const m = meta.disponibilidade
              return <span style={{ color: m != null && disponibilidade != null ? (disponibilidade >= m ? C.verde : C.vermelhoClaro) : C.sec }}>
                {pp != null ? `${pp >= 0 ? '↑' : '↓'} ${Math.abs(pp).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} p.p.` : ''}{m != null ? `${pp != null ? ' · ' : ''}meta ${pct1(m)}` : ''}
              </span>
            })()}
            serie={porMes.map((x) => x.disp)} />
          <Indicador icone="⌛" titulo="Tempo médio por parada" valor={medioMin == null ? '—' : h1(medioMin)}
            comp={meta.medio_h == null || medioMin == null ? <span style={{ color: C.sec }}>{qtd} paradas</span>
              : medioMin / 60 <= meta.medio_h ? <span style={{ color: C.verde }}>✓ dentro da meta ≤ {meta.medio_h.toLocaleString('pt-BR')} h</span>
              : <span style={{ color: C.vermelhoClaro }}>↑ acima da meta ≤ {meta.medio_h.toLocaleString('pt-BR')} h</span>}
            serie={porMes.map((x) => (x.min != null && x.n ? x.min / x.n : null))} ruimSeSobe />
          <div className="hidden tab:block">
            <Indicador icone="▦" titulo="Horas produzidas" valor={`${produzidas.toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} h`}
              comp={<span style={{ color: C.sec }}>horas-padrão {periodo === 'mes' ? 'no mês' : 'no período'}</span>} serie={porMes.map((x) => x.prod)} />
          </div>
          <div className="rounded-2xl border p-3" style={{ background: abertas.length ? '#3A1420' : C.cartao, borderColor: abertas.length ? '#7A2333' : C.borda }}>
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[15px]" style={{ background: abertas.length ? C.vermelho : C.borda }}>❚❚</span>
              <span className="text-[13px] font-semibold" style={{ color: abertas.length ? '#FFD0D0' : C.sec }}>Paradas abertas agora</span>
            </div>
            <div className="mt-1.5 text-[28px] leading-8 font-extrabold tabular-nums">{abertas.length}</div>
            <div className="text-[13px]" style={{ color: abertas.length ? C.vermelhoClaro : C.verde }}>{abertas.length ? `${duracao(abertasMin)} parado somado` : '✓ nenhum posto parado'}</div>
          </div>
        </div>

        {/* 4. abertas agora (no celular vem antes do Pareto) */}
        <Bloco titulo="Abertas agora" className="order-2 lg:order-3 lg:col-span-5"
          extra={a.podeEscrever && celulaId ? <button onClick={() => setNova(true)} className="min-h-9 rounded-lg border px-2.5 text-[13px] font-bold" style={{ borderColor: C.borda }}>❚❚ Registrar parada</button> : null}>
          {abertas.length === 0 ? (
            <p className="py-2 text-[15px] font-semibold" style={{ color: C.verde }}>✓ Nenhum posto parado agora</p>
          ) : (
            <ul className="space-y-2.5">
              {abertas.map((p) => {
                const m = d.minParada(p)
                return (
                  <li key={p.id}>
                    <div className="flex items-center gap-2.5">
                      <span className="relative flex h-2.5 w-2.5 shrink-0"><span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-70" style={{ background: C.vermelho }} /><span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ background: C.vermelho }} /></span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-extrabold break-words">{postoNome(postoChave(p))}</div>
                        <div className="text-[13px]" style={{ color: C.sec }}>{ICONE_MOTIVO[p.motivo] ?? ''} {p.motivo}{serieDaParada(p).texto ? `: ${serieDaParada(p).texto}` : ''} · {liderDa(p)}</div>
                      </div>
                      <div className="shrink-0 text-right text-[20px] font-extrabold tabular-nums" style={{ color: C.vermelhoClaro }}>{duracao(m)}</div>
                      {a.podeEscrever && <button onClick={() => encerrar(p.id)} className="min-h-10 shrink-0 rounded-lg px-3 text-[13px] font-bold" style={{ background: C.borda }}>Encerrar</button>}
                    </div>
                    <div className="mt-1 ml-5 h-1 overflow-hidden rounded-full" style={{ background: C.borda }}>
                      <div className="h-full rounded-full" style={{ width: `${Math.min(100, (m / 120) * 100)}%`, background: C.vermelho }} />
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Bloco>

        {/* 3. Pareto dos motivos */}
        <Bloco titulo="Pareto dos motivos" className="order-3 lg:order-2 lg:col-span-7">
          {motivos.linhas.length === 0 ? <p className="text-[14px]" style={{ color: C.sec }}>Nenhuma parada no período.</p> : (
            <>
              {(() => {
                const fortes = motivos.linhas.filter((x) => x.forte)
                const top2 = motivos.linhas.slice(0, 2)
                const y = motivos.tot - top2.reduce((s, x) => s + x.min, 0)
                return (
                  <p className="mb-2.5 rounded-xl px-3 py-2 text-[14px]" style={{ background: 'rgba(255,194,14,0.10)', color: C.amarelo }}>
                    💡 <b>{fortes.length} motivo{fortes.length === 1 ? '' : 's'} = {pct1(fortes[fortes.length - 1]?.acum ?? 0)} das horas paradas.</b>
                    {top2.length === 2 && <> Atacando {top2[0].k} e {top2[1].k}, a parada cai para cerca de {h1(y)}{metaParadaMin != null && y <= metaParadaMin ? ' — abaixo da meta' : ''}.</>}
                  </p>
                )
              })()}
              <ol className="space-y-1.5">
                {motivos.linhas.map((x, i) => (
                  <li key={x.k}>
                    {i === motivos.corte + 1 && i > 0 && (
                      <div className="my-1.5 flex items-center gap-2 text-[11px] font-bold" style={{ color: C.amarelo }}>
                        <span className="flex-1 border-t-2 border-dashed" style={{ borderColor: C.amarelo }} />linha dos 80%<span className="flex-1 border-t-2 border-dashed" style={{ borderColor: C.amarelo }} />
                      </div>
                    )}
                    <button className="block w-full rounded-lg px-1 py-1 text-left" onClick={() => setMotivo(motivo === x.k ? null : x.k)} aria-pressed={motivo === x.k}
                      style={motivo === x.k ? { outline: `2px solid ${C.amarelo}` } : undefined}
                      title={`${x.k}: ${h1(x.min)} · ${x.n} parada${x.n === 1 ? '' : 's'} · média ${h1(x.min / x.n)}`}>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[14px]">
                        <span className="min-w-0 font-semibold break-words">{ICONE_MOTIVO[x.k] ?? ''} {x.k}</span>
                        <span className="shrink-0 tabular-nums">
                          <b>{h1(x.min)}</b><span style={{ color: C.sec }}> · {pct1(x.pct)}</span>
                          <span className="hidden tab:inline" style={{ color: C.sec }}> · {x.n} parada{x.n === 1 ? '' : 's'}</span>
                          <span className="font-bold" style={{ color: C.amarelo }}> · Σ {pct1(x.acum)}</span>
                        </span>
                      </div>
                      <div className="mt-1 h-3 overflow-hidden rounded-r-md" style={{ background: 'rgba(51,69,111,0.35)' }}>
                        <div className="h-full rounded-r-md" style={{ width: `${Math.max(1.5, (x.min / (motivos.linhas[0].min || 1)) * 100)}%`, background: x.forte ? C.dado : C.apagado }} />
                      </div>
                    </button>
                  </li>
                ))}
              </ol>
              {ehQualidade(motivo) && <PorTipoDefeito lista={paradasF} />}
              {motivo && <ListaParadas titulo={`Paradas · ${motivo}`} lista={paradasF} postoNome={(p) => postoNome(postoChave(p))} lider={liderDa} />}
            </>
          )}
        </Bloco>

        {/* 6. por equipe */}
        <Bloco titulo="Por equipe" className="order-4 lg:order-5 lg:col-span-5">
          <ul className="space-y-2">
            {porEquipe.map((q) => (
              <li key={q.id}>
                <button className="block w-full rounded-lg px-1 py-1 text-left" onClick={() => !lider && setEquipeSel(equipeSel === q.id ? null : q.id)} aria-pressed={equipeSel === q.id}
                  style={equipeSel === q.id ? { outline: `2px solid ${C.amarelo}` } : undefined}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[14px]">
                    <span className="min-w-0"><b>{q.nome}</b> <span style={{ color: C.sec }}>{q.cms.join(' / ')}</span></span>
                    <span className="shrink-0 tabular-nums"><b>{h1(q.min)}</b>
                      {q.disp != null && meta.disponibilidade != null && <span className="ml-2 font-bold" style={{ color: q.disp >= meta.disponibilidade ? C.verde : C.vermelhoClaro }}>{q.disp >= meta.disponibilidade ? '✓' : '↓'} disp. {pct1(q.disp)}</span>}
                    </span>
                  </div>
                  <div className="mt-1 h-2.5 overflow-hidden rounded-r-md" style={{ background: 'rgba(51,69,111,0.35)' }}>
                    <div className="h-full rounded-r-md" style={{ width: `${Math.max(1, (q.min / maxEquipe) * 100)}%`, background: C.dado }} />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Bloco>

        {/* 5. mapa do mês */}
        <Bloco titulo={`Mapa do mês · ${MESES[+mesMapa.slice(5, 7) - 1]}/${mesMapa.slice(2, 4)}`} className="order-5 lg:order-4 lg:col-span-7">
          <div className="overflow-x-auto pb-1">
            <table className="border-separate" style={{ borderSpacing: 3 }}>
              <thead><tr><th />{diasMapa.map((x) => <th key={x} className="w-6 text-center text-[10px] font-semibold" style={{ color: C.sec }}>{+x.slice(8)}</th>)}</tr></thead>
              <tbody>
                {(['DIA', 'NOITE'] as Turno[]).map((t) => (
                  <tr key={t}>
                    <th className="pr-1.5 text-left text-[12px] font-semibold whitespace-nowrap" style={{ color: C.sec }}>{t === 'DIA' ? 'Dia' : 'Noite'}</th>
                    {diasMapa.map((dia) => {
                      const v = mapa.get(`${dia}|${t}`) ?? 0
                      const fora = dia > hoje || dia < intervalo.de || dia > intervalo.ate
                      const turno = temTurno(dia, t) || v > 0
                      const faixa = v > 0 && maxMapa > 0 ? Math.min(4, Math.floor((v / maxMapa) * 5 - 1e-9)) : -1
                      return (
                        <td key={dia}>
                          <button className="block h-6 w-6 rounded-[5px] border" disabled={fora || v === 0} onClick={() => setQuadro({ data: dia, turno: t })}
                            title={`${dataBR(dia)} · ${t === 'DIA' ? 'dia' : 'noite'}${turno ? ` · ${h1(v)} paradas` : ' · sem turno'}`}
                            style={{ background: !turno || fora ? 'transparent' : faixa >= 0 ? ESCALA[faixa] : '#151F3D', borderColor: turno && !fora ? 'transparent' : C.borda, cursor: v > 0 ? 'pointer' : 'default' }} />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[12px]" style={{ color: C.sec }}>
            menos {ESCALA.map((c) => <span key={c} className="inline-block h-3 w-3 rounded-[3px]" style={{ background: c }} />)} mais
            <span className="ml-2 inline-block h-3 w-3 rounded-[3px] border" style={{ borderColor: C.borda }} /> sem turno
          </div>
        </Bloco>

        {/* 7. top 5 postos */}
        <Bloco titulo="Top 5 postos" className="order-6 lg:col-span-4">
          {topPostos.length === 0 ? <p className="text-[14px]" style={{ color: C.sec }}>Nenhuma parada.</p> : (
            <ol className="space-y-1.5">
              {topPostos.map(([k, v], i) => (
                <li key={k}>
                  <button className="block w-full rounded-lg px-1 py-1 text-left" onClick={() => setPosto(posto === k ? null : k)} aria-pressed={posto === k}
                    style={posto === k ? { outline: `2px solid ${C.amarelo}` } : undefined}>
                    <div className="flex items-baseline justify-between gap-2 text-[14px]">
                      <span className="min-w-0 break-words"><b style={{ color: C.sec }}>{i + 1}</b> <b>{postoNome(k)}</b></span>
                      <b className="shrink-0 tabular-nums">{h1(v)}</b>
                    </div>
                    <div className="mt-1 h-2.5 overflow-hidden rounded-r-md" style={{ background: 'rgba(51,69,111,0.35)' }}>
                      <div className="h-full rounded-r-md" style={{ width: `${Math.max(1, (v / topPostos[0][1]) * 100)}%`, background: C.dado }} />
                    </div>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </Bloco>

        {/* 8. evolução */}
        <Bloco titulo="Evolução · horas paradas por mês" className="order-7 lg:col-span-4">
          <Evolucao meses={porMes.map((x) => ({ rotulo: MESES[+x.ym.slice(5, 7) - 1], min: x.min }))} metaMin={meta.parada_h_mes == null ? null : meta.parada_h_mes * 60} />
        </Bloco>

        {/* 9. ações */}
        <Bloco titulo="Principais ações" className="order-8 lg:col-span-4"
          extra={a.admin && d.acoesParadas ? <button onClick={() => setEditAcao('nova')} className="min-h-9 rounded-lg border px-2.5 text-[13px] font-bold" style={{ borderColor: C.borda }}>+ Ação</button> : null}>
          {d.acoesParadas == null ? (
            <p className="text-[14px]" style={{ color: C.sec }}>Falta rodar a migração 6 no Supabase para cadastrar as ações.</p>
          ) : d.acoesParadas.length === 0 ? (
            <p className="text-[14px]" style={{ color: C.sec }}>Nenhuma ação cadastrada{a.admin ? '. Toque em "+ Ação".' : '.'}</p>
          ) : (
            <ul className="space-y-2">
              {d.acoesParadas.filter((x) => !proc || !x.processo || x.processo === proc).map((x) => {
                const vencida = x.status !== 'concluida' && !!x.prazo && x.prazo < hoje
                const [txt, cor] = x.status === 'concluida' ? ['concluída', C.verde] : vencida ? ['prazo vencido', C.vermelhoClaro] : ['em andamento', C.dado]
                return (
                  <li key={x.id}>
                    <button className="block w-full rounded-lg border px-2.5 py-2 text-left" style={{ borderColor: C.borda }} disabled={!a.admin} onClick={() => setEditAcao(x)}>
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 text-[14px]"><b style={{ color: C.amarelo }}>{x.motivo}</b> · {x.acao}</span>
                        <span className="shrink-0 rounded-full border px-2 text-[11px] font-bold" style={{ borderColor: cor, color: cor }}>{txt}</span>
                      </div>
                      <div className="mt-0.5 text-[12px]" style={{ color: C.sec }}>{x.responsavel || 'sem responsável'} · {x.prazo ? `prazo ${dataBR(x.prazo)}` : 'sem prazo'}</div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </Bloco>
      </div>

      {quadro && (
        <Modal titulo={`${dataBR(quadro.data)} · turno ${quadro.turno === 'DIA' ? 'dia' : 'noite'}`} aoFechar={() => setQuadro(null)}>
          <ListaParadas claro titulo="" lista={paradasF.filter((p) => p.data_turno === quadro.data && (p.turno ?? 'DIA') === quadro.turno)} postoNome={(p) => postoNome(postoChave(p))} lider={liderDa} />
        </Modal>
      )}
      {editAcao && <EditarAcao acao={editAcao === 'nova' ? null : editAcao} processo={proc} aoFechar={() => setEditAcao(null)}
        aoSalvar={async () => { setEditAcao(null); await d.recarregar(['painel']); avisar({ texto: 'Ação salva', tom: 'ok' }) }} avisar={avisar} />}
      {nova && celulaId && (
        <NovaParada celulaId={celulaId} setCelulaId={setCelulaId} minhas={minhas} todas={todas} postoInicial={null} aoFechar={() => setNova(false)}
          aoSalvar={async (dados) => {
            const erro = await registrarParada(dados)
            if (erro) { avisar({ texto: erro, tom: 'erro' }); return false }
            setNova(false)
            await d.recarregar(['paradas'])
            avisar({ texto: 'Parada registrada', tom: 'ok' })
            return true
          }} />
      )}
      {aviso}
    </div>
  )
}

function SelPeriodo({ periodo, setPeriodo, cls, st }: { periodo: Periodo; setPeriodo: (p: Periodo) => void; cls: string; st: React.CSSProperties }) {
  return (
    <select className={cls} style={st} value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)} aria-label="Período">
      <option value="hoje">Hoje</option>
      <option value="semana">Semana</option>
      <option value="mes">Mês</option>
      <option value="intervalo">Intervalo…</option>
    </select>
  )
}

function Bloco({ titulo, extra, className, children }: { titulo: string; extra?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`min-w-0 rounded-2xl border p-3.5 ${className ?? ''}`} style={{ background: C.cartao, borderColor: C.borda }} aria-label={titulo}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold">{titulo}</h2>
        {extra}
      </div>
      {children}
    </section>
  )
}

function Indicador({ icone, titulo, valor, comp, serie, ruimSeSobe }: { icone: string; titulo: string; valor: string; comp: ReactNode; serie: (number | null)[]; ruimSeSobe?: boolean }) {
  const pts = serie.map((v, i) => ({ v, i })).filter((x) => x.v != null) as { v: number; i: number }[]
  const ruim = pts.length >= 2 && (ruimSeSobe ? pts[pts.length - 1].v > pts[0].v : pts[pts.length - 1].v < pts[0].v)
  const min = Math.min(...pts.map((x) => x.v)), max = Math.max(...pts.map((x) => x.v))
  const W = 96, H = 26
  const xy = (p: { v: number; i: number }) => `${(p.i / 5) * (W - 4) + 2},${H - 3 - (max > min ? ((p.v - min) / (max - min)) * (H - 6) : (H - 6) / 2)}`
  return (
    <div className="min-w-0 rounded-2xl border p-3" style={{ background: C.cartao, borderColor: C.borda }}>
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[15px]" style={{ background: C.borda }}>{icone}</span>
        <span className="text-[13px] font-semibold" style={{ color: C.sec }}>{titulo}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
        <div className="text-[24px] leading-8 font-extrabold tabular-nums lg:text-[26px]">{valor}</div>
        {pts.length >= 2 && (
          <svg viewBox={`0 0 ${W} ${H}`} className="h-[26px] w-full max-w-[96px] shrink" aria-label={`Últimos meses: ${ruim ? 'piorando' : 'estável ou melhorando'}`}>
            <polyline points={pts.map(xy).join(' ')} fill="none" stroke={ruim ? C.vermelho : C.dado} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={xy(pts[pts.length - 1]).split(',')[0]} cy={xy(pts[pts.length - 1]).split(',')[1]} r="2.5" fill={ruim ? C.vermelho : C.dado} />
          </svg>
        )}
      </div>
      <div className="mt-0.5 text-[12.5px] leading-snug">{comp}</div>
    </div>
  )
}

function Evolucao({ meses, metaMin }: { meses: { rotulo: string; min: number | null }[]; metaMin: number | null }) {
  const W = 320, H = 170, L = 8, R = 8, T = 20, B = 22
  const max = Math.max(1, ...meses.map((m) => m.min ?? 0), metaMin ?? 0) * 1.1
  const y = (v: number) => T + (H - T - B) * (1 - v / max)
  const bw = (W - L - R) / meses.length
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full max-w-[460px]" role="img"
      aria-label={meses.map((m) => `${m.rotulo}: ${m.min == null ? 'sem dados' : h1(m.min)}`).join('; ')}>
      <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke={C.borda} />
      {meses.map((m, i) => {
        const x = L + bw * i + bw * 0.18, w = bw * 0.64
        const atual = i === meses.length - 1
        return (
          <g key={i}>
            {m.min != null && m.min > 0 && (
              <path d={`M${x},${y(0)} V${y(m.min) + 3} Q${x},${y(m.min)} ${x + 3},${y(m.min)} H${x + w - 3} Q${x + w},${y(m.min)} ${x + w},${y(m.min) + 3} V${y(0)} Z`} fill={atual ? C.dado : C.apagado} />
            )}
            <text x={x + w / 2} y={(m.min != null ? y(m.min) : y(0)) - 5} textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">{m.min == null ? '—' : (m.min / 60).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}</text>
            <text x={x + w / 2} y={H - 6} textAnchor="middle" fontSize="11" fill={C.sec}>{m.rotulo}</text>
          </g>
        )
      })}
      {metaMin != null && (
        <g>
          <line x1={L} x2={W - R} y1={y(metaMin)} y2={y(metaMin)} stroke={C.amarelo} strokeWidth="1.5" strokeDasharray="5 4" />
          <text x={L} y={y(metaMin) - 4} fontSize="10" fontWeight="700" fill={C.amarelo}>meta</text>
        </g>
      )}
    </svg>
  )
}

function ListaParadas({ titulo, lista, postoNome, lider, claro }: { titulo: string; lista: ParadaRow[]; postoNome: (p: ParadaRow) => string; lider: (p: ParadaRow) => string; claro?: boolean }) {
  const d = useDados()
  const sec = claro ? '#475569' : C.sec
  const ordenada = [...lista].sort((x, y) => y.inicio.localeCompare(x.inicio))
  return (
    <div className={claro ? '' : 'mt-3 rounded-xl border p-2.5'} style={claro ? undefined : { borderColor: C.borda }}>
      {titulo && <h3 className="mb-1 text-[14px] font-bold">{titulo} <span className="font-normal" style={{ color: sec }}>· {ordenada.length}</span></h3>}
      {ordenada.length === 0 ? <p className="text-[14px]" style={{ color: sec }}>Nenhuma parada.</p> : (
        <ul className="divide-y" style={{ borderColor: claro ? '#E2E8F0' : C.borda }}>
          {ordenada.slice(0, 100).map((p) => {
            const sp = serieDaParada(p)
            return (
              <li key={p.id} className="flex items-start justify-between gap-2 py-1.5 text-[13px]" style={{ borderColor: claro ? '#E2E8F0' : C.borda }}>
                <span className="min-w-0">
                  <b>{postoNome(p)}</b>
                  <span className="block" style={{ color: sec }}>{sp.serie ? `${sp.serie}${sp.peca ? ` · ${sp.peca}` : ''} · ` : ''}{lider(p)} · {dataBR(p.data_turno)} {hora(p.inicio)}{p.fim ? '' : ' (aberta)'}</span>
                  <span className="block">{ICONE_MOTIVO[p.motivo] ?? ''} {p.motivo}{sp.texto ? `: ${sp.texto}` : ''}</span>
                </span>
                <b className="shrink-0 tabular-nums">{duracao(d.minParada(p))}</b>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function EditarAcao({ acao, processo, aoFechar, aoSalvar, avisar }: {
  acao: AcaoParada | null
  processo: string | null
  aoFechar: () => void
  aoSalvar: () => void
  avisar: ReturnType<typeof useAviso>['avisar']
}) {
  const [motivo, setMotivo] = useState(acao?.motivo ?? MOTIVOS[0])
  const [texto, setTexto] = useState(acao?.acao ?? '')
  const [resp, setResp] = useState(acao?.responsavel ?? '')
  const [prazo, setPrazo] = useState(acao?.prazo ?? '')
  const [status, setStatus] = useState<AcaoParada['status']>(acao?.status ?? 'andamento')
  const [salvando, setSalvando] = useState(false)
  async function salvar() {
    setSalvando(true)
    const dados = { motivo, acao: texto.trim(), responsavel: resp.trim() || null, prazo: prazo || null, status, processo: acao ? acao.processo : processo, updated_at: new Date().toISOString() }
    const { error } = acao ? await sb.from('cal_acoes_paradas').update(dados).eq('id', acao.id) : await sb.from('cal_acoes_paradas').insert(dados)
    setSalvando(false)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    aoSalvar()
  }
  async function apagar() {
    if (!acao) return
    const { error } = await sb.from('cal_acoes_paradas').delete().eq('id', acao.id)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    aoSalvar()
  }
  return (
    <Modal titulo={acao ? 'Editar ação' : 'Nova ação'} aoFechar={aoFechar}>
      <div className="space-y-3">
        <label className="block"><span className="rotulo">Motivo</span>
          <select className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)}>{MOTIVOS.map((m) => <option key={m}>{m}</option>)}</select>
        </label>
        <label className="block"><span className="rotulo">Ação</span>
          <input className="campo" value={texto} maxLength={300} onChange={(e) => setTexto(e.target.value)} placeholder="Ex.: estoque mínimo de Scase na célula" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="rotulo">Responsável</span><input className="campo" value={resp} onChange={(e) => setResp(e.target.value)} /></label>
          <label className="block"><span className="rotulo">Prazo</span><input type="date" className="campo" value={prazo} onChange={(e) => setPrazo(e.target.value)} /></label>
        </div>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Status">
          {([['andamento', 'Em andamento'], ['concluida', 'Concluída']] as const).map(([k, r]) => (
            <button key={k} className={status === k ? 'chip-on justify-center' : 'chip-off justify-center'} onClick={() => setStatus(k)}>{r}</button>
          ))}
        </div>
        <button className="btn-pri w-full" disabled={salvando || texto.trim().length < 2} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar ação'}</button>
        {acao && <button className="btn-perigo w-full" onClick={apagar}>Apagar ação</button>}
      </div>
    </Modal>
  )
}

/** Motivo Qualidade aberto por tipo de defeito (do registro de qualidade ligado à parada). */
function PorTipoDefeito({ lista }: { lista: ParadaRow[] }) {
  const d = useDados()
  const q = useQualidade()
  const tipoDa = new Map((q.registros ?? []).filter((r) => r.parada_id).map((r) => [r.parada_id!, r.tipo]))
  const m = new Map<string, { min: number; n: number }>()
  for (const p of lista) {
    const k = tipoDa.get(p.id) ?? 'Sem registro com foto'
    const x = m.get(k) ?? { min: 0, n: 0 }
    x.min += d.minParada(p); x.n += 1; m.set(k, x)
  }
  const linhas = [...m.entries()].sort((a, b) => b[1].min - a[1].min || b[1].n - a[1].n)
  const tot = linhas.reduce((s, [, x]) => s + x.min, 0) || 1
  if (!linhas.length) return null
  return (
    <div className="mt-3 rounded-xl p-3" style={{ background: 'rgba(255,194,14,0.06)', border: `1px solid ${C.borda}` }} aria-label="Qualidade por tipo de defeito">
      <div className="mb-1.5 text-[14px] font-bold" style={{ color: C.amarelo }}>🔍 Qualidade por tipo de defeito</div>
      <ol className="space-y-1.5">
        {linhas.map(([k, x]) => (
          <li key={k}>
            <div className="flex items-baseline justify-between gap-2 text-[14px]">
              <span className="min-w-0 font-semibold break-words" style={k.startsWith('Sem registro') ? { color: C.sec } : undefined}>{k}</span>
              <span className="shrink-0 tabular-nums"><b>{h1(x.min)}</b><span style={{ color: C.sec }}> · {pct1(x.min / tot)} · {x.n} parada{x.n === 1 ? '' : 's'}</span></span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-r-md" style={{ background: 'rgba(51,69,111,0.35)' }}>
              <div className="h-full rounded-r-md" style={{ width: `${Math.max(1.5, (x.min / (linhas[0][1].min || 1)) * 100)}%`, background: k.startsWith('Sem registro') ? C.apagado : C.dado }} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
