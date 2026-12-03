// Registro de qualidade: foto + tipo de defeito + descrição escrita + ação imediata.
// Abre quando o líder escolhe "Qualidade/retrabalho" no atraso ou na parada (migração 8).
// Sem sinal: o registro e as fotos ficam no celular (IndexedDB) e sobem depois, sem duplicar.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { EstadoPeca } from './calculo'
import type { Dados } from './dados'
import { ehErroDeRede, registrarErro } from './rede'
import { erroTexto, sb } from './supabase'

export const MOTIVO_QUALIDADE = 'Qualidade/retrabalho'
export const TIPOS_PADRAO = ['Porosidade', 'Trinca', 'Mordedura', 'Falta de fusão', 'Respingo', 'Dimensional', 'Empeno', 'Peça recebida com defeito', 'Outro']
export const ACOES = ['Retrabalho no posto', 'Peça segregada', 'Chamei a qualidade'] as const
export const STATUS = { aberto: 'Aberto', qualidade: 'Com a qualidade', resolvido: 'Resolvido' } as const
export type StatusQ = keyof typeof STATUS
export const MIN_DESCRICAO = 20
export const ehQualidade = (motivo: string | null | undefined) => motivo === MOTIVO_QUALIDADE

/** O que já vem preenchido quando a tela abre. */
export interface ContextoQualidade {
  origem: 'atraso' | 'parada'
  serie: string | null
  modelo: string | null
  peca: string | null
  etapa: number | null
  operacao: string | null
  posto_id: string | null
  posto_nome: string | null
  celula_id: string
  equipe_id: string | null
}

/** Contexto de uma peça/etapa (série, etapa e posto já preenchidos). */
export function contextoDaPeca(d: Pick<Dados, 'celulas' | 'postos'>, e: EstadoPeca, postoId: string | null, origem: 'atraso' | 'parada'): ContextoQualidade {
  const posto = postoId ? d.postos.find((p) => p.id === postoId) : undefined
  return {
    origem, serie: e.peca.serie, modelo: e.peca.modelo ?? null, peca: e.peca.peca ?? null,
    etapa: e.proxima?.etapa ?? null, operacao: e.proxima?.operacao ?? null,
    posto_id: posto?.id ?? null, posto_nome: posto?.nome ?? null,
    celula_id: e.peca.celula_id, equipe_id: d.celulas.find((c) => c.id === e.peca.celula_id)?.equipe_id ?? null,
  }
}

export interface RegistroQ {
  id: string
  em: string
  origem: 'atraso' | 'parada'
  serie: string | null
  modelo: string | null
  peca: string | null
  etapa: number | null
  operacao: string | null
  posto_id: string | null
  celula_id: string | null
  equipe_id: string | null
  lider_nome: string | null
  apontamento_id: string | null
  parada_id: string | null
  tipo: string
  descricao: string
  acao: string | null
  status: StatusQ
  causa: string | null
  acao_corretiva: string | null
  pendente?: boolean // ainda no celular, aguardando sinal
}

export interface FotoQ { id: string; ordem: number; miniatura: string; imagem: string }

/** O que o líder preencheu na tela. */
export interface Preenchido { tipo: string; descricao: string; acao: string | null; fotos: FotoQ[] }

interface ItemFilaQ { registro: Omit<RegistroQ, 'status' | 'causa' | 'acao_corretiva' | 'pendente'>; fotos: (FotoQ & { registro_id: string })[]; rotulo: string }

// ------------------------------------------------------------------ foto: câmera → comprimida

