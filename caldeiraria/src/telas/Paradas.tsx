import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { minutosParados } from '../calculo'
import { postosDaCelula, useCelulaEscolhida } from '../chao'
import { duracao, hora, useAviso, Vazio } from '../componentes/ui'
import { useDados } from '../dados'
import { useAcesso } from '../sessao'
import { erroTexto, sb } from '../supabase'

export const MOTIVOS = [
  'Falta de material', 'Máquina/manutenção', 'Arame/gás', 'Aguardando ponte',
  'Qualidade/retrabalho', 'Sem operador', 'Setup/troca de modelo', 'Outro',
] as const

export default function Paradas() {
  const d = useDados()
  const a = useAcesso()
  const { celulaId, setCelulaId, minhas, todas } = useCelulaEscolhida(d, a)
  const [params] = useSearchParams()
  const [postoId, setPostoId] = useState<string | null>(params.get('posto'))
  const [motivo, setMotivo] = useState<string | null>(null)
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)
  const { aviso, avisar } = useAviso()

  if (!celulaId) return <Vazio>Nenhuma célula cadastrada.</Vazio>
  const postos = postosDaCelula(d, celulaId)
  const minhasIds = new Set(minhas.map((c) => c.id))
  // todas as paradas abertas, de todas as células: as das minhas células primeiro, depois a mais antiga
  const abertas = d.paradas.filter((p) => !p.fim).sort((x, y) =>
    Number(minhasIds.has(y.celula_id)) - Number(minhasIds.has(x.celula_id)) || x.inicio.localeCompare(y.inicio))
  const abertasPorCelula = new Map<string, number>()
  for (const p of abertas) abertasPorCelula.set(p.celula_id, (abertasPorCelula.get(p.celula_id) ?? 0) + 1)
  const listaCelulas = [...minhas, ...todas.filter((c) => !minhasIds.has(c.id))]

  async function encerrar(id: string) {
    const { error } = await sb.from('cal_paradas').update({ fim: new Date().toISOString() }).eq('id', id)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    await d.recarregar(['paradas'])
    avisar({ texto: 'Parada encerrada', tom: 'ok' })
  }

  async function registrar() {
    if (!motivo) return
    const p = postos.find((x) => x.id === postoId)
    setSalvando(true)
    const { error } = await sb.from('cal_paradas').insert({
      celula_id: celulaId, posto_id: p?.real?.id ?? null, motivo,
      obs: [p && !p.real ? `Etapa ${p.etapa}` : '', obs.trim()].filter(Boolean).join(' · ') || null,
    })
    setSalvando(false)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    setMotivo(null)
    setObs('')
    await d.recarregar(['paradas'])
    avisar({ texto: 'Parada registrada', tom: 'ok' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Paradas</h1>

      <section aria-label="Paradas abertas">
        <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold text-marinho">
          {abertas.length > 0 && <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-vermelho" />}
          Abertas agora
          <span className={`rounded-full px-2 text-sm font-bold ${abertas.length ? 'bg-vermelho text-white' : 'bg-slate-100 text-slate-500'}`}>{abertas.length}</span>
        </h2>
        {abertas.length === 0 ? (
          <p className="rounded-2xl border border-verde/30 bg-verde/8 px-4 py-3 text-[15px] text-verde">Nenhuma parada aberta em nenhuma célula.</p>
        ) : (
          <div className="space-y-2.5">
            {abertas.map((p) => (
              <div key={p.id} className="cartao overflow-hidden rounded-2xl border-2 border-vermelho">
                <div className="flex items-center justify-between gap-3 bg-vermelho px-4 py-2 text-white">
                  <span className="text-[15px] font-extrabold uppercase">⏸ {d.mapaCelulas.get(p.celula_id)?.nome}</span>
                  <span className="text-xl font-extrabold tabular-nums">{duracao(minutosParados(p, d.agora))}</span>
                </div>
                <div className="p-4">
                  <div className="text-lg font-bold text-slate-900">{p.motivo}</div>
                  <div className="text-[15px] text-slate-600">
                    {p.posto_id ? d.mapaPostos.get(p.posto_id)?.nome : 'Célula inteira'} · desde {hora(p.inicio)}
                  </div>
                  {p.obs && <div className="mt-1 text-[15px] text-slate-700">“{p.obs}”</div>}
                  {a.podeEscrever && (
                    <button className="btn-pri mt-3 w-full text-base" onClick={() => encerrar(p.id)}>Encerrar parada (voltou a produzir)</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {a.podeEscrever && (
        <section className="cartao space-y-4 rounded-2xl p-4" aria-label="Nova parada">
          <h2 className="text-lg font-semibold text-marinho">Registrar nova parada</h2>
          <div>
            <div className="rotulo">Célula</div>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {listaCelulas.map((c) => (
                <button key={c.id} className={`${c.id === celulaId ? 'chip-on' : 'chip-off'} shrink-0`} onClick={() => { setCelulaId(c.id); setPostoId(null) }}>
                  {c.nome}
                  {abertasPorCelula.get(c.id) ? <span className="ml-2 rounded-full bg-vermelho px-1.5 text-xs font-bold text-white">{abertasPorCelula.get(c.id)}</span> : null}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="rotulo">Posto</div>
            <div className="flex flex-wrap gap-2">
              <button className={postoId === null ? 'chip-on' : 'chip-off'} onClick={() => setPostoId(null)}>Célula inteira</button>
              {postos.map((p) => (
                <button key={p.id} className={postoId === p.id ? 'chip-on' : 'chip-off'} onClick={() => setPostoId(p.id)}>{p.nome}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="rotulo">Motivo</div>
            <div className="grid grid-cols-2 gap-2">
              {MOTIVOS.map((m) => (
                <button key={m} className={`${motivo === m ? 'chip-on' : 'chip-off'} justify-center text-center`} onClick={() => setMotivo(m)}>{m}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="rotulo" htmlFor="obs-parada">Observação (opcional)</label>
            <input id="obs-parada" className="campo" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300}
              placeholder={motivo === 'Falta de material' ? 'Qual material?' : ''} />
          </div>
          <button className="btn-alerta w-full text-base" disabled={!motivo || salvando} onClick={registrar}>
            {salvando ? 'Salvando…' : 'Registrar parada'}
          </button>
        </section>
      )}
      {aviso}
    </div>
  )
}
