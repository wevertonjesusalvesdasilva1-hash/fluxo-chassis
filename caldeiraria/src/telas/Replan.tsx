import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ehDiaUtil, type EstadoPeca, type Parada, prioridadeDa, proximoDiaUtil, serieDaParada, somarDias, type TempoPadrao,
} from '../calculo'
import { DesfazerOk } from '../componentes/DesfazerOk'
import { FAMILIAS, familiaDasSeries } from '../componentes/GrupoPecas'
import { Atualizado, dataBR, duracao, hora, Modal, useAviso, Vazio } from '../componentes/ui'
import { atrasoDaEtapa, type MotivoEscolhido, type QualidadeAnexa, useConcluir } from '../conclusao'
import { AvisoQualidade, type ContextoQualidade, contextoDaPeca, ehQualidade, RegistroQualidade } from '../qualidade'
import { type Dados, useDados } from '../dados'
import { encerrarParada, ICONE_MOTIVO, MOTIVOS, PararPeca, registrarParada } from '../paradas'
import { useAcesso } from '../sessao'
import { InformarTempo, TextoComparacao } from '../tempoInformado'
import { feitoPlanoDoTurno } from '../placarCelula'

// Tela do turno do contra-mestre (v5/v6): topo azul de 2 linhas (célula como botão + data do line-on),
// linha de status, chips de lista, cartões com a barra de etapas e a tela de concluir sem rolar.
// Celular: 1 coluna + concluir em tela cheia. Tablet em pé: 2 colunas. 1024 px ou mais: lista + painel de detalhe.