async function carregar(file: Blob): Promise<{ img: CanvasImageSource; w: number; h: number }> {
  try {
    const b = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { img: b, w: b.width, h: b.height }
  } catch {
    const url = URL.createObjectURL(file)
    try {
      const im = new Image()
      await new Promise<void>((ok, nao) => { im.onload = () => ok(); im.onerror = () => nao(new Error('Não foi possível ler a foto.')); im.src = url })
      return { img: im, w: im.naturalWidth, h: im.naturalHeight }
    } finally { URL.revokeObjectURL(url) }
  }
}
function reduzir(src: { img: CanvasImageSource; w: number; h: number }, lado: number, q: number) {
  const k = Math.min(1, lado / Math.max(src.w, src.h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(src.w * k)); c.height = Math.max(1, Math.round(src.h * k))
  const g = c.getContext('2d')!
  g.drawImage(src.img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', q)
}
/** Foto comprimida (lado maior ≈ 1.600 px) e miniatura (≈ 240 px) para a lista. */
export async function comprimirFoto(file: Blob, ordem: number): Promise<FotoQ> {
  const src = await carregar(file)
  return { id: crypto.randomUUID(), ordem, imagem: reduzir(src, 1600, 0.78), miniatura: reduzir(src, 240, 0.7) }
}

// ------------------------------------------------------------------ fila no celular (IndexedDB)

const BANCO = 'cal-qualidade', LOJA = 'fila', EVENTO = 'cal-fila-qualidade'
function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, nao) => {
    const r = indexedDB.open(BANCO, 1)
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(LOJA)) r.result.createObjectStore(LOJA, { keyPath: 'registro.id' }) }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => nao(r.error)
  })
}
async function loja<T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrir()
  try {
    return await new Promise<T>((ok, nao) => {
      const req = fn(db.transaction(LOJA, modo).objectStore(LOJA))
      req.onsuccess = () => ok(req.result)
      req.onerror = () => nao(req.error)
    })
  } finally { db.close() }
}
export async function lerFilaQualidade(): Promise<ItemFilaQ[]> {
  try { return await loja<ItemFilaQ[]>('readonly', (s) => s.getAll() as IDBRequest<ItemFilaQ[]>) } catch { return [] }
}
async function guardar(item: ItemFilaQ) {
  await loja('readwrite', (s) => s.put(item))
  window.dispatchEvent(new Event(EVENTO))
}
async function tirar(id: string) {
  try { await loja('readwrite', (s) => s.delete(id)) } catch { /* nada */ }
  window.dispatchEvent(new Event(EVENTO))
}

const duplicado = (e: { code?: string; message?: string } | null) => !!e && (e.code === '23505' || /duplicate key/i.test(e.message ?? ''))

/** Envia registro e fotos. O id vem do celular: reenviar o mesmo registro não duplica. */
async function enviar(item: ItemFilaQ): Promise<'ok' | 'rede' | string> {
  const { error } = await sb.from('cal_qualidade').insert(item.registro)
  if (error && ehErroDeRede(error)) return 'rede'
  if (error && !duplicado(error)) return erroTexto(error)
  for (const f of item.fotos) {
    const { error: x } = await sb.from('cal_qualidade_fotos').insert({ id: f.id, registro_id: f.registro_id, ordem: f.ordem, miniatura: f.miniatura, imagem: f.imagem })
    if (x && ehErroDeRede(x)) return 'rede'
    if (x && !duplicado(x)) return erroTexto(x)
  }
  return 'ok'
}

/**
 * Grava o registro: com sinal envia na hora; sem sinal guarda no celular ("aguardando sinal").
 * Devolve 'enviado', 'guardado' ou o texto do erro.
 */
export async function salvarQualidade(ctx: ContextoQualidade, p: Preenchido, extra: { lider_nome: string | null; apontamento_id?: string | null; parada_id?: string | null }) {
  const id = crypto.randomUUID()
  const item: ItemFilaQ = {
    registro: {
      id, em: new Date().toISOString(), origem: ctx.origem, serie: ctx.serie, modelo: ctx.modelo, peca: ctx.peca, etapa: ctx.etapa, operacao: ctx.operacao,
      posto_id: ctx.posto_id, celula_id: ctx.celula_id, equipe_id: ctx.equipe_id, lider_nome: extra.lider_nome,
      apontamento_id: extra.apontamento_id ?? null, parada_id: extra.parada_id ?? null,
      tipo: p.tipo, descricao: p.descricao.trim(), acao: p.acao,
    },
    fotos: p.fotos.map((f) => ({ ...f, registro_id: id })),
    rotulo: `${ctx.serie ?? 'Qualidade'} · ${p.tipo}`,
  }
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  const r = offline ? 'rede' : await enviar(item).catch((e) => (ehErroDeRede(e) ? 'rede' : String(e)))
  if (r === 'ok') { recarregarQualidade(); return 'enviado' as const }
  if (r === 'rede') {
    try { await guardar(item) } catch { return 'Sem sinal e sem espaço no celular para guardar a foto.' }
    return 'guardado' as const
  }
  registrarErro('qualidade', `${item.rotulo}: ${r}`)
  return r
}

