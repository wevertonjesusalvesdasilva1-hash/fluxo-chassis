import { useEffect, useState } from 'react'
import { TopoAzul } from '../componentes/TopoAzul'
import { dataHora } from '../componentes/ui'
import { erroTexto, sb } from '../supabase'

/** Mais → Registro de erros (administrador): falhas de carga, de envio e erros de tela, de todos os aparelhos. */
export default function Erros() {
  const [lista, setLista] = useState<{ id: number; em: string; contexto: string | null; mensagem: string | null; pagina: string | null; navegador: string | null }[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  async function carregar() {
    setErro(null)
    const { data, error } = await sb.from('cal_erros_app').select('id,em,contexto,mensagem,pagina,navegador').order('em', { ascending: false }).limit(300)
    if (error) return setErro(/cal_erros_app|relation|schema cache/i.test(error.message) ? 'Falta rodar a migração 7 no Supabase para guardar o registro de erros.' : erroTexto(error))
    setLista(data ?? [])
  }
  useEffect(() => { carregar() }, [])
  return (
    <div className="space-y-3">
      <TopoAzul titulo="Registro de erros" direita={<button className="min-h-10 rounded-xl border border-white/35 bg-white/14 px-3 text-[14px] font-bold" onClick={carregar}>Atualizar</button>} />
      {erro && <p className="rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-ambar">{erro}</p>}
      {lista && lista.length === 0 && <p className="cartao rounded-2xl p-3.5 text-[14px] text-slate-600">Nenhum erro registrado. 👍</p>}
      {lista && lista.length > 0 && (
        <ul className="cartao divide-y divide-slate-100 rounded-2xl">
          {lista.map((x) => (
            <li key={x.id} className="px-3 py-2 text-[13px]">
              <div className="flex flex-wrap justify-between gap-2"><b className="text-slate-900">{x.contexto}</b><span className="text-slate-500">{dataHora(x.em)}{x.pagina ? ` · ${x.pagina}` : ''}</span></div>
              <div className="break-words text-slate-800">{x.mensagem}</div>
              {x.navegador && <div className="truncate text-[11px] text-slate-500">{x.navegador}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
