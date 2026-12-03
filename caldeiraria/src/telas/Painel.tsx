import { Fragment, useMemo, useState } from 'react'
import { corDaPerformance, minutosProdutivos, resumir, somarDias, type Turno } from '../calculo'
import { Barra, Cartao, corClasse, dataBR, duracao, hora, horas, pct, Selo, situacaoInfo, Vazio } from '../componentes/ui'
import { useDados } from '../dados'
import { janelaDoTurno } from '../placarCelula'

type Escopo = 'dia' | 'semana' | 'mes'

function periodo(escopo: Escopo, data: string, hoje: string) {
  let de = data
  let ate = data
  if (escopo === 'semana') {
    const ds = new Date(`${data}T12:00:00Z`).getUTCDay()
    de = somarDias(data, -((ds + 6) % 7))
    ate = somarDias(de, 6)
  } else if (escopo === 'mes') {
    de = `${data.slice(0, 8)}01`
    const prox = new Date(`${de}T12:00:00Z`)
    prox.setUTCMonth(prox.getUTCMonth() + 1)
    ate = somarDias(prox.toISOString().slice(0, 10), -1)
  }
  return { de, ate: ate > hoje ? hoje : ate }
}

export default function Painel() {
  const d = useDados()
  const [turno, setTurno] = useState<Turno | null>(null)
  const [escopo, setEscopo] = useState<Escopo>('dia')
  const [data, setData] = useState(d.turnoAtual.data)
  const [aberta, setAberta] = useState<Set<string>>(new Set())
  const per = periodo(escopo, data, d.hoje)

  const r0 = useMemo(() => {
    const base = {
      agora: d.agora, cfg: d.cfg, celulas: d.celulas, equipes: d.equipes, colaboradores: d.colaboradores,
      presencas: d.presencas, postos: d.postos, apontamentos: d.apontamentos, paradas: d.paradas, estados: d.estados,
    }
    const r = resumir({ ...base, periodo: { ...per, turno } })
    // Performance = feito ÷ plano até agora (a mesma conta da tela Performance da Célula):
    // plano = horas disponíveis × meta; o turno em andamento entra só com a parte que já passou e o que nem começou não entra.
    const plano = new Map(r.celulas.map((c) => [c.id, c.horasDisponiveis * d.cfg.meta]))
    const emCurso = [
      { data: somarDias(d.hoje, -1), turno: 'NOITE' as const }, { data: d.hoje, turno: 'DIA' as const }, { data: d.hoje, turno: 'NOITE' as const },
    ]
    for (const t of emCurso) {
      if (t.data < per.de || t.data > per.ate || (turno && t.turno !== turno)) continue
      const { ini, fim } = janelaDoTurno(d.cfg, t.data, t.turno)
      if (d.agora >= fim) continue
      const rt = resumir({ ...base, periodo: { de: t.data, ate: t.data, turno: t.turno } })
      for (const c of rt.celulas) {
        const total = minutosProdutivos(ini, fim, d.cfg, c.id, true)
        const passou = d.agora <= ini ? 0 : minutosProdutivos(ini, d.agora, d.cfg, c.id, true)
        const falta = total > 0 ? 1 - passou / total : 1
        plano.set(c.id, Math.max(0, (plano.get(c.id) ?? 0) - c.horasDisponiveis * d.cfg.meta * falta))
      }
    }
    return { r, plano }
  }, [d, per.de, per.ate, turno]) // eslint-disable-line react-hooks/exhaustive-deps
  const r = useMemo(() => {
    const { r: base, plano } = r0
    const ajustar = <L extends (typeof base)['total']>(l: L, ids: string[]): L & { plano: number } => {
      const p = ids.reduce((s, id) => s + (plano.get(id) ?? 0), 0)
      const performance = p > 0.005 ? l.horasPadrao / p : null
      return { ...l, plano: p, performance, cor: corDaPerformance(performance, d.cfg.meta) }
    }
    return {
      ...base,
      celulas: base.celulas.map((c) => ajustar(c, [c.id])),
      equipes: base.equipes.map((eq) => ({ ...ajustar(eq, eq.celulas.map((c) => c.id)), celulas: eq.celulas.map((c) => ajustar(c, [c.id])) })),
      total: ajustar(base.total, base.celulas.map((c) => c.id)),
    }
  }, [r0, d.cfg.meta])

  const abertas = d.paradas.filter((p) => !p.fim).sort((a, b) => a.inicio.localeCompare(b.inicio))
  const paradasPeriodo = d.paradas.filter((p) => p.data_turno && p.data_turno >= per.de && p.data_turno <= per.ate && (!turno || p.turno === turno))
  const porMotivo = new Map<string, number>()
  const porPosto = new Map<string, number>()
  for (const p of paradasPeriodo) {
    const m = d.minParada(p)
    porMotivo.set(p.motivo, (porMotivo.get(p.motivo) ?? 0) + m)
    const k = `${d.mapaCelulas.get(p.celula_id)?.nome ?? '?'} · ${p.posto_id ? d.mapaPostos.get(p.posto_id)?.nome ?? '?' : 'célula'}`
    porPosto.set(k, (porPosto.get(k) ?? 0) + m)
  }
  const t = r.total

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-marinho">Painel da caldeiraria</h1>
          <p className="text-sm text-slate-500">
            {per.de === per.ate ? dataBR(per.de) : `${dataBR(per.de)} a ${dataBR(per.ate)}`} · {turno ? `turno ${turno.toLowerCase()}` : 'dia + noite'} · atualizado às {hora(d.agora)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1" role="group" aria-label="Turno">
            {([null, 'DIA', 'NOITE'] as const).map((x) => (
              <button key={x ?? 'ambos'} className={`${turno === x ? 'chip-on' : 'chip-off'} min-h-10 px-3 text-sm`} onClick={() => setTurno(x)}>
                {x === null ? 'Dia + noite' : x === 'DIA' ? 'Dia' : 'Noite'}
              </button>
            ))}
          </div>
          <div className="flex gap-1" role="group" aria-label="Período">
            {(['dia', 'semana', 'mes'] as const).map((x) => (
              <button key={x} className={`${escopo === x ? 'chip-on' : 'chip-off'} min-h-10 px-3 text-sm`} onClick={() => setEscopo(x)}>
                {x === 'dia' ? 'Dia' : x === 'semana' ? 'Semana' : 'Mês'}
              </button>
            ))}
          </div>
          <input type="date" className="campo min-h-10 w-auto" value={data} max={d.hoje} onChange={(e) => e.target.value && setData(e.target.value)} aria-label="Data" />
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Resumo">
        <Cartao titulo="Atendimento do plano" valor={pct(t.atendimento)} detalhe={`${t.entregues} de ${t.planejadas} peças até ${dataBR(per.ate)}`} />
        <Cartao titulo="Performance" valor={pct(t.performance)} tom={t.cor} detalhe={`${horas(t.horasPadrao)} feito ÷ ${horas(t.plano)} do plano até agora · meta ${pct(d.cfg.meta)}`} />
        <Cartao titulo="Paradas abertas" valor={abertas.length} tom={abertas.length ? 'vermelho' : undefined} detalhe={`${horas(t.horasParadas)} paradas no período`} />
        <Cartao titulo="Ausências" valor={t.faltas} tom={t.faltas ? 'amarelo' : undefined} detalhe={`${t.presentes} presenças`} />
        <Cartao titulo="Risco no line-on" valor={r.risco.length} tom={r.risco.length ? 'vermelho' : undefined} detalhe="peças até o próximo dia útil" />
      </section>

      <section className="cartao max-w-full min-w-0 overflow-x-auto" aria-label="Por equipe e célula">
        <table className="tabela min-w-[760px]">
          <thead>
            <tr>
              <th>Equipe / célula</th>
              <th className="text-right">Plano</th>
              <th className="text-right">Real</th>
              <th className="text-right">Atend.</th>
              <th className="text-right">H-padrão</th>
              <th className="text-right" title="Horas disponíveis × meta, só do turno que já passou">Plano h</th>
              <th className="w-56">Performance</th>
              <th className="text-right">Paradas</th>
              <th className="text-right">Faltas</th>
            </tr>
          </thead>
          <tbody>
            {r.equipes.map((eq) => {
              const ab = aberta.has(eq.id) || r.equipes.length === 1
              return (
                <Fragment key={eq.id}>
                  <tr className="cursor-pointer bg-slate-50/60 hover:bg-slate-50" onClick={() => setAberta((s) => { const n = new Set(s); if (n.has(eq.id)) n.delete(eq.id); else n.add(eq.id); return n })}>
                    <td className="font-semibold text-marinho">{ab ? '▾' : '▸'} {eq.nome}</td>
                    <Celulas l={eq} meta={d.cfg.meta} forte />
                  </tr>
                  {ab && eq.celulas.map((c) => (
                    <tr key={c.id}>
                      <td className="pl-8 text-slate-700">{c.nome}</td>
                      <Celulas l={c} meta={d.cfg.meta} />
                    </tr>
                  ))}
                </Fragment>
              )
            })}
            <tr className="border-t-2 border-slate-200">
              <td className="font-semibold">Total</td>
              <Celulas l={t} meta={d.cfg.meta} forte />
            </tr>
          </tbody>
        </table>
        <p className="px-3 py-2 text-xs text-slate-500">
          Toque numa equipe para abrir as células. Plano = peças com line-on (ou replanejado) até a data; Real = entregues.
          Performance = horas-padrão feitas ÷ plano até agora (horas disponíveis × meta, só do turno que já passou), a mesma conta da tela Performance da Célula.
          Horas-padrão do RAW e da usinagem vão para Robôs e Usinagem. Paradas não descontam a performance.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section aria-label="Paradas abertas">
          <h2 className="mb-2 text-lg font-semibold text-marinho">Paradas abertas</h2>
          {abertas.length === 0 ? <Vazio>Nenhuma parada aberta.</Vazio> : (
            <div className="cartao divide-y divide-slate-100">
              {abertas.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{d.mapaCelulas.get(p.celula_id)?.nome} · {p.posto_id ? d.mapaPostos.get(p.posto_id)?.nome : 'célula'}</div>
                    <div className="truncate text-sm text-slate-500">{p.motivo} · desde {hora(p.inicio)}{p.obs ? ` · ${p.obs}` : ''}</div>
                  </div>
                  <span className="font-semibold tabular-nums text-vermelho">{duracao(d.minParada(p))}</span>
                </div>
              ))}
            </div>
          )}
          {porMotivo.size > 0 && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Somatorio titulo="Tempo parado por motivo" mapa={porMotivo} />
              <Somatorio titulo="Tempo parado por posto" mapa={porPosto} />
            </div>
          )}
        </section>

        <section aria-label="Risco no line-on">
          <h2 className="mb-2 text-lg font-semibold text-marinho">Risco no line-on</h2>
          {r.risco.length === 0 ? <Vazio>Nenhuma peça em risco.</Vazio> : (
            <div className="cartao max-h-[28rem] divide-y divide-slate-100 overflow-y-auto">
              {r.risco.slice(0, 60).map((e) => (
                <div key={e.peca.chave} className="flex items-center justify-between gap-3 px-4 py-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{e.peca.serie} · {e.peca.modelo}</div>
                    <div className="truncate text-sm text-slate-500">
                      {d.mapaCelulas.get(e.peca.celula_id)?.nome} · {e.peca.peca} · {e.feitas.size}/{e.peca.etapas.length} etapas
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-sm tabular-nums">{dataBR(e.peca.lineOn)}</span>
                    <Selo classe={situacaoInfo[e.situacao].classe}>{situacaoInfo[e.situacao].rotulo}</Selo>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function Celulas({ l, meta, forte }: { l: ReturnType<typeof resumir>['total'] & { plano: number }; meta: number; forte?: boolean }) {
  const f = forte ? 'font-semibold' : ''
  return (
    <>
      <td className={`text-right tabular-nums ${f}`}>{l.planejadas}</td>
      <td className={`text-right tabular-nums ${f}`}>{l.entregues}</td>
      <td className={`text-right tabular-nums ${f}`}>{pct(l.atendimento)}</td>
      <td className={`text-right tabular-nums ${f}`}>{horas(l.horasPadrao)}</td>
      <td className={`text-right tabular-nums ${f}`}>{horas(l.plano)}</td>
      <td><Barra valor={l.performance} cor={l.cor} meta={meta} /></td>
      <td className={`text-right tabular-nums ${l.paradasAbertas ? corClasse.vermelho.texto : ''}`}>
        {l.horasParadas > 0 || l.paradasAbertas ? `${horas(l.horasParadas)}${l.paradasAbertas ? ` · ${l.paradasAbertas} ab.` : ''}` : '—'}
      </td>
      <td className={`text-right tabular-nums ${l.faltas ? corClasse.amarelo.texto : ''}`}>{l.faltas || '—'}</td>
    </>
  )
}

function Somatorio({ titulo, mapa }: { titulo: string; mapa: Map<string, number> }) {
  const lista = [...mapa.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  return (
    <div className="cartao p-3">
      <div className="mb-1 text-sm font-semibold text-slate-600">{titulo}</div>
      {lista.map(([k, m]) => (
        <div key={k} className="flex justify-between gap-2 py-0.5 text-sm">
          <span className="truncate text-slate-700">{k}</span>
          <span className="shrink-0 tabular-nums">{duracao(m)}</span>
        </div>
      ))}
    </div>
  )
}