let enviando = false
/** Sobe o que ficou no celular. */
export async function enviarFilaQualidade() {
  if (enviando || (typeof navigator !== 'undefined' && navigator.onLine === false)) return
  enviando = true
  try {
    let algum = false
    for (const it of await lerFilaQualidade()) {
      const r = await enviar(it).catch((e) => (ehErroDeRede(e) ? 'rede' : String(e)))
      if (r === 'rede') break
      if (r !== 'ok') registrarErro('qualidade-fila', `${it.rotulo}: ${r}`)
      await tirar(it.registro.id) // enviado (ou recusado pelo banco: não adianta tentar de novo)
      algum = true
    }
    if (algum) recarregarQualidade()
  } finally { enviando = false }
}

/** Quantos registros de qualidade esperam sinal (e envia sozinho a cada 20 s e quando a rede volta). */
export function useFilaQualidade() {
  const [n, setN] = useState(0)
  useEffect(() => {
    const ler = () => { lerFilaQualidade().then((l) => setN(l.length)) }
    ler()
    const tentar = () => { enviarFilaQualidade().finally(ler) }
    tentar()
    window.addEventListener(EVENTO, ler)
    window.addEventListener('online', tentar)
    const t = window.setInterval(tentar, 20000)
    return () => { window.removeEventListener(EVENTO, ler); window.removeEventListener('online', tentar); window.clearInterval(t) }
  }, [])
  return { n, enviarAgora: () => enviarFilaQualidade() }
}

// ------------------------------------------------------------------ registros e tipos (lidos do banco)

interface Estado { registros: RegistroQ[] | null; tipos: { nome: string; ordem: number; ativo: boolean }[] | null; erro: string | null; carregado: boolean }
let estado: Estado = { registros: null, tipos: null, erro: null, carregado: false }
const ouvintes = new Set<() => void>()
const avisar = () => ouvintes.forEach((f) => f())
let carregando: Promise<void> | null = null
let canal: ReturnType<typeof sb.channel> | null = null

const CAMPOS = 'id,em,origem,serie,modelo,peca,etapa,operacao,posto_id,celula_id,equipe_id,lider_nome,apontamento_id,parada_id,tipo,descricao,acao,status,causa,acao_corretiva'

