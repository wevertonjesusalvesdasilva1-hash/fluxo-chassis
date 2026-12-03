import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { dataBR, hora } from '../componentes/ui'
import { useDados } from '../dados'
import { primeiroNome } from '../placar'
import {
  type FeitoPlano, type TurnoRef, criarCache, indexarEntregas, paradaAberta, pecasDoTurno, performance, rotuloAnterior, turnoAnteriorDaCelula,
  turnoAntes, turnosDaSemana,
} from '../placarCelula'

// Cores do placar (TV): fundo escuro, verde na meta (a partir da meta de Cadastros, hoje 85%), vermelho suave abaixo.
const COR = {
  fundo: '#0B1228', verde: '#1E9E4A', vermelho: '#D9534F', komatsu: '#FFC20E',
  verdeClaro: '#E9F6EE', vermelhoClaro: '#FDEDEC', cinzaClaro: '#EEF1F6', texto: '#0F172A', sec: '#475569',
}

type Aba = 'atual' | 'anterior' | 'semana'
const ABAS: [Aba, string][] = [['atual', 'Turno atual'], ['anterior', 'Turno anterior'], ['semana', 'Semana']]
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const semDe = (data: string) => SEM[new Date(`${data}T12:00:00-03:00`).getUTCDay()]
const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`)
const fmtH = (v: number) => `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`
const nomeCm = (s: string | null | undefined) => (s ? s.split('/').map((x) => primeiroNome(x)).join('/') : '—')
const nomeTurno = (t: TurnoRef) => `${t.turno === 'DIA' ? 'Dia' : 'Noite'} ${semDe(t.data)} ${dataBR(t.data)}`
const soma = (xs: (FeitoPlano | undefined)[]) => xs.reduce<FeitoPlano>((a, x) => ({ feito: a.feito + (x?.feito ?? 0), plano: a.plano + (x?.plano ?? 0) }), { feito: 0, plano: 0 })

/** Placar da Célula: só leitura, para a TV da área e para consulta no celular. */
export default function PlacarCelula() {
  const d = useDados()
  const [sp, setSp] = useSearchParams()
  const aba: Aba = (['atual', 'anterior', 'semana'] as Aba[]).find((x) => x === sp.get('aba')) ?? 'atual'
  const tv = sp.get('tv') === '1'
  const equipeSel = sp.get('equipe')
  const mudar = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }) }

  // modo TV: tela cheia, sem menu, tela sempre acesa
  useEffect(() => {
    if (!tv) return
    document.body.classList.add('modo-tv')
    let trava: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    nav.wakeLock?.request('screen').then((t) => { trava = t }).catch(() => {})
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') mudar('tv', null) }
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('keydown', esc); trava?.release().catch(() => {}); document.body.classList.remove('modo-tv') }
  }, [tv]) // eslint-disable-line react-hooks/exhaustive-deps
  async function alternarTv() {
    const novo = !tv
    mudar('tv', novo ? '1' : null)
    try {
      if (novo && !document.fullscreenElement) await document.documentElement.requestFullscreen?.()
      if (!novo && document.fullscreenElement) await document.exitFullscreen?.()
    } catch { /* navegador sem tela cheia: segue no modo TV mesmo assim */ }
  }

  const minuto = Math.floor(d.agora.getTime() / 60000)
  const atual: TurnoRef = d.turnoAtual
  const m = useMemo(() => {
    const fp = criarCache(d)
    const entregas = indexarEntregas(d.estados, d.apontamentos)
    const eqOrdem = new Map(d.equipes.map((e) => [e.id, e]))
    const celulas = d.celulas.filter((c) => c.tipo === 'producao' && c.ativo).sort((a, b) => {
      const ea = a.equipe_id ? eqOrdem.get(a.equipe_id) : undefined, eb = b.equipe_id ? eqOrdem.get(b.equipe_id) : undefined
      return (ea ? ea.ordem : 9999) - (eb ? eb.ordem : 9999) || (ea?.nome ?? '').localeCompare(eb?.nome ?? '') || a.ordem - b.ordem || a.nome.localeCompare(b.nome)
    })
    const equipes = [...d.equipes].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
      .filter((e) => celulas.some((c) => c.equipe_id === e.id))
    return { fp, entregas, celulas, equipes }
  }, [d.estados, d.apontamentos, d.paradas, d.presencas, d.colaboradores, d.celulas, d.equipes, d.cfg, minuto]) // eslint-disable-line react-hooks/exhaustive-deps

  // turno anterior "geral" (o último em que alguma célula trabalhou), usado na aba e no rodapé
  const anteriorGeral = useMemo(() => {
    let x = turnoAntes(atual)
    for (let i = 0; i < 30; i++, x = turnoAntes(x)) if ([...m.fp(x).values()].some((v) => v.plano > 0.005)) return x
    return turnoAntes(atual)
  }, [m, atual.data, atual.turno]) // eslint-disable-line react-hooks/exhaustive-deps
  const ref = aba === 'anterior' ? anteriorGeral : atual

  const celulasVis = equipeSel ? m.celulas.filter((c) => c.equipe_id === equipeSel) : m.celulas
  const equipesVis = equipeSel ? m.equipes.filter((e) => e.id === equipeSel) : m.equipes
  const cartoes = celulasVis.map((c) => {
    const eq = c.equipe_id ? d.equipes.find((e) => e.id === c.equipe_id) : undefined
    const fp = m.fp(ref).get(c.id)
    const ant = turnoAnteriorDaCelula(d, m.fp, c.id, ref)
    const parada = aba === 'atual' ? paradaAberta(d.paradas, c.id) : null
    const minParadas = aba === 'anterior'
      ? d.paradas.filter((p) => p.celula_id === c.id && p.data_turno === ref.data && p.turno === ref.turno).reduce((s, p) => s + d.minParada(p), 0)
      : 0
    return {
      id: c.id, nome: c.nome,
      sub: `${eq?.nome ?? 'Sem equipe'} · ${nomeCm(c.cm_dia)} · noite: ${nomeCm(c.cm_noite)}`,
      fp, perf: performance(fp), pecas: pecasDoTurno(d, m.entregas, c.id, ref),
      ant: ant ? { rotulo: rotuloAnterior(ref, ant), perf: performance(m.fp(ant).get(c.id)) } : null,
      parada, minParadas,
    }
  })

  const linhaEquipe = (eqId: string) => {
    const ids = m.celulas.filter((c) => c.equipe_id === eqId).map((c) => c.id)
    const de = (t: TurnoRef) => performance(soma(ids.map((id) => m.fp(t).get(id))))
    // dia inteiro (dia + noite) da data do turno; a noite ainda não começada não pesa (plano zero)
    const doDia = performance(soma((['DIA', 'NOITE'] as const).flatMap((t) => ids.map((id) => m.fp({ data: ref.data, turno: t }).get(id)))))
    let ant = turnoAntes(ref)
    for (let i = 0; i < 30 && (de(ant) == null); i++) ant = turnoAntes(ant)
    return { atual: de(ref), doDia, ant: de(ant), rotuloAnt: rotuloAnterior(ref, ant) }
  }

  const tela = useTamanhoTela()
  const grade = gradeDaTv(aba === 'semana' ? 0 : cartoes.length, tela.w, tela.h)
  const base = tv
    ? { position: 'fixed' as const, inset: 0, zIndex: 60, overflow: 'auto', fontSize: `${aba === 'semana' ? Math.min(tela.w / 100, tela.h / 60) : grade.fonte}px`, background: COR.fundo }
    : { background: COR.fundo }
  return (
    <div style={base} className={tv ? 'p-[1.2em]' : '-mx-4 -mt-5 min-h-dvh px-4 pt-4 pb-6 text-[15px] lg:mx-0 lg:mt-0 lg:min-h-0 lg:rounded-2xl lg:p-5'} aria-label="Performance da Célula">
      <Topo aba={aba} tv={tv} equipes={m.equipes} equipe={equipeSel} aoEquipe={(x) => mudar('equipe', x)} refTurno={ref} atual={atual} agora={d.agora} em={d.atualizadoEm} aoVivo={d.aoVivo}
        aoAba={(x) => mudar('aba', x === 'atual' ? null : x)} aoTv={alternarTv} />

      {aba === 'semana' ? (
        <Semana d={d} m={{ ...m, celulas: celulasVis }} atual={atual} />
      ) : (
        <>
          <div className={`mt-[0.9em] grid gap-[0.9em] ${tv ? '' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'}`}
            style={tv ? { gridTemplateColumns: `repeat(${grade.colunas}, minmax(0, 1fr))` } : undefined}>
            {cartoes.map((c) => <Cartao key={c.id} c={c} anterior={aba === 'anterior'} agora={d.agora} meta={d.cfg.meta} />)}
            {!cartoes.length && <p className="text-white/80">Nenhuma célula de produção cadastrada.</p>}
          </div>
          <div className={`mt-[0.9em] grid gap-[0.6em] ${tv ? 'grid-cols-3' : 'grid-cols-1 md:grid-cols-3'}`}>
            {equipesVis.map((e) => {
              const l = linhaEquipe(e.id)
              return (
                <div key={e.id} className="flex items-center gap-[0.6em] rounded-[0.6em] border border-white/15 bg-white/5 px-[0.9em] py-[0.55em] text-white">
                  <b className="text-[1.05em] whitespace-nowrap">{e.nome}</b>
                  <span className="min-w-0 flex-1 truncate text-[0.8em] text-white/70">
                    {aba === 'atual' && <>hoje {pct(l.doDia)} · </>}{l.rotuloAnt.toLowerCase()} {pct(l.ant)}
                  </span>
                  <b className="text-[1.5em] tabular-nums" style={{ color: l.atual == null ? '#CBD5E1' : l.atual >= d.cfg.meta ? '#4ADE80' : '#F19A97' }}>{pct(l.atual)}</b>
                </div>
              )
            })}
          </div>
        </>
      )}

      <p className="mt-[0.8em] flex flex-wrap items-center gap-x-[1.2em] gap-y-[0.3em] text-[0.8em] text-white/75">
        <span className="inline-flex items-center gap-[0.4em]"><i className="inline-block h-[0.8em] w-[0.8em] rounded-[0.15em]" style={{ background: COR.verde }} />Na meta: {pct(d.cfg.meta)} ou mais</span>
        <span className="inline-flex items-center gap-[0.4em]"><i className="inline-block h-[0.8em] w-[0.8em] rounded-[0.15em]" style={{ background: COR.vermelho }} />Abaixo da meta: menos de {pct(d.cfg.meta)}</span>
        <span>Performance = feito ÷ plano até agora</span>
      </p>
    </div>
  )
}

