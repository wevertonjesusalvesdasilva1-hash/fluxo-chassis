import type { Serie } from '../calculo'

/** Ordem das famílias de máquina (como as abas da planilha). */
export const FAMILIAS = ['PC', 'BULLDOZER', 'WA', 'GD'] as const

/** Família de máquina de cada série (PC, BULLDOZER, WA, GD). */
export function familiaDasSeries(series: Pick<Serie, 'serie' | 'familia_maquina'>[]): Map<string, string> {
  return new Map(series.map((s) => [s.serie, s.familia_maquina ?? '']))
}

/** "Grupo de peças": botões por máquina, lado a lado, com a quantidade de cada uma. */
export function GrupoPecas({ valor, aoMudar, contagem, total }: {
  valor: string | null
  aoMudar: (f: string | null) => void
  contagem: Map<string, number>
  total: number
}) {
  const familias = [...FAMILIAS.filter((f) => contagem.has(f)), ...[...contagem.keys()].filter((f) => f && !(FAMILIAS as readonly string[]).includes(f))]
  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold tracking-wide text-slate-500 uppercase">Grupo de peças</div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Grupo de peças">
        <button className={`${!valor ? 'chip-on' : 'chip-off'} min-h-11 shrink-0 rounded-xl`} onClick={() => aoMudar(null)}>
          Todas <span className="ml-1.5 opacity-60">({total})</span>
        </button>
        {familias.map((f) => (
          <button key={f} className={`${valor === f ? 'chip-on' : 'chip-off'} min-h-11 shrink-0 rounded-xl font-semibold`} onClick={() => aoMudar(valor === f ? null : f)}>
            {f === 'BULLDOZER' ? 'Bulldozer' : f} <span className="ml-1.5 font-normal opacity-60">({contagem.get(f) ?? 0})</span>
          </button>
        ))}
      </div>
    </div>
  )
}