export function recarregarQualidade(): Promise<void> {
  carregando = (async () => {
    const desde = new Date(Date.now() - 180 * 86400000).toISOString()
    const [r, t] = await Promise.all([
      sb.from('cal_qualidade').select(CAMPOS).gte('em', desde).order('em', { ascending: false }).limit(2000),
      sb.from('cal_qualidade_tipos').select('nome,ordem,ativo').order('ordem').order('nome'),
    ])
    // sem a migração 8 as tabelas não existem: a tela usa a lista padrão e avisa
    const falta = (e: { message?: string; code?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|not find the table/i.test(e.message ?? ''))
    estado = {
      registros: r.error ? (falta(r.error) ? null : estado.registros) : (r.data as RegistroQ[]),
      tipos: t.error ? null : (t.data as Estado['tipos']),
      erro: r.error && !falta(r.error) ? erroTexto(r.error) : null,
      carregado: true,
    }
    avisar()
  })().finally(() => { carregando = null })
  return carregando
}

function assinar(fn: () => void) {
  ouvintes.add(fn)
  if (!estado.carregado && !carregando) recarregarQualidade()
  if (!canal) {
    canal = sb.channel('cal-qualidade')
      .on('postgres_changes', { event: '*', schema: 'fluxo_chassis', table: 'cal_qualidade' }, () => { recarregarQualidade() })
      .on('postgres_changes', { event: '*', schema: 'fluxo_chassis', table: 'cal_qualidade_tipos' }, () => { recarregarQualidade() })
      .subscribe()
  }
  const t = window.setInterval(() => { recarregarQualidade() }, 60000)
  return () => { ouvintes.delete(fn); window.clearInterval(t) }
}

/** Registros de qualidade (últimos 180 dias) e tipos de defeito. `registros === null`: migração 8 não rodada. */
export function useQualidade() {
  const e = useSyncExternalStore(assinar, () => estado)
  const tipos = e.tipos?.filter((x) => x.ativo).map((x) => x.nome)
  return { ...e, listaTipos: tipos && tipos.length ? tipos : TIPOS_PADRAO }
}

/** Fotos de um registro (miniaturas ou completas). */
export async function fotosDe(ids: string[], completas: boolean): Promise<Map<string, FotoQ[]>> {
  const m = new Map<string, FotoQ[]>()
  if (!ids.length) return m
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await sb.from('cal_qualidade_fotos').select(completas ? 'id,registro_id,ordem,miniatura,imagem' : 'id,registro_id,ordem,miniatura')
      .in('registro_id', ids.slice(i, i + 100)).order('ordem')
    for (const f of (data ?? []) as unknown as (FotoQ & { registro_id: string })[]) {
      const l = m.get(f.registro_id) ?? []
      l.push({ id: f.id, ordem: f.ordem, miniatura: f.miniatura, imagem: f.imagem ?? '' })
      m.set(f.registro_id, l)
    }
  }
  return m
}

// ------------------------------------------------------------------ tela "Registro de qualidade"

/** Aviso que aparece quando o motivo Qualidade é escolhido. */
export function AvisoQualidade() {
  return (
    <p className="rounded-xl border border-[#E0A800] bg-[#FFF4CC] px-3 py-2 text-[14px] leading-5 text-slate-900" role="note">
      📷 <b>Qualidade escolhida:</b> na próxima tela vai pedir a <b>foto</b> e a <b>descrição</b> do problema.
    </p>
  )
}

/**
 * Tela cheia, sem rolar em 360×740: foto (1 a 3, câmera), tipo (1 toque), onde/o que aconteceu (escrito, 20+ letras)
 * e o que foi feito agora. O botão só libera com foto, tipo e descrição.
 */
