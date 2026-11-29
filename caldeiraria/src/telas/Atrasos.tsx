import { useMemo, useState } from 'react'
import { type Parada, serieDaParada, somarDias } from '../calculo'
import { MotivoAtraso, type Pendente } from '../conclusao'
import { dataBR, dataHora, duracao, useAviso, Vazio } from '../componentes/ui'
import { type ApontamentoRow, type TempoInformado, useDados } from '../dados'
import { TextoComparacao } from '../tempoInformado'
import { useAcesso } from '../sessao'
import { erroTexto, sb } from '../supabase'

const MATERIAL = 'Falta de material'
const SEM = 'Sem motivo'

/** Atrasos por série e por motivo (dos apontamentos) e paradas por falta de material, por célula. */
export default function Atrasos() {
  const d = useDados()
  const a = useAcesso()
  const [dias, setDias] = useState<7 | 30 | 120>(7)
  const [motivo, setMotivo] = useState<string | null>(null)
  const [cel, setCel] = useState<string | null>(null)
  const [informar, setInformar] = useState<(Pendente & { motivo?: string }) | null>(null)
  const { aviso, avisar } = useAviso()
  const desde = somarDias(d.hoje, -(dias - 1))

  const atrasos = useMemo(() => d.apontamentos.filter((x) =>
    (x.minutos_atraso ?? 0) > 0 && x.data_turno && x.data_turno >= desde && (!cel || x.celula_id === cel)),
  [d.apontamentos, desde, cel])
  const paradasMat = d.paradas.filter((p) => p.motivo === MATERIAL && p.data_turno && p.data_turno >= desde && (!cel || p.celula_id === cel))

  // horas por motivo
  const porMotivo = new Map<string, number>()
  for (const x of atrasos) porMotivo.set(x.motivo_atraso ?? SEM, (porMotivo.get(x.motivo_atraso ?? SEM) ?? 0) + (x.minutos_atraso ?? 0))
  const maxMotivo = Math.max(1, ...porMotivo.values())

  // falta de material por célula: atraso com esse motivo + paradas com esse motivo
  const mat = new Map<string, { atraso: number; parada: number; paradas: number }>()
  const soma = (c: string) => mat.get(c) ?? { atraso: 0, parada: 0, paradas: 0 }
  for (const x of atrasos) if (x.motivo_atraso === MATERIAL) {
    const c = x.celula_id
    mat.set(c, { ...soma(c), atraso: soma(c).atraso + (x.minutos_atraso ?? 0) })
  }
  for (const p of paradasMat) {
    const c = p.celula_id
    const s = soma(c)
    mat.set(c, { ...s, parada: s.parada + d.minParada(p), paradas: s.paradas + 1 })
  }
  const linhasMat = [...mat.entries()].sort((x, y) => (y[1].atraso + y[1].parada) - (x[1].atraso + x[1].parada))

  // por série
  const filtrados = atrasos.filter((x) => !motivo || (x.motivo_atraso ?? SEM) === motivo)
  const porSerie = new Map<string, { atrasos: ApontamentoRow[]; paradas: Parada[]; informados: TempoInformado[] }>()
  const grupo = (serie: string) => porSerie.get(serie) ?? (porSerie.set(serie, { atrasos: [], paradas: [], informados: [] }), porSerie.get(serie)!)
  // tempos informados pelo contra-mestre acima do padrão ("soldando acima do tempo padrão")
  if (!motivo) for (const t of d.temposInformados ?? []) {
    if (t.em.slice(0, 10) < desde || (cel && t.celula_id !== cel) || !t.minutos_padrao || t.minutos <= t.minutos_padrao) continue
    grupo(t.serie).informados.push(t)
  }
  for (const x of filtrados) grupo(x.serie).atrasos.push(x)
  // paradas ligadas a uma série (falta de material etc.), no período
  for (const p of d.paradas) {
    const sp = serieDaParada(p)
    if (!sp.serie || !p.data_turno || p.data_turno < desde || (cel && p.celula_id !== cel) || (motivo && p.motivo !== motivo)) continue
    grupo(sp.serie).paradas.push(p)
  }
  const recente = (g: { atrasos: ApontamentoRow[]; paradas: Parada[]; informados: TempoInformado[] }) =>
    Math.max(0, ...g.atrasos.map((z) => +new Date(z.em)), ...g.paradas.map((z) => +new Date(z.fim ?? d.agora)), ...g.informados.map((z) => +new Date(z.em)))
  const series = [...porSerie.entries()].sort((x, y) => recente(y[1]) - recente(x[1]))
  const serieInfo = new Map(d.series.map((s) => [s.serie, s]))
  const celulasComAtraso = d.celulas.filter((c) => d.apontamentos.some((x) => (x.minutos_atraso ?? 0) > 0 && x.celula_id === c.id))
  const semMotivo = atrasos.filter((x) => !x.motivo_atraso).length

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Atrasos</h1>
        <p className="text-slate-500">Etapas que passaram do tempo padrão e paradas de cada série, com o motivo</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {([7, 30, 120] as const).map((n) => (
          <button key={n} className={`${dias === n ? 'chip-on' : 'chip-off'} min-h-10 rounded-full text-sm`} onClick={() => setDias(n)}>
            {n === 120 ? 'Tudo' : `Últimos ${n} dias`}
          </button>
        ))}
      </div>
      {celulasComAtraso.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <button className={`${!cel ? 'chip-on' : 'chip-off'} min-h-10 shrink-0 rounded-full text-sm uppercase`} onClick={() => setCel(null)}>Todas</button>
          {celulasComAtraso.map((c) => (
            <button key={c.id} className={`${cel === c.id ? 'chip-on' : 'chip-off'} min-h-10 shrink-0 rounded-full text-sm uppercase`} onClick={() => setCel(c.id)}>{c.nome}</button>
          ))}
        </div>
      )}

      {/* falta de material em destaque */}
      <section className="cartao rounded-2xl border-ambar/40 p-4">
        <h2 className="font-semibold text-ambar">Falta de material por célula</h2>
        {linhasMat.length === 0 ? <p className="mt-1 text-sm text-slate-500">Nenhum atraso nem parada por falta de material no período.</p> : (
          <table className="tabela mt-2 [&_td]:px-2 [&_th]:px-2">
            <thead><tr><th>Célula</th><th className="text-right">Etapas</th><th className="text-right">Paradas</th><th className="text-right">Total</th></tr></thead>
            <tbody>
              {linhasMat.map(([c, v]) => (
                <tr key={c}>
                  <td className="font-medium">{d.mapaCelulas.get(c)?.nome}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">{v.atraso ? duracao(v.atraso) : '—'}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">{v.paradas ? `${duracao(v.parada)} · ${v.paradas}×` : '—'}</td>
                  <td className="text-right font-semibold whitespace-nowrap tabular-nums text-ambar">{duracao(v.atraso + v.parada)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* por motivo (toque filtra a lista) */}
      <section className="cartao rounded-2xl p-4">
        <h2 className="mb-2 font-semibold text-marinho">Tempo atrasado por motivo</h2>
        {porMotivo.size === 0 ? <p className="text-sm text-slate-500">Nenhuma etapa atrasada no período.</p> : (
          <div className="space-y-1.5">
            {[...porMotivo.entries()].sort((x, y) => y[1] - x[1]).map(([m, min]) => (
              <button key={m} onClick={() => setMotivo(motivo === m ? null : m)}
                className={`grid w-full grid-cols-[9rem_1fr_4.5rem] items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm ${motivo === m ? 'bg-slate-100' : 'hover:bg-slate-50'}`}>
                <span className={`truncate ${m === SEM ? 'text-slate-500 italic' : 'text-slate-800'}`}>{m}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <span className={`block h-full rounded-full ${m === MATERIAL ? 'bg-ambar' : m === SEM ? 'bg-slate-300' : 'bg-vermelho'}`} style={{ width: `${(min / maxMotivo) * 100}%` }} />
                </span>
                <span className="text-right font-semibold tabular-nums">{duracao(min)}</span>
              </button>
            ))}
          </div>
        )}
        {semMotivo > 0 && <p className="mt-2 text-sm text-slate-500">{semMotivo} etapa{semMotivo > 1 ? 's' : ''} atrasada{semMotivo > 1 ? 's' : ''} sem motivo: toque em "Informar" na lista.</p>}
      </section>

      {/* por série */}
      <section>
        <h2 className="mb-2 font-semibold text-marinho">Por série{motivo ? ` · ${motivo}` : ''}</h2>
        {series.length === 0 ? <Vazio>Nenhuma série atrasada{motivo ? ' com esse motivo' : ''} no período.</Vazio> : (
          <div className="space-y-2.5">
            {series.map(([serie, g]) => {
              const xs = g.atrasos
              const s = serieInfo.get(serie)
              const parado = g.paradas.reduce((t, p) => t + d.minParada(p), 0)
              const total = xs.reduce((t, x) => t + (x.minutos_atraso ?? 0), 0) + parado
              return (
                <div key={serie} className="cartao rounded-2xl p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-lg font-semibold">{serie} <span className="font-normal text-slate-500">· {s?.modelo}</span></div>
                      <div className="text-sm text-slate-500">Replan {dataBR(s?.line_on_replanejado ?? s?.line_on)}</div>
                    </div>
                    <span className="shrink-0 text-right font-semibold text-vermelho">
                      +{duracao(total)}
                      {parado > 0 && <span className="block text-xs font-medium text-slate-500">{duracao(parado)} parada</span>}
                    </span>
                  </div>
                  <div className="mt-2 divide-y divide-slate-100">
                    {g.informados.map((t) => (
                      <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span>
                          <b>{d.mapaCelulas.get(t.celula_id)?.nome}</b> · <TextoComparacao t={t} />
                          <span className="block text-slate-500">informado {dataHora(t.em)}{t.obs ? ` · ${t.obs}` : ''}</span>
                        </span>
                      </div>
                    ))}
                    {g.paradas.sort((p, q) => p.inicio.localeCompare(q.inicio)).map((p) => {
                      const sp = serieDaParada(p)
                      return (
                        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                          <span>
                            <b>{d.mapaCelulas.get(p.celula_id)?.nome}</b> · ⏸ parada · <span className="text-vermelho">{duracao(d.minParada(p))}</span>
                            {!p.fim && <span className="ml-1.5 rounded bg-vermelho px-1.5 text-xs font-bold text-white">aberta</span>}
                            <span className="block text-slate-500">{dataHora(p.inicio)}{p.fim ? ` até ${dataHora(p.fim)}` : ' · ainda parada'}</span>
                            {sp.enquanto && <span className="block text-slate-700">👷 Operador: {sp.enquanto}</span>}
                          </span>
                          <span className={`rounded-lg px-2 py-1 font-medium ${p.motivo === MATERIAL ? 'bg-ambar/12 text-ambar' : 'bg-vermelho/10 text-vermelho'}`}>
                            {p.motivo}{sp.texto ? ` · ${sp.texto}` : ''}
                          </span>
                        </div>
                      )
                    })}
                    {xs.sort((p, q) => p.em.localeCompare(q.em)).map((x) => (
                      <div key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span>
                          <b>{d.mapaCelulas.get(x.celula_id)?.nome}</b> · {x.operacao} · <span className="text-vermelho">+{duracao(x.minutos_atraso ?? 0)}</span>
                          <span className="block text-slate-500">{dataHora(x.em)} · padrão {duracao(x.minutos ?? 0)}, levou {duracao(x.minutos_reais ?? 0)}</span>
                        </span>
                        {x.motivo_atraso ? (
                          <span className={`rounded-lg px-2 py-1 font-medium ${x.motivo_atraso === MATERIAL ? 'bg-ambar/12 text-ambar' : 'bg-vermelho/10 text-vermelho'}`}>
                            {x.motivo_atraso}{x.obs_atraso ? ` · ${x.obs_atraso}` : ''}
                          </span>
                        ) : a.podeEscrever ? (
                          <button className="btn-sec min-h-10 px-3 text-sm" onClick={() => setInformar({
                            id: x.id, serie: x.serie, operacao: x.operacao ?? '', reais: x.minutos_reais ?? 0, padrao: x.minutos ?? 0,
                          })}>Informar motivo</button>
                        ) : <span className="text-slate-500 italic">sem motivo</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {informar && (
        <MotivoAtraso p={informar} aoFechar={() => setInformar(null)} aoSalvar={async (m, obs) => {
          const { error } = await sb.from('cal_apontamentos').update({ motivo_atraso: m, obs_atraso: obs || null }).eq('id', informar.id)
          if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
          setInformar(null)
          await d.recarregar(['apontamentos'])
          avisar({ texto: 'Motivo registrado', tom: 'ok' })
        }} />
      )}
      {aviso}
    </div>
  )
}

