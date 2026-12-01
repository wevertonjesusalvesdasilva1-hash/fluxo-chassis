import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ehDiaUtil, type EstadoPeca, minutosProdutivos, partesLocais, type Parada, prioridadeDa, proximoDiaUtil, resumir, serieDaParada, somarDias, type TempoPadrao,
} from '../calculo'
import { DesfazerOk } from '../componentes/DesfazerOk'
import { familiaDasSeries, GrupoPecas } from '../componentes/GrupoPecas'
import { dataBR, duracao, hora, Modal, useAviso, Vazio } from '../componentes/ui'
import { atrasoDaEtapa, type MotivoEscolhido, useConcluir } from '../conclusao'
import { type Dados, useDados } from '../dados'
import { encerrarParada, MOTIVOS, PararPeca, registrarParada } from '../paradas'
import { useAcesso } from '../sessao'
import { InformarTempo, TextoComparacao } from '../tempoInformado'

// Tela do turno do contra-mestre: topo fixo com os números do turno, seletor de célula, abas
// Agora / Atrasadas / Feitas, cartões compactos e confirmação em 2 toques (Concluir → Confirmar).
// Celular: 1 coluna + confirmação por baixo. Tablet em pé: 2 colunas. 1024 px ou mais: lista + painel de detalhe.

