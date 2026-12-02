import { useMemo, useState } from 'react'
import { somarDias } from '../calculo'
import { dataBR, duracao, horas, pct, Vazio } from '../componentes/ui'
import { useDados } from '../dados'
import { aoVivo, type Indicadores, periodoAnterior, placar, primeiroNome } from '../placar'
import { useAcesso } from '../sessao'
import { TopoAzul } from '../componentes/TopoAzul'

type Escopo = 'hoje' | 'semana' | 'mes'
const MEDALHA = ['bg-[#D4A017] text-white', 'bg-[#9CA3AF] text-white', 'bg-[#B87333] text-white']

function intervalo(escopo: Escopo, hoje: string, dataTurno: string) {
  if (escopo === 'hoje') return { de: dataTurno, ate: dataTurno }
  if (escopo === 'semana') {
    const ds = new Date(`${hoje}T12:00:00Z`).getUTCDay()
    return { de: somarDias(hoje, -((ds + 6) % 7)), ate: hoje }
  }
  return { de: `${hoje.slice(0, 8)}01`, ate: hoje }
}

export default function Competicao() {
  const d = useDados()
  const a = useAcesso()
  const [escopo, setEscopo] = useState<Escopo>('semana')
  const [visao, setVisao] = useState<'cm' | 'equipes'>('cm')
  const per = intervalo(escopo, d.hoje, d.turnoAtual.data)
  const ant = periodoAnterior(per.de, per.ate)
  const eu = primeiroNome(a.colaborador_nome ?? a.nome)
  // Contra-mestre (não admin) só enxerga o próprio perfil na performance.
  const soMeu = !a.admin

  const base = useMemo(() => ({
    agora: d.agora, cfg: d.cfg, celulas: d.celulas, equipes: d.equipes, colaboradores: d.colaboradores,
    presencas: d.presencas, postos: d.postos, apontamentos: d.apontamentos, paradas: d.paradas, estados: d.estados,
  }), [d.agora, d.cfg, d.celulas, d.equipes, d.colaboradores, d.presencas, d.postos, d.apontamentos, d.paradas, d.estados])
  const atual = useMemo(() => placar({ ...base, ...per }), [base, per.de, per.ate]) // eslint-disable-line react-hooks/exhaustive-deps
  const antes = useMemo(() => placar({ ...base, ...ant }), [base, ant.de, ant.ate]) // eslint-disable-line react-hooks/exhaustive-deps
  const vivo = useMemo(() => aoVivo({ ...base, de: d.turnoAtual.data, ate: d.turnoAtual.data, turno: d.turnoAtual.turno, data: d.turnoAtual.data }),
    [base, d.turnoAtual.data, d.turnoAtual.turno])

  const lista = soMeu ? atual.contraMestres.filter((x) => x.nome === eu) : visao === 'cm' ? atual.contraMestres : atual.equipes
  const vivoVisivel = soMeu ? vivo.filter((v) => v.nome === eu) : vivo
  const anterior = new Map((visao === 'cm' ? antes.contraMestres : antes.equipes).map((x, i) => [x.id, { pontos: x.pontos, pos: i + 1 }]))

  return (
    <div className="space-y-4">
      <TopoAzul titulo="Ranking performance">
        <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-xl bg-white/12 p-1" role="group" aria-label="Período">
          {([['hoje', 'Hoje'], ['semana', 'Semana'], ['mes', 'Mês']] as const).map(([k, r]) => (
            <button key={k} aria-pressed={escopo === k} className={`min-h-10 rounded-lg text-[15px] font-extrabold ${escopo === k ? 'bg-white text-marinho' : 'text-white'}`} onClick={() => setEscopo(k)}>{r}</button>
          ))}
        </div>
        {!soMeu && (
          <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl bg-white/12 p-1" role="group" aria-label="Visão">
            {([['cm', 'Contra-mestres'], ['equipes', 'Equipes']] as const).map(([k, r]) => (
              <button key={k} aria-pressed={visao === k} className={`min-h-10 rounded-lg text-[15px] font-bold ${visao === k ? 'bg-white text-marinho' : 'text-white'}`} onClick={() => setVisao(k)}>{r}</button>
            ))}
          </div>
        )}
      </TopoAzul>

      {/* ao vivo */}
      {vivoVisivel.length > 0 && (
        <section aria-label="Ao vivo">
          <h2 className="mb-2 flex items-center gap-2 text-[15px] font-bold text-slate-900">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-vermelho" /> Agora · turno {d.turnoAtual.turno === 'DIA' ? 'dia' : 'noite'}
          </h2>
          <div className="space-y-2.5">
            {vivoVisivel.map((v, i) => {
              const r = v.ritmo
              const cor = r == null ? 'text-slate-400' : r >= 1 ? 'text-verde' : r >= 0.85 ? 'text-ambar' : 'text-vermelho'
              const barra = r == null ? 'bg-slate-300' : r >= 1 ? 'bg-verde' : r >= 0.85 ? 'bg-ambar' : 'bg-vermelho'
              const parados = v.semApontar.filter((s) => s.minutos >= 45)
              const souEu = v.nome === eu
              return (
                <div key={v.id} className={`cartao rounded-2xl p-4 ${souEu ? 'outline-2 outline-offset-1 outline-marinho' : ''}`}>
                  <div className="flex items-center gap-3">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-base font-bold ${MEDALHA[i] ?? 'bg-slate-100 text-slate-600'}`}>{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-lg font-semibold">{v.nome}{souEu && <span className="ml-2 rounded-md bg-marinho px-1.5 py-0.5 text-xs text-white">você</span>}</div>
                      <div className="text-sm text-slate-500">{v.detalhe}</div>
                    </div>
                    <div className="text-right">
                      <div className={`text-3xl font-bold tabular-nums ${cor}`}>{pct(r)}</div>
                      <div className="text-xs text-slate-500">ritmo</div>
                    </div>
                  </div>
                  <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full ${barra}`} style={{ width: `${Math.min(100, (r ?? 0) * 100)}%` }} />
                  </div>
                  <p className="mt-1.5 text-sm text-slate-600">{horas(v.feitas)} feitas de {horas(v.esperadas)} esperadas até agora</p>
                  {(parados.length > 0 || v.paradasAbertas > 0 || v.faltas > 0) && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {parados.slice(0, 3).map((s) => (
                        <span key={s.celula} className="rounded-lg bg-vermelho/10 px-2 py-1 text-xs font-semibold text-vermelho">{s.celula} sem apontar há {duracao(s.minutos)}</span>
                      ))}
                      {v.paradasAbertas > 0 && <span className="rounded-lg bg-vermelho/10 px-2 py-1 text-xs font-semibold text-vermelho">{v.paradasAbertas} parada{v.paradasAbertas > 1 ? 's' : ''} aberta{v.paradasAbertas > 1 ? 's' : ''}</span>}
                      {v.faltas > 0 && <span className="rounded-lg bg-ambar/12 px-2 py-1 text-xs font-semibold text-ambar">{v.faltas} falta{v.faltas > 1 ? 's' : ''}</span>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500">Ritmo = horas-padrão feitas ÷ esperadas até esta hora do turno para bater a meta de {pct(d.cfg.meta)}. 100% = no ritmo da meta.</p>
        </section>
      )}

      {/* ranking */}
      <section aria-label="Ranking">
        <h2 className="mb-2 text-[15px] font-bold text-slate-900">Ranking <span className="font-normal text-slate-600">· {per.de === per.ate ? dataBR(per.de) : `${dataBR(per.de)} a ${dataBR(per.ate)}`}</span></h2>
        {lista.length === 0 ? <Vazio>{soMeu ? 'Sem dados do seu perfil neste período.' : 'Sem equipes cadastradas.'}</Vazio> : (
          <div className="space-y-2.5">
            {lista.map((x, i) => <Linha key={x.id} x={x} pos={i + 1} antes={anterior.get(x.id)} meta={d.cfg.meta} souEu={(soMeu || visao === 'cm') && x.nome === eu} />)}
          </div>
        )}
        <p className="mt-3 text-xs text-slate-500">
          Pontos (0 a 100): performance até 50 (cheio com 120% da meta) · entrega no prazo do replan 25 · sem paradas 15 · presença 10.
          A seta compara com o período anterior do mesmo tamanho.
        </p>
      </section>
    </div>
  )
}

function Linha({ x, pos, antes, meta, souEu }: { x: Indicadores; pos: number; antes?: { pontos: number; pos: number }; meta: number; souEu: boolean }) {
  const delta = antes ? x.pontos - antes.pontos : null
  const corPerf = x.performance == null ? 'text-slate-400' : x.performance >= meta ? 'text-verde' : x.performance >= 0.7 ? 'text-ambar' : 'text-vermelho'
  return (
    <div className={`cartao rounded-2xl p-4 ${souEu ? 'outline-2 outline-offset-1 outline-marinho' : ''}`}>
      <div className="flex items-center gap-3">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-lg font-bold ${MEDALHA[pos - 1] ?? 'bg-slate-100 text-slate-600'}`}>{pos}º</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-semibold">{x.nome}{souEu && <span className="ml-2 rounded-md bg-marinho px-1.5 py-0.5 text-xs text-white">você</span>}</div>
          <div className="truncate text-sm text-slate-500">{x.detalhe}</div>
        </div>
        <div className="text-right">
          <div className="text-3xl font-bold tabular-nums text-marinho">{x.pontos}</div>
          <div className="text-xs text-slate-500">
            pontos
            {delta != null && delta !== 0 && <span className={`ml-1 font-semibold ${delta > 0 ? 'text-verde' : 'text-vermelho'}`}>{delta > 0 ? '▲' : '▼'}{Math.abs(delta)}</span>}
          </div>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2 text-sm">
        <div><dt className="text-xs text-slate-500">Performance</dt><dd className={`font-semibold tabular-nums ${corPerf}`}>{pct(x.performance)}</dd></div>
        <div>
          <dt className="text-xs text-slate-500">Entrega no prazo</dt>
          <dd className="font-semibold tabular-nums">{x.entregues ? `${x.noPrazo}/${x.entregues}` : '—'}{x.previstas ? <span className="font-normal text-slate-500"> · {x.previstas} no replan</span> : null}</dd>
        </div>
        <div><dt className="text-xs text-slate-500">Horas-padrão</dt><dd className="font-semibold tabular-nums">{horas(x.horasPadrao)}</dd></div>
        <div>
          <dt className="text-xs text-slate-500">Paradas</dt>
          <dd className={`font-semibold tabular-nums ${x.paradas ? 'text-vermelho' : ''}`}>{x.paradas ? `${horas(x.horasParadas)} · ${x.paradas}×` : '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Ausências</dt>
          <dd className={`font-semibold tabular-nums ${x.faltas ? 'text-ambar' : ''}`}>{x.faltas ? `${x.faltas} · ${pct(x.presenca)} pres.` : '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Atrasos</dt>
          <dd className={`font-semibold tabular-nums ${x.horasAtraso ? 'text-vermelho' : ''}`}>{x.horasAtraso ? horas(x.horasAtraso) : '—'}{x.atrasosSemMotivo ? <span className="font-normal text-slate-500"> · {x.atrasosSemMotivo} s/ motivo</span> : null}</dd>
        </div>
      </dl>
    </div>
  )
}
