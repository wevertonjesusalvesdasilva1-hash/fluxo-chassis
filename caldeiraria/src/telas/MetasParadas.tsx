import { useState } from 'react'
import type { useAviso } from '../componentes/ui'
import { type MetaParada, useDados } from '../dados'
import { erroTexto, sb } from '../supabase'

const PROCESSOS = [['*', 'Todos os processos'], ['TW', 'TW'], ['SAW', 'SAW'], ['RAW', 'RAW'], ['Usinagem', 'Usinagem'], ['Outros', 'Outros']] as const
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))

/** Cadastros → Metas de parada (só administrador): parada total por mês, disponibilidade e tempo médio por processo. */
export default function MetasParadas({ avisar }: { avisar: ReturnType<typeof useAviso>['avisar'] }) {
  const d = useDados()
  if (d.metasParadas == null)
    return <p className="rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-ambar">Falta rodar a migração 6 no Supabase para guardar as metas. Até lá o painel usa as metas iniciais (TW 24 h/mês, disponibilidade 88% e tempo médio ≤ 2,6 h).</p>
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600">Sem meta, o cartão do painel mostra só o valor. "Todos os processos" vale quando nenhum processo está escolhido e para os processos sem meta própria.</p>
      {PROCESSOS.map(([k, r]) => <Linha key={k} processo={k} rotulo={r} atual={d.metasParadas!.find((m) => m.processo === k)} avisar={avisar} />)}
    </div>
  )
}

function Linha({ processo, rotulo, atual, avisar }: { processo: string; rotulo: string; atual?: MetaParada; avisar: ReturnType<typeof useAviso>['avisar'] }) {
  const d = useDados()
  const [parada, setParada] = useState(atual?.parada_h_mes == null ? '' : String(atual.parada_h_mes).replace('.', ','))
  const [disp, setDisp] = useState(atual?.disponibilidade == null ? '' : String(Math.round(atual.disponibilidade * 1000) / 10).replace('.', ','))
  const [medio, setMedio] = useState(atual?.medio_h == null ? '' : String(atual.medio_h).replace('.', ','))
  const [salvando, setSalvando] = useState(false)
  async function salvar() {
    const p = num(parada), dp = num(disp), m = num(medio)
    if ([p, dp, m].some((x) => x != null && (!Number.isFinite(x) || x < 0)) || (dp != null && (dp <= 0 || dp > 100))) return avisar({ texto: 'Confira os números', tom: 'erro' })
    setSalvando(true)
    const { error } = await sb.from('cal_metas_paradas').upsert({ processo, parada_h_mes: p, disponibilidade: dp == null ? null : dp / 100, medio_h: m, updated_at: new Date().toISOString() }, { onConflict: 'processo' })
    setSalvando(false)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    await d.recarregar(['painel'])
    avisar({ texto: `Meta de ${rotulo} salva`, tom: 'ok' })
  }
  return (
    <div className="cartao flex flex-wrap items-end gap-2 rounded-2xl p-3">
      <div className="w-full text-[15px] font-bold text-slate-900 tab:w-40">{rotulo}</div>
      <label className="w-28"><span className="rotulo">Parada (h/mês)</span><input className="campo" inputMode="decimal" value={parada} onChange={(e) => setParada(e.target.value)} placeholder="—" /></label>
      <label className="w-28"><span className="rotulo">Disponib. (%)</span><input className="campo" inputMode="decimal" value={disp} onChange={(e) => setDisp(e.target.value)} placeholder="—" /></label>
      <label className="w-28"><span className="rotulo">Médio (h)</span><input className="campo" inputMode="decimal" value={medio} onChange={(e) => setMedio(e.target.value)} placeholder="—" /></label>
      <button className="btn-pri" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar'}</button>
    </div>
  )
}
