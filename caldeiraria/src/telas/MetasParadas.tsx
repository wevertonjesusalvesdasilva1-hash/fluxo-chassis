import { useState } from 'react'
import type { useAviso } from '../componentes/ui'
import { type MetaParada, useDados } from '../dados'
import { PARAMETROS_PADRAO } from '../kuraire'
import { erroTexto, sb } from '../supabase'

const PROCESSOS = [['*', 'Todos os processos'], ['TW', 'TW'], ['SAW', 'SAW'], ['RAW', 'RAW'], ['Usinagem', 'Usinagem'], ['Outros', 'Outros']] as const
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))

/** Cadastros → Metas de parada (só administrador): parada total por mês, disponibilidade e tempo médio por processo. */
export default function MetasParadas({ avisar }: { avisar: ReturnType<typeof useAviso>['avisar'] }) {
  return (
    <div className="space-y-5">
      <section><h2 className="mb-2 text-lg font-semibold text-marinho">Metas de parada</h2><MetasDeParada avisar={avisar} /></section>
      <section><h2 className="mb-2 text-lg font-semibold text-marinho">Parâmetros do fixador de kuraire</h2><ParametrosKuraireForm avisar={avisar} /></section>
    </div>
  )
}

function ParametrosKuraireForm({ avisar }: { avisar: ReturnType<typeof useAviso>['avisar'] }) {
  const d = useDados()
  const p = d.kuraireParametros ?? PARAMETROS_PADRAO
  const [v, setV] = useState({
    min_validos: String(p.min_validos), tolerancia: String(Math.round(p.tolerancia * 100)), mesmo_lado: String(Math.round(p.mesmo_lado * 100)),
    dias: String(p.dias), faixa_min: String(Math.round(p.faixa_min * 100)), faixa_max: String(Math.round(p.faixa_max * 100)),
  })
  const [salvando, setSalvando] = useState(false)
  if (d.kuraireParametros == null)
    return <p className="rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-ambar">Falta rodar a migração 7 no Supabase para mudar os parâmetros. Até lá valem os padrões: 8 válidos, ±10%, 70% do mesmo lado, 30 dias, faixa 30–300%.</p>
  const campo = (k: keyof typeof v, rotulo: string, sufixo: string) => (
    <label className="w-32"><span className="rotulo">{rotulo}</span>
      <span className="flex items-center gap-1"><input className="campo" inputMode="numeric" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '') })} />{sufixo}</span>
    </label>
  )
  async function salvar() {
    const n = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x)])) as Record<keyof typeof v, number>
    if (Object.values(n).some((x) => !Number.isFinite(x) || x <= 0) || n.faixa_min >= 100 || n.faixa_max <= 100 || n.tolerancia >= 100 || n.mesmo_lado > 100 || n.dias > 120)
      return avisar({ texto: 'Confira os números', tom: 'erro' })
    setSalvando(true)
    const { error } = await sb.from('cal_kuraire_parametros').update({
      min_validos: n.min_validos, tolerancia: n.tolerancia / 100, mesmo_lado: n.mesmo_lado / 100, dias: n.dias,
      faixa_min: n.faixa_min / 100, faixa_max: n.faixa_max / 100, updated_at: new Date().toISOString(),
    }).eq('id', 1)
    setSalvando(false)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    await d.recarregar(['kuraire'])
    avisar({ texto: 'Parâmetros do fixador salvos', tom: 'ok' })
  }
  return (
    <div className="cartao flex flex-wrap items-end gap-3 rounded-2xl p-3">
      {campo('min_validos', 'Mínimo de válidos', '')}
      {campo('tolerancia', 'Tolerância', '%')}
      {campo('mesmo_lado', 'Mesmo lado', '%')}
      {campo('dias', 'Últimos', 'dias')}
      {campo('faixa_min', 'Válido de', '%')}
      {campo('faixa_max', 'até', '%')}
      <button className="btn-pri" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar'}</button>
    </div>
  )
}

function MetasDeParada({ avisar }: { avisar: ReturnType<typeof useAviso>['avisar'] }) {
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
