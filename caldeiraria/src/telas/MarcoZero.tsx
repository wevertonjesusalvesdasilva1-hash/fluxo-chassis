import { useMemo, useState } from 'react'
import { estadoDaPeca, indexarConcluidas, pecasDaTripa } from '../calculo'
import { TopoAzul } from '../componentes/TopoAzul'
import { dataBR, dataHora } from '../componentes/ui'
import { useDados } from '../dados'
import { erroTexto, sb } from '../supabase'

/**
 * Mais → Marco zero (administrador): marca todas as peças atrasadas como OK para recomeçar a contagem.
 * Não cria apontamento (não soma horas no placar) e grava só na tabela cal_marco_zero. "Desfazer" apaga essa lista.
 */
export default function MarcoZero() {
  const d = useDados()
  const [ocupado, setOcupado] = useState(false)
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null)
  const [confirmar, setConfirmar] = useState<'marcar' | 'desfazer' | null>(null)

  // todas as séries carregadas (na tripa e fora dela): peças com line-on vencido e ainda não entregues
  const atrasadas = useMemo(() => {
    const concl = indexarConcluidas(d.apontamentos)
    const series = d.series.filter((s) => s.na_tripa != null)
    return pecasDaTripa(series, d.tempos).map((p) => estadoDaPeca(p, concl, d.hoje, d.marco)).filter((e) => e.situacao === 'atrasada')
  }, [d.apontamentos, d.series, d.tempos, d.hoje, d.marco])

  const porCelula = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of atrasadas) m.set(e.peca.celula_id, (m.get(e.peca.celula_id) ?? 0) + 1)
    return [...m.entries()].map(([id, n]) => ({ nome: d.mapaCelulas.get(id)?.nome ?? '—', n })).sort((a, b) => b.n - a.n)
  }, [atrasadas, d.mapaCelulas])

  const marcadas = d.marcoZero ?? []
  const ultimo = marcadas.length ? marcadas[marcadas.length - 1].em : null

  async function marcar() {
    setOcupado(true); setMsg(null)
    const linhas = atrasadas.map((e) => ({ serie: e.peca.serie, celula_id: e.peca.celula_id, peca: e.peca.peca, line_on: e.peca.lineOn }))
    let erro: string | null = null
    for (let i = 0; i < linhas.length && !erro; i += 500) {
      const { error } = await sb.from('cal_marco_zero').upsert(linhas.slice(i, i + 500), { onConflict: 'serie,celula_id,peca', ignoreDuplicates: true })
      if (error) erro = erroTexto(error)
    }
    await d.recarregar(['marco'])
    setOcupado(false); setConfirmar(null)
    setMsg(erro ? { texto: erro, erro: true } : { texto: `✓ ${linhas.length} peça${linhas.length === 1 ? '' : 's'} marcada${linhas.length === 1 ? '' : 's'} como OK.` })
  }

  async function desfazer() {
    setOcupado(true); setMsg(null)
    const { error } = await sb.from('cal_marco_zero').delete().not('id', 'is', null)
    await d.recarregar(['marco'])
    setOcupado(false); setConfirmar(null)
    setMsg(error ? { texto: erroTexto(error), erro: true } : { texto: '✓ Marco zero desfeito. As peças voltaram a aparecer como estavam.' })
  }

  return (
    <div className="space-y-3">
      <TopoAzul titulo="Marco zero" />
      {d.marcoZero === null && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-ambar">Falta rodar a migração 9 (marco zero) no Supabase para usar esta tela.</p>
      )}
      {msg && <p className={`rounded-xl px-4 py-3 text-[15px] font-semibold ${msg.erro ? 'bg-red-50 text-vermelho' : 'bg-emerald-50 text-emerald-800'}`}>{msg.texto}</p>}

      <section className="cartao space-y-2 rounded-2xl p-4">
        <h2 className="text-[17px] font-extrabold text-slate-900">Marcar atrasadas como OK</h2>
        <p className="text-[14px] leading-snug text-slate-600">
          Todas as peças com o line-on vencido e ainda não concluídas, em todas as células, passam a aparecer como <b>OK (marco zero)</b>.
          O relógio do atraso das etapas também recomeça a contar a partir do marco.
          Não cria apontamento: o feito, o placar e a competição não mudam. Dá para desfazer depois.
        </p>
        <p className="text-[15px] text-slate-900">Atrasadas agora: <b className="text-[20px]" data-testid="qtd-atrasadas">{atrasadas.length}</b></p>
        {porCelula.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 text-[13px]">
            {porCelula.map((c) => <li key={c.nome} className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">{c.nome}: <b>{c.n}</b></li>)}
          </ul>
        )}
        {confirmar === 'marcar' ? (
          <div className="space-y-2 rounded-xl bg-amber-50 p-3">
            <p className="text-[14px] font-semibold text-slate-900">Marcar {atrasadas.length} peça{atrasadas.length === 1 ? '' : 's'} como OK em todo o aplicativo?</p>
            <div className="flex gap-2">
              <button className="btn-ok min-h-11 flex-1" disabled={ocupado} onClick={marcar}>{ocupado ? 'Marcando…' : 'Sim, marcar'}</button>
              <button className="btn-sec min-h-11 flex-1" disabled={ocupado} onClick={() => setConfirmar(null)}>Cancelar</button>
            </div>
          </div>
        ) : (
          <button className="btn-ok min-h-12 w-full" disabled={!atrasadas.length || d.marcoZero === null || ocupado} onClick={() => setConfirmar('marcar')}>
            🏁 Marcar {atrasadas.length} atrasada{atrasadas.length === 1 ? '' : 's'} como OK
          </button>
        )}
      </section>

      <section className="cartao space-y-2 rounded-2xl p-4">
        <h2 className="text-[17px] font-extrabold text-slate-900">Marco zero atual</h2>
        {marcadas.length ? (
          <>
            <p className="text-[14px] text-slate-700"><b data-testid="qtd-marcadas">{marcadas.length}</b> peça{marcadas.length === 1 ? '' : 's'} marcada{marcadas.length === 1 ? '' : 's'} como OK · último em {dataHora(ultimo!)}</p>
            <details className="text-[13px] text-slate-600">
              <summary className="cursor-pointer font-semibold text-marinho">Ver a lista</summary>
              <ul className="mt-1 max-h-64 overflow-auto">
                {marcadas.map((m) => (
                  <li key={m.id}>{m.serie} · {m.peca} · {d.mapaCelulas.get(m.celula_id)?.nome ?? '—'}{m.line_on ? ` · line-on ${dataBR(m.line_on)}` : ''}</li>
                ))}
              </ul>
            </details>
            {confirmar === 'desfazer' ? (
              <div className="space-y-2 rounded-xl bg-amber-50 p-3">
                <p className="text-[14px] font-semibold text-slate-900">Desfazer o marco zero? As {marcadas.length} peças voltam a aparecer como estavam (atrasadas, se ainda não foram feitas).</p>
                <div className="flex gap-2">
                  <button className="btn min-h-11 flex-1 bg-vermelho text-white" disabled={ocupado} onClick={desfazer}>{ocupado ? 'Desfazendo…' : 'Sim, desfazer'}</button>
                  <button className="btn-sec min-h-11 flex-1" disabled={ocupado} onClick={() => setConfirmar(null)}>Cancelar</button>
                </div>
              </div>
            ) : (
              <button className="btn-perigo min-h-12 w-full" disabled={ocupado} onClick={() => setConfirmar('desfazer')}>↩️ Desfazer marco zero</button>
            )}
          </>
        ) : (
          <p className="text-[14px] text-slate-600">Nenhuma peça marcada.</p>
        )}
      </section>
    </div>
  )
}
