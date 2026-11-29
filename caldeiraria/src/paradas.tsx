// Registrar e encerrar parada, usado na tela Paradas e direto no cartão do Replan.
import { useState } from 'react'
import { type EstadoPeca, obsComSerie } from './calculo'
import { Modal } from './componentes/ui'
import { erroTexto, sb } from './supabase'

export const MOTIVOS = [
  'Falta de material', 'Máquina/manutenção', 'Arame/gás', 'Aguardando ponte',
  'Qualidade/retrabalho', 'Sem operador', 'Setup/troca de modelo', 'Outro',
] as const

/** Grava a parada. Sem a migração 4 (coluna serie), a série vai na frente da observação. */
export async function registrarParada(p: {
  celula_id: string
  posto_id: string | null
  motivo: string
  obs: string | null
  serie: string | null
  peca: string | null
}): Promise<string | null> {
  const base = { celula_id: p.celula_id, posto_id: p.posto_id, motivo: p.motivo }
  let { error } = await sb.from('cal_paradas').insert(
    p.serie ? { ...base, obs: p.obs, serie: p.serie, peca: p.peca } : { ...base, obs: p.obs })
  if (error && p.serie && /serie|peca|column/i.test(error.message))
    ({ error } = await sb.from('cal_paradas').insert({ ...base, obs: obsComSerie(p.serie, p.peca, p.obs) }))
  return error ? erroTexto(error) : null
}

export async function encerrarParada(id: string): Promise<string | null> {
  const { error } = await sb.from('cal_paradas').update({ fim: new Date().toISOString() }).eq('id', id)
  return error ? erroTexto(error) : null
}

/** Janela para parar a peça direto do cartão: motivo + o que falta. */
export function PararPeca({ e, aoFechar, aoSalvar }: {
  e: EstadoPeca
  aoFechar: () => void
  aoSalvar: (motivo: string, obs: string) => Promise<void>
}) {
  const [motivo, setMotivo] = useState<string | null>(null)
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)
  const material = motivo === 'Falta de material'
  const pode = !!motivo && (!material || obs.trim().length > 1)
  return (
    <Modal titulo={`Parar ${e.peca.serie}`} aoFechar={aoFechar}>
      <p className="mb-3 text-[15px] text-slate-600">{e.peca.modelo} · {e.peca.peca}{e.proxima ? ` · em ${e.proxima.operacao}` : ''}</p>
      <div className="grid grid-cols-2 gap-2">
        {MOTIVOS.map((m) => (
          <button key={m} onClick={() => setMotivo(m)}
            className={`${motivo === m ? 'chip-on' : 'chip-off'} justify-center text-center ${m === 'Falta de material' ? 'col-span-2' : ''}`}>{m}</button>
        ))}
      </div>
      <label className="rotulo mt-4" htmlFor="obs-parar">{material ? 'O que falta?' : 'Observação (opcional)'}</label>
      <input id="obs-parar" className="campo" value={obs} onChange={(x) => setObs(x.target.value)} maxLength={300}
        placeholder={material ? 'Ex.: Scase, chapa 12,7, kit de fixação' : ''} />
      {material && obs.trim().length < 2 && <p className="mt-1 text-sm text-ambar">Diga o que falta.</p>}
      <button className="btn-alerta mt-4 w-full text-base" disabled={!pode || salvando}
        onClick={async () => { setSalvando(true); await aoSalvar(motivo!, obs.trim()); setSalvando(false) }}>
        {salvando ? 'Salvando…' : '⏸ Registrar parada'}
      </button>
    </Modal>
  )
}
