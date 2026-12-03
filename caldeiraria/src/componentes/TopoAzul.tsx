import type { ReactNode } from 'react'
import { Atualizado, dataBR, hora } from './ui'
import { useDados } from '../dados'

/** Topo azul fixo das abas (mesmo padrão do Turno): turno · data · hora + KOMATSU, título e o que vier embaixo. */
export function TopoAzul({ titulo, direita, children }: { titulo: ReactNode; direita?: ReactNode; children?: ReactNode }) {
  const d = useDados()
  return (
    <div className="sticky top-0 z-20 -mx-4 -mt-5 bg-marinho px-4 pt-2 pb-2.5 text-white shadow-[0_2px_8px_rgba(15,23,42,0.10)] lg:static lg:mx-0 lg:mt-0 lg:rounded-2xl">
      <div className="flex items-center justify-between gap-2 text-[13px] leading-4 text-white/85">
        <span className="min-w-0 whitespace-nowrap">{d.turnoAtual.turno === 'DIA' ? 'Dia' : 'Noite'} · {dataBR(d.turnoAtual.data)} · <b className="tabular-nums text-white">{hora(d.agora)}</b></span>
        <span className="ml-auto shrink-0 text-[12px]"><Atualizado em={d.atualizadoEm} aoVivo={d.aoVivo} claro /></span>
        <img src="/assets/komatsu.webp" alt="Komatsu" className="h-2.5 w-auto shrink-0 brightness-0 invert" />
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <h1 className="min-w-0 text-[22px] leading-7 font-extrabold">{titulo}</h1>
        {direita}
      </div>
      {children}
    </div>
  )
}

/** Botão de célula no azul (fundo branco translúcido + quadradinho ▼), como no Turno. */
export function BotaoCelula({ nome, aoTocar }: { nome: string; aoTocar: () => void }) {
  return (
    <button onClick={aoTocar} aria-label={`Célula: ${nome}. Tocar para trocar`}
      className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-white/35 bg-white/14 py-1 pr-1 pl-3 shadow-[0_1px_3px_rgba(0,0,0,0.18)] active:bg-white/20">
      <span className="min-w-0 flex-1 truncate text-left text-[17px] leading-6 font-extrabold">{nome}</span>
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-sm text-marinho" aria-hidden>▼</span>
    </button>
  )
}

/** Números de resumo dentro do azul (blocos claros; "alerta" fica vermelho). */
export function ResumoAzul({ itens }: { itens: { valor: ReactNode; rotulo: string; alerta?: boolean }[] }) {
  return (
    <div className="mt-1.5 grid gap-1.5 text-center" style={{ gridTemplateColumns: `repeat(${itens.length}, minmax(0, 1fr))` }}>
      {itens.map((x) => (
        <div key={x.rotulo} className={`rounded-xl px-1 py-1 ${x.alerta ? 'bg-[#E24B4A]' : 'bg-white/12'}`}>
          <div className="text-[20px] leading-6 font-extrabold tabular-nums">{x.valor}</div>
          <div className="text-[12px] leading-4 text-white/90">{x.rotulo}</div>
        </div>
      ))}
    </div>
  )
}