export function RegistroQualidade({ ctx, rotuloBotao, aoFechar, aoConfirmar }: {
  ctx: ContextoQualidade
  rotuloBotao: string
  aoFechar: () => void
  aoConfirmar: (p: Preenchido) => Promise<boolean | void>
}) {
  const { listaTipos } = useQualidade()
  const [fotos, setFotos] = useState<FotoQ[]>([])
  const [tipo, setTipo] = useState<string | null>(null)
  const [descricao, setDescricao] = useState('')
  const [acao, setAcao] = useState<string | null>(null)
  const [lendo, setLendo] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erroFoto, setErroFoto] = useState<string | null>(null)
  const [ver, setVer] = useState<FotoQ | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const letras = descricao.replace(/\s/g, '').length
  const pode = fotos.length > 0 && !!tipo && letras >= MIN_DESCRICAO && !salvando && !lendo

  useEffect(() => {
    const k = (x: KeyboardEvent) => x.key === 'Escape' && !ver && aoFechar()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [aoFechar, ver])

  const adicionar = useCallback(async (lista: FileList | null) => {
    if (!lista?.length) return
    setLendo(true); setErroFoto(null)
    try {
      const novas: FotoQ[] = []
      for (const f of Array.from(lista).slice(0, 3 - fotos.length)) novas.push(await comprimirFoto(f, 0))
      setFotos((x) => [...x, ...novas].slice(0, 3).map((f, i) => ({ ...f, ordem: i + 1 })))
    } catch (e) { setErroFoto((e as Error).message || 'Não foi possível ler a foto.') } finally {
      setLendo(false)
      if (camera.current) camera.current.value = ''
    }
  }, [fotos.length])

  async function confirmar() {
    if (!pode) return
    setSalvando(true)
    try { await aoConfirmar({ tipo: tipo!, descricao: descricao.trim(), acao, fotos }) } finally { setSalvando(false) }
  }

  const titulo = [ctx.serie, ctx.operacao, ctx.posto_nome ? `posto ${ctx.posto_nome}` : null].filter(Boolean).join(' · ')
  const chip = (on: boolean) => `min-h-9 rounded-full border px-3 text-[13px] leading-tight font-bold ${on ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-800'}`
  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-slate-900/40 lg:items-center lg:p-6">
      <div role="dialog" aria-modal="true" aria-label="Registro de qualidade" className="flex h-dvh w-full max-w-lg flex-col overflow-hidden bg-white shadow-xl lg:h-auto lg:max-h-[92dvh] lg:rounded-2xl">
        <div className="flex shrink-0 items-center gap-2.5 bg-marinho px-3 py-2 text-white">
          <button className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/15 text-xl font-bold" aria-label="Voltar" onClick={aoFechar}>‹</button>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] leading-4 text-white/80">Registro de qualidade</div>
            <div className="truncate text-[17px] leading-6 font-extrabold">{titulo || 'Qualidade'}</div>
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3.5 py-2">
          <section aria-label="Foto do problema">
            <div className="mb-1 text-[14px] font-bold text-slate-900">1. Foto do problema <span className="text-[12px] font-semibold text-atraso-forte">obrigatório · até 3</span></div>
            <div className="flex gap-2">
              {fotos.map((f) => (
                <div key={f.id} className="relative">
                  <button type="button" onClick={() => setVer(f)} aria-label={`Ver foto ${f.ordem}`}>
                    <img src={f.miniatura} alt={`Foto ${f.ordem}`} className="h-[72px] w-[72px] rounded-xl object-cover" />
                  </button>
                  <button type="button" className="absolute -top-1.5 -right-1.5 grid h-7 w-7 place-items-center rounded-full bg-slate-900 text-[13px] font-bold text-white" aria-label={`Tirar foto ${f.ordem}`}
                    onClick={() => setFotos((x) => x.filter((y) => y.id !== f.id).map((y, i) => ({ ...y, ordem: i + 1 })))}>✕</button>
                </div>
              ))}
              {fotos.length < 3 && (
                <button type="button" onClick={() => camera.current?.click()} disabled={lendo}
                  className="grid h-[72px] w-[72px] place-items-center rounded-xl border-2 border-dashed border-marinho text-center text-[13px] leading-tight font-bold text-marinho">
                  {lendo ? 'Lendo…' : <span><span className="block text-xl" aria-hidden>📷</span>+ foto</span>}
                </button>
              )}
              <input ref={camera} type="file" accept="image/*" capture="environment" multiple className="hidden" aria-label="Tirar foto" data-testid="foto-qualidade"
                onChange={(e) => adicionar(e.target.files)} />
            </div>
            {erroFoto && <p className="mt-1 text-[13px] text-atraso-forte">{erroFoto}</p>}
          </section>
          <section aria-label="Tipo de defeito">
            <div className="mb-1 text-[14px] font-bold text-slate-900">2. Tipo de defeito <span className="text-[12px] font-semibold text-atraso-forte">obrigatório</span></div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipo de defeito">
              {listaTipos.map((t) => <button key={t} type="button" className={chip(tipo === t)} aria-pressed={tipo === t} onClick={() => setTipo(t)}>{t}</button>)}
            </div>
          </section>
          <section aria-label="Onde e o que aconteceu">
            <label htmlFor="desc-qualidade" className="mb-1 block text-[14px] font-bold text-slate-900">3. Onde e o que aconteceu <span className="text-[12px] font-semibold text-atraso-forte">obrigatório · mín. {MIN_DESCRICAO} letras</span></label>
            <textarea id="desc-qualidade" rows={3} maxLength={1000} value={descricao} onChange={(e) => setDescricao(e.target.value)}
              className="campo min-h-[76px] resize-none py-2 text-[15px] leading-5" placeholder="Ex.: trinca no cordão da junta lateral esquerda, perto do furo do pino" />
            <p className={`text-right text-[12px] ${letras >= MIN_DESCRICAO ? 'text-[#146c34]' : 'text-slate-500'}`}>{letras >= MIN_DESCRICAO ? '✓ ' : ''}{letras}/{MIN_DESCRICAO} letras</p>
          </section>
          <section aria-label="O que foi feito agora">
            <div className="mb-1 text-[14px] font-bold text-slate-900">4. O que foi feito agora</div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="O que foi feito agora">
              {ACOES.map((t) => <button key={t} type="button" className={chip(acao === t)} aria-pressed={acao === t} onClick={() => setAcao(acao === t ? null : t)}>{t}</button>)}
            </div>
          </section>
        </div>
        <div className="shrink-0 border-t border-slate-200 bg-white px-3.5 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
          {!pode && !salvando && (
            <p className="mb-1 text-center text-[12px] text-slate-500">
              Falta: {[!fotos.length && 'foto', !tipo && 'tipo', letras < MIN_DESCRICAO && 'descrição'].filter(Boolean).join(', ') || '…'}
            </p>
          )}
          <button className="min-h-14 w-full rounded-xl bg-concluir text-lg font-bold text-white active:brightness-90 disabled:opacity-45" disabled={!pode} onClick={confirmar}>
            {salvando ? 'Salvando…' : rotuloBotao}
          </button>
        </div>
      </div>
      {ver && <FotoTelaCheia fotos={fotos} inicial={fotos.indexOf(ver)} aoFechar={() => setVer(null)} />}
    </div>
  )
}