function Topo({ aba, tv, equipes, equipe, aoEquipe, refTurno, atual, agora, em, aoVivo, aoAba, aoTv }: {
  aba: Aba; tv: boolean; equipes: { id: string; nome: string }[]; equipe: string | null; aoEquipe: (id: string | null) => void; refTurno: TurnoRef; atual: TurnoRef; agora: Date; em: number; aoVivo: boolean
  aoAba: (a: Aba) => void; aoTv: () => void
}) {
  const [, tic] = useState(0)
  useEffect(() => { const t = window.setInterval(() => tic((x) => x + 1), 1000); return () => window.clearInterval(t) }, [])
  const s = em ? Math.max(0, Math.round((Date.now() - em) / 1000)) : null
  const ha = s == null ? '—' : s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h`
  const sub = aba === 'semana'
    ? `Semana até ${nomeTurno(atual).toLowerCase()}`
    : aba === 'anterior' ? `Turno anterior · ${nomeTurno(refTurno).toLowerCase()} · resultado final`
      : `Turno ${atual.turno === 'DIA' ? 'dia' : 'noite'} · ${semDe(atual.data)} ${dataBR(atual.data)} · ${hora(agora)}`
  return (
    <div role="banner" className="flex flex-wrap items-center gap-x-[1.2em] gap-y-[0.6em] text-white">
      <div className="flex min-w-0 items-center gap-[1em]">
        <span className="border-b-[0.18em] pb-[0.1em] text-[1.05em] font-extrabold tracking-[0.12em]" style={{ borderColor: COR.komatsu }}>KOMATSU</span>
        <div className="min-w-0">
          <h1 className="text-[1.6em] leading-tight font-bold">Performance da Célula</h1>
          <p className="text-[0.85em] text-white/75">
            {sub} · <span className="inline-flex items-center gap-[0.3em]"><i className={`inline-block h-[0.5em] w-[0.5em] rounded-full ${aoVivo ? 'bg-[#4ADE80]' : 'bg-komatsu'}`} />atualizado há {ha}</span>
          </p>
        </div>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-[0.4em]">
        {ABAS.map(([k, t]) => (
          <button key={k} onClick={() => aoAba(k)} aria-pressed={aba === k}
            className="min-h-[2.4em] rounded-full border px-[0.9em] text-[0.85em] font-bold"
            style={aba === k ? { background: COR.komatsu, borderColor: COR.komatsu, color: COR.texto } : { borderColor: 'rgba(255,255,255,.3)', color: '#fff' }}>
            {t}
          </button>
        ))}
        <select value={equipe ?? ''} onChange={(e) => aoEquipe(e.target.value || null)} aria-label="Equipe"
          className="min-h-[2.4em] rounded-full border border-white/30 bg-transparent px-[0.7em] text-[0.85em] font-bold text-white">
          <option value="" className="text-slate-900">Todas as equipes</option>
          {equipes.map((e) => <option key={e.id} value={e.id} className="text-slate-900">{e.nome}</option>)}
        </select>
        <button onClick={aoTv} className="min-h-[2.4em] rounded-full border border-white/30 px-[0.9em] text-[0.85em] font-bold text-white/90" title={tv ? 'Sair da tela cheia (Esc)' : 'Tela cheia para a TV'}>
          {tv ? '✕ Sair' : '⛶ Modo TV'}
        </button>
        {!tv && <Link to="/mais" className="grid min-h-[2.4em] place-items-center rounded-full border border-white/30 px-[0.9em] text-[0.85em] font-bold text-white/90">‹ Mais</Link>}
      </div>
    </div>
  )
}

function useTamanhoTela() {
  const ler = () => ({ w: window.innerWidth, h: window.innerHeight })
  const [t, setT] = useState(ler)
  useEffect(() => { const f = () => setT(ler()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])
  return t
}

/**
 * Na TV todos os cartões cabem na tela, sem rolar: testa de 1 a 6 colunas e fica com a que deixa a letra maior.
 * Medidas em "em": cartão ≈ 37 de largura × 14 de altura; topo + rodapé ≈ 9 de altura.
 */
function gradeDaTv(n: number, w: number, h: number) {
  let melhor = { colunas: 3, fonte: Math.min(w / 113, h / 40) }
  if (!n) return melhor
  melhor = { colunas: 1, fonte: 0 }
  for (let c = 1; c <= 6; c++) {
    const linhas = Math.ceil(n / c)
    const fonte = Math.min(w / (c * 37 + 2.5), h / (linhas * 14.2 + 10.5))
    if (fonte > melhor.fonte) melhor = { colunas: c, fonte }
  }
  return { colunas: melhor.colunas, fonte: Math.min(44, Math.max(9, melhor.fonte)) }
}

interface DadosCartao {
  id: string; nome: string; sub: string; fp: FeitoPlano | undefined; perf: number | null
  pecas: { entregues: number; planejadas: number }
  ant: { rotulo: string; perf: number | null } | null
  parada: { inicio: string; motivo: string } | null
  minParadas: number
}

function Cartao({ c, anterior, agora, meta }: { c: DadosCartao; anterior: boolean; agora: Date; meta: number }) {
  const acima = c.perf != null && c.perf >= meta
  const cor = c.perf == null ? '#64748B' : acima ? COR.verde : COR.vermelho
  const fundo = c.perf == null ? COR.cinzaClaro : acima ? COR.verdeClaro : COR.vermelhoClaro
  const minParada = c.parada ? Math.max(0, Math.floor((agora.getTime() - new Date(c.parada.inicio).getTime()) / 60000)) : 0
  const durParada = minParada < 60 ? `${minParada} min` : `${Math.floor(minParada / 60)} h ${String(minParada % 60).padStart(2, '0')} min`
  return (
    <article className="flex min-w-0 flex-col rounded-[0.8em] border-[0.16em] p-[0.9em]" style={{ borderColor: cor, background: fundo, color: COR.texto }} aria-label={c.nome}>
      <div className="flex items-start justify-between gap-[0.6em]">
        <div className="min-w-0">
          <h2 className="truncate text-[1.3em] leading-tight font-bold">{c.nome}</h2>
          <p className="truncate text-[0.75em]" style={{ color: COR.sec }}>{c.sub}</p>
        </div>
        {c.perf != null && (
          <span className="shrink-0 rounded-[0.35em] px-[0.6em] py-[0.15em] text-[0.7em] font-extrabold tracking-wide whitespace-nowrap text-white" style={{ background: cor }}>
            {acima ? '▲ NA META' : '▼ ABAIXO DA META'}
          </span>
        )}
      </div>
      <div className="mt-[0.3em] flex items-center gap-[0.8em]">
        <b className="text-[3.6em] leading-none font-extrabold tracking-tight tabular-nums" style={{ color: cor }}>{c.perf == null ? '—' : pct(c.perf)}</b>
        <div className="min-w-0 flex-1 text-[0.8em]">
          {c.perf == null ? (
            <p style={{ color: COR.sec }}>Sem plano {anterior ? 'neste turno' : 'ainda'}<br />{c.fp ? <><b className="text-[1.1em]" style={{ color: COR.texto }}>{fmtH(c.fp.feito)}</b> feito</> : null}</p>
          ) : (
            <>
              <p><b className="text-[1.15em]">{fmtH(c.fp!.feito)}</b> feito</p>
              <p>de <b className="text-[1.15em]">{fmtH(c.fp!.plano)}</b> {anterior ? 'do plano do turno' : 'do plano até agora'}</p>
              <div className="mt-[0.35em] h-[0.5em] overflow-hidden rounded-full bg-black/10" aria-hidden>
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, (c.perf ?? 0) * 100)}%`, background: cor }} />
              </div>
            </>
          )}
        </div>
      </div>
      <div className="mt-[0.5em] flex items-baseline justify-between gap-[0.6em] border-t border-black/10 pt-[0.45em] text-[0.8em]">
        <span>Peças do turno <b className="text-[1.15em]">{c.pecas.entregues} de {c.pecas.planejadas}</b></span>
        {c.ant && <span className="text-right">{c.ant.rotulo} <b className="text-[1.1em]">{pct(c.ant.perf)}</b></span>}
      </div>
      <div className="mt-auto pt-[0.45em]">
        {c.parada ? (
          <p className="truncate rounded-[0.35em] px-[0.6em] py-[0.25em] text-[0.8em] font-bold text-white" style={{ background: COR.vermelho }}>
            ● Parado há {durParada} · {c.parada.motivo}
          </p>
        ) : anterior ? (
          <p className="px-[0.2em] text-[0.8em] font-semibold" style={{ color: COR.sec }}>{c.minParadas > 0 ? `Parou ${Math.round(c.minParadas)} min no turno` : 'Sem parada no turno'}</p>
        ) : (
          <p className="px-[0.2em] text-[0.8em] font-semibold" style={{ color: COR.sec }}>▶ produzindo</p>
        )}
      </div>
    </article>
  )
}

