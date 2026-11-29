// "Soldando acima do tempo padrão?": o contra-mestre informa quanto o operador está levando na etapa
// e o app compara com o tempo padrão.
import { useState } from 'react'
import type { EstadoPeca, TempoPadrao } from './calculo'
import { duracao, Modal } from './componentes/ui'
import type { TempoInformado } from './dados'
import { erroTexto, sb } from './supabase'

/** Diferença entre o informado e o padrão: minutos a mais e percentual. */
export function comparar(minutos: number, padrao: number | null) {
  if (!padrao) return null
  const dif = minutos - padrao
  return { dif, pct: dif / padrao }
}

export function TextoComparacao({ t }: { t: Pick<TempoInformado, 'minutos' | 'minutos_padrao' | 'operacao'> }) {
  const c = comparar(t.minutos, t.minutos_padrao)
  const acima = !!c && c.dif > 0
  return (
    <span className={acima ? 'font-semibold text-vermelho' : 'text-verde'}>
      ⏱ {t.operacao}: levando {duracao(t.minutos)}
      {c ? ` · padrão ${duracao(t.minutos_padrao!)} · ${acima ? '+' : ''}${Math.round(c.pct * 100)}%` : ''}
    </span>
  )
}

export function InformarTempo({ e, etapa, aoFechar, aoSalvar }: {
  e: EstadoPeca
  etapa: TempoPadrao
  aoFechar: () => void
  aoSalvar: (texto: string) => void
}) {
  const [h, setH] = useState('')
  const [m, setM] = useState('')
  const [obs, setObs] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const minutos = (Number(h.replace(',', '.')) || 0) * 60 + (Number(m) || 0)
  const c = minutos > 0 ? comparar(minutos, etapa.minutos) : null

  async function salvar() {
    setSalvando(true)
    setErro(null)
    const { error } = await sb.from('cal_tempos_informados').insert({
      serie: e.peca.serie, celula_id: e.peca.celula_id, peca: e.peca.peca, etapa: etapa.etapa, operacao: etapa.operacao,
      minutos: Math.round(minutos * 10) / 10, minutos_padrao: etapa.minutos, obs: obs.trim() || null,
    })
    setSalvando(false)
    if (error)
      return setErro(/cal_tempos_informados|relation|schema cache/i.test(error.message)
        ? 'Falta rodar a migração 5 no Supabase para guardar este tempo.'
        : erroTexto(error))
    aoSalvar(`${etapa.operacao} da ${e.peca.serie}: ${duracao(minutos)}${c ? ` (${c.dif > 0 ? '+' : ''}${Math.round(c.pct * 100)}% do padrão)` : ''}`)
  }

  return (
    <Modal titulo={`Tempo do ${etapa.operacao}`} aoFechar={aoFechar}>
      <p className="text-[15px] text-slate-600">{e.peca.serie} · {e.peca.modelo} · {e.peca.peca}</p>
      <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[15px]">
        Tempo padrão do <b>{etapa.operacao}</b>: <b>{etapa.minutos ? duracao(etapa.minutos) : 'sem tempo padrão'}</b>
      </p>
      <div className="mt-4">
        <div className="rotulo">Quanto tempo o operador está levando (ou vai levar) nesta etapa?</div>
        <div className="flex items-center gap-2">
          <input className="campo w-24 text-center text-xl font-bold" inputMode="decimal" placeholder="0" value={h}
            onChange={(x) => setH(x.target.value.replace(/[^\d,.]/g, ''))} aria-label="Horas" />
          <span className="text-slate-600">h</span>
          <input className="campo w-24 text-center text-xl font-bold" inputMode="numeric" placeholder="0" value={m}
            onChange={(x) => setM(x.target.value.replace(/\D/g, '').slice(0, 2))} aria-label="Minutos" />
          <span className="text-slate-600">min</span>
        </div>
      </div>
      {c && (
        <p className={`mt-3 rounded-xl px-3 py-2 text-[15px] font-semibold ${c.dif > 0 ? 'bg-red-50 text-vermelho' : 'bg-green-50 text-verde'}`}>
          {c.dif > 0
            ? `${duracao(c.dif)} acima do padrão (+${Math.round(c.pct * 100)}%)`
            : `Dentro do padrão (${Math.round(c.pct * 100)}%)`}
        </p>
      )}
      <label className="rotulo mt-4" htmlFor="obs-tempo">Por quê? (opcional)</label>
      <input id="obs-tempo" className="campo" value={obs} onChange={(x) => setObs(x.target.value)} maxLength={300}
        placeholder="Ex.: operador novo, peça com retrabalho, máquina lenta" />
      {erro && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-ambar">{erro}</p>}
      <button className="btn-pri mt-4 w-full text-base" disabled={minutos <= 0 || salvando} onClick={salvar}>
        {salvando ? 'Salvando…' : 'Informar tempo'}
      </button>
    </Modal>
  )
}
