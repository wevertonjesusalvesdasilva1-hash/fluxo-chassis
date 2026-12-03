import { useEffect, useState, type ReactNode } from 'react'
import type { Cor, Situacao } from '../calculo'

export const pct = (v: number | null | undefined, casas = 0) =>
  v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: casas, minimumFractionDigits: casas })}%`

export const horas = (v: number | null | undefined, casas = 1) =>
  v == null || !Number.isFinite(v) ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: casas, minimumFractionDigits: casas })} h`

export const dataBR = (iso: string | null | undefined) => {
  if (!iso) return '—'
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}${a !== String(new Date().getFullYear()) ? `/${a.slice(2)}` : ''}`
}

const fmtHora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
const fmtDataHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})
export const hora = (iso: string | Date) => fmtHora.format(typeof iso === 'string' ? new Date(iso) : iso)
export const dataHora = (iso: string | Date) => fmtDataHora.format(typeof iso === 'string' ? new Date(iso) : iso)

export function duracao(min: number): string {
  const m = Math.max(0, Math.round(min))
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

export const corClasse: Record<Cor, { texto: string; barra: string; fundo: string }> = {
  verde: { texto: 'text-verde', barra: 'bg-verde', fundo: 'bg-verde/10' },
  amarelo: { texto: 'text-ambar', barra: 'bg-ambar', fundo: 'bg-ambar/10' },
  vermelho: { texto: 'text-vermelho', barra: 'bg-vermelho', fundo: 'bg-vermelho/10' },
  neutro: { texto: 'text-slate-500', barra: 'bg-slate-300', fundo: 'bg-slate-100' },
}

/** Barra de performance com a marca da meta. */
export function Barra({ valor, cor, meta }: { valor: number | null; cor: Cor; meta: number }) {
  const max = 1.2
  const w = valor == null ? 0 : Math.min(valor, max) / max
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-2.5 w-full min-w-20 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        <div className={`h-full rounded-full ${corClasse[cor].barra}`} style={{ width: `${w * 100}%` }} />
        <div className="absolute inset-y-0 w-0.5 bg-marinho/60" style={{ left: `${(meta / max) * 100}%` }} />
      </div>
      <span className={`w-12 shrink-0 text-right text-sm font-semibold tabular-nums ${corClasse[cor].texto}`}>{pct(valor)}</span>
    </div>
  )
}

export const situacaoInfo: Record<Situacao, { rotulo: string; classe: string }> = {
  entregue: { rotulo: 'Entregue', classe: 'bg-verde/12 text-verde border-verde/30' },
  andamento: { rotulo: 'Em andamento', classe: 'bg-azul/10 text-azul border-azul/30' },
  pendente: { rotulo: 'Pendente', classe: 'bg-slate-100 text-slate-600 border-slate-200' },
  atrasada: { rotulo: 'Atrasada', classe: 'bg-vermelho/10 text-vermelho border-vermelho/30' },
}

export function Selo({ children, classe }: { children: ReactNode; classe: string }) {
  return <span className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${classe}`}>{children}</span>
}

export function Cartao({ titulo, valor, detalhe, tom }: { titulo: string; valor: ReactNode; detalhe?: ReactNode; tom?: Cor }) {
  return (
    <div className="cartao p-4">
      <div className="text-sm font-medium text-slate-500">{titulo}</div>
      <div className={`mt-1 text-3xl font-semibold tracking-tight tabular-nums ${tom ? corClasse[tom].texto : 'text-marinho'}`}>{valor}</div>
      {detalhe && <div className="mt-1 text-sm text-slate-500">{detalhe}</div>}
    </div>
  )
}

export function Vazio({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{children}</p>
}

/** Aviso curto no rodapé, com ação opcional (ex.: Desfazer). */
export function useAviso() {
  const [aviso, setAviso] = useState<{ texto: string; tom: 'ok' | 'erro'; acao?: { rotulo: string; fazer: () => void } } | null>(null)
  useEffect(() => {
    if (!aviso) return
    const t = window.setTimeout(() => setAviso(null), aviso.acao ? 10000 : 4000)
    return () => window.clearTimeout(t)
  }, [aviso])
  const el = aviso ? (
    <div role="status" className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-50 flex justify-center px-4 lg:bottom-6">
      <div className={`flex max-w-lg items-center gap-3 rounded-xl px-4 py-3 text-[15px] text-white shadow-lg ${aviso.tom === 'ok' ? 'bg-marinho' : 'bg-vermelho'}`}>
        <span>{aviso.texto}</span>
        {aviso.acao && (
          <button className="min-h-10 rounded-lg px-3 font-semibold underline underline-offset-2" onClick={() => { aviso.acao!.fazer(); setAviso(null) }}>
            {aviso.acao.rotulo}
          </button>
        )}
      </div>
    </div>
  ) : null
  return { aviso: el, avisar: setAviso }
}

export function Modal({ titulo, aoFechar, children }: { titulo: string; aoFechar: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [aoFechar])
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onClick={aoFechar}>
      <div
        role="dialog" aria-modal="true" aria-label={titulo}
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-marinho">{titulo}</h2>
          <button className="btn-sec min-h-10 px-3" onClick={aoFechar} aria-label="Fechar">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** "atualizado há 12 s" (conta sozinho; verde quando o tempo real está ligado). */
export function Atualizado({ em, aoVivo, claro }: { em: number; aoVivo: boolean; claro?: boolean }) {
  const [, tic] = useState(0)
  useEffect(() => { const t = window.setInterval(() => tic((x) => x + 1), 5000); return () => window.clearInterval(t) }, [])
  if (!em) return null
  const s = Math.max(0, Math.round((Date.now() - em) / 1000))
  const txt = s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h`
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" title={aoVivo ? 'Tempo real ligado' : 'Atualiza a cada 15 s'}>
      <span className={`h-1.5 w-1.5 rounded-full ${aoVivo ? 'bg-[#4ADE80]' : 'bg-komatsu'}`} aria-hidden />
      <span className={`text-[11px] ${claro ? 'text-white/85' : 'text-slate-600'}`}>atualizado há {txt}</span>
    </span>
  )
}