function Semana({ d, m, atual }: {
  d: ReturnType<typeof useDados>
  m: { fp: ReturnType<typeof criarCache>; celulas: ReturnType<typeof useDados>['celulas'] }
  atual: TurnoRef
}) {
  const turnos = turnosDaSemana(atual)
  return (
    <div className="mt-[0.9em] grid grid-cols-1 gap-[0.7em] xl:grid-cols-2">
      {m.celulas.map((c) => {
        const eq = c.equipe_id ? d.equipes.find((e) => e.id === c.equipe_id)?.nome : null
        const vals = turnos.map((t) => ({ t, fp: m.fp(t).get(c.id) })).filter((x) => (x.fp?.plano ?? 0) > 0.005)
        const media = performance(soma(vals.map((x) => x.fp)))
        const corMedia = media == null ? '#64748B' : media >= d.cfg.meta ? COR.verde : COR.vermelho
        return (
          <article key={c.id} className="rounded-[0.8em] bg-white p-[0.8em]" style={{ color: COR.texto }} aria-label={c.nome}>
            <div className="flex items-baseline justify-between gap-[0.6em]">
              <div className="min-w-0">
                <h2 className="truncate text-[1.15em] font-bold">{c.nome}</h2>
                <p className="text-[0.75em]" style={{ color: COR.sec }}>{eq ?? 'Sem equipe'}</p>
              </div>
              <span className="text-right text-[0.75em]" style={{ color: COR.sec }}>média <b className="block text-[2em] leading-none tabular-nums" style={{ color: corMedia }}>{pct(media)}</b></span>
            </div>
            <div className="mt-[0.5em] flex flex-wrap gap-[0.35em]">
              {vals.map(({ t, fp }) => {
                const p = performance(fp)
                const ok = p != null && p >= d.cfg.meta
                return (
                  <span key={`${t.data}${t.turno}`} className="min-w-[4.6em] rounded-[0.4em] px-[0.45em] py-[0.2em] text-center text-white"
                    style={{ background: ok ? COR.verde : COR.vermelho }} title={`${nomeTurno(t)} · ${fmtH(fp!.feito)} de ${fmtH(fp!.plano)}`}>
                    <span className="block text-[0.68em] font-semibold opacity-90">{semDe(t.data)} {t.turno === 'DIA' ? '☀' : '☾'}</span>
                    <b className="text-[0.95em] tabular-nums">{pct(p)}</b>
                  </span>
                )
              })}
              {!vals.length && <span className="text-[0.85em]" style={{ color: COR.sec }}>Sem turno com plano nesta semana.</span>}
            </div>
          </article>
        )
      })}
    </div>
  )
}
