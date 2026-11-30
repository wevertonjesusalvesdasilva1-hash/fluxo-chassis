import { type ReactNode, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { type EstadoPeca, type Parada, prioridadeDa, proximoDiaUtil, serieDaParada, somarDias, type TempoPadrao } from '../calculo'
import { familiaDasSeries, GrupoPecas } from '../componentes/GrupoPecas'
import { InformarTempo, TextoComparacao } from '../tempoInformado'
import { dataBR, dataHora, duracao, Modal, useAviso, Vazio } from '../componentes/ui'
import { erroTexto, sb } from '../supabase'
import { type ApontamentoRow, type TempoInformado, useDados } from '../dados'
import { useAcesso } from '../sessao'
import { previstoDa, TextoPrevisto, useConcluir } from '../conclusao'
import { encerrarParada, PararPeca, registrarParada } from '../paradas'

type Aba = 'faltam' | 'atraso' | 'entregues'
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const SEM_LONGO = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const ds = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay()
const CHAVE_CEL = 'cal-replan-celula'

/**
 * Tela principal: peças do replan (line-on replanejado, ou o original quando não há) de um dia,
 * com alerta das que ainda faltam. Abre no próximo dia útil.
 */
export default function Replan() {
  const d = useDados()
  const a = useAcesso()
  const amanha = proximoDiaUtil(d.hoje, d.cfg)
  const [dia, setDia] = useState<string | null>(amanha) // null = todos os dias
  const [aba, setAba] = useState<Aba>('faltam')
  const [desfazer, setDesfazer] = useState<EstadoPeca | null>(null)
  const [cel, setCel] = useState<string | null>(() => {
    try {
      const salvo = localStorage.getItem(CHAVE_CEL)
      if (salvo) return salvo === '*' ? null : salvo
    } catch { /* ignora */ }
    return a.celulas[0]?.id ?? null
  })
  const { aviso, avisar } = useAviso()
  const { concluir, salvando, modal } = useConcluir(avisar)
  const [parar, setParar] = useState<EstadoPeca | null>(null)
  const [informar, setInformar] = useState<{ e: EstadoPeca; etapa: TempoPadrao } | null>(null)
  const [familia, setFamiliaSt] = useState<string | null>(() => {
    try { return localStorage.getItem('cal-replan-familia') || null } catch { return null }
  })
  const setFamilia = (f: string | null) => {
    setFamiliaSt(f)
    try { localStorage.setItem('cal-replan-familia', f ?? '') } catch { /* ignora */ }
  }
  const famDe = useMemo(() => familiaDasSeries(d.series), [d.series])
  async function encerrar(id: string) {
    const erro = await encerrarParada(id)
    if (erro) return avisar({ texto: erro, tom: 'erro' })
    await d.recarregar(['paradas'])
    avisar({ texto: 'Parada encerrada', tom: 'ok' })
  }

  const escolherCel = (id: string | null) => {
    setCel(id)
    try { localStorage.setItem(CHAVE_CEL, id ?? '*') } catch { /* ignora */ }
  }

  // peças da aba e do dia (antes do filtro de célula)
  const daAbaTodas = useMemo(() => {
    const est = d.estados.filter((e) => e.peca.lineOn)
    if (aba === 'atraso') return est.filter((e) => !e.entregueEm && e.peca.lineOn! < d.hoje)
    if (aba === 'entregues') return est.filter((e) => e.entregueEm && (!dia || e.peca.lineOn === dia))
    return est.filter((e) => !e.entregueEm && (dia ? e.peca.lineOn === dia : e.peca.lineOn! >= d.hoje))
  }, [d.estados, d.hoje, aba, dia])
  const contaFam = new Map<string, number>()
  for (const e of daAbaTodas) { const f = famDe.get(e.peca.serie) ?? ''; if (f) contaFam.set(f, (contaFam.get(f) ?? 0) + 1) }
  const daAba = familia ? daAbaTodas.filter((e) => famDe.get(e.peca.serie) === familia) : daAbaTodas

  const paradasCel = new Map<string, number>()
  for (const p of d.paradas) if (!p.fim) paradasCel.set(p.celula_id, (paradasCel.get(p.celula_id) ?? 0) + 1)
  const contaCel = new Map<string, number>()
  for (const e of daAba) contaCel.set(e.peca.celula_id, (contaCel.get(e.peca.celula_id) ?? 0) + 1)
  const celulas = d.celulas
    .filter((c) => c.ativo && c.tipo === 'producao' && (contaCel.has(c.id) || c.id === cel))
    .sort((x, y) => x.ordem - y.ordem)
  const lista = daAba
    .filter((e) => !cel || e.peca.celula_id === cel)
    .sort((x, y) => x.peca.lineOn!.localeCompare(y.peca.lineOn!) || x.peca.serie.localeCompare(y.peca.serie))

  // contagens das abas (com o filtro de célula), para os números ao lado
  const doCel = (e: EstadoPeca) => (!cel || e.peca.celula_id === cel) && (!familia || famDe.get(e.peca.serie) === familia)
  const nFaltam = d.estados.filter((e) => doCel(e) && !e.entregueEm && e.peca.lineOn && (dia ? e.peca.lineOn === dia : e.peca.lineOn >= d.hoje)).length
  const nAtraso = d.estados.filter((e) => doCel(e) && !e.entregueEm && e.peca.lineOn && e.peca.lineOn < d.hoje).length
  const nEntregues = d.estados.filter((e) => doCel(e) && e.entregueEm && (!dia || e.peca.lineOn === dia)).length

  // alerta do próximo dia útil
  const faltamAmanha = d.estados.filter((e) => doCel(e) && !e.entregueEm && e.peca.lineOn === amanha).length

  const diaVisivel = dia ?? amanha
  const rotuloDia = (x: string) => (x === d.hoje ? 'Hoje' : SEM[ds(x)])
  const vizinhos = [somarDias(diaVisivel, -1), diaVisivel, somarDias(diaVisivel, 1)]

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Replan</h1>
          <p className="text-slate-500">{SEM_LONGO[ds(d.hoje)][0].toUpperCase() + SEM_LONGO[ds(d.hoje)].slice(1)}, {dataBR(d.hoje)}</p>
        </div>
        {a.admin && <Link to="/importar?so=tripa" className="btn-sec shrink-0 rounded-full text-sm">Atualizar replan</Link>}
      </div>

      {(() => {
        const ab = d.paradas.filter((p) => !p.fim).sort((x, y) => x.inicio.localeCompare(y.inicio))
        if (!ab.length) return null
        const p0 = ab[0]
        return (
          <Link to="/paradas" className="flex items-center gap-3 rounded-2xl bg-vermelho px-4 py-3 text-white shadow-[0_0_14px_rgba(198,40,40,0.35)]">
            <span className="text-2xl">⏸</span>
            <span className="min-w-0 flex-1 text-[15px]">
              <b>{ab.length} parada{ab.length > 1 ? 's' : ''} aberta{ab.length > 1 ? 's' : ''}</b>
              <span className="block truncate opacity-90">{d.mapaCelulas.get(p0.celula_id)?.nome}{serieDaParada(p0).serie ? ` · ${serieDaParada(p0).serie}` : ''} · {p0.motivo}{serieDaParada(p0).texto ? `: ${serieDaParada(p0).texto}` : ''} · {duracao(d.minParada(p0))}</span>
            </span>
            <span className="shrink-0 font-semibold underline underline-offset-2">Ver</span>
          </Link>
        )
      })()}

      {faltamAmanha > 0 ? (
        <button onClick={() => { setDia(amanha); setAba('faltam') }}
          className="flex w-full items-center gap-3 rounded-2xl border border-vermelho/30 bg-red-50 px-4 py-3 text-left">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-vermelho text-lg font-bold text-white">{faltamAmanha}</span>
          <span className="text-[15px] text-vermelho">
            <b>{faltamAmanha === 1 ? 'peça' : 'peças'} do replan de {SEM_LONGO[ds(amanha)]} {dataBR(amanha)}</b> ainda {faltamAmanha === 1 ? 'não entregue' : 'não entregues'}
          </span>
        </button>
      ) : d.estados.length > 0 && (
        <p className="rounded-2xl border border-verde/30 bg-verde/8 px-4 py-3 text-[15px] text-verde">
          Replan de {SEM_LONGO[ds(amanha)]} {dataBR(amanha)} atendido{cel ? ' nesta célula' : ''}.
        </p>
      )}

      <GrupoPecas valor={familia} aoMudar={setFamilia} contagem={contaFam} total={daAbaTodas.length} />

      {/* células */}
      <div className="-mx-4 -my-2 flex gap-2 overflow-x-auto px-4 py-3" role="group" aria-label="Célula">
        <button className={`${!cel ? 'chip dia-destaque border-transparent' : 'chip-off'} shrink-0 rounded-full uppercase`} onClick={() => escolherCel(null)}>
          Todas <span className="ml-1.5 opacity-60">({daAba.length})</span>
        </button>
        {celulas.map((c) => (
          <button key={c.id} className={`${cel === c.id ? 'chip dia-destaque border-transparent' : 'chip-off'} shrink-0 rounded-full uppercase`} onClick={() => escolherCel(c.id)}>
            {c.nome} <span className="ml-1.5 opacity-60">({contaCel.get(c.id) ?? 0})</span>
            {paradasCel.get(c.id) ? <span className="ml-2 rounded-full bg-vermelho px-1.5 text-xs font-bold text-white ring-2 ring-white">⏸ {paradasCel.get(c.id)}</span> : null}
          </button>
        ))}
      </div>

      {/* abas */}
      <div className="flex gap-6 overflow-x-auto border-b border-slate-200" role="tablist">
        {([['faltam', 'Faltam', nFaltam], ['atraso', 'Com atraso', nAtraso], ['entregues', 'Entregues', nEntregues]] as const).map(([k, r, n]) => (
          <button key={k} role="tab" aria-selected={aba === k} onClick={() => setAba(k)}
            className={`flex min-h-12 shrink-0 items-center gap-2 border-b-2 text-[17px] ${aba === k ? 'border-marinho font-medium text-marinho' : 'border-transparent text-slate-500'}`}>
            {r}
            <span className={`rounded-full px-2 text-sm font-semibold ${aba === k ? (k === 'atraso' && n ? 'bg-vermelho/12 text-vermelho' : 'bg-marinho/10 text-marinho') : 'bg-slate-100 text-slate-500'}`}>{n}</span>
          </button>
        ))}
      </div>

      {/* dia (não se aplica a "com atraso") */}
      {aba !== 'atraso' && (
        <div className="cartao flex items-center gap-1 rounded-2xl p-1.5">
          <button className={`min-h-11 rounded-xl px-3 text-[15px] ${dia === null ? 'dia-destaque font-semibold' : 'text-slate-700'}`} onClick={() => setDia(null)}>Todos</button>
          <span className="mx-1 h-6 w-px bg-slate-200" />
          <button className="min-h-11 px-2 text-slate-500" aria-label="Dia anterior" onClick={() => setDia(somarDias(diaVisivel, -1))}>‹</button>
          <div className="flex flex-1 justify-center gap-1">
            {vizinhos.map((x) => (
              <button key={x} onClick={() => setDia(x)}
                className={`min-h-11 rounded-xl px-3 text-[15px] whitespace-nowrap ${dia === x ? 'dia-destaque font-semibold' : 'text-slate-500'}`}>
                {rotuloDia(x)} <b className={dia === x ? '' : 'text-slate-800'}>{x.slice(8)}</b>
              </button>
            ))}
          </div>
          <button className="min-h-11 px-2 text-slate-500" aria-label="Próximo dia" onClick={() => setDia(somarDias(diaVisivel, 1))}>›</button>
        </div>
      )}

      {/* lista */}
      {lista.length === 0 ? (
        <Vazio>
          {d.estados.length === 0 ? 'Nenhuma peça na tripa. O supervisor carrega a planilha em Mais → Carregar planilha.'
            : aba === 'faltam' ? 'Nada faltando aqui.' : aba === 'atraso' ? 'Nenhuma peça atrasada.' : 'Nenhuma peça entregue aqui.'}
        </Vazio>
      ) : (
        <div className="space-y-2.5">
          {lista.slice(0, 150).map((e) => (
            <CartaoPeca key={e.peca.chave} e={e} nomeCelula={d.mapaCelulas.get(e.peca.celula_id)?.nome ?? ''}
              mostrarCelula={!cel} hoje={d.hoje} proximo={amanha}
              previsto={(() => { const pv = e.proxima ? previstoDa(d, e) : null; return pv ? <TextoPrevisto p={pv} agora={d.agora} /> : null })()}
              paradas={d.paradas.filter((p) => !p.fim && p.celula_id === e.peca.celula_id && serieDaParada(p).serie === e.peca.serie &&
                (!serieDaParada(p).peca || serieDaParada(p).peca === e.peca.peca))}
              minParada={d.minParada}
              atrasos={d.apontamentos.filter((x) => x.serie === e.peca.serie && x.celula_id === e.peca.celula_id && x.peca === e.peca.peca && (x.minutos_atraso ?? 0) > 0)}
              podeEscrever={a.podeEscrever} salvando={salvando === e.peca.chave} aoConcluir={() => concluir(e)}
              aoParar={() => setParar(e)} aoEncerrar={encerrar} aoDesfazer={() => setDesfazer(e)}
              informados={(d.temposInformados ?? []).filter((x) => x.serie === e.peca.serie && x.celula_id === e.peca.celula_id && x.peca === e.peca.peca)}
              aoInformar={(etapa) => setInformar({ e, etapa })} />
          ))}
          {lista.length > 150 && <p className="text-center text-sm text-slate-500">Mostrando 150 de {lista.length}. Escolha uma célula ou um dia.</p>}
        </div>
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
        <DesfazerEntregue e={desfazer} admin={a.admin} aoFechar={() => setDesfazer(null)} aoFeito={async (texto) => {
          setDesfazer(null)
          await d.recarregar(['apontamentos'])
          avisar({ texto, tom: 'ok' })
        }} />
      )}
      {parar && (
        <PararPeca e={parar} aoFechar={() => setParar(null)} aoSalvar={async (motivo, obs, enquanto) => {
          const erro = await registrarParada({
            celula_id: parar.peca.celula_id, posto_id: null, motivo, obs: obs || null, serie: parar.peca.serie, peca: parar.peca.peca, enquanto,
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

const SEM_CURTO = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

function CartaoPeca({ e, nomeCelula, mostrarCelula, hoje, proximo, previsto, atrasos, paradas, podeEscrever, salvando, aoConcluir, aoParar, aoEncerrar, aoDesfazer, minParada, informados, aoInformar }: {
  aoDesfazer: () => void
  informados: TempoInformado[]
  aoInformar: (etapa: TempoPadrao) => void
  aoParar: () => void
  aoEncerrar: (id: string) => void
  paradas: Parada[]
  minParada: (p: Parada) => number
  e: EstadoPeca
  previsto: ReactNode
  atrasos: ApontamentoRow[]
  nomeCelula: string
  mostrarCelula: boolean
  hoje: string
  proximo: string
  podeEscrever: boolean
  salvando: boolean
  aoConcluir: () => void
}) {
  const prio = prioridadeDa(e, hoje, proximo)
  const antecipada = !!(e.peca.anterior && e.peca.lineOn && e.peca.anterior > e.peca.lineOn)
  const adiada = !!(e.peca.anterior && e.peca.lineOn && e.peca.anterior < e.peca.lineOn)
  const diaSem = e.peca.lineOn ? SEM_CURTO[new Date(`${e.peca.lineOn}T12:00:00Z`).getUTCDay()] : ''
  const destaque = !!prio || (antecipada && !e.entregueEm)
  const faixa = antecipada ? `⬆ ANTECIPADA · era ${dataBR(e.peca.anterior)}`
    : prio === 'atrasada' ? '⚠ ATRASADA'
    : prio === 'hoje' ? '● REPLAN DE HOJE'
    : prio === 'proximo' ? `▶ REPLAN DE ${diaSem.toUpperCase()}`
    : ''
  return (
    <div className={`cartao overflow-hidden rounded-2xl ${destaque || paradas.length ? 'border-2 border-vermelho shadow-[0_0_0_4px_rgba(198,40,40,0.08)]' : ''}`}>
      {destaque && (
        <div className="flex items-center justify-between gap-3 bg-vermelho px-4 py-2.5 text-[15px] font-extrabold text-white">
          <span>{faixa}</span>
          <span className="shrink-0">Replan {dataBR(e.peca.lineOn)}</span>
        </div>
      )}
      {paradas.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-3 border-b-2 border-vermelho bg-red-50 px-4 py-2 text-[15px] font-bold text-vermelho">
          <span className="min-w-0">
            <span className="block break-words">⏸ PARADA · {p.motivo}{serieDaParada(p).texto ? `: ${serieDaParada(p).texto}` : ''}</span>
            {serieDaParada(p).enquanto && <span className="block text-sm font-semibold text-slate-700">👷 Operador: {serieDaParada(p).enquanto}</span>}
            <span className="block text-sm font-semibold tabular-nums">há {duracao(minParada(p))}</span>
          </span>
          {podeEscrever && (
            <button className="shrink-0 rounded-xl bg-vermelho px-3 py-2.5 text-sm font-bold text-white active:brightness-90" onClick={() => aoEncerrar(p.id)}>
              Chegou · encerrar
            </button>
          )}
        </div>
      ))}
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[28px] leading-tight font-extrabold tracking-tight text-slate-900">{e.peca.serie}</div>
            <div className="text-[15px] text-slate-500">{e.peca.modelo} · {mostrarCelula ? `${nomeCelula} · ` : ''}{e.peca.peca}</div>
          </div>
          {!destaque && (
            <div className="shrink-0 text-right text-sm text-slate-600">
              Replan {dataBR(e.peca.lineOn)}
              {e.entregueEm && <div className="font-semibold text-verde">✓ entregue</div>}
            </div>
          )}
        </div>
        {adiada && !e.entregueEm && <p className="mt-1 text-sm text-slate-500">⬇ Adiada de {dataBR(e.peca.anterior)}</p>}

        {e.proxima && (
          <div className="mt-3 inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl bg-marinho px-3.5 py-2.5 text-white">
            <span className="text-xs font-semibold tracking-wider uppercase opacity-80">Agora</span>
            <span className="text-lg font-extrabold">{e.proxima.operacao}</span>
            <span className="text-xs font-semibold tracking-wider uppercase opacity-80">etapa {e.peca.etapas.findIndex((t) => t.etapa === e.proxima!.etapa) + 1} de {e.peca.etapas.length}</span>
          </div>
        )}
        {e.proxima && previsto && <p className="mt-1.5 text-sm">{previsto}</p>}

        <div className="mt-3 text-xs font-semibold tracking-wide text-slate-500 uppercase">Fluxo de processos</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-1.5">
          {e.peca.etapas.map((t, i) => {
            const feita = e.feitas.has(t.etapa)
            const prox = e.proxima?.etapa === t.etapa
            const cls = `rounded-lg border px-2 py-1 text-xs font-semibold ${feita ? 'border-verde/40 bg-verde/12 text-verde' : prox ? 'border-[#E0A100] bg-[#FFC20E] text-slate-900 shadow-[0_0_0_3px_rgba(255,194,14,0.25)]' : 'border-dashed border-slate-300 text-slate-500'}`
            return (
              <span key={t.etapa} className="flex items-center gap-1">
                {i > 0 && <span className="text-slate-300" aria-hidden>›</span>}
                {podeEscrever && !feita && t.minutos
                  ? <button className={`${cls} hover:brightness-95`} title={`Informar o tempo do ${t.operacao}`} onClick={() => aoInformar(t)}>{t.operacao}</button>
                  : <span className={cls}>{feita ? '✓ ' : ''}{t.operacao}</span>}
              </span>
            )
          })}
        </div>
        {informados.length > 0 && (
          <p className="mt-1.5 text-sm"><TextoComparacao t={informados[informados.length - 1]} /></p>
        )}
        {e.proxima && podeEscrever && e.proxima.minutos && (
          <button className="mt-1.5 text-sm font-medium text-azul underline underline-offset-2" onClick={() => aoInformar(e.proxima!)}>
            ⏱ Soldando acima do tempo padrão? Informar
          </button>
        )}
        {atrasos.map((x) => (
          <p key={x.id} className="mt-1.5 text-sm text-vermelho">
            ⚠ {x.operacao} +{duracao(x.minutos_atraso ?? 0)}{x.motivo_atraso ? ` · ${x.motivo_atraso}` : ' · sem motivo'}{x.obs_atraso ? ` (${x.obs_atraso})` : ''}
          </p>
        ))}
        {e.proxima && podeEscrever && (
          <button className="btn-ok mt-3 w-full text-base" disabled={salvando} onClick={aoConcluir}>
            {salvando ? 'Salvando…' : `✓ Concluir ${e.proxima.operacao}`}
          </button>
        )}
        {e.entregueEm && podeEscrever && (
          <button className="btn mt-3 w-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-50" onClick={aoDesfazer}>
            ↩ Desfazer entregue
          </button>
        )}
        {!e.entregueEm && e.feitas.size > 0 && podeEscrever && (
          <button className="mt-2 block w-full text-center text-sm text-slate-500 underline underline-offset-2" onClick={aoDesfazer}>
            ↩ Apontou errado? Desfazer o último ok
          </button>
        )}
        {!e.entregueEm && podeEscrever && paradas.length === 0 && (
          <button className="btn mt-2 w-full border border-vermelho/40 bg-white text-vermelho hover:bg-red-50" onClick={aoParar}>
            ⏸ Registrar parada
          </button>
        )}
      </div>
    </div>
  )
}

/** Desapontar: apaga o ok da última etapa e a peça volta para "Faltam". */
function DesfazerEntregue({ e, admin, aoFechar, aoFeito }: {
  e: EstadoPeca
  admin: boolean
  aoFechar: () => void
  aoFeito: (texto: string) => void
}) {
  const d = useDados()
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  // último ok dado nesta peça (a última etapa, quando entregue)
  const ap = d.apontamentos.filter((x) => x.tipo === 'concluida' && x.serie === e.peca.serie && x.celula_id === e.peca.celula_id &&
    x.peca === e.peca.peca).sort((a, b) => a.em.localeCompare(b.em) || a.etapa - b.etapa).at(-1)
  const ultima = e.peca.etapas.find((t) => t.etapa === ap?.etapa) ?? { operacao: ap?.operacao ?? '—' }
  const entregue = !!e.entregueEm

  async function confirmar() {
    if (!ap) return
    setSalvando(true)
    setErro(null)
    const { data, error } = await sb.from('cal_apontamentos').delete().eq('id', ap.id).select('id')
    setSalvando(false)
    if (error) return setErro(erroTexto(error))
    if (!data?.length)
      return setErro('Não foi possível desfazer: só o administrador, ou quem deu o ok (até 12 h depois), pode desapontar.')
    aoFeito(`${e.peca.serie} · ${ultima.operacao} desapontado${entregue ? ': a peça voltou para "Faltam"' : ''}`)
  }

  return (
    <Modal titulo={entregue ? 'Desfazer entregue' : 'Desfazer o último ok'} aoFechar={aoFechar}>
      <p className="text-[15px] text-slate-600">{e.peca.serie} · {e.peca.modelo} · {e.peca.peca}</p>
      {ap ? (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5 text-[15px]">
          O ok do <b>{ultima.operacao}</b>{ap.em ? <> (dado {dataHora(ap.em)})</> : null} será apagado
          {entregue ? <>. A peça volta para <b>Faltam</b> e as outras etapas continuam feitas.</> : <> e a peça volta para essa etapa.</>}
        </p>
      ) : <p className="mt-3 text-sm text-ambar">Não achei nenhum ok nesta peça.</p>}
      {!admin && <p className="mt-2 text-sm text-slate-500">Líder só desfaz o ok que ele mesmo deu, até 12 h depois.</p>}
      {erro && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-vermelho">{erro}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="btn-sec" onClick={aoFechar}>Cancelar</button>
        <button className="btn bg-vermelho text-white" disabled={!ap || salvando} onClick={confirmar}>
          {salvando ? 'Desfazendo…' : 'Desfazer'}
        </button>
      </div>
    </Modal>
  )
}
