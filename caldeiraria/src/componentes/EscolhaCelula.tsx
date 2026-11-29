import { useState } from 'react'
import type { CelulaRow } from '../dados'

/** Chips das células do contra-mestre; "Outras" abre a lista completa. */
export function EscolhaCelula({ celulaId, minhas, todas, aoEscolher }: {
  celulaId: string | null
  minhas: CelulaRow[]
  todas: CelulaRow[]
  aoEscolher: (id: string) => void
}) {
  const [abrir, setAbrir] = useState(false)
  const base = minhas.length ? minhas : todas
  const atual = todas.find((c) => c.id === celulaId)
  const lista = abrir ? todas : base.some((c) => c.id === celulaId) ? base : atual ? [atual, ...base] : base
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Célula">
      {lista.map((c) => (
        <button key={c.id} className={c.id === celulaId ? 'chip-on shrink-0' : 'chip-off shrink-0'} onClick={() => { aoEscolher(c.id); setAbrir(false) }}>
          {c.nome}
        </button>
      ))}
      {!abrir && todas.length > lista.length && (
        <button className="chip-off shrink-0 text-slate-500" onClick={() => setAbrir(true)}>Outras…</button>
      )}
    </div>
  )
}
