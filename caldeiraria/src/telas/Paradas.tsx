import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { type EstadoPeca, prioridadeDa, proximoDiaUtil, serieDaParada } from '../calculo'
import { postosDaCelula, useCelulaEscolhida } from '../chao'
import { FAMILIAS, familiaDasSeries } from '../componentes/GrupoPecas'
import { Atualizado, dataBR, duracao, hora, useAviso } from '../componentes/ui'
import { type ParadaRow, useDados } from '../dados'
import { useAcesso } from '../sessao'

import { CampoOperador, encerrarParada, GradeMotivos, ICONE_MOTIVO, MOTIVOS, registrarParada, textoOperador } from '../paradas'
import { AvisoQualidade, contextoDaPeca, ehQualidade, type Preenchido, RegistroQualidade } from '../qualidade'
export { MOTIVOS }

const nomeFam = (f: string) => (f === 'BULLDOZER' ? 'Bulldozer' : f)

/**
 * Paradas: topo com o resumo do dia, paradas abertas (cronômetro + encerrar), registrar parada em
 * tela cheia e o resumo de hoje (tempo parado por motivo e as já encerradas).
 */
export default function Paradas() {
  const d = useDados()
  const a = useAcesso()
  const { celulaId, setCelulaId, minhas, todas } = useCelulaEscolhida(d, a)
  const [params] = useSearchParams()
  const [nova, setNova] = useState(() => !!params.get('posto'))
  const { aviso, avisar } = useAviso()

  const minhasIds = new Set(minhas.map((c) => c.id))
  // todas as paradas abertas, de todas as células: as das minhas células primeiro, depois a mais antiga
  const abertas = d.paradas.filter((p) => !p.fim).sort((x, y) =>
    Number(minhasIds.has(y.celula_id)) - Number(minhasIds.has(x.celula_id)) || x.inicio.localeCompare(y.inicio))
  // hoje = turno de hoje (dia e noite) pela data do turno
  const doDia = d.paradas.filter((p) => p.data_turno === d.turnoAtual.data)
  const encerradasHoje = doDia.filter((p) => p.fim).sort((x, y) => y.inicio.localeCompare(x.inicio))
  const minHoje = doDia.reduce((s, p) => s + d.minParada(p), 0)
  const porMotivo = new Map<string, { min: number; n: number }>()
  for (const p of doDia) {
    const x = porMotivo.get(p.motivo) ?? { min: 0, n: 0 }
    porMotivo.set(p.motivo, { min: x.min + d.minParada(p), n: x.n + 1 })
  }
  const motivosOrdem = [...porMotivo.entries()].sort((x, y) => y[1].min - x[1].min)
  const maxMin = Math.max(1, ...motivosOrdem.map(([, v]) => v.min))

  async function encerrar(id: string) {
    const erro = await encerrarParada(id)
    if (erro) return avisar({ texto: erro, tom: 'erro' })
    await d.recarregar(['paradas'])
    avisar({ texto: 'Parada encerrada · voltou a produzir', tom: 'ok' })
  }

  return (
    <div className="-mt-5 space-y-3 pb-2 lg:mt-0">
      {/* topo azul */}
      <div className="sticky top-0 z-20 -mx-4 bg-marinho px-4 pt-2 pb-2.5 text-white shadow-[0_2px_8px_rgba(15,23,42,0.10)] lg:static lg:mx-0 lg:rounded-2xl">
        <div className="flex items-center justify-between gap-2 text-[13px] leading-4 text-white/85">
          <span className="min-w-0 whitespace-nowrap">{d.turnoAtual.turno === 'DIA' ? 'Dia' : 'Noite'} · {dataBR(d.turnoAtual.data)} · <b className="tabular-nums text-white">{hora(d.agora)}</b></span>
          <span className="ml-auto shrink-0 text-[12px]"><Atualizado em={d.atualizadoEm} aoVivo={d.aoVivo} claro /></span>
          <img src="/assets/komatsu.webp" alt="Komatsu" className="h-2.5 w-auto shrink-0 brightness-0 invert" />
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <h1 className="text-[22px] leading-7 font-extrabold">Paradas</h1>
          {a.admin && <Link to="/painel-paradas" className="flex min-h-10 items-center gap-1.5 rounded-xl border border-white/35 bg-white/14 px-3 text-[14px] font-bold">📊 Painel</Link>}
        </div>
        <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-center">
          <div className={`rounded-xl px-1 py-1 ${abertas.length ? 'bg-[#E24B4A]' : 'bg-white/12'}`}>
            <div className="text-[20px] leading-6 font-extrabold tabular-nums">{abertas.length}</div>
            <div className="text-[12px] leading-4 text-white/90">aberta{abertas.length === 1 ? '' : 's'} agora</div>
          </div>
          <div className="rounded-xl bg-white/12 px-1 py-1">
            <div className="text-[20px] leading-6 font-extrabold tabular-nums">{doDia.length}</div>
            <div className="text-[12px] leading-4 text-white/90">parada{doDia.length === 1 ? '' : 's'} hoje</div>
          </div>
          <div className="rounded-xl bg-white/12 px-1 py-1">
            <div className="text-[20px] leading-6 font-extrabold tabular-nums">{duracao(minHoje)}</div>
            <div className="text-[12px] leading-4 text-white/90">tempo parado</div>
          </div>
        </div>
      </div>

      {a.podeEscrever && (
        <button onClick={() => setNova(true)}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border-2 border-atraso/50 bg-white text-[17px] font-extrabold text-atraso-forte shadow-[0_1px_3px_rgba(15,23,42,0.08)] active:bg-[#FEF3F2]">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
          Registrar parada
        </button>
      )}

      {/* abertas */}
      <section aria-label="Paradas abertas">
        <h2 className="mb-1.5 flex items-center gap-2 text-[15px] font-bold text-slate-900">
          {abertas.length > 0 && <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#E24B4A]" />}
          Abertas agora
        </h2>
        {abertas.length === 0 ? (
          <p className="flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-[15px] font-semibold text-[#146c34] shadow-[0_1px_3px_rgba(15,23,42,0.08)]">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-concluir/15">✓</span> Nenhuma parada aberta. Tudo produzindo.
          </p>
        ) : (
          <div className="grid gap-2 tab:grid-cols-2">
            {abertas.map((p) => <CartaoParada key={p.id} p={p} minha={minhasIds.has(p.celula_id)} podeEscrever={a.podeEscrever} aoEncerrar={() => encerrar(p.id)} />)}
          </div>
        )}
      </section>

      {/* hoje */}
      <section aria-label="Hoje" className="rounded-2xl bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.08)]">
        <h2 className="text-[15px] font-bold text-slate-900">Hoje <span className="font-normal text-slate-600">· tempo parado por motivo</span></h2>
        {motivosOrdem.length === 0 ? (
          <p className="mt-1.5 text-[14px] text-slate-600">Nenhuma parada registrada hoje.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {motivosOrdem.map(([m, v]) => (
              <li key={m}>
                <div className="flex items-baseline justify-between gap-2 text-[14px]">
                  <span className="font-semibold text-slate-800"><span aria-hidden>{ICONE_MOTIVO[m] ?? '•'}</span> {m} <span className="font-normal text-slate-500">· {v.n}×</span></span>
                  <b className="tabular-nums text-slate-900">{duracao(v.min)}</b>
                </div>
                <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-[#E24B4A]" style={{ width: `${(v.min / maxMin) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {encerradasHoje.length > 0 && (
          <>
            <h3 className="mt-3.5 mb-1 text-[14px] font-bold text-slate-900">Encerradas hoje</h3>
            <ul className="divide-y divide-slate-100">
              {encerradasHoje.slice(0, 30).map((p) => {
                const sp = serieDaParada(p)
                return (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-1.5 text-[14px]">
                    <span className="min-w-0">
                      <b className="text-slate-900">{d.mapaCelulas.get(p.celula_id)?.nome}</b>
                      {sp.serie && <span className="text-slate-700"> · {sp.serie}</span>}
                      <span className="block text-[13px] text-slate-600">{ICONE_MOTIVO[p.motivo] ?? '•'} {p.motivo}{sp.texto ? `: ${sp.texto}` : ''} · {hora(p.inicio)}–{hora(p.fim!)}</span>
                    </span>
                    <b className="shrink-0 tabular-nums text-slate-800">{duracao(d.minParada(p))}</b>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>

      {nova && celulaId && (
        <NovaParada celulaId={celulaId} setCelulaId={setCelulaId} minhas={minhas} todas={todas} postoInicial={params.get('posto')}
          aoFechar={() => setNova(false)}
          aoSalvar={async (dados) => {
            const erro = await registrarParada(dados)
            if (erro) { avisar({ texto: erro, tom: 'erro' }); return false }
            setNova(false)
            await d.recarregar(['paradas'])
            avisar({ texto: 'Parada registrada', tom: 'ok' })
            window.scrollTo({ top: 0, behavior: 'smooth' })
            return true
          }} />
      )}
      {aviso}
    </div>
  )
}

function CartaoParada({ p, minha, podeEscrever, aoEncerrar }: { p: ParadaRow; minha: boolean; podeEscrever: boolean; aoEncerrar: () => void }) {
  const d = useDados()
  const sp = serieDaParada(p)
  const min = d.minParada(p)
  return (
    <article className="relative overflow-hidden rounded-2xl bg-white py-2.5 pr-3 pl-4 shadow-[0_1px_3px_rgba(15,23,42,0.10)]" aria-label={`Parada ${d.mapaCelulas.get(p.celula_id)?.nome ?? ''}`}>
      <span className="absolute inset-y-0 left-0 w-1.5 bg-[#E24B4A]" aria-hidden />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[13px] font-bold tracking-wide text-slate-600 uppercase">{d.mapaCelulas.get(p.celula_id)?.nome}{minha ? '' : ' · outra equipe'}</div>
          {sp.serie && <div className="text-[22px] leading-7 font-extrabold text-slate-900">{sp.serie}<span className="ml-1.5 text-[13px] font-normal text-slate-600">{sp.peca}</span></div>}
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[22px] leading-7 font-extrabold tabular-nums text-atraso-forte">{duracao(min)}</div>
          <div className="text-[12px] text-slate-600">desde {hora(p.inicio)}</div>
        </div>
      </div>
      <div className="mt-1 text-[15px] font-bold text-slate-900"><span aria-hidden>{ICONE_MOTIVO[p.motivo] ?? '•'}</span> {p.motivo}{sp.texto ? <span className="text-atraso-forte">: {sp.texto}</span> : null}</div>
      <div className="text-[13px] text-slate-600">{p.posto_id ? `Posto ${d.mapaPostos.get(p.posto_id)?.nome ?? ''}` : 'Célula inteira'}</div>
      {sp.enquanto && <div className="mt-0.5 text-[14px] font-semibold text-slate-800">👷 Operador: {sp.enquanto}</div>}
      {podeEscrever && (
        <button className="mt-2 min-h-12 w-full rounded-xl bg-marinho text-[16px] font-bold text-white active:brightness-90" onClick={aoEncerrar}>
          ✓ Encerrar · voltou a produzir
        </button>
      )}
    </article>
  )
}

/** Registrar parada em tela cheia: grupo/célula, série, posto, motivo, o que falta, operador e rodapé fixo. */
export function NovaParada({ celulaId, setCelulaId, minhas, todas, postoInicial, aoFechar, aoSalvar }: {
  celulaId: string
  setCelulaId: (id: string) => void
  minhas: { id: string; nome: string }[]
  todas: { id: string; nome: string }[]
  postoInicial: string | null
  aoFechar: () => void
  aoSalvar: (p: Parameters<typeof registrarParada>[0]) => Promise<boolean>
}) {
  const d = useDados()
  const [familia, setFamilia] = useState<string | null>(null)
  const [postoId, setPostoId] = useState<string | null>(postoInicial)
  const [serieSel, setSerieSel] = useState<{ serie: string; peca: string } | null>(null)
  const [motivo, setMotivo] = useState<string | null>(null)
  const [obs, setObs] = useState('')
  const [operador, setOperador] = useState<{ atividade: string | null; detalhe: string }>({ atividade: null, detalhe: '' })
  const [salvando, setSalvando] = useState(false)
  const [registro, setRegistro] = useState(false)
  const a = useAcesso()

  useEffect(() => {
    if (registro) return
    const k = (x: KeyboardEvent) => x.key === 'Escape' && aoFechar()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [aoFechar, registro])

  const minhasIds = new Set(minhas.map((c) => c.id))
  const famDe = familiaDasSeries(d.series)
  const pendentes = d.estados.filter((e) => !e.entregueEm)
  const celulasDaFamilia = familia ? new Set(pendentes.filter((e) => famDe.get(e.peca.serie) === familia).map((e) => e.peca.celula_id)) : null
  const listaCelulas = [...minhas, ...todas.filter((c) => !minhasIds.has(c.id))].filter((c) => !celulasDaFamilia || celulasDaFamilia.has(c.id))
  const abertasPorCelula = new Map<string, number>()
  for (const p of d.paradas) if (!p.fim) abertasPorCelula.set(p.celula_id, (abertasPorCelula.get(p.celula_id) ?? 0) + 1)
  const postos = postosDaCelula(d, celulaId)
  const proximo = proximoDiaUtil(d.hoje, d.cfg)
  // séries da célula que ainda faltam, as mais urgentes primeiro
  const series: EstadoPeca[] = pendentes
    .filter((e) => e.peca.celula_id === celulaId && (!familia || famDe.get(e.peca.serie) === familia))
    .sort((x, y) => (x.peca.lineOn ?? '9999').localeCompare(y.peca.lineOn ?? '9999') || x.peca.serie.localeCompare(y.peca.serie))
    .slice(0, 12)
  const ehMaterial = motivo === 'Falta de material'
  const falta = !serieSel ? 'Escolha a série parada' : !motivo ? 'Escolha o motivo'
    : ehMaterial && obs.trim().length < 2 ? 'Diga o que falta' : ehMaterial && !operador.atividade ? 'Diga o que o operador vai fazer' : null

  function trocarCelula(id: string) { setCelulaId(id); setPostoId(null); setSerieSel(null) }
  // motivo Qualidade: antes de gravar a parada, a tela do registro pede foto, tipo e descrição
  const qualidade = ehQualidade(motivo)
  const estadoSel = serieSel ? pendentes.find((e) => e.peca.celula_id === celulaId && e.peca.serie === serieSel.serie && e.peca.peca === serieSel.peca) : undefined
  const postoSel = postos.find((x) => x.id === postoId)
  const ctxQ = estadoSel ? {
    ...contextoDaPeca(d, estadoSel, postoSel?.real?.id ?? null, 'parada'),
    posto_nome: postoSel?.nome ?? null,
    ...(postoSel ? { operacao: postoSel.etapa, etapa: estadoSel.peca.etapas.find((t) => t.operacao.trim().toUpperCase() === postoSel.etapa.trim().toUpperCase())?.etapa ?? null } : {}),
  } : null
  async function registrar(q?: Preenchido) {
    if (falta || !motivo) return
    const p = postoSel
    const texto = [p && !p.real ? `Etapa ${p.etapa}` : '', q?.tipo, obs.trim()].filter(Boolean).join(' · ') || null
    setSalvando(true)
    await aoSalvar({
      celula_id: celulaId, posto_id: p?.real?.id ?? null, motivo, obs: texto,
      serie: serieSel?.serie ?? null, peca: serieSel?.peca ?? null, enquanto: textoOperador(operador),
      qualidade: q && ctxQ ? { p: q, ctx: ctxQ, lider_nome: a.colaborador_nome ?? a.nome } : undefined,
    })
    setSalvando(false)
  }

  const titulo = (n: number, t: string, extra?: string) => (
    <div className="mb-1.5 flex items-center gap-2 text-[15px] font-bold text-slate-900">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-marinho text-[12px] text-white">{n}</span>{t}
      {extra && <span className="text-[13px] font-semibold text-slate-500">{extra}</span>}
    </div>
  )
  const chip = (on: boolean) => `min-h-11 shrink-0 rounded-xl border px-3 text-[14px] font-bold ${on ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-800'}`

  return (
    <div className="fixed inset-0 z-40 flex items-stretch justify-center bg-slate-900/40 lg:items-center lg:p-6" onClick={aoFechar}>
      <div role="dialog" aria-modal="true" aria-label="Registrar parada" onClick={(x) => x.stopPropagation()}
        className="flex h-dvh w-full max-w-lg flex-col overflow-hidden bg-white shadow-xl lg:h-auto lg:max-h-[92dvh] lg:rounded-2xl">
        <div className="flex shrink-0 items-center gap-2.5 bg-marinho px-3 py-2 text-white">
          <button className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/15 text-xl font-bold" aria-label="Fechar" onClick={aoFechar}>✕</button>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] leading-4 text-white/80">Nova parada</div>
            <div className="truncate text-[18px] leading-6 font-extrabold">{d.mapaCelulas.get(celulaId)?.nome ?? ''}{serieSel ? ` · ${serieSel.serie}` : ''}</div>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3.5 py-3">
          <div>
            {titulo(1, 'Célula')}
            <div className="-mx-3.5 flex gap-1.5 overflow-x-auto px-3.5 pb-1" role="group" aria-label="Grupo de peças">
              {[null, ...FAMILIAS].map((f) => (
                <button key={f ?? '*'} className={`${chip(familia === f)} min-h-9 rounded-full text-[13px]`} onClick={() => {
                  setFamilia(f); setSerieSel(null); setPostoId(null)
                  if (f) {
                    const cels = new Set(pendentes.filter((e) => famDe.get(e.peca.serie) === f).map((e) => e.peca.celula_id))
                    if (!cels.has(celulaId)) { const primeira = [...minhas, ...todas].find((c) => cels.has(c.id)); if (primeira) trocarCelula(primeira.id) }
                  }
                }}>{f ? nomeFam(f) : 'Todas as máquinas'}</button>
              ))}
            </div>
            <div className="-mx-3.5 mt-1.5 flex gap-1.5 overflow-x-auto px-3.5 pb-1" role="group" aria-label="Célula">
              {listaCelulas.map((c) => (
                <button key={c.id} className={chip(c.id === celulaId)} onClick={() => trocarCelula(c.id)}>
                  {c.nome}
                  {abertasPorCelula.get(c.id) ? <span className="ml-1.5 rounded-full bg-[#E24B4A] px-1.5 text-xs text-white">❚❚ {abertasPorCelula.get(c.id)}</span> : null}
                </button>
              ))}
            </div>
          </div>

          <div>
            {titulo(2, 'Qual série está parada?')}
            {series.length === 0 ? <p className="text-[14px] text-slate-600">Nenhuma peça pendente nesta célula.</p> : (
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Série">
                {series.map((e) => {
                  const on = serieSel?.serie === e.peca.serie && serieSel.peca === e.peca.peca
                  const urgente = !!prioridadeDa(e, d.hoje, proximo)
                  return (
                    <button key={e.peca.chave} aria-pressed={on} onClick={() => setSerieSel(on ? null : { serie: e.peca.serie, peca: e.peca.peca })}
                      className={`min-h-12 rounded-xl border-2 px-2.5 py-1 text-left ${on ? 'border-marinho bg-[#E8E6FA]' : 'border-slate-200 bg-white'}`}>
                      <span className="block text-[17px] leading-5 font-extrabold text-slate-900">{e.peca.serie}</span>
                      <span className={`block text-[12px] leading-4 ${urgente ? 'font-bold text-atraso-forte' : 'text-slate-600'}`}>
                        entrada {dataBR(e.peca.lineOn)}{e.peca.peca.includes('CABEÇA') ? ' · cabeça' : ''}{e.proxima ? ` · ${e.proxima.operacao}` : ''}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div>
            {titulo(3, 'Onde?')}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Posto">
              <button className={chip(postoId === null)} onClick={() => setPostoId(null)}>Célula inteira</button>
              {postos.map((p) => <button key={p.id} className={chip(postoId === p.id)} onClick={() => setPostoId(p.id)}>{p.nome}</button>)}
            </div>
          </div>

          <div>
            {titulo(4, 'Motivo', '1 toque')}
            <GradeMotivos valor={motivo} aoMudar={setMotivo} />
          </div>

          {motivo && (
            <div>
              <label className="mb-1.5 block text-[15px] font-bold text-slate-900" htmlFor="obs-parada">
                {ehMaterial ? 'O que falta?' : 'Observação'} <span className={`text-[13px] font-semibold ${ehMaterial ? 'text-atraso-forte' : 'text-slate-500'}`}>{ehMaterial ? 'obrigatório' : 'opcional'}</span>
              </label>
              <input id="obs-parada" className="campo" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300}
                placeholder={ehMaterial ? 'Ex.: Scase, chapa 12,7, kit de fixação' : 'O que aconteceu?'} />
            </div>
          )}
          {motivo && <CampoOperador obrigatorio={ehMaterial} valor={operador} aoMudar={setOperador} />}
          {qualidade && ctxQ && <AvisoQualidade />}
        </div>

        <div className="shrink-0 border-t border-slate-200 bg-white px-3.5 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.625rem)]">
          {falta && <p className="mb-1.5 text-center text-[13px] font-semibold text-slate-600">{falta}</p>}
          <button className="min-h-14 w-full rounded-xl bg-atraso-forte text-lg font-extrabold text-white active:brightness-90 disabled:opacity-40"
            disabled={!!falta || salvando} onClick={() => (qualidade && ctxQ ? setRegistro(true) : registrar())}>
            {salvando ? 'Salvando…' : qualidade && ctxQ ? 'Continuar →' : '❚❚ Registrar parada'}
          </button>
        </div>
      </div>
      {registro && ctxQ && (
        <div onClick={(x) => x.stopPropagation()}>
          <RegistroQualidade ctx={ctxQ} rotuloBotao="❚❚ Registrar parada" aoFechar={() => setRegistro(false)} aoConfirmar={(q) => registrar(q)} />
        </div>
      )}
    </div>
  )
}