type Aba = 'todas' | 'atrasadas' | 'replan' | 'feitas'
const SEM = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']
const SEM_LONGO = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const ds = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay()
const sem = (d: string) => SEM[ds(d)].toLowerCase()
const Sem = (d: string) => SEM[ds(d)][0] + SEM[ds(d)].slice(1).toLowerCase()
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000)
const CHAVE_CEL = 'cal-replan-celula'
const CHAVE_FAM = 'cal-replan-familia'
/** "13h41" / "40 min" */
const horasMin = (min: number) => { const m = Math.max(0, Math.round(min)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` }
const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase()
const ler = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const gravar = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* ignora */ } }
const nomeFam = (f: string) => (f === 'BULLDOZER' ? 'Bulldozer' : f)

/** Motivos da tela de concluir. "Acima do tempo padrão" e "Outro + obs." gravam como "Outro" (lista aceita pelo banco). */
const MOTIVOS_TELA: { rotulo: string; icone: string; motivo: string; obs?: string; pedeObs?: boolean }[] = [
  ...MOTIVOS.filter((m) => m !== 'Outro').map((m) => ({ rotulo: m, motivo: m, icone: ICONE_MOTIVO[m] ?? '•' })),
  { rotulo: 'Acima do tempo padrão', icone: '⏱', motivo: 'Outro', obs: 'Acima do tempo padrão' },
  { rotulo: 'Outro + obs.', icone: '✏️', motivo: 'Outro', pedeObs: true },
]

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
  rotuloAtraso: string // "2d", "13h41"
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

/** Posto(s) da etapa de agora: nome para mostrar e id (quando é um só). */
function postoDa(d: Dados, e: EstadoPeca) {
  if (!e.proxima) return { nome: '', completo: '', id: null as string | null }
  const ps = d.postos.filter((p) => p.ativo && p.celula_id === e.peca.celula_id && norm(p.etapa) === norm(e.proxima!.operacao))
  return {
    nome: ps.length ? ps[0].nome + (ps.length > 1 ? ` +${ps.length - 1}` : '') : '',
    completo: ps.map((p) => p.nome).join(', '),
    id: ps.length === 1 ? ps[0].id : null,
  }
}

export default function Replan() {
  const d = useDados()
  const a = useAcesso()
  const largo = useMinLargura(1024)
  const amanha = proximoDiaUtil(d.hoje, d.cfg)
  const [aba, setAba] = useState<Aba>('todas')
  const [dia, setDiaSt] = useState<string | null>(null) // null = hoje (tudo que falta); data = puxar o line-on desse dia
  const setDia = (x: string | null) => { setDiaSt(x && x > d.hoje ? x : null); setAba('todas') }
  // ao virar o turno, volta para hoje (ao reabrir o app já começa em hoje)
  useEffect(() => { setDiaSt(null) }, [d.turnoAtual.data, d.turnoAtual.turno])
  const [cel, setCel] = useState<string | null>(() => {
    const salvo = ler(CHAVE_CEL)
    if (salvo) return salvo === '*' ? null : salvo
    return a.celulas[0]?.id ?? null
  })
  const [familia, setFamiliaSt] = useState<string | null>(() => ler(CHAVE_FAM) || null)
  const [filtros, setFiltros] = useState(false)
  const [sel, setSel] = useState<string | null>(null) // peça escolhida (painel do computador)
  const [aberta, setAberta] = useState<string | null>(null) // peça na tela de concluir
  const [parar, setParar] = useState<EstadoPeca | null>(null)
  const [informar, setInformar] = useState<{ e: EstadoPeca; etapa: TempoPadrao } | null>(null)
  const [desfazer, setDesfazer] = useState<EstadoPeca | null>(null)
  const { aviso, avisar } = useAviso()
  const { concluir, salvando, modal } = useConcluir(avisar)

  const famDe = useMemo(() => familiaDasSeries(d.series), [d.series])
  function aplicarFiltro(c: string | null, f: string | null) {
    setCel(c); gravar(CHAVE_CEL, c ?? '*')
    setFamiliaSt(f); gravar(CHAVE_FAM, f ?? '')
  }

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
  const faltam = base.filter((e) => !e.entregueEm).sort(ordem)
  const atrasadas = faltam.filter((e) => info(e).atrasada)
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
  const feitasHoje = base.filter((e) => okNoTurno.has(e.peca.chave)).sort((x, y) => okNoTurno.get(y.peca.chave)!.localeCompare(okNoTurno.get(x.peca.chave)!))
  // hoje: Feitas = com ok neste turno; puxando outro dia: Feitas = prontas daquele line-on
  const chips: [Aba, string, EstadoPeca[]][] = [
    ['todas', 'Todas', faltam], ['atrasadas', 'Atrasadas', atrasadas],
    ['replan', 'Replan', faltam.filter((e) => info(e).replan)], ['feitas', 'Feitas', dia ? prontas : feitasHoje],
  ]
  const lista = chips.find(([k]) => k === aba)![2]

  // números do turno (mesmo cálculo do "Turno ao vivo" / ranking ao vivo)
  const numeros = useMemo(() => {
    const { turno, data } = d.turnoAtual
    let plano = 0, feito = 0
    for (const [id, c] of feitoPlanoDoTurno(d, data, turno)) {
      if (cel && id !== cel) continue
      plano += c.plano
      feito += c.feito
    }
    return { plano, feito }
  }, [d.turnoAtual.data, d.turnoAtual.turno, minuto, d.cfg, d.celulas, d.equipes, d.colaboradores, d.presencas, d.postos, d.apontamentos, d.paradas, d.estados, cel]) // eslint-disable-line react-hooks/exhaustive-deps

  // contador do replan pendente (próximo dia útil)
  const faltamReplan = d.estados.filter((e) => !e.entregueEm && e.peca.lineOn === amanha && (!cel || e.peca.celula_id === cel) &&
    (!familia || famDe.get(e.peca.serie) === familia)).length
  const abertas = d.paradas.filter((p) => !p.fim)
  const paradasDa = (e: EstadoPeca) => abertas.filter((p) => p.celula_id === e.peca.celula_id && serieDaParada(p).serie === e.peca.serie &&
    (!serieDaParada(p).peca || serieDaParada(p).peca === e.peca.peca))

  const celAtual = cel ? d.mapaCelulas.get(cel) : undefined
  const equipe = celAtual?.equipe_id ? d.equipes.find((q) => q.id === celAtual.equipe_id)?.nome : null
  const diaAnterior = (x: string) => { let y = somarDias(x, -1); for (let i = 0; i < 14 && !ehDiaUtil(y, d.cfg); i++) y = somarDias(y, -1); return y }
  const fmtH = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`

  // peça escolhida no painel (computador) e na tela de concluir
  const escolhida = largo ? (lista.find((e) => e.peca.chave === sel) ?? lista[0] ?? null) : null
  const naConfirmacao = aberta ? d.estados.find((e) => e.peca.chave === aberta) ?? null : null

  async function encerrar(id: string) {
    const erro = await encerrarParada(id)
    if (erro) return avisar({ texto: erro, tom: 'erro' })
    await d.recarregar(['paradas'])
    avisar({ texto: 'Parada encerrada', tom: 'ok' })
  }
  async function confirmar(e: EstadoPeca, motivo?: MotivoEscolhido, qual?: QualidadeAnexa) {
    setAberta(null)
    await concluir(e, null, 'concluida', undefined, motivo, qual)
  }
  /** "✓ Concluir" no cartão: no computador conclui direto (atrasada abre a tela do motivo); no celular abre a tela de concluir. */
  function tocarConcluir(e: EstadoPeca) {
    if (largo) {
      setSel(e.peca.chave)
      if (info(e).etapa?.passou) setAberta(e.peca.chave)
      else confirmar(e)
    } else setAberta(e.peca.chave)
  }
  const tocarCartao = (e: EstadoPeca) => (largo ? setSel(e.peca.chave) : setAberta(e.peca.chave))

  const detalhe = (e: EstadoPeca, modo: 'tela' | 'painel') => (
    <DetalhePeca key={e.peca.chave + modo} e={e} info={info(e)} modo={modo} paradas={paradasDa(e)} podeEscrever={a.podeEscrever}
      salvando={salvando === e.peca.chave} nomeCelula={d.mapaCelulas.get(e.peca.celula_id)?.nome ?? ''} posto={postoDa(d, e).completo}
      ctxQualidade={{ ...contextoDaPeca(d, e, postoDa(d, e).id, 'atraso'), posto_nome: postoDa(d, e).completo || null }}
      aoConfirmar={(m, q) => confirmar(e, m, q)} aoFechar={() => setAberta(null)} aoParar={() => { setAberta(null); setParar(e) }}
      aoEncerrar={encerrar} aoInformar={() => { if (!e.proxima) return; setAberta(null); setInformar({ e, etapa: e.proxima }) }}
      aoDesfazer={() => { setAberta(null); setDesfazer(e) }} />
  )

  return (
    <div className="-mt-5 lg:mt-0 lg:flex lg:h-[calc(100dvh-7.35rem)] lg:flex-col">
      {/* topo fixo */}
      <div className="sticky top-0 z-20 -mx-4 shadow-[0_2px_8px_rgba(15,23,42,0.10)] lg:static lg:mx-0 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-slate-200">
        {/* faixa azul: 2 linhas */}
        <div className="bg-marinho px-4 pt-1 pb-1.5 text-white">
          <div className="flex items-center gap-2 text-[13px] leading-4 text-white/85">
            <span className="min-w-0 flex-1 truncate">{cel ? equipe ?? 'Sem equipe' : 'Todas'} · {d.turnoAtual.turno === 'DIA' ? 'dia' : 'noite'} <b className="tabular-nums text-white">{hora(d.agora)}</b></span>
            <span className="shrink-0 text-[12px]"><Atualizado em={d.atualizadoEm} aoVivo={d.aoVivo} claro /></span>
            <img src="/assets/komatsu.webp" alt="Komatsu" className="h-2.5 w-auto shrink-0 brightness-0 invert" />
          </div>
          <div className="mt-1 flex items-center gap-2">
            <button onClick={() => setFiltros(true)} aria-label={`Célula: ${celAtual?.nome ?? 'Todas as células'}${familia ? ` · ${nomeFam(familia)}` : ''}. Tocar para trocar`}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-[#E0A800] bg-komatsu py-1 pr-1 pl-3 text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.18)] active:brightness-95">
              <span className="min-w-0 flex-1 truncate text-left text-[17px] leading-6 font-extrabold">
                {celAtual?.nome ?? 'Todas as células'}{familia && <span className="font-semibold text-slate-700"> · {nomeFam(familia)}</span>}
              </span>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-marinho text-sm text-white" aria-hidden>▼</span>
            </button>
            <div className="flex shrink-0 items-center rounded-xl bg-white/12">
              <button className={`grid h-11 w-9 place-items-center text-xl font-bold ${dia ? '' : 'pointer-events-none opacity-30'}`} aria-label="Dia anterior"
                disabled={!dia} onClick={() => dia && setDia(diaAnterior(dia))}>‹</button>
              <span className={`rounded-lg px-2 text-[14px] leading-7 font-extrabold whitespace-nowrap ${dia ? 'bg-[#FFE9A6] text-slate-900' : 'bg-komatsu text-slate-900'}`}
                aria-label={`Line-on ${dataBR(dia ?? d.hoje)}${dia ? '' : ' (hoje)'}`}>
                {Sem(dia ?? d.hoje)} {dataBR(dia ?? d.hoje)}
              </span>
              <button className="grid h-11 w-9 place-items-center text-xl font-bold" aria-label="Próximo dia (puxar o line-on)"
                onClick={() => setDia(proximoDiaUtil(dia ?? d.hoje, d.cfg))}>›</button>
            </div>
          </div>
        </div>
        {/* status, replan, chips */}
        <div className="space-y-1 bg-white px-4 pt-1 pb-1.5">
          {dia ? (
            <div className="-mx-4 -mt-1 flex items-center justify-between gap-2 bg-[#FFF4CC] px-4 py-1 text-[14px] text-slate-900">
              <span className="min-w-0">Adiantando line-on {dataBR(dia)} · <b>{base.length} {base.length === 1 ? 'peça' : 'peças'}</b> · {prontas.length} pronta{prontas.length === 1 ? '' : 's'}</span>
              <button className="min-h-9 shrink-0 px-1 font-bold text-marinho underline underline-offset-2" onClick={() => setDia(null)}>hoje</button>
            </div>
          ) : (
            <>
              <p className="flex flex-wrap items-baseline gap-x-1.5 text-[14px] leading-5 text-slate-700">
                <span>Plano <b className="text-slate-900">{fmtH(numeros.plano)}</b></span><span aria-hidden>·</span>
                <span>Feito <b className="text-slate-900">{fmtH(numeros.feito)}</b></span><span aria-hidden>·</span>
                <span><b className={atrasadas.length ? 'text-atraso-forte' : 'text-slate-900'}>{atrasadas.length}</b> atrasada{atrasadas.length === 1 ? '' : 's'}</span>
              </p>
              <div className="h-[5px] overflow-hidden rounded-full bg-slate-200" aria-hidden>
                <div className="h-full rounded-full bg-concluir transition-[width] duration-500" style={{ width: `${Math.min(100, numeros.plano > 0 ? (numeros.feito / numeros.plano) * 100 : 0)}%` }} />
              </div>
              <button onClick={() => setDia(amanha)} title={`Peças do replan de ${SEM_LONGO[ds(amanha)]} ainda não entregues`}
                className="flex min-h-6 w-full items-center gap-2 rounded-md border border-komatsu bg-[#FFF4CC] px-2 text-left text-[13px] font-bold text-slate-900">
                <span aria-hidden>↻</span>
                <span>
                  {faltamReplan > 0
                    ? `Replan ${sem(amanha)} ${dataBR(amanha)}: ${faltamReplan === 1 ? 'falta 1 peça' : `faltam ${faltamReplan} peças`}`
                    : `Replan ${sem(amanha)} ${dataBR(amanha)} atendido${cel ? ' nesta célula' : ''}`}
                </span>
              </button>
            </>
          )}
          {abertas.length > 0 && (
            <Link to="/paradas" className="flex min-h-6 items-center justify-between gap-2 rounded-md bg-atraso-forte px-2 text-[13px] font-bold text-white">
              <span>❚❚ {abertas.length} parada{abertas.length > 1 ? 's' : ''} aberta{abertas.length > 1 ? 's' : ''}</span>
              <span className="shrink-0 underline underline-offset-2">Ver</span>
            </Link>
          )}
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4" role="tablist" aria-label="Peças">
            {chips.map(([k, r, l]) => (
              <button key={k} role="tab" aria-selected={aba === k} onClick={() => setAba(k)}
                className={`min-h-9 shrink-0 rounded-full border px-3 text-[13px] font-bold whitespace-nowrap ${aba === k ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-800'}`}>
                {r} <span className={aba === k ? '' : k === 'atrasadas' && l.length ? 'text-atraso-forte' : k === 'replan' && l.length ? 'text-[#8a6400]' : 'text-slate-600'}>{l.length}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* lista (+ painel no computador) */}
      <div className="-mx-4 bg-[#F6F7F9] px-2 pt-2 tab:px-4 lg:mx-0 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-4 lg:bg-transparent lg:px-0">
        <div className="lg:min-h-0 lg:overflow-y-auto lg:pr-1">
          {lista.length === 0 ? (
            <Vazio>
              {d.estados.length === 0 ? 'Nenhuma peça na tripa. O supervisor carrega a planilha em Mais → Carregar planilha.'
                : aba === 'atrasadas' ? 'Nenhuma peça atrasada.' : aba === 'replan' ? 'Nenhuma peça do replan aqui.'
                : aba === 'feitas' ? (dia ? 'Nenhuma peça pronta deste line-on.' : 'Nenhuma peça concluída neste turno.') : 'Nada para apontar aqui.'}
            </Vazio>
          ) : (
            <div className="grid grid-cols-1 gap-2 tab:grid-cols-2 lg:grid-cols-1">
              {lista.slice(0, 150).map((e) => (
                <CartaoPeca key={e.peca.chave} e={e} info={info(e)} paradas={paradasDa(e)} minParada={d.minParada}
                  celula={!cel ? d.mapaCelulas.get(e.peca.celula_id)?.nome ?? '' : ''} posto={postoDa(d, e).nome}
                  selecionado={!!escolhida && escolhida.peca.chave === e.peca.chave}
                  podeEscrever={a.podeEscrever} salvando={salvando === e.peca.chave}
                  aoTocar={() => tocarCartao(e)} aoConcluir={() => tocarConcluir(e)} aoParar={() => setParar(e)}
                  aoEncerrar={encerrar} aoDesfazer={() => setDesfazer(e)} />
              ))}
              {lista.length > 150 && <p className="text-center text-sm text-slate-600 tab:col-span-2 lg:col-span-1">Mostrando 150 de {lista.length}. Escolha uma célula no topo.</p>}
            </div>
          )}
        </div>
        {largo && (
          <aside className="hidden min-h-0 overflow-y-auto rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.08)] lg:block" aria-label="Detalhe da peça">
            {escolhida ? detalhe(escolhida, 'painel') : <p className="text-slate-600">Toque numa peça para ver o detalhe.</p>}
          </aside>
        )}
      </div>

      {naConfirmacao && detalhe(naConfirmacao, 'tela')}
      {filtros && (
        <FiltroCelula d={d} meusIds={a.celulas.map((c) => c.id)} cel={cel} familia={familia} dia={dia} famDe={famDe}
          admin={a.admin} aoFechar={() => setFiltros(false)} aoAplicar={(c, f) => { aplicarFiltro(c, f); setFiltros(false) }} />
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
        <PararPeca e={parar} aoFechar={() => setParar(null)}
          ctxQualidade={{ ...contextoDaPeca(d, parar, postoDa(d, parar).id, 'parada'), posto_nome: postoDa(d, parar).completo || null }}
          aoSalvar={async (motivo, obs, enquanto, q) => {
          const ctx = { ...contextoDaPeca(d, parar, postoDa(d, parar).id, 'parada'), posto_nome: postoDa(d, parar).completo || null }
          const erro = await registrarParada({
            celula_id: parar.peca.celula_id, posto_id: postoDa(d, parar).id, motivo, obs: obs || null, serie: parar.peca.serie, peca: parar.peca.peca, enquanto,
            qualidade: q ? { p: q, ctx, lider_nome: a.colaborador_nome ?? a.nome } : undefined,
          })
          if (erro) return avisar({ texto: erro, tom: 'erro' })
          setParar(null)
          await d.recarregar(['paradas'])
          avisar({ texto: `${parar.peca.serie} parada registrada${q ? ' · qualidade registrada' : ''}`, tom: 'ok' })
        }} />
      )}
      {aviso}
    </div>
  )
}

/** "trocar ▾": minhas células primeiro, outras equipes, tipo de peça e "Mostrar N peças". */
function FiltroCelula({ d, meusIds, cel, familia, dia, famDe, admin, aoFechar, aoAplicar }: {
  d: Dados
  meusIds: string[]
  cel: string | null
  familia: string | null
  dia: string | null
  famDe: Map<string, string>
  admin: boolean
  aoFechar: () => void
  aoAplicar: (cel: string | null, familia: string | null) => void
}) {
  const [c, setC] = useState(cel)
  const [f, setF] = useState(familia)
  const [verTodas, setVerTodas] = useState(false)
  const celulas = d.celulas.filter((x) => x.ativo && x.tipo === 'producao').sort((x, y) => x.ordem - y.ordem)
  const minhasEquipes = new Set(celulas.filter((x) => meusIds.includes(x.id)).map((x) => x.equipe_id))
  const minhas = celulas.filter((x) => meusIds.includes(x.id) || (x.equipe_id && minhasEquipes.has(x.equipe_id)))
  const outras = celulas.filter((x) => !minhas.includes(x))
  const pend = (cId: string | null, fam: string | null) => d.estados.filter((e) => !e.entregueEm && e.peca.lineOn && (!cId || e.peca.celula_id === cId) &&
    (!fam || famDe.get(e.peca.serie) === fam) && (!dia || e.peca.lineOn === dia)).length
  const botao = (id: string | null, nome: string) => (
    <button key={id ?? '*'} onClick={() => setC(id)} aria-pressed={c === id}
      className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 text-left text-[15px] font-bold ${c === id ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-900'}`}>
      <span className="min-w-0 break-words">{nome}</span>
      <span className={`shrink-0 text-sm ${c === id ? 'text-white/80' : 'text-slate-500'}`}>{pend(id, f)}</span>
    </button>
  )
  const mostrarOutras = verTodas || minhas.length === 0 || (c != null && outras.some((x) => x.id === c)) || c == null
  return (
    <Modal titulo="Escolher célula" aoFechar={aoFechar}>
      <div className="space-y-4">
        {minhas.length > 0 && (
          <div>
            <div className="mb-1.5 text-sm font-semibold tracking-wide text-slate-600 uppercase">Minhas células</div>
            <div className="grid grid-cols-2 gap-2">{minhas.map((x) => botao(x.id, x.nome))}</div>
          </div>
        )}
        <div>
          <div className="mb-1.5 text-sm font-semibold tracking-wide text-slate-600 uppercase">{minhas.length ? 'Outras equipes' : 'Células'}</div>
          {mostrarOutras ? (
            <div className="grid grid-cols-2 gap-2">{botao(null, 'Todas as células')}{outras.map((x) => botao(x.id, x.nome))}</div>
          ) : (
            <button className="btn-sec min-h-12 w-full" onClick={() => setVerTodas(true)}>+ ver todas</button>
          )}
        </div>
        <div>
          <div className="mb-1.5 text-sm font-semibold tracking-wide text-slate-600 uppercase">Tipo de peça</div>
          <div className="flex flex-wrap gap-2">
            {[null, ...FAMILIAS].map((x) => (
              <button key={x ?? '*'} onClick={() => setF(x)} aria-pressed={f === x}
                className={`min-h-12 rounded-xl border px-4 text-[15px] font-bold ${f === x ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-900'}`}>
                {x ? nomeFam(x) : 'Todas'}
              </button>
            ))}
          </div>
        </div>
        {admin && <Link to="/importar?so=tripa" className="btn-sec min-h-12 w-full">Atualizar replan (carregar tripa)</Link>}
        <button className="min-h-14 w-full rounded-xl bg-marinho text-lg font-bold text-white" onClick={() => aoAplicar(c, f)}>
          Mostrar {pend(c, f)} peças
        </button>
      </div>
    </Modal>
  )
}

/** Barra de etapas: verde = feitas (✓), azul = agora, cinza = próximas; nome curto embaixo. */
function BarraEtapas({ e, grande }: { e: EstadoPeca; grande?: boolean }) {
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${e.peca.etapas.length}, minmax(0, 1fr))` }} aria-label="Etapas da peça">
      {e.peca.etapas.map((t) => {
        const feita = e.feitas.has(t.etapa)
        const atual = !feita && e.proxima?.etapa === t.etapa
        return (
          <div key={t.etapa} className="min-w-0" data-etapa={feita ? 'feita' : atual ? 'atual' : 'proxima'}>
            <div className={`${grande ? 'h-2' : 'h-1.5'} rounded-full transition-colors duration-500 ${feita ? 'bg-concluir' : atual ? 'bg-marinho' : 'bg-slate-200'}`} />
            <div className={`mt-0.5 truncate ${grande ? 'text-[12px]' : 'text-[10px]'} leading-tight ${feita ? 'text-[#146c34]' : atual ? 'font-extrabold text-marinho' : 'text-slate-500'}`}
              title={t.operacao}>
              {feita ? '✓ ' : ''}{t.operacao}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function EtiquetaReplan({ e }: { e: EstadoPeca }) {
  const antecipada = !!(e.peca.anterior && e.peca.lineOn && e.peca.anterior > e.peca.lineOn)
  return (
    <span className="inline-flex items-center rounded-md bg-komatsu px-1 text-[11px] leading-5 font-extrabold whitespace-nowrap text-slate-900">
      ↻ REPLAN {SEM[ds(e.peca.lineOn!)]} {dataBR(e.peca.lineOn)}{antecipada ? ` · ⬆ ERA ${dataBR(e.peca.anterior)}` : ''}
    </span>
  )
}

function CartaoPeca({ e, info: i, paradas, minParada, celula, posto, selecionado, podeEscrever, salvando, aoTocar, aoConcluir, aoParar, aoEncerrar, aoDesfazer }: {
  e: EstadoPeca
  info: Info
  paradas: Parada[]
  minParada: (p: Parada) => number
  celula: string
  posto: string
  selecionado: boolean
  podeEscrever: boolean
  salvando: boolean
  aoTocar: () => void
  aoConcluir: () => void
  aoParar: () => void
  aoEncerrar: (id: string) => void
  aoDesfazer: () => void
}) {
  const idx = e.proxima ? e.peca.etapas.findIndex((t) => t.etapa === e.proxima!.etapa) : -1
  const depois = idx >= 0 ? e.peca.etapas[idx + 1]?.operacao ?? 'entrega' : ''
  const parada = paradas.length > 0
  const para = (f: () => void) => (x: React.MouseEvent) => { x.stopPropagation(); f() }
  return (
    <article onClick={aoTocar} aria-label={`${e.peca.serie} ${e.proxima?.operacao ?? 'entregue'}`}
      className={`min-w-0 cursor-pointer rounded-2xl bg-white px-2.5 py-2.5 tab:px-3 shadow-[0_1px_3px_rgba(15,23,42,0.08),0_1px_2px_rgba(15,23,42,0.04)] ${selecionado ? 'outline-2 outline-offset-1 outline-marinho' : ''}`}>
      <div className="flex items-center justify-between gap-1.5">
        <span className="flex min-w-0 flex-wrap items-center gap-x-1">
          <span className="text-[22px] leading-7 font-extrabold tracking-tight text-slate-900">{e.peca.serie}</span>
          {i.replan && <EtiquetaReplan e={e} />}
        </span>
        {i.atrasada
          ? <span className="shrink-0 text-[12px] font-bold whitespace-nowrap text-atraso-forte">● Atrasada {i.rotuloAtraso}</span>
          : e.marcoZero ? <span className="shrink-0 text-[13px] font-bold text-slate-800">✓ OK marco zero</span>
          : e.entregueEm ? <span className="shrink-0 text-[13px] font-bold text-slate-800">✓ entregue {hora(e.entregueEm)}</span>
          : i.etapa ? <span className="shrink-0 text-[13px] font-bold text-marinho">no prazo</span> : null}
      </div>
      <div className="text-[13px] leading-[18px] text-slate-600">
        {e.peca.modelo}{celula ? ` · ${celula}` : ''} · Entrada máq. <b className={i.linhaPassou ? 'text-atraso-forte' : 'text-slate-900'}>{e.peca.lineOn ? `${sem(e.peca.lineOn)} ${dataBR(e.peca.lineOn)}` : '—'}</b>
      </div>
      <div className="mt-1.5"><BarraEtapas e={e} /></div>
      {paradas.map((p) => (
        <div key={p.id} className="mt-1.5 flex items-center justify-between gap-2 rounded-xl bg-[#FEF3F2] px-2.5 py-1 text-[13px] font-bold text-atraso-forte">
          <span className="min-w-0 break-words">❚❚ Parada · {p.motivo}{serieDaParada(p).texto ? `: ${serieDaParada(p).texto}` : ''} · {duracao(minParada(p))}</span>
          {podeEscrever && <button className="min-h-11 shrink-0 rounded-xl bg-atraso-forte px-3 text-[15px] text-white" onClick={para(() => aoEncerrar(p.id))}>Encerrar</button>}
        </div>
      ))}
      <div className="mt-1.5 flex items-center gap-2 tab:flex-col tab:items-stretch lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1">
          {e.proxima ? (
            <>
              <div className="text-[11px] leading-4 font-semibold tracking-wide text-slate-500 uppercase">Agora · etapa {idx + 1} de {e.peca.etapas.length}</div>
              <div className="truncate text-[16px] leading-5 font-extrabold text-marinho">{e.proxima.operacao}</div>
              <div className="truncate text-[11px] leading-4 text-slate-600">→ depois: <b className="text-slate-800">{depois}</b>{posto ? ` · ${posto}` : ''}</div>
            </>
          ) : (
            <div className="text-[15px] font-bold text-slate-800">Todas as etapas feitas</div>
          )}
        </div>
        {podeEscrever && (
          <div className="flex shrink-0 gap-2">
            {e.proxima && !parada && (
              <button className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 border-atraso/40 bg-white text-atraso-forte" aria-label={`Registrar parada ${e.peca.serie}`} onClick={para(aoParar)}>
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
              </button>
            )}
            {e.proxima ? (
              <button className="min-h-12 rounded-xl bg-concluir px-3.5 text-base font-bold text-white active:brightness-90 disabled:opacity-60 tab:flex-1" disabled={salvando} onClick={para(aoConcluir)}>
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

/** Tela de concluir (celular/tablet: tela cheia, sem rolar; computador: painel à direita ou janela quando precisa do motivo). */
function DetalhePeca({ e, info: i, modo, paradas, podeEscrever, salvando, nomeCelula, posto, ctxQualidade, aoConfirmar, aoFechar, aoParar, aoEncerrar, aoInformar, aoDesfazer }: {
  e: EstadoPeca
  info: Info
  modo: 'tela' | 'painel'
  paradas: Parada[]
  podeEscrever: boolean
  salvando: boolean
  nomeCelula: string
  posto: string
  ctxQualidade: ContextoQualidade
  aoConfirmar: (m?: MotivoEscolhido, q?: QualidadeAnexa) => void
  aoFechar: () => void
  aoParar: () => void
  aoEncerrar: (id: string) => void
  aoInformar: () => void
  aoDesfazer: () => void
}) {
  const d = useDados()
  const [escolha, setEscolha] = useState<number | null>(null)
  const [obs, setObs] = useState('')
  const [registro, setRegistro] = useState(false)
  const idx = e.proxima ? e.peca.etapas.findIndex((t) => t.etapa === e.proxima!.etapa) + 1 : e.peca.etapas.length
  const ultima = !!e.proxima && idx === e.peca.etapas.length
  const precisaMotivo = !!e.proxima && !!i.etapa?.passou
  const m = escolha != null ? MOTIVOS_TELA[escolha] : null
  const motivo: MotivoEscolhido | undefined = m ? { motivo: m.motivo, obs: [m.obs, obs.trim()].filter(Boolean).join(' · ') } : undefined
  const informados = (d.temposInformados ?? []).filter((t) => t.serie === e.peca.serie && t.celula_id === e.peca.celula_id && t.peca === e.peca.peca)
  const podeConfirmar = podeEscrever && !!e.proxima && !salvando && (!precisaMotivo || (!!m && (!m.pedeObs || obs.trim().length > 1)))
  const pct = i.etapa ? Math.round((i.etapa.reais / i.etapa.padrao - 1) * 100) : 0
  // motivo Qualidade: a próxima tela pede foto, tipo e descrição antes de concluir
  const qualidade = precisaMotivo && ehQualidade(m?.motivo)

  useEffect(() => {
    if (modo !== 'tela' || registro) return
    const k = (x: KeyboardEvent) => x.key === 'Escape' && aoFechar()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [modo, aoFechar, registro])

  const etiquetaAtraso = i.atrasada && <span className="shrink-0 rounded-lg bg-[#E24B4A] px-2 py-0.5 text-center text-[12px] leading-tight font-extrabold text-white">ATRASADA<br />{i.rotuloAtraso}</span>

  const corpo: ReactNode = (
    <div className="space-y-2.5">
      <p className="text-[14px] leading-5 text-slate-700">
        {e.peca.modelo}{modo === 'painel' ? ` · ${nomeCelula}` : ''} · Entrada máq. <b className={i.linhaPassou ? 'text-atraso-forte' : 'text-slate-900'}>{e.peca.lineOn ? `${sem(e.peca.lineOn)} ${dataBR(e.peca.lineOn)}` : '—'}</b>
        {posto ? <> · posto {posto}</> : null}
        {ultima && <b className="text-slate-900"> · última etapa = peça entregue</b>}
      </p>
      {i.replan && <EtiquetaReplan e={e} />}
      <BarraEtapas e={e} grande />
      {paradas.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#FEF3F2] px-3 py-1.5 text-[14px] font-bold text-atraso-forte">
          <span className="min-w-0">❚❚ Parada · {p.motivo}{serieDaParada(p).texto ? `: ${serieDaParada(p).texto}` : ''} · {duracao(d.minParada(p))}</span>
          {podeEscrever && <button className="min-h-11 shrink-0 rounded-xl bg-atraso-forte px-3 text-white" onClick={() => aoEncerrar(p.id)}>Encerrar</button>}
        </div>
      ))}
      {e.proxima && i.etapa && (precisaMotivo ? (
        <div className="rounded-xl bg-[#FEF3F2] px-3 py-1.5 text-[14px] leading-5 text-atraso-forte">
          <div>⏱ <b>{horasMin(i.etapa.reais)}</b> nesta etapa · padrão {horasMin(i.etapa.padrao)} (<b>{pct >= 0 ? '+' : ''}{pct}%</b>)</div>
          <div>Passou {horasMin(i.etapa.atraso)} do previsto ({hora(i.etapa.previsto)})</div>
        </div>
      ) : (
        <p className="rounded-xl bg-slate-100 px-3 py-1.5 text-[14px] text-slate-800">Previsto {hora(i.etapa.previsto)} · padrão {horasMin(i.etapa.padrao)}</p>
      ))}
      {informados.length > 0 && <p className="text-[13px]"><TextoComparacao t={informados[informados.length - 1]} /></p>}

      {podeEscrever && precisaMotivo && (
        <div>
          <div className="mb-1.5 text-[15px] font-bold text-slate-900">Por que atrasou? <span className="text-[13px] font-semibold text-atraso-forte">obrigatório · 1 toque</span></div>
          <div className="grid grid-cols-3 gap-1.5">
            {MOTIVOS_TELA.map((x, n) => (
              <button key={x.rotulo} onClick={() => setEscolha(n)} aria-pressed={escolha === n}
                className={`flex min-h-[72px] flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-1 text-center text-[13px] leading-tight font-bold ${escolha === n ? 'border-marinho bg-[#E8E6FA] text-marinho' : 'border-slate-200 bg-white text-slate-800'}`}>
                <span className="text-xl leading-none" aria-hidden>{x.icone}</span><span className="break-words">{x.rotulo.replace('/', '/\u200b')}</span>
              </button>
            ))}
          </div>
          {qualidade && <div className="mt-2"><AvisoQualidade /></div>}
          {m?.pedeObs && (
            <input className="campo mt-2" autoFocus value={obs} onChange={(x) => setObs(x.target.value)} maxLength={300} aria-label="Observação do atraso" placeholder="O que aconteceu?" />
          )}
        </div>
      )}

      {podeEscrever && !precisaMotivo && e.proxima && (e.feitas.size > 0 || !!e.proxima.minutos) && (
        <div className="grid grid-cols-2 gap-2">
          {e.proxima.minutos ? <button className="btn-sec min-h-12 text-[14px]" onClick={aoInformar}>⏱ Acima do tempo padrão?</button> : null}
          {e.feitas.size > 0 && <button className="btn-sec min-h-12 text-[14px]" onClick={aoDesfazer}>↩ Desfazer último ok</button>}
        </div>
      )}
      {podeEscrever && precisaMotivo && e.feitas.size > 0 && (
        <button className="min-h-11 w-full rounded-xl border border-slate-300 text-[14px] font-semibold text-marinho" onClick={aoDesfazer}>↩ Desfazer último ok</button>
      )}
    </div>
  )

  const rodape = podeEscrever && (
    <div className="flex gap-2">
      {e.proxima && paradas.length === 0 && (
        <button className="min-h-14 w-[34%] shrink-0 rounded-xl border-2 border-atraso/40 bg-white px-2 text-[14px] leading-tight font-bold text-atraso-forte" onClick={aoParar}>❚❚ Parada no posto</button>
      )}
      {e.proxima ? (
        <button className="min-h-14 flex-1 rounded-xl bg-concluir text-lg font-bold text-white active:brightness-90 disabled:opacity-45"
          disabled={!podeConfirmar} onClick={() => (qualidade ? setRegistro(true) : aoConfirmar(precisaMotivo ? motivo : undefined))}>
          {salvando ? 'Salvando…' : qualidade ? 'Continuar →' : '✓ Confirmar'}
        </button>
      ) : (
        <button className="btn-sec min-h-14 flex-1 text-base" onClick={aoDesfazer}>↩ Desfazer entregue</button>
      )}
    </div>
  )

  const telaQualidade = registro && (
    <div onClick={(x) => x.stopPropagation()}><RegistroQualidade ctx={ctxQualidade} rotuloBotao="✓ Registrar e concluir" aoFechar={() => setRegistro(false)}
      aoConfirmar={async (q) => { setRegistro(false); aoConfirmar({ motivo: m!.motivo, obs: q.tipo }, { p: q, ctx: ctxQualidade }) }} /></div>
  )

  if (modo === 'painel') return (
    <div className="space-y-3">
      {telaQualidade}
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-xl font-extrabold text-marinho">{e.peca.serie} · {e.proxima?.operacao ?? 'entregue'}</h2>
        {etiquetaAtraso}
      </div>
      {corpo}
      {rodape}
    </div>
  )

  return (
    <div className="fixed inset-0 z-40 flex items-stretch justify-center bg-slate-900/40 lg:items-center lg:p-6" onClick={aoFechar}>
      <div role="dialog" aria-modal="true" aria-label={`Concluir ${e.peca.serie} · ${e.proxima?.operacao ?? 'entregue'}`} onClick={(x) => x.stopPropagation()}
        className="flex h-dvh w-full max-w-lg flex-col overflow-hidden bg-white shadow-xl lg:h-auto lg:max-h-[92dvh] lg:rounded-2xl">
        <div className="flex shrink-0 items-center gap-2.5 bg-marinho px-3 py-2 text-white">
          <button className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/15 text-xl font-bold" aria-label="Fechar" onClick={aoFechar}>✕</button>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] leading-4 text-white/80">Concluir etapa</div>
            <div className="truncate text-[18px] leading-6 font-extrabold">{e.peca.serie} · {e.proxima?.operacao ?? 'entregue'}</div>
          </div>
          {etiquetaAtraso}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5">{corpo}</div>
        {rodape && <div className="shrink-0 border-t border-slate-200 bg-white px-3.5 pt-2.5 pb-[calc(env(safe-area-inset-bottom)+0.625rem)]">{rodape}</div>}
      </div>
      {telaQualidade}
    </div>
  )
}
