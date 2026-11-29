import { type ReactNode, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { type EstadoPeca, proximoDiaUtil, somarDias } from '../calculo'
import { dataBR, duracao, useAviso, Vazio } from '../componentes/ui'
import { type ApontamentoRow, useDados } from '../dados'
import { useAcesso } from '../sessao'
import { previstoDa, TextoPrevisto, useConcluir } from '../conclusao'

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
  const [cel, setCel] = useState<string | null>(() => {
    try {
      const salvo = localStorage.getItem(CHAVE_CEL)
      if (salvo) return salvo === '*' ? null : salvo
    } catch { /* ignora */ }
    return a.celulas[0]?.id ?? null
  })
  const { aviso, avisar } = useAviso()
  const { concluir, salvando, modal } = useConcluir(avisar)

  const escolherCel = (id: string | null) => {
    setCel(id)
    try { localStorage.setItem(CHAVE_CEL, id ?? '*') } catch { /* ignora */ }
  }

  // peças da aba e do dia (antes do filtro de célula)
  const daAba = useMemo(() => {
    const est = d.estados.filter((e) => e.peca.lineOn)
    if (aba === 'atraso') return est.filter((e) => !e.entregueEm && e.peca.lineOn! < d.hoje)
    if (aba === 'entregues') return est.filter((e) => e.entregueEm && (!dia || e.peca.lineOn === dia))
    return est.filter((e) => !e.entregueEm && (dia ? e.peca.lineOn === dia : e.peca.lineOn! >= d.hoje))
  }, [d.estados, d.hoje, aba, dia])

  const contaCel = new Map<string, number>()
  for (const e of daAba) contaCel.set(e.peca.celula_id, (contaCel.get(e.peca.celula_id) ?? 0) + 1)
  const celulas = d.celulas
    .filter((c) => c.ativo && c.tipo === 'producao' && (contaCel.has(c.id) || c.id === cel))
    .sort((x, y) => x.ordem - y.ordem)
  const lista = daAba
    .filter((e) => !cel || e.peca.celula_id === cel)
    .sort((x, y) => x.peca.lineOn!.localeCompare(y.peca.lineOn!) || x.peca.serie.localeCompare(y.peca.serie))

  // contagens das abas (com o filtro de célula), para os números ao lado
  const doCel = (e: EstadoPeca) => !cel || e.peca.celula_id === cel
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

      {/* células */}
      <div className="-mx-4 -my-2 flex gap-2 overflow-x-auto px-4 py-3" role="group" aria-label="Célula">
        <button className={`${!cel ? 'chip dia-destaque border-transparent' : 'chip-off'} shrink-0 rounded-full uppercase`} onClick={() => escolherCel(null)}>
          Todas <span className="ml-1.5 opacity-60">({daAba.length})</span>
        </button>
        {celulas.map((c) => (
          <button key={c.id} className={`${cel === c.id ? 'chip dia-destaque border-transparent' : 'chip-off'} shrink-0 rounded-full uppercase`} onClick={() => escolherCel(c.id)}>
            {c.nome} <span className="ml-1.5 opacity-60">({contaCel.get(c.id) ?? 0})</span>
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
              mostrarCelula={!cel} hoje={d.hoje}
              previsto={(() => { const pv = e.proxima ? previstoDa(d, e) : null; return pv ? <TextoPrevisto p={pv} agora={d.agora} /> : null })()}
              atrasos={d.apontamentos.filter((x) => x.serie === e.peca.serie && x.celula_id === e.peca.celula_id && x.peca === e.peca.peca && (x.minutos_atraso ?? 0) > 0)}
              podeEscrever={a.podeEscrever} salvando={salvando === e.peca.chave} aoConcluir={() => concluir(e)} />
          ))}
          {lista.length > 150 && <p className="text-center text-sm text-slate-500">Mostrando 150 de {lista.length}. Escolha uma célula ou um dia.</p>}
        </div>
      )}
      {modal}
      {aviso}
    </div>
  )
}

function CartaoPeca({ e, nomeCelula, mostrarCelula, hoje, previsto, atrasos, podeEscrever, salvando, aoConcluir }: {
  e: EstadoPeca
  previsto: ReactNode
  atrasos: ApontamentoRow[]
  nomeCelula: string
  mostrarCelula: boolean
  hoje: string
  podeEscrever: boolean
  salvando: boolean
  aoConcluir: () => void
}) {
  const atrasada = !e.entregueEm && e.peca.lineOn! < hoje
  return (
    <div className={`cartao rounded-2xl p-4 ${atrasada ? 'border-vermelho/40' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-lg font-semibold text-slate-900">{e.peca.serie} <span className="font-normal text-slate-500">· {e.peca.modelo}</span></div>
          <div className="text-sm text-slate-500">{mostrarCelula ? `${nomeCelula} · ` : ''}{e.peca.peca}</div>
          {e.peca.anterior && e.peca.lineOn && e.peca.anterior !== e.peca.lineOn && (
            e.peca.anterior > e.peca.lineOn
              ? <span className="mt-1 inline-block rounded-md bg-azul/10 px-1.5 py-0.5 text-xs font-semibold text-azul">⬆ Antecipada de {dataBR(e.peca.anterior)}</span>
              : <span className="mt-1 inline-block rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">⬇ Adiada de {dataBR(e.peca.anterior)}</span>
          )}
        </div>
        <div className={`shrink-0 text-right text-sm ${atrasada ? 'font-semibold text-vermelho' : 'text-slate-600'}`}>
          Replan {dataBR(e.peca.lineOn)}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {e.peca.etapas.map((t) => {
          const feita = e.feitas.has(t.etapa)
          const prox = e.proxima?.etapa === t.etapa
          return (
            <span key={t.etapa}
              className={`rounded-lg border px-2 py-1 text-xs font-medium ${feita ? 'border-verde/40 bg-verde/12 text-verde' : prox ? 'border-azul bg-azul/10 text-azul' : 'border-dashed border-slate-300 text-slate-500'}`}>
              {feita ? '✓ ' : ''}{t.operacao}
            </span>
          )
        })}
      </div>
      {e.proxima && previsto && <p className="mt-2 text-sm">Próxima: {e.proxima.operacao} · {previsto}</p>}
      {atrasos.map((x) => (
        <p key={x.id} className="mt-1 text-sm text-vermelho">
          ⚠ {x.operacao} +{duracao(x.minutos_atraso ?? 0)}{x.motivo_atraso ? ` · ${x.motivo_atraso}` : ' · sem motivo'}{x.obs_atraso ? ` (${x.obs_atraso})` : ''}
        </p>
      ))}
      {e.proxima && podeEscrever && (
        <button className="btn-ok mt-3 w-full" disabled={salvando} onClick={aoConcluir}>
          {salvando ? 'Salvando…' : `✓ Concluir ${e.proxima.operacao}`}
        </button>
      )}
    </div>
  )
}