type Aba = 'atrasadas' | 'replan' | 'prazo' | 'feitas' | 'todas'
const SEM = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']
const SEM_LONGO = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const ds = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay()
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000)
const CHAVE_CEL = 'cal-replan-celula'
/** "13h41" / "40 min" */
const horasMin = (min: number) => { const m = Math.max(0, Math.round(min)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` }
/** "07:30" hoje, "02/12 07:30" em outro dia */
const quando = (dt: Date, hoje: string) => (partesLocais(dt).data === hoje ? hora(dt) : `${dataBR(partesLocais(dt).data)} ${hora(dt)}`)
const CHAVE_FAM = 'cal-replan-familia'
const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase()
const ler = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const gravar = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* ignora */ } }

function useMinLargura(px: number) {
  const q = `(min-width: ${px}px)`
  const [ok, setOk] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const f = () => setOk(mq.matches)
    f()
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [q])
  return ok
}

/** O que a tela precisa saber de cada peça (atraso, replan, previsto). */
interface Info {
  atrasada: boolean
  rotuloAtraso: string // "2d", "3 h 10"
  linhaPassou: boolean // a data de entrada da máquina já passou
  etapa: ReturnType<typeof atrasoDaEtapa> // previsto e atraso da etapa atual
  replan: boolean // peça do replan de hoje ou do próximo dia útil
}

function infoDa(d: Dados, e: EstadoPeca, proximo: string): Info {
  const etapa = !e.entregueEm && e.proxima ? atrasoDaEtapa(d, e) : null
  const linhaPassou = !e.entregueEm && !!e.peca.lineOn && e.peca.lineOn < d.hoje
  const prio = prioridadeDa(e, d.hoje, proximo)
  const atrasada = linhaPassou || !!etapa?.passou
  const rotuloAtraso = linhaPassou ? `${diasEntre(e.peca.lineOn!, d.hoje)}d` : etapa?.passou ? horasMin(etapa.atraso) : ''
  return { atrasada, rotuloAtraso, linhaPassou, etapa, replan: prio === 'hoje' || prio === 'proximo' }
}

function postoDa(d: Dados, e: EstadoPeca) {
  if (!e.proxima) return { nome: '', id: null as string | null }
  const ps = d.postos.filter((p) => p.ativo && p.celula_id === e.peca.celula_id && norm(p.etapa) === norm(e.proxima!.operacao))
  // posto com o mesmo nome da etapa (ex.: "TW LATERAL LANÇA" no TW LATERAL) não acrescenta nada no cartão
  const nome = ps.length === 1 && norm(ps[0].nome).startsWith(norm(e.proxima.operacao)) ? ''
    : ps.length ? ps[0].nome + (ps.length > 1 ? ` +${ps.length - 1}` : '') : ''
  return { nome, id: ps.length === 1 ? ps[0].id : null }
}

export default function Replan() {
  const d = useDados()
  const a = useAcesso()
  const largo = useMinLargura(1024)
  const amanha = proximoDiaUtil(d.hoje, d.cfg)
  const [abaSt, setAba] = useState<Aba | null>(null) // null = a primeira lista com peças
  const [dia, setDiaSt] = useState<string | null>(null) // null = hoje (tudo que falta); data = puxar o line-on desse dia
  const setDia = (x: string | null) => { setDiaSt(x && x > d.hoje ? x : null); setAba(null) }
  const [cel, setCel] = useState<string | null>(() => {
    const salvo = ler(CHAVE_CEL)
    if (salvo) return salvo === '*' ? null : salvo
    return a.celulas[0]?.id ?? null
  })
  const [familia, setFamiliaSt] = useState<string | null>(() => ler(CHAVE_FAM) || null)
  const [filtros, setFiltros] = useState(false)
  const [sel, setSel] = useState<string | null>(null) // peça escolhida (painel do computador)
  const [aberta, setAberta] = useState<string | null>(null) // peça na confirmação (celular/tablet)
  const [parar, setParar] = useState<EstadoPeca | null>(null)
  const [informar, setInformar] = useState<{ e: EstadoPeca; etapa: TempoPadrao } | null>(null)
  const [desfazer, setDesfazer] = useState<EstadoPeca | null>(null)
  const { aviso, avisar } = useAviso()
  const { concluir, salvando, modal } = useConcluir(avisar)

  const setFamilia = (f: string | null) => { setFamiliaSt(f); gravar(CHAVE_FAM, f ?? '') }
  const escolherCel = (id: string | null) => { setCel(id); gravar(CHAVE_CEL, id ?? '*') }
  const famDe = useMemo(() => familiaDasSeries(d.series), [d.series])

  // peças da célula / grupo / dia escolhidos
  const base = useMemo(() => d.estados.filter((e) => e.peca.lineOn && (!cel || e.peca.celula_id === cel) &&
    (!familia || famDe.get(e.peca.serie) === familia) && (!dia || e.peca.lineOn === dia)), [d.estados, cel, familia, famDe, dia])

  // atraso/previsto de cada peça (recalcula a cada minuto do relógio)
  const minuto = Math.floor(d.agora.getTime() / 60000)
  const infos = useMemo(() => {
    const m = new Map<string, Info>()
    for (const e of base) m.set(e.peca.chave, infoDa(d, e, amanha))
    return m
  }, [base, minuto, amanha]) // eslint-disable-line react-hooks/exhaustive-deps
  const info = (e: EstadoPeca) => infos.get(e.peca.chave) ?? infoDa(d, e, amanha)

  // ordem: atrasadas, replan, entrada da máquina mais próxima, previsto
  const ordem = (x: EstadoPeca, y: EstadoPeca) => {
    const ix = info(x), iy = info(y)
    const rx = ix.atrasada ? 0 : ix.replan ? 1 : 2, ry = iy.atrasada ? 0 : iy.replan ? 1 : 2
    return rx - ry || x.peca.lineOn!.localeCompare(y.peca.lineOn!) ||
      (ix.etapa?.previsto.getTime() ?? Infinity) - (iy.etapa?.previsto.getTime() ?? Infinity) || x.peca.serie.localeCompare(y.peca.serie)
  }
  const agora = base.filter((e) => !e.entregueEm).sort(ordem)
  const atrasadas = agora.filter((e) => info(e).atrasada)
  const doReplan = agora.filter((e) => !info(e).atrasada && info(e).replan)
  const noPrazo = agora.filter((e) => !info(e).atrasada && !info(e).replan)
  const prontas = base.filter((e) => e.entregueEm)
  const okNoTurno = useMemo(() => {
    const m = new Map<string, string>()
    for (const x of d.apontamentos)
      if (x.tipo === 'concluida' && x.data_turno === d.turnoAtual.data && x.turno === d.turnoAtual.turno) {
        const k = `${x.serie}|${x.celula_id}|${x.peca}`
        if (!m.has(k) || m.get(k)! < x.em) m.set(k, x.em)
      }
    return m
  }, [d.apontamentos, d.turnoAtual.data, d.turnoAtual.turno])
  const feitas = base.filter((e) => okNoTurno.has(e.peca.chave)).sort((x, y) => okNoTurno.get(y.peca.chave)!.localeCompare(okNoTurno.get(x.peca.chave)!))
  // hoje: Atrasadas / Replan / No prazo / Feitas; puxando outro dia: Todas / Replan / Feitas (prontas)
  const chips: [Aba, string, EstadoPeca[]][] = dia
    ? [['todas', 'Todas', agora], ['replan', 'Replan', agora.filter((e) => info(e).replan)], ['feitas', 'Feitas', prontas]]
    : [['atrasadas', 'Atrasadas', atrasadas], ['replan', 'Replan', doReplan], ['prazo', 'No prazo', noPrazo], ['feitas', 'Feitas', feitas]]
  const aba: Aba = abaSt && chips.some(([k]) => k === abaSt) ? abaSt : (chips.find(([k, , l]) => k !== 'feitas' && l.length) ?? chips[0])[0]
  const lista = chips.find(([k]) => k === aba)![2]

  // números do turno (mesmo cálculo do "Turno ao vivo" / ranking ao vivo)
  const numeros = useMemo(() => {
    const { turno, data } = d.turnoAtual
    const r = resumir({
      periodo: { de: data, ate: data, turno }, agora: d.agora, cfg: d.cfg, celulas: d.celulas, equipes: d.equipes,
      colaboradores: d.colaboradores, presencas: d.presencas, postos: d.postos, apontamentos: d.apontamentos, paradas: d.paradas, estados: d.estados,
    })
    const vd = d.cfg.virada_dia.slice(0, 5), vn = d.cfg.virada_noite.slice(0, 5)
    const ini = new Date(`${data}T${turno === 'DIA' ? vd : vn}:00-03:00`)
    const fim = new Date(`${turno === 'DIA' ? data : somarDias(data, 1)}T${turno === 'DIA' ? vn : vd}:00-03:00`)
    let plano = 0, feito = 0
    for (const c of r.celulas) {
      if (cel && c.id !== cel) continue
      const total = minutosProdutivos(ini, fim, d.cfg, c.id, true)
      const decorrido = minutosProdutivos(ini, d.agora < fim ? d.agora : fim, d.cfg, c.id, true)
      plano += c.horasDisponiveis * d.cfg.meta * (total > 0 ? decorrido / total : 0)
      feito += c.horasPadrao
    }
    return { plano, feito }
  }, [d.turnoAtual.data, d.turnoAtual.turno, minuto, d.cfg, d.celulas, d.equipes, d.colaboradores, d.presencas, d.postos, d.apontamentos, d.paradas, d.estados, cel]) // eslint-disable-line react-hooks/exhaustive-deps

  // contador do replan pendente (próximo dia útil)
  const faltamReplan = d.estados.filter((e) => !e.entregueEm && e.peca.lineOn === amanha && (!cel || e.peca.celula_id === cel) &&
    (!familia || famDe.get(e.peca.serie) === familia)).length
  const abertas = d.paradas.filter((p) => !p.fim)
  const paradasDa = (e: EstadoPeca) => abertas.filter((p) => p.celula_id === e.peca.celula_id && serieDaParada(p).serie === e.peca.serie &&
    (!serieDaParada(p).peca || serieDaParada(p).peca === e.peca.peca))

  // células no seletor (com quantas peças "Agora" cada uma tem)
  const contaCel = new Map<string, number>()
  for (const e of d.estados)
    if (!e.entregueEm && e.peca.lineOn && (!familia || famDe.get(e.peca.serie) === familia) && (!dia || e.peca.lineOn === dia))
      contaCel.set(e.peca.celula_id, (contaCel.get(e.peca.celula_id) ?? 0) + 1)
  const paradasCel = new Map<string, number>()
  for (const p of abertas) paradasCel.set(p.celula_id, (paradasCel.get(p.celula_id) ?? 0) + 1)
  const celulas = d.celulas.filter((c) => c.ativo && c.tipo === 'producao').sort((x, y) => x.ordem - y.ordem)
  const celAtual = cel ? d.mapaCelulas.get(cel) : undefined
  const equipe = celAtual?.equipe_id ? d.equipes.find((q) => q.id === celAtual.equipe_id)?.nome : null
  const nFiltros = familia ? 1 : 0
  const diaAnterior = (x: string) => { let y = somarDias(x, -1); for (let i = 0; i < 14 && !ehDiaUtil(y, d.cfg); i++) y = somarDias(y, -1); return y }
  const rotuloDia = (x: string) => `${SEM[ds(x)][0]}${SEM[ds(x)].slice(1).toLowerCase()} ${dataBR(x)}${x === d.hoje ? ' · hoje' : x === amanha ? ' · amanhã' : ''}`
  const contaFam = new Map<string, number>()
  for (const e of d.estados)
    if (!e.entregueEm && e.peca.lineOn && (!cel || e.peca.celula_id === cel)) {
      const f = famDe.get(e.peca.serie) ?? ''
      if (f) contaFam.set(f, (contaFam.get(f) ?? 0) + 1)
    }

  // peça escolhida no painel (computador)
  const escolhida = largo ? (lista.find((e) => e.peca.chave === sel) ?? lista[0] ?? null) : null
  const naConfirmacao = aberta ? d.estados.find((e) => e.peca.chave === aberta) ?? null : null

  async function encerrar(id: string) {
    const erro = await encerrarParada(id)
    if (erro) return avisar({ texto: erro, tom: 'erro' })
    await d.recarregar(['paradas'])
    avisar({ texto: 'Parada encerrada', tom: 'ok' })
  }
  async function confirmar(e: EstadoPeca, motivo?: MotivoEscolhido) {
    setAberta(null)
    await concluir(e, null, 'concluida', undefined, motivo)
  }
  /** "✓ Concluir" no cartão: no computador conclui direto (ou pede o motivo no painel); no celular abre a confirmação. */
  function tocarConcluir(e: EstadoPeca) {
    if (largo) {
      setSel(e.peca.chave)
      // atrasada: abre a confirmação no meio da tela para escolher o motivo
      if (info(e).etapa?.passou) setAberta(e.peca.chave)
      else confirmar(e)
    } else setAberta(e.peca.chave)
  }
  const tocarCartao = (e: EstadoPeca) => (largo ? setSel(e.peca.chave) : setAberta(e.peca.chave))

  const detalhe = (e: EstadoPeca, modo: 'folha' | 'painel') => (
    <DetalhePeca key={e.peca.chave + modo} e={e} info={info(e)} modo={modo} paradas={paradasDa(e)} podeEscrever={a.podeEscrever}
      salvando={salvando === e.peca.chave} nomeCelula={d.mapaCelulas.get(e.peca.celula_id)?.nome ?? ''} posto={postoDa(d, e).nome}
      aoConfirmar={(m) => confirmar(e, m)} aoFechar={() => setAberta(null)} aoParar={() => { setAberta(null); setParar(e) }}
      aoEncerrar={encerrar} aoInformar={() => { if (!e.proxima) return; setAberta(null); setInformar({ e, etapa: e.proxima }) }}
      aoDesfazer={() => { setAberta(null); setDesfazer(e) }} />
  )

  return (
    <div className="-mt-5 lg:mt-0 lg:flex lg:h-[calc(100dvh-7.35rem)] lg:flex-col">
      {/* topo fixo: azul (célula e line-on) + números, replan e listas */}
      <div className="sticky top-0 z-20 -mx-4 shadow-[0_2px_8px_rgba(15,23,42,0.12)] lg:static lg:mx-0 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-slate-200">
        <div className="space-y-1 bg-marinho px-4 pt-1.5 pb-2 text-white">
          <div className="flex items-center gap-2 text-sm leading-4 text-white/90">
            <span className="min-w-0 flex-1">{cel ? equipe ?? 'Sem equipe' : 'Todas as células'} · Turno {d.turnoAtual.turno === 'DIA' ? 'dia' : 'noite'} · <b className="tabular-nums">{hora(d.agora)}</b></span>
            <img src="/assets/komatsu.webp" alt="" className="h-3 w-auto shrink-0 brightness-0 invert lg:hidden" />
          </div>
          <div className="flex items-center gap-2">
            {/* célula: o nome é o botão para trocar */}
            <label className="relative flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-xl border border-white/45 bg-white/12 px-3 focus-within:outline-2 focus-within:outline-white">
              <span className="min-w-0 text-[20px] leading-6 font-extrabold break-words">{celAtual?.nome ?? 'Todas as células'}</span>
              <span className="shrink-0 rounded-md bg-white/20 px-1.5 text-sm leading-6 font-semibold">trocar ▾</span>
              <select value={cel ?? '*'} onChange={(x) => escolherCel(x.target.value === '*' ? null : x.target.value)} aria-label="Célula"
                className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-transparent text-[16px] text-transparent">
                <option value="*" className="bg-white text-slate-900">Todas as células</option>
                {celulas.map((c) => (
                  <option key={c.id} value={c.id} className="bg-white text-slate-900">
                    {c.nome} ({contaCel.get(c.id) ?? 0}){paradasCel.get(c.id) ? ` · ⏸ ${paradasCel.get(c.id)}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <button className="relative ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/45 bg-white/12 text-white" onClick={() => setFiltros(true)}
              aria-label={`Filtros${nFiltros ? ' (1 ativo)' : ''}`}>
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M4 6h16M7 12h10M10 18h4" /></svg>
              {nFiltros > 0 && <span className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-komatsu px-1 text-xs font-bold text-slate-900">{nFiltros}</span>}
            </button>
          </div>
          {/* line-on: hoje ou puxar o de outro dia */}
          <div className="flex items-center gap-1.5 text-sm">
            <span className="shrink-0 whitespace-nowrap text-white/90">Line-on:</span>
            {dia && <button className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-white/15 text-xl font-bold" aria-label="Dia anterior" onClick={() => setDia(diaAnterior(dia))}>‹</button>}
            <span className={`rounded-lg px-2.5 text-[15px] leading-8 font-bold whitespace-nowrap ${dia ? 'bg-komatsu text-slate-900' : 'bg-white text-marinho'}`}>{rotuloDia(dia ?? d.hoje)}</span>
            <button className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-white/15 text-xl font-bold" aria-label="Próximo dia (puxar o line-on)"
              onClick={() => setDia(proximoDiaUtil(dia ?? d.hoje, d.cfg))}>›</button>
          </div>
        </div>
        <div className="space-y-1.5 bg-white px-4 pt-2 pb-2">
          {dia ? (
            <>
              <div className="flex items-center justify-between gap-1 rounded-lg border border-marinho px-2 py-0.5 text-sm font-semibold whitespace-nowrap text-marinho">
                <span>Adiantando o line-on {dia === amanha ? 'de amanhã' : `de ${dataBR(dia)}`}</span>
                <button className="min-h-8 shrink-0 underline underline-offset-2" onClick={() => setDia(null)}>voltar p/ hoje</button>
              </div>
              <p className="text-[15px] text-slate-700">
                Line-on {dataBR(dia)}: <b className="text-slate-900">{base.length} {base.length === 1 ? 'peça' : 'peças'}</b>
                <span className="ml-3">Prontas <b className="text-slate-900">{prontas.length}</b></span>
              </p>
            </>
          ) : (
            <>
              <p className="flex flex-wrap items-baseline gap-x-3 text-[15px] text-slate-700">
                <span>Plano <b className="text-slate-900">{numeros.plano.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h</b></span>
                <span>Feito <b className="text-slate-900">{numeros.feito.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h</b></span>
                <span className={atrasadas.length ? 'font-bold text-atraso-forte' : ''}>{atrasadas.length} atrasada{atrasadas.length === 1 ? '' : 's'}</span>
              </p>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                <div className="h-full rounded-full bg-concluir" style={{ width: `${Math.min(100, numeros.plano > 0 ? (numeros.feito / numeros.plano) * 100 : 0)}%` }} />
              </div>
              <button onClick={() => setDia(amanha)} title={`Peças do replan de ${SEM_LONGO[ds(amanha)]} ainda não entregues`}
                className="flex min-h-7 w-full items-center gap-2 rounded-lg border border-[#E0A800] bg-[#FFF4CC] px-2.5 py-0.5 text-left text-sm font-bold text-slate-900">
                <span aria-hidden>↻</span>
                <span>
                  {faltamReplan > 0
                    ? `Replan ${SEM[ds(amanha)].toLowerCase()} ${dataBR(amanha)}: ${faltamReplan === 1 ? 'falta 1 peça' : `faltam ${faltamReplan} peças`}`
                    : `Replan ${SEM[ds(amanha)].toLowerCase()} ${dataBR(amanha)} atendido${cel ? ' nesta célula' : ''}`}
                </span>
              </button>
            </>
          )}
          {abertas.length > 0 && (
            <Link to="/paradas" className="flex min-h-7 items-center justify-between gap-2 rounded-lg bg-atraso-forte px-2.5 text-sm font-bold text-white">
              <span>⏸ {abertas.length} parada{abertas.length > 1 ? 's' : ''} aberta{abertas.length > 1 ? 's' : ''}</span>
              <span className="shrink-0 underline underline-offset-2">Ver</span>
            </Link>
          )}
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5" role="tablist" aria-label="Peças">
            {chips.map(([k, r, l]) => (
              <button key={k} role="tab" aria-selected={aba === k} onClick={() => setAba(k)}
                className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[15px] font-semibold whitespace-nowrap ${aba === k ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-800'}`}>
                {r}
                <span className={`rounded-full px-1.5 text-sm leading-5 font-bold ${k === 'replan' ? 'bg-komatsu text-slate-900' : k === 'atrasadas' && l.length ? 'bg-atraso-forte text-white' : aba === k ? 'bg-white/20' : 'bg-slate-100 text-slate-700'}`}>{l.length}</span>
              </button>
            ))}
          </div>
          {familia && (
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-700">
              Grupo: <b>{familia === 'BULLDOZER' ? 'Bulldozer' : familia}</b>
              <button className="min-h-8 font-semibold text-marinho underline underline-offset-2" onClick={() => setFamilia(null)}>limpar</button>
            </p>
          )}
        </div>
      </div>

      {/* lista (+ painel no computador) */}
      <div className="pt-2 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-4">
        <div className="-mx-2 tab:mx-0 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
          {lista.length === 0 ? (
            <Vazio>
              {d.estados.length === 0 ? 'Nenhuma peça na tripa. O supervisor carrega a planilha em Mais → Carregar planilha.'
                : aba === 'atrasadas' ? 'Nenhuma peça atrasada.' : aba === 'replan' ? 'Nenhuma peça do replan aqui.' : aba === 'feitas' ? (dia ? 'Nenhuma peça pronta deste line-on.' : 'Nenhuma peça concluída neste turno.') : 'Nada para apontar aqui.'}
            </Vazio>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 tab:grid-cols-2 tab:gap-2 lg:grid-cols-1">
              {lista.slice(0, 150).map((e) => (
                <CartaoPeca key={e.peca.chave} e={e} info={info(e)} paradas={paradasDa(e)} minParada={d.minParada}
                  celula={!cel ? d.mapaCelulas.get(e.peca.celula_id)?.nome ?? '' : ''} posto={postoDa(d, e).nome}
                  okEm={aba === 'feitas' && !dia ? okNoTurno.get(e.peca.chave) ?? null : null}
                  selecionado={!!escolhida && escolhida.peca.chave === e.peca.chave}
                  podeEscrever={a.podeEscrever} salvando={salvando === e.peca.chave}
                  aoTocar={() => tocarCartao(e)} aoConcluir={() => tocarConcluir(e)} aoParar={() => setParar(e)}
                  aoEncerrar={encerrar} aoDesfazer={() => setDesfazer(e)} />
              ))}
              {lista.length > 150 && <p className="text-center text-sm text-slate-600 tab:col-span-2 lg:col-span-1">Mostrando 150 de {lista.length}. Escolha uma célula ou use os filtros.</p>}
            </div>
          )}
        </div>
        {largo && (
          <aside className="cartao hidden min-h-0 overflow-y-auto rounded-2xl p-4 lg:block" aria-label="Detalhe da peça">
            {escolhida ? detalhe(escolhida, 'painel') : <p className="text-slate-600">Toque numa peça para ver o detalhe.</p>}
          </aside>
        )}
      </div>

      {naConfirmacao && detalhe(naConfirmacao, 'folha')}
      {filtros && (
        <Modal titulo="Filtros" aoFechar={() => setFiltros(false)}>
          <div className="space-y-5">
            <GrupoPecas valor={familia} aoMudar={setFamilia} contagem={contaFam} total={[...contaFam.values()].reduce((x, y) => x + y, 0)} />
            {a.admin && <Link to="/importar?so=tripa" className="btn-sec w-full">Atualizar replan (carregar tripa)</Link>}
            <button className="btn-pri w-full text-base" onClick={() => setFiltros(false)}>Ver peças</button>
          </div>
        </Modal>
      )}
      {modal}
      {informar && (
        <InformarTempo e={informar.e} etapa={informar.etapa} aoFechar={() => setInformar(null)} aoSalvar={async (texto) => {
          setInformar(null)
          await d.recarregar(['informados'])
          avisar({ texto: `Tempo informado · ${texto}`, tom: 'ok' })
        }} />
      )}
      {desfazer && (
        <DesfazerOk e={desfazer} admin={a.admin} aoFechar={() => setDesfazer(null)} aoFeito={async (texto) => {
          setDesfazer(null)
          await d.recarregar(['apontamentos'])
          avisar({ texto, tom: 'ok' })
        }} />
      )}
      {parar && (
        <PararPeca e={parar} aoFechar={() => setParar(null)} aoSalvar={async (motivo, obs, enquanto) => {
          const erro = await registrarParada({
            celula_id: parar.peca.celula_id, posto_id: postoDa(d, parar).id, motivo, obs: obs || null, serie: parar.peca.serie, peca: parar.peca.peca, enquanto,
          })
          if (erro) return avisar({ texto: erro, tom: 'erro' })
          setParar(null)
          await d.recarregar(['paradas'])
          avisar({ texto: `${parar.peca.serie} parada registrada`, tom: 'ok' })
        }} />
      )}
      {aviso}
    </div>
  )
}

/** Etiqueta amarela do replan: "↻ REPLAN QUA 02/12" (+ antecipada). */
function EtiquetaReplan({ e }: { e: EstadoPeca }) {
  const antecipada = !!(e.peca.anterior && e.peca.lineOn && e.peca.anterior > e.peca.lineOn)
  return (
    <span className="inline-flex items-center rounded-md bg-komatsu px-1.5 text-sm leading-5 font-bold whitespace-nowrap text-slate-900">
      ↻ REPLAN {SEM[ds(e.peca.lineOn!)]} {dataBR(e.peca.lineOn)}{antecipada ? ` · ⬆ ERA ${dataBR(e.peca.anterior)}` : ''}
    </span>
  )
}

function Entrada({ e, i }: { e: EstadoPeca; i: Info }) {
  return (
    <span className={`font-bold whitespace-nowrap ${i.linhaPassou || i.atrasada ? 'text-atraso-forte' : 'text-slate-900'}`}>
      Entrada da máquina: {e.peca.lineOn ? `${SEM[ds(e.peca.lineOn)].toLowerCase()} ${dataBR(e.peca.lineOn)}` : '—'}
    </span>
  )
}

function CartaoPeca({ e, info: i, paradas, minParada, celula, posto, okEm, selecionado, podeEscrever, salvando, aoTocar, aoConcluir, aoParar, aoEncerrar, aoDesfazer }: {
  e: EstadoPeca
  info: Info
  paradas: Parada[]
  minParada: (p: Parada) => number
  celula: string
  posto: string
  okEm: string | null
  selecionado: boolean
  podeEscrever: boolean
  salvando: boolean
  aoTocar: () => void
  aoConcluir: () => void
  aoParar: () => void
  aoEncerrar: (id: string) => void
  aoDesfazer: () => void
}) {
  const { hoje } = useDados()
  const idx = e.proxima ? e.peca.etapas.findIndex((t) => t.etapa === e.proxima!.etapa) + 1 : 0
  const parada = paradas.length > 0
  const para = (f: () => void) => (x: React.MouseEvent) => { x.stopPropagation(); f() }
  return (
    <article onClick={aoTocar} aria-label={`${e.peca.serie} ${e.proxima?.operacao ?? 'entregue'}`}
      className={`min-w-0 cursor-pointer rounded-2xl border-2 px-2 py-1.5 tab:px-2.5 tab:py-2 ${i.atrasada ? 'border-atraso bg-[#FEF3F2]' : parada ? 'border-atraso bg-white' : 'border-slate-200 bg-white'} ${selecionado ? 'outline-3 outline-offset-1 outline-marinho' : ''}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[22px] leading-7 font-extrabold tracking-tight text-slate-900">{e.peca.serie}</span>
        {i.atrasada
          ? <span className="shrink-0 rounded-md bg-[#FDE4E3] px-1.5 text-sm leading-6 font-bold text-atraso-forte">ATRASADA {i.rotuloAtraso}</span>
          : e.entregueEm ? <span className="shrink-0 text-[15px] font-semibold text-slate-800">✓ Entregue {hora(e.entregueEm)}</span>
          : i.etapa ? <span className="shrink-0 rounded-md bg-[#E8E6FA] px-1.5 text-sm leading-6 font-bold text-marinho">previsto {quando(i.etapa.previsto, hoje)}</span> : null}
      </div>
      <div className="text-sm leading-[18px] text-slate-600">{e.peca.modelo} · {celula ? `${celula} · ` : ''}{e.peca.peca}</div>
      <div className="flex flex-wrap items-center gap-x-1.5 text-sm leading-5">
        <Entrada e={e} i={i} />
        {i.replan && <EtiquetaReplan e={e} />}
      </div>
      {paradas.map((p) => (
        <div key={p.id} className="mt-1.5 flex items-center justify-between gap-2 rounded-xl bg-[#FEF3F2] px-2.5 py-1 text-sm font-bold text-atraso-forte">
          <span className="min-w-0 break-words">⏸ {p.motivo}{serieDaParada(p).texto ? `: ${serieDaParada(p).texto}` : ''} · {duracao(minParada(p))}</span>
          {podeEscrever && <button className="min-h-12 shrink-0 rounded-xl bg-atraso-forte px-3 text-[15px] text-white" onClick={para(() => aoEncerrar(p.id))}>Encerrar</button>}
        </div>
      ))}
      <div className="mt-1 flex items-center gap-2 tab:flex-col tab:items-stretch lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1">
          {e.proxima ? (
            <>
              <div className="text-[17px] leading-[22px] font-extrabold text-marinho">{e.proxima.operacao}</div>
              <div className="text-sm leading-[18px] text-slate-700">etapa {idx} de {e.peca.etapas.length}{posto ? ` · ${posto}` : ''}</div>
            </>
          ) : (
            <div className="text-[15px] font-bold text-slate-800">Todas as etapas feitas</div>
          )}
          {okEm && e.proxima && <div className="text-sm text-slate-700">último ok {hora(okEm)}</div>}
        </div>
        {podeEscrever && (
          <div className="flex shrink-0 gap-2">
            {e.proxima && !parada && (
              <button className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 border-atraso/50 bg-white text-xl text-atraso-forte" aria-label={`Registrar parada ${e.peca.serie}`} onClick={para(aoParar)}><svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg></button>
            )}
            {e.proxima ? (
              <button className="min-h-12 rounded-xl bg-concluir px-3 text-base font-bold text-white active:brightness-90 disabled:opacity-60 tab:flex-1" disabled={salvando} onClick={para(aoConcluir)}>
                {salvando ? 'Salvando…' : '✓ Concluir'}
              </button>
            ) : (
              <button className="btn-sec min-h-12 text-base tab:flex-1" onClick={para(aoDesfazer)}>↩ Desfazer</button>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

/** Confirmação (celular: por baixo da tela) ou painel de detalhe (computador). */
function DetalhePeca({ e, info: i, modo, paradas, podeEscrever, salvando, nomeCelula, posto, aoConfirmar, aoFechar, aoParar, aoEncerrar, aoInformar, aoDesfazer }: {
  e: EstadoPeca
  info: Info
  modo: 'folha' | 'painel'
  paradas: Parada[]
  podeEscrever: boolean
  salvando: boolean
  nomeCelula: string
  posto: string
  aoConfirmar: (m?: MotivoEscolhido) => void
  aoFechar: () => void
  aoParar: () => void
  aoEncerrar: (id: string) => void
  aoInformar: () => void
  aoDesfazer: () => void
}) {
  const d = useDados()
  const [motivo, setMotivo] = useState<string | null>(null)
  const [obs, setObs] = useState('')
  const idx = e.proxima ? e.peca.etapas.findIndex((t) => t.etapa === e.proxima!.etapa) + 1 : e.peca.etapas.length
  const ultima = !!e.proxima && idx === e.peca.etapas.length
  const precisaMotivo = !!i.etapa?.passou
  const informados = (d.temposInformados ?? []).filter((t) => t.serie === e.peca.serie && t.celula_id === e.peca.celula_id && t.peca === e.peca.peca)
  const titulo = `${e.peca.serie} · ${e.proxima?.operacao ?? 'entregue'}`

  const corpo: ReactNode = (
    <div className="space-y-3">
      <p className="text-[15px] text-slate-700">
        {e.peca.modelo} · {nomeCelula} · {e.peca.peca}<br />
        <Entrada e={e} i={i} /> · etapa {idx} de {e.peca.etapas.length}{posto ? ` · ${posto}` : ''}
        {ultima && <b className="text-slate-900"> · última etapa = peça entregue</b>}
      </p>
      {(i.replan || i.atrasada) && (
        <div className="flex flex-wrap gap-2">
          {i.replan && <EtiquetaReplan e={e} />}
          {i.atrasada && <span className="rounded-md bg-atraso-forte px-1.5 text-sm leading-6 font-bold text-white">ATRASADA {i.rotuloAtraso}</span>}
        </div>
      )}
      {paradas.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#FEF3F2] px-3 py-2 text-[15px] font-bold text-atraso-forte">
          <span className="min-w-0">⏸ PARADA · {p.motivo}{serieDaParada(p).texto ? `: ${serieDaParada(p).texto}` : ''} · {duracao(d.minParada(p))}
            {serieDaParada(p).enquanto && <span className="block text-sm font-semibold text-slate-700">Operador: {serieDaParada(p).enquanto}</span>}
          </span>
          {podeEscrever && <button className="min-h-12 shrink-0 rounded-xl bg-atraso-forte px-3 text-white" onClick={() => aoEncerrar(p.id)}>Encerrar</button>}
        </div>
      ))}

      <div>
        <div className="mb-1 text-sm font-semibold tracking-wide text-slate-600 uppercase">Fluxo da peça</div>
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
          {e.peca.etapas.map((t, n) => {
            const feita = e.feitas.has(t.etapa)
            const atual = e.proxima?.etapa === t.etapa
            return (
              <span key={t.etapa} className="flex items-center gap-1">
                {n > 0 && <span className="text-slate-400" aria-hidden>›</span>}
                <span className={`rounded-lg border px-2 py-1 text-sm font-bold ${feita ? 'border-concluir/40 bg-concluir/12 text-[#146c34]' : atual ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-600'}`}>
                  {feita ? '✓ ' : ''}{t.operacao}
                </span>
              </span>
            )
          })}
        </div>
        {informados.length > 0 && <p className="mt-1.5 text-sm"><TextoComparacao t={informados[informados.length - 1]} /></p>}
      </div>

      {e.proxima && i.etapa && (
        <p className={`rounded-xl px-3 py-2 text-[15px] ${precisaMotivo ? 'bg-[#FEF3F2] font-semibold text-atraso-forte' : 'bg-slate-100 text-slate-800'}`}>
          {precisaMotivo
            ? <>Passou do previsto ({hora(i.etapa.previsto)}): {duracao(i.etapa.reais)} de turno, padrão {duracao(i.etapa.padrao)} (+{duracao(i.etapa.atraso)})</>
            : <>Previsto {hora(i.etapa.previsto)} · padrão {duracao(i.etapa.padrao)}</>}
        </p>
      )}

      {e.proxima && podeEscrever && precisaMotivo && (
        <div>
          <div className="mb-1.5 text-[15px] font-bold text-slate-900">Por que atrasou? <span className="font-normal text-slate-700">(obrigatório)</span></div>
          <div className="grid grid-cols-2 gap-2">
            {MOTIVOS.map((m) => (
              <button key={m} className={`${motivo === m ? 'chip-on' : 'chip-off'} justify-center px-2 text-center leading-tight ${m === 'Falta de material' ? 'col-span-2' : ''}`} onClick={() => setMotivo(m)}>{m}</button>
            ))}
          </div>
          <input className="campo mt-2" value={obs} onChange={(x) => setObs(x.target.value)} maxLength={300} aria-label="Observação do atraso"
            placeholder={motivo === 'Falta de material' ? 'Qual material? (opcional)' : 'Observação (opcional)'} />
        </div>
      )}

      {e.proxima && podeEscrever && (
        <button className="min-h-14 w-full rounded-xl bg-concluir text-lg font-bold text-white active:brightness-90 disabled:opacity-50"
          disabled={salvando || (precisaMotivo && !motivo)} onClick={() => aoConfirmar(precisaMotivo && motivo ? { motivo, obs: obs.trim() } : undefined)}>
          {salvando ? 'Salvando…' : '✓ Confirmar conclusão'}
        </button>
      )}
      {e.entregueEm && <p className="rounded-xl bg-slate-100 px-3 py-2 text-[15px] font-semibold text-slate-800">✓ Peça entregue</p>}

      {podeEscrever && (
        <div className="grid grid-cols-2 gap-2">
          {e.proxima && paradas.length === 0 && <button className="btn min-h-12 border-2 border-atraso/50 bg-white text-atraso-forte" onClick={aoParar}>⏸ Registrar parada no posto</button>}
          {e.proxima?.minutos ? <button className="btn-sec min-h-12" onClick={aoInformar}>⏱ Acima do tempo padrão?</button> : null}
          {e.feitas.size > 0 && <button className="btn-sec min-h-12" onClick={aoDesfazer}>↩ Desfazer último ok</button>}
        </div>
      )}
      {modo === 'folha' && <button className="btn-sec min-h-12 w-full text-base" onClick={aoFechar}>Cancelar</button>}
    </div>
  )

  if (modo === 'folha') return <Modal titulo={titulo} aoFechar={aoFechar}>{corpo}</Modal>
  return (
    <div>
      <h2 className="mb-2 text-xl font-extrabold text-marinho">{titulo}</h2>
      {corpo}
    </div>
  )
}
