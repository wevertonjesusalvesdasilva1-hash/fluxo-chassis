import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { prioridadeDa, proximoDiaUtil, serieDaParada } from '../calculo'
import { postosDaCelula, useCelulaEscolhida } from '../chao'
import { familiaDasSeries, GrupoPecas } from '../componentes/GrupoPecas'
import { dataBR, duracao, hora, useAviso, Vazio } from '../componentes/ui'
import { useDados } from '../dados'
import { useAcesso } from '../sessao'

import { CampoOperador, encerrarParada, MOTIVOS, registrarParada, textoOperador } from '../paradas'
export { MOTIVOS }

export default function Paradas() {
  const d = useDados()
  const a = useAcesso()
  const { celulaId, setCelulaId, minhas, todas } = useCelulaEscolhida(d, a)
  const [params] = useSearchParams()
  const [postoId, setPostoId] = useState<string | null>(params.get('posto'))
  const [motivo, setMotivo] = useState<string | null>(null)
  const [obs, setObs] = useState('')
  const [serieSel, setSerieSel] = useState<{ serie: string; peca: string } | null>(null)
  const [familia, setFamilia] = useState<string | null>(null)
  const [operador, setOperador] = useState<{ atividade: string | null; detalhe: string }>({ atividade: null, detalhe: '' })
  const [salvando, setSalvando] = useState(false)
  const { aviso, avisar } = useAviso()

  if (!celulaId) return <Vazio>Nenhuma célula cadastrada.</Vazio>
  const postos = postosDaCelula(d, celulaId)
  const minhasIds = new Set(minhas.map((c) => c.id))
  // todas as paradas abertas, de todas as células: as das minhas células primeiro, depois a mais antiga
  const abertas = d.paradas.filter((p) => !p.fim).sort((x, y) =>
    Number(minhasIds.has(y.celula_id)) - Number(minhasIds.has(x.celula_id)) || x.inicio.localeCompare(y.inicio))
  const abertasPorCelula = new Map<string, number>()
  for (const p of abertas) abertasPorCelula.set(p.celula_id, (abertasPorCelula.get(p.celula_id) ?? 0) + 1)
  // grupo de peças: só as células e séries da máquina escolhida (PC, Bulldozer, WA, GD)
  const famDe = familiaDasSeries(d.series)
  const pendentes = d.estados.filter((e) => !e.entregueEm)
  const contaFam = new Map<string, number>()
  for (const e of pendentes) { const f = famDe.get(e.peca.serie) ?? ''; if (f) contaFam.set(f, (contaFam.get(f) ?? 0) + 1) }
  const celulasDaFamilia = familia ? new Set(pendentes.filter((e) => famDe.get(e.peca.serie) === familia).map((e) => e.peca.celula_id)) : null
  const listaCelulas = [...minhas, ...todas.filter((c) => !minhasIds.has(c.id))].filter((c) => !celulasDaFamilia || celulasDaFamilia.has(c.id))
  const ehMaterial = motivo === 'Falta de material'
  const proximo = proximoDiaUtil(d.hoje, d.cfg)
  // séries da célula que ainda faltam, as mais urgentes primeiro
  const seriesDaCelula = d.estados
    .filter((e) => e.peca.celula_id === celulaId && !e.entregueEm && (!familia || famDe.get(e.peca.serie) === familia))
    .sort((x, y) => (x.peca.lineOn ?? '9999').localeCompare(y.peca.lineOn ?? '9999') || x.peca.serie.localeCompare(y.peca.serie))
    .slice(0, 12)
  // toda parada fica amarrada a uma série do Replan; falta de material também diz o que falta e o que o operador faz
  const podeRegistrar = !!motivo && !!serieSel && (!ehMaterial || (obs.trim().length > 1 && !!operador.atividade))

  async function encerrar(id: string) {
    const erro = await encerrarParada(id)
    if (erro) return avisar({ texto: erro, tom: 'erro' })
    await d.recarregar(['paradas'])
    avisar({ texto: 'Parada encerrada', tom: 'ok' })
  }

  async function registrar() {
    if (!motivo || !podeRegistrar) return
    const p = postos.find((x) => x.id === postoId)
    const texto = [p && !p.real ? `Etapa ${p.etapa}` : '', obs.trim()].filter(Boolean).join(' · ') || null
    setSalvando(true)
    const erro = await registrarParada({
      celula_id: celulaId!, posto_id: p?.real?.id ?? null, motivo, obs: texto,
      serie: serieSel?.serie ?? null, peca: serieSel?.peca ?? null, enquanto: textoOperador(operador),
    })
    setSalvando(false)
    if (erro) return avisar({ texto: erro, tom: 'erro' })
    setMotivo(null)
    setObs('')
    setSerieSel(null)
    setOperador({ atividade: null, detalhe: '' })
    await d.recarregar(['paradas'])
    avisar({ texto: 'Parada registrada', tom: 'ok' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Paradas</h1>

      <section aria-label="Paradas abertas">
        <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold text-marinho">
          {abertas.length > 0 && <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-vermelho" />}
          Abertas agora
          <span className={`rounded-full px-2 text-sm font-bold ${abertas.length ? 'bg-vermelho text-white' : 'bg-slate-100 text-slate-500'}`}>{abertas.length}</span>
        </h2>
        {abertas.length === 0 ? (
          <p className="rounded-2xl border border-verde/30 bg-verde/8 px-4 py-3 text-[15px] text-verde">Nenhuma parada aberta em nenhuma célula.</p>
        ) : (
          <div className="space-y-2.5">
            {abertas.map((p) => (
              <div key={p.id} className="cartao overflow-hidden rounded-2xl border-2 border-vermelho">
                <div className="flex items-center justify-between gap-3 bg-vermelho px-4 py-2 text-white">
                  <span className="text-[15px] font-extrabold uppercase">⏸ {d.mapaCelulas.get(p.celula_id)?.nome}</span>
                  <span className="text-xl font-extrabold tabular-nums">{duracao(d.minParada(p))}</span>
                </div>
                <div className="p-4">
                  {(() => {
                    const sp = serieDaParada(p)
                    return (
                      <>
                        {sp.serie && <div className="text-2xl font-extrabold text-slate-900">{sp.serie}<span className="ml-2 text-[15px] font-normal text-slate-500">{sp.peca}</span></div>}
                        <div className="text-lg font-bold text-slate-900">{p.motivo}{sp.texto ? <span className="text-vermelho">: {sp.texto}</span> : null}</div>
                        {sp.enquanto && <div className="mt-0.5 text-[15px] font-semibold text-slate-800">👷 Operador: {sp.enquanto}</div>}
                        <div className="text-[15px] text-slate-600">
                          {p.posto_id ? d.mapaPostos.get(p.posto_id)?.nome : 'Célula inteira'} · desde {hora(p.inicio)}
                        </div>
                      </>
                    )
                  })()}
                  {a.podeEscrever && (
                    <button className="btn-pri mt-3 w-full text-base" onClick={() => encerrar(p.id)}>Encerrar parada (voltou a produzir)</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {a.podeEscrever && (
        <section className="cartao space-y-4 rounded-2xl p-4" aria-label="Nova parada">
          <h2 className="text-lg font-semibold text-marinho">Registrar nova parada</h2>
          <div>
            <div className="mb-3"><GrupoPecas valor={familia} aoMudar={(f) => {
              setFamilia(f); setSerieSel(null); setPostoId(null)
              if (f) {
                const cels = new Set(pendentes.filter((e) => famDe.get(e.peca.serie) === f).map((e) => e.peca.celula_id))
                if (celulaId && !cels.has(celulaId)) {
                  const primeira = [...minhas, ...todas].find((c) => cels.has(c.id))
                  if (primeira) setCelulaId(primeira.id)
                }
              }
            }} contagem={contaFam} total={pendentes.length} /></div>
            <div className="rotulo">Célula</div>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {listaCelulas.map((c) => (
                <button key={c.id} className={`${c.id === celulaId ? 'chip-on' : 'chip-off'} shrink-0`} onClick={() => { setCelulaId(c.id); setPostoId(null); setSerieSel(null) }}>
                  {c.nome}
                  {abertasPorCelula.get(c.id) ? <span className="ml-2 rounded-full bg-vermelho px-1.5 text-xs font-bold text-white">{abertasPorCelula.get(c.id)}</span> : null}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="rotulo">Posto</div>
            <div className="flex flex-wrap gap-2">
              <button className={postoId === null ? 'chip-on' : 'chip-off'} onClick={() => setPostoId(null)}>Célula inteira</button>
              {postos.map((p) => (
                <button key={p.id} className={postoId === p.id ? 'chip-on' : 'chip-off'} onClick={() => setPostoId(p.id)}>{p.nome}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="rotulo">Motivo</div>
            <div className="grid grid-cols-2 gap-2">
              {MOTIVOS.map((m) => (
                <button key={m} className={`${motivo === m ? 'chip-on' : 'chip-off'} justify-center text-center`} onClick={() => setMotivo(m)}>{m}</button>
              ))}
            </div>
          </div>
          {motivo && (
            <div>
              <div className="rotulo">Qual série está parada?</div>
              {seriesDaCelula.length === 0 ? <p className="text-sm text-slate-500">Nenhuma peça pendente nesta célula.</p> : (
                <div className="flex flex-wrap gap-2">
                  {seriesDaCelula.map((e) => {
                    const on = serieSel?.serie === e.peca.serie && serieSel.peca === e.peca.peca
                    return (
                      <button key={e.peca.chave} className={on ? 'chip-on' : 'chip-off'}
                        onClick={() => setSerieSel(on ? null : { serie: e.peca.serie, peca: e.peca.peca })}>
                        <b>{e.peca.serie}</b>
                        <span className={`ml-1.5 text-sm ${on ? 'opacity-80' : prioridadeDa(e, d.hoje, proximo) ? 'font-semibold text-vermelho' : 'text-slate-500'}`}>
                          {dataBR(e.peca.lineOn)}{e.peca.peca.includes('CABEÇA') ? ' · cabeça' : ''}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
          <div>
            <label className="rotulo" htmlFor="obs-parada">{ehMaterial ? 'O que falta?' : 'Observação (opcional)'}</label>
            <input id="obs-parada" className="campo" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300}
              placeholder={ehMaterial ? 'Ex.: Scase, chapa 12,7, kit de fixação' : ''} />
            {motivo && !serieSel && <p className="mt-1 text-sm text-ambar">Escolha a série que está parada.</p>}
            {ehMaterial && obs.trim().length < 2 && <p className="mt-1 text-sm text-ambar">Diga o que falta.</p>}
          </div>
          {motivo && <CampoOperador obrigatorio={ehMaterial} valor={operador} aoMudar={setOperador} />}
          <button className="btn-alerta w-full text-base" disabled={!podeRegistrar || salvando} onClick={registrar}>
            {salvando ? 'Salvando…' : 'Registrar parada'}
          </button>
        </section>
      )}
      {aviso}
    </div>
  )
}
