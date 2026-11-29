import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { minutosParados } from '../calculo'
import { postosDaCelula, useCelulaEscolhida } from '../chao'
import { EscolhaCelula } from '../componentes/EscolhaCelula'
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
  const abertas = d.paradas.filter((p) => !p.fim && p.celula_id === celulaId).sort((x, y) => x.inicio.localeCompare(y.inicio))
  const outrasAbertas = d.paradas.filter((p) => !p.fim && p.celula_id !== celulaId).length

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
  }

  return (
    <div className="space-y-5">
      <EscolhaCelula celulaId={celulaId} minhas={minhas} todas={todas} aoEscolher={(id) => { setCelulaId(id); setPostoId(null) }} />

      <section aria-label="Paradas abertas">
        <h1 className="mb-2 text-xl font-semibold text-marinho">Paradas abertas</h1>
        {abertas.length === 0 ? (
          <Vazio>Nenhuma parada aberta nesta célula.{outrasAbertas ? ` (${outrasAbertas} em outras células)` : ''}</Vazio>
        ) : (
          <div className="space-y-2">
            {abertas.map((p) => (
              <div key={p.id} className="cartao flex items-center justify-between gap-3 border-vermelho/30 px-4 py-3">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800">{p.posto_id ? d.mapaPostos.get(p.posto_id)?.nome : 'Célula inteira'}</div>
                  <div className="text-sm text-slate-500">{p.motivo} · desde {hora(p.inicio)}{p.obs ? ` · ${p.obs}` : ''}</div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-lg font-semibold tabular-nums text-vermelho">{duracao(minutosParados(p, d.agora))}</span>
                  {a.podeEscrever && <button className="btn-pri" onClick={() => encerrar(p.id)}>Encerrar</button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {a.podeEscrever && (
        <section className="cartao space-y-4 p-4" aria-label="Nova parada">
          <h2 className="text-lg font-semibold text-marinho">Registrar parada</h2>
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
            <input id="obs-parada" className="campo" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300} />
          </div>
          <button className="btn-alerta w-full" disabled={!motivo || salvando} onClick={registrar}>
            {salvando ? 'Salvando…' : 'Registrar parada'}
          </button>
        </section>
      )}
      {aviso}
    </div>
  )
}