/** Fotos em tela cheia, com ‹ › para passar. */
export function FotoTelaCheia({ fotos, inicial, aoFechar }: { fotos: { id: string; imagem: string; miniatura: string }[]; inicial: number; aoFechar: () => void }) {
  const [i, setI] = useState(Math.max(0, inicial))
  useEffect(() => {
    const k = (x: KeyboardEvent) => {
      if (x.key === 'Escape') { x.stopPropagation(); aoFechar() }
      if (x.key === 'ArrowRight') setI((v) => Math.min(fotos.length - 1, v + 1))
      if (x.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1))
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [fotos.length, aoFechar])
  const f = fotos[i]
  if (!f) return null
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black" role="dialog" aria-modal="true" aria-label={`Foto ${i + 1} de ${fotos.length}`}>
      <div className="flex shrink-0 items-center justify-between px-3 py-2 text-white">
        <span className="text-[15px] font-bold">Foto {i + 1} de {fotos.length}</span>
        <button className="grid h-11 w-11 place-items-center rounded-xl bg-white/15 text-xl font-bold" aria-label="Fechar foto" onClick={aoFechar}>✕</button>
      </div>
      <div className="relative min-h-0 flex-1">
        <img src={f.imagem || f.miniatura} alt={`Foto ${i + 1}`} className="h-full w-full object-contain" />
        {i > 0 && <button className="absolute top-1/2 left-2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/20 text-2xl text-white" aria-label="Foto anterior" onClick={() => setI(i - 1)}>‹</button>}
        {i < fotos.length - 1 && <button className="absolute top-1/2 right-2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/20 text-2xl text-white" aria-label="Próxima foto" onClick={() => setI(i + 1)}>›</button>}
      </div>
    </div>
  )
}

/** Aviso padrão depois de gravar. */
export function textoSalvo(r: Awaited<ReturnType<typeof salvarQualidade>>, rotulo: string) {
  if (r === 'enviado') return { tom: 'ok' as const, texto: `Registro de qualidade enviado · ${rotulo}` }
  if (r === 'guardado') return { tom: 'ok' as const, texto: `Sem sinal · registro de qualidade guardado no celular, aguardando sinal` }
  return { tom: 'erro' as const, texto: `Registro de qualidade não enviado: ${r}` }
}
