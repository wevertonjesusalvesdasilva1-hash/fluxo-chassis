import { useState } from 'react'
import type { EstadoPeca } from '../calculo'
import { useDados } from '../dados'
import { erroTexto, sb } from '../supabase'
import { dataHora, Modal } from './ui'

/** Desapontar: apaga o ok da última etapa e a peça volta para "Faltam". */
export function DesfazerOk({ e, admin, aoFechar, aoFeito }: {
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
    aoFeito(`${e.peca.serie} · ${ultima.operacao} desapontado${entregue ? ': a peça voltou para "Agora"' : ''}`)
  }

  return (
    <Modal titulo={entregue ? 'Desfazer entregue' : 'Desfazer o último ok'} aoFechar={aoFechar}>
      <p className="text-[15px] text-slate-600">{e.peca.serie} · {e.peca.modelo} · {e.peca.peca}</p>
      {ap ? (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5 text-[15px]">
          O ok do <b>{ultima.operacao}</b>{ap.em ? <> (dado {dataHora(ap.em)})</> : null} será apagado
          {entregue ? <>. A peça volta para <b>Agora</b> e as outras etapas continuam feitas.</> : <> e a peça volta para essa etapa.</>}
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
