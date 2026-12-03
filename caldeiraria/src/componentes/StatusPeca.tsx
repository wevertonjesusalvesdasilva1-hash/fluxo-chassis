// Janela "status da peça": ao tocar numa peça da Tripa, mostra em que processo ela está,
// o que já foi feito (quando e onde), se está parada e os tempos informados.
import { serieDaParada, type EstadoPeca } from '../calculo'
import { previstoDa, TextoPrevisto } from '../conclusao'
import { useDados } from '../dados'
import { TextoComparacao } from '../tempoInformado'
import { dataBR, dataHora, duracao, Modal, Selo, situacaoInfo } from './ui'

export function StatusPeca({ e, aoFechar }: { e: EstadoPeca; aoFechar: () => void }) {
  const d = useDados()
  const p = e.peca
  const celula = d.mapaCelulas.get(p.celula_id)?.nome ?? ''
  const aps = d.apontamentos.filter((a) => a.tipo === 'concluida' && a.serie === p.serie && a.celula_id === p.celula_id && a.peca === p.peca)
  const apDa = new Map(aps.map((a) => [a.etapa, a]))
  const ultimo = [...aps].sort((a, b) => b.em.localeCompare(a.em))[0]
  const paradas = d.paradas.filter((x) => !x.fim && x.celula_id === p.celula_id && serieDaParada(x).serie === p.serie &&
    (!serieDaParada(x).peca || serieDaParada(x).peca === p.peca))
  const informados = (d.temposInformados ?? []).filter((t) => t.serie === p.serie && t.celula_id === p.celula_id && t.peca === p.peca)
  const prev = e.entregueEm ? null : previstoDa(d, e)
  const minDesde = ultimo ? (d.agora.getTime() - new Date(ultimo.em).getTime()) / 60000 : null

  return (
    <Modal titulo={`${p.serie} · ${celula}`} aoFechar={aoFechar}>
      <p className="text-[15px] text-slate-600">{p.modelo} · {p.peca}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <Selo classe={situacaoInfo[e.situacao].classe}>{situacaoInfo[e.situacao].rotulo}</Selo>
        <span className="text-slate-600">Line-on {dataBR(p.lineOn)}</span>
        <span className="text-slate-500">· {e.feitas.size} de {p.etapas.length} etapas</span>
      </div>

      {/* resposta direta: onde está */}
      <div className={`mt-3 rounded-xl px-3 py-2.5 text-[15px] ${e.entregueEm ? 'bg-green-50 text-verde' : paradas.length ? 'bg-red-50 text-vermelho' : 'bg-[#FFC20E]/20 text-slate-900'}`}>
        {e.entregueEm ? (
          <b>{e.marcoZero ? `✓ OK no marco zero (${dataHora(e.entregueEm)})` : `✓ Entregue em ${dataHora(e.entregueEm)}`}</b>
        ) : (
          <>
            <b>{paradas.length ? '⏸ Parada em ' : 'Agora em '}{e.proxima?.operacao ?? '—'}</b>
            {ultimo && minDesde != null && (
              <span className="block text-sm">Última etapa concluída {dataHora(ultimo.em)} · há {duracao(minDesde)}</span>
            )}
            {!ultimo && <span className="block text-sm">Nenhuma etapa feita ainda</span>}
            {prev && <span className="block text-sm"><TextoPrevisto p={prev} agora={d.agora} /></span>}
          </>
        )}
      </div>

      {paradas.map((x) => {
        const s = serieDaParada(x)
        return (
          <div key={x.id} className="mt-2 rounded-xl border border-vermelho/30 bg-red-50 px-3 py-2 text-sm text-vermelho">
            <b>{x.motivo}</b>{s.texto ? `: ${s.texto}` : ''} · desde {dataHora(x.inicio)} ({duracao(d.minParada(x))})
            {s.enquanto && <span className="block text-slate-700">👷 Operador: {s.enquanto}</span>}
          </div>
        )
      })}

      <div className="mt-4 text-sm font-semibold tracking-wide text-slate-500 uppercase">Fluxo de processos</div>
      <ol className="mt-1.5">
        {p.etapas.map((t, i) => {
          const feita = e.feitas.has(t.etapa)
          const agora = !feita && e.proxima?.etapa === t.etapa
          const a = apDa.get(t.etapa)
          const inf = informados.filter((x) => x.etapa === t.etapa).at(-1)
          return (
            <li key={t.etapa} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${feita ? 'bg-verde text-white' : agora ? 'bg-[#FFC20E] text-slate-900' : 'border-2 border-dashed border-slate-300 text-slate-400'}`}>
                  {feita ? '✓' : i + 1}
                </span>
                {i < p.etapas.length - 1 && <span className={`w-0.5 flex-1 ${feita ? 'bg-verde/50' : 'bg-slate-200'}`} />}
              </div>
              <div className="min-w-0 flex-1 pb-3">
                <div className={`font-semibold ${feita ? 'text-slate-800' : agora ? 'text-slate-900' : 'text-slate-400'}`}>
                  {t.operacao}
                  {agora && <span className="ml-2 rounded-md bg-[#FFC20E] px-1.5 py-0.5 text-xs">{paradas.length ? 'PARADA AQUI' : 'AGORA'}</span>}
                </div>
                <div className="text-sm text-slate-500">
                  {feita
                    ? <>Feita {a ? dataHora(a.em) : ''}{a?.posto_id ? ` · ${d.mapaPostos.get(a.posto_id)?.nome ?? ''}` : ''}{a?.minutos_reais ? ` · levou ${duracao(a.minutos_reais)}` : ''}</>
                    : 'Pendente'}
                  {t.minutos ? ` · padrão ${duracao(t.minutos)}` : ''}
                </div>
                {a?.motivo_atraso && <div className="text-sm text-vermelho">Atraso: {a.motivo_atraso}{a.obs_atraso ? ` · ${a.obs_atraso}` : ''}</div>}
                {inf && <div className="text-sm"><TextoComparacao t={inf} /></div>}
              </div>
            </li>
          )
        })}
      </ol>
    </Modal>
  )
}
