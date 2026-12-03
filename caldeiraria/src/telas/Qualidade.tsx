// Mais → Qualidade: registros com foto (Aberto → Com a qualidade → Resolvido), filtros e tela cheia das fotos.
// Líder vê os da própria equipe; administrador (supervisor) vê todos e muda status, causa e ação.
import { useEffect, useMemo, useState } from 'react'
import { partesLocais, somarDias } from '../calculo'
import { TopoAzul } from '../componentes/TopoAzul'
import { dataBR, hora, Modal, useAviso, Vazio } from '../componentes/ui'
import { useDados } from '../dados'
import {
  type FotoQ, FotoTelaCheia, fotosDe, lerFilaQualidade, recarregarQualidade, type RegistroQ, STATUS, type StatusQ, TIPOS_PADRAO, useFilaQualidade, useQualidade,
} from '../qualidade'
import { useAcesso } from '../sessao'
import { erroTexto, sb } from '../supabase'

type Periodo = 7 | 30 | 90
const COR: Record<StatusQ, string> = {
  aberto: 'bg-[#FEF3F2] text-atraso-forte',
  qualidade: 'bg-[#FFF4CC] text-slate-900',
  resolvido: 'bg-[#E7F6EC] text-[#146c34]',
}
const quando = (iso: string) => `${dataBR(partesLocais(new Date(iso)).data)} ${hora(iso)}`

export default function Qualidade() {
  const d = useDados()
  const a = useAcesso()
  const q = useQualidade()
  const { n: naFila } = useFilaQualidade()
  const { aviso, avisar } = useAviso()
  const [soAbertos, setSoAbertos] = useState(true)
  const [periodo, setPeriodo] = useState<Periodo>(30)
  const [tipo, setTipo] = useState<string | null>(null)
  const [cel, setCel] = useState<string | null>(null)
  const [eq, setEq] = useState<string | null>(null)
  const [aberto, setAberto] = useState<RegistroQ | null>(null)
  const [tipos, setTipos] = useState(false)
  const [minis, setMinis] = useState<Map<string, FotoQ[]>>(new Map())
  const [pendentes, setPendentes] = useState<RegistroQ[]>([])

  // líder: só a própria equipe (equipes das células dele)
  const minhasEquipes = useMemo(() => new Set(a.celulas.map((c) => d.mapaCelulas.get(c.id)?.equipe_id).filter(Boolean) as string[]), [a.celulas, d.mapaCelulas])
  const veTodos = a.papel !== 'lider'

  // o que ainda está no celular aparece no topo, marcado "aguardando sinal"
  useEffect(() => {
    lerFilaQualidade().then((l) => {
      setPendentes(l.map((x) => ({ ...x.registro, status: 'aberto' as const, causa: null, acao_corretiva: null, pendente: true })))
      setMinis((m) => { const n = new Map(m); for (const x of l) n.set(x.registro.id, x.fotos); return n })
    })
  }, [naFila])

  const desde = somarDias(d.hoje, -(periodo - 1))
  const todos = useMemo(() => {
    const ids = new Set((q.registros ?? []).map((r) => r.id))
    return [...pendentes.filter((p) => !ids.has(p.id)), ...(q.registros ?? [])]
  }, [q.registros, pendentes])
  const visiveis = todos.filter((r) => veTodos || (r.equipe_id && minhasEquipes.has(r.equipe_id)) || (!r.equipe_id && r.lider_nome === (a.colaborador_nome ?? a.nome)))
  const lista = visiveis.filter((r) =>
    partesLocais(new Date(r.em)).data >= desde
    && (!soAbertos || r.status !== 'resolvido')
    && (!tipo || r.tipo === tipo) && (!cel || r.celula_id === cel) && (!eq || r.equipe_id === eq))

  // miniaturas dos que aparecem
  const faltamMinis = lista.filter((r) => !r.pendente && !minis.has(r.id)).map((r) => r.id).slice(0, 200).join(',')
  useEffect(() => {
    if (!faltamMinis) return
    const ids = faltamMinis.split(',')
    fotosDe(ids, false).then((m) => setMinis((x) => { const n = new Map(x); for (const id of ids) n.set(id, m.get(id) ?? []); return n }))
  }, [faltamMinis])

  const tiposUsados = [...new Set([...q.listaTipos, ...visiveis.map((r) => r.tipo)])]
  const celulas = d.celulas.filter((c) => c.ativo && (veTodos || (c.equipe_id && minhasEquipes.has(c.equipe_id))))
  const equipes = d.equipes.filter((e) => e.ativo && (veTodos || minhasEquipes.has(e.id)))
  const nAbertos = visiveis.filter((r) => r.status === 'aberto').length
  const chip = (on: boolean) => `min-h-10 shrink-0 rounded-full border px-3 text-[14px] font-bold ${on ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-800'}`
  const sel = 'campo min-h-10 py-1 text-[14px]'

  return (
    <div className="space-y-3">
      <TopoAzul titulo="Qualidade" direita={a.admin && (
        <button className="min-h-10 shrink-0 rounded-xl bg-white/15 px-3 text-[14px] font-bold" onClick={() => setTipos(true)}>⚙ Tipos de defeito</button>
      )}>
        <p className="mt-0.5 text-[14px] text-white/90"><b className="text-white">{nAbertos}</b> aberto{nAbertos === 1 ? '' : 's'}{veTodos ? '' : ' · sua equipe'}</p>
      </TopoAzul>

      {q.registros === null && q.carregado && (
        <p className="rounded-xl bg-[#FFF4CC] px-3 py-2 text-[14px]">Falta rodar a migração 8 no banco (tabelas de qualidade). Os registros ficam guardados no celular até lá.</p>
      )}
      {q.erro && <p className="rounded-xl bg-[#FEF3F2] px-3 py-2 text-[14px] text-atraso-forte">{q.erro}</p>}

      <div className="space-y-2" role="group" aria-label="Filtros">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
          <button className={chip(soAbertos)} aria-pressed={soAbertos} onClick={() => setSoAbertos(true)}>Abertos</button>
          <button className={chip(!soAbertos)} aria-pressed={!soAbertos} onClick={() => setSoAbertos(false)}>Todos</button>
          <span className="mx-1 w-px shrink-0 bg-slate-300" aria-hidden />
          {([7, 30, 90] as Periodo[]).map((p) => <button key={p} className={chip(periodo === p)} aria-pressed={periodo === p} onClick={() => setPeriodo(p)}>{p} dias</button>)}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <select className={sel} aria-label="Tipo de defeito" value={tipo ?? ''} onChange={(e) => setTipo(e.target.value || null)}>
            <option value="">Todos os tipos</option>
            {tiposUsados.map((t) => <option key={t}>{t}</option>)}
          </select>
          <select className={sel} aria-label="Célula" value={cel ?? ''} onChange={(e) => setCel(e.target.value || null)}>
            <option value="">Todas as células</option>
            {celulas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
          <select className={sel} aria-label="Equipe" value={eq ?? ''} onChange={(e) => setEq(e.target.value || null)}>
            <option value="">Todas as equipes</option>
            {equipes.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
          </select>
        </div>
      </div>

      {!q.carregado ? <p className="text-slate-500">Carregando…</p> : lista.length === 0 ? (
        <Vazio>{soAbertos ? 'Nenhum registro de qualidade aberto neste período.' : 'Nenhum registro de qualidade neste período.'}</Vazio>
      ) : (
        <ul className="cartao divide-y divide-slate-100 rounded-2xl" aria-label="Registros de qualidade">
          {lista.map((r) => {
            const m = minis.get(r.id)?.[0]
            return (
              <li key={r.id}>
                <button className="flex w-full items-start gap-3 px-3 py-2.5 text-left active:bg-slate-50" onClick={() => setAberto(r)}>
                  {m ? <img src={m.miniatura} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
                    : <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-slate-100 text-2xl" aria-hidden>📷</span>}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <b className="min-w-0 text-[15px] leading-5 text-slate-900">{[r.serie, r.operacao, r.tipo].filter(Boolean).join(' · ')}</b>
                      <span className={`shrink-0 rounded-full px-2 text-[12px] leading-5 font-bold ${r.pendente ? 'bg-komatsu text-slate-900' : COR[r.status]}`}>
                        {r.pendente ? '⏳ aguardando sinal' : STATUS[r.status]}
                      </span>
                    </span>
                    <span className="block truncate text-[14px] text-slate-700">{r.descricao}</span>
                    <span className="block text-[12px] text-slate-500">
                      {[r.equipe_id && d.equipes.find((e) => e.id === r.equipe_id)?.nome, r.lider_nome, quando(r.em), r.acao].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {aberto && <Detalhe r={todos.find((x) => x.id === aberto.id) ?? aberto} admin={a.admin} fotosLocais={aberto.pendente ? minis.get(aberto.id) : undefined}
        aoFechar={() => setAberto(null)} avisar={avisar} />}
      {tipos && <EditarTipos aoFechar={() => setTipos(false)} avisar={avisar} />}
      {aviso}
    </div>
  )
}

function Detalhe({ r, admin, fotosLocais, aoFechar, avisar }: {
  r: RegistroQ; admin: boolean; fotosLocais?: FotoQ[]; aoFechar: () => void; avisar: ReturnType<typeof useAviso>['avisar']
}) {
  const d = useDados()
  const [fotos, setFotos] = useState<FotoQ[] | null>(fotosLocais ?? null)
  const [ver, setVer] = useState<number | null>(null)
  const [status, setStatus] = useState<StatusQ>(r.status)
  const [causa, setCausa] = useState(r.causa ?? '')
  const [acao, setAcao] = useState(r.acao_corretiva ?? '')
  const [salvando, setSalvando] = useState(false)
  useEffect(() => {
    if (fotosLocais) return
    fotosDe([r.id], true).then((m) => setFotos(m.get(r.id) ?? []))
  }, [r.id, fotosLocais])
  const mudou = status !== r.status || causa.trim() !== (r.causa ?? '') || acao.trim() !== (r.acao_corretiva ?? '')
  const parada = r.parada_id ? d.paradas.find((p) => p.id === r.parada_id) : undefined

  async function salvar() {
    setSalvando(true)
    const { error } = await sb.from('cal_qualidade').update({ status, causa: causa.trim() || null, acao_corretiva: acao.trim() || null }).eq('id', r.id)
    setSalvando(false)
    if (error) return avisar({ tom: 'erro', texto: erroTexto(error) })
    await recarregarQualidade()
    avisar({ tom: 'ok', texto: `Registro ${STATUS[status].toLowerCase()}` })
    aoFechar()
  }

  const linha = (k: string, v: React.ReactNode) => v ? <div className="flex gap-2 text-[14px]"><span className="w-24 shrink-0 text-slate-500">{k}</span><span className="min-w-0 text-slate-900">{v}</span></div> : null
  return (
    <Modal titulo={[r.serie, r.tipo].filter(Boolean).join(' · ') || 'Registro de qualidade'} aoFechar={aoFechar}>
      <div className="flex gap-2">
        {fotos === null ? <p className="text-[14px] text-slate-500">Carregando fotos…</p>
          : fotos.length === 0 ? <p className="text-[14px] text-slate-500">Sem foto.</p>
            : fotos.map((f, i) => (
              <button key={f.id} onClick={() => setVer(i)} aria-label={`Abrir foto ${i + 1} em tela cheia`}>
                <img src={f.miniatura} alt={`Foto ${i + 1}`} className="h-24 w-24 rounded-xl object-cover" />
              </button>
            ))}
      </div>
      <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-[15px] whitespace-pre-wrap text-slate-900">{r.descricao}</p>
      <div className="mt-3 space-y-1">
        {linha('Etapa', [r.operacao, r.posto_id && `posto ${d.mapaPostos.get(r.posto_id)?.nome ?? ''}`].filter(Boolean).join(' · '))}
        {linha('Peça', [r.modelo, r.peca].filter(Boolean).join(' · '))}
        {linha('Célula', [r.celula_id && d.mapaCelulas.get(r.celula_id)?.nome, r.equipe_id && d.equipes.find((e) => e.id === r.equipe_id)?.nome].filter(Boolean).join(' · '))}
        {linha('Líder', r.lider_nome)}
        {linha('Quando', quando(r.em))}
        {linha('Feito agora', r.acao)}
        {linha('Origem', r.origem === 'parada' ? `Parada${parada ? ` · ${d.minParada(parada) ? `${Math.round(d.minParada(parada))} min parado` : ''}${parada.fim ? '' : ' (aberta)'}` : ''}` : 'Etapa atrasada')}
      </div>
      {r.pendente ? (
        <p className="mt-4 rounded-xl bg-[#FFF4CC] px-3 py-2 text-[14px]">⏳ Guardado neste celular, aguardando sinal para enviar.</p>
      ) : admin ? (
        <div className="mt-4 space-y-2">
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Status">
            {(Object.keys(STATUS) as StatusQ[]).map((s) => (
              <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)}
                className={`min-h-11 rounded-xl border-2 px-1 text-[13px] leading-tight font-bold ${status === s ? 'border-marinho bg-[#E8E6FA] text-marinho' : 'border-slate-200 bg-white text-slate-700'}`}>{STATUS[s]}</button>
            ))}
          </div>
          <label className="rotulo" htmlFor="q-causa">Causa</label>
          <textarea id="q-causa" className="campo resize-none py-2" rows={2} maxLength={1000} value={causa} onChange={(e) => setCausa(e.target.value)} />
          <label className="rotulo" htmlFor="q-acao">Ação corretiva</label>
          <textarea id="q-acao" className="campo resize-none py-2" rows={2} maxLength={1000} value={acao} onChange={(e) => setAcao(e.target.value)} />
          <button className="btn-pri w-full" disabled={!mudou || salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      ) : (
        <div className="mt-4 space-y-1">
          {linha('Status', STATUS[r.status])}
          {linha('Causa', r.causa)}
          {linha('Ação corretiva', r.acao_corretiva)}
        </div>
      )}
      {ver !== null && fotos && <FotoTelaCheia fotos={fotos} inicial={ver} aoFechar={() => setVer(null)} />}
    </Modal>
  )
}

/** Lista de tipos de defeito (só administrador): incluir, tirar da lista (desativar) e voltar. */
function EditarTipos({ aoFechar, avisar }: { aoFechar: () => void; avisar: ReturnType<typeof useAviso>['avisar'] }) {
  const q = useQualidade()
  const [novo, setNovo] = useState('')
  const lista = q.tipos ?? TIPOS_PADRAO.map((nome, i) => ({ nome, ordem: i + 1, ativo: true }))
  async function rodar(p: PromiseLike<{ error: unknown }>, ok: string) {
    const { error } = await p
    if (error) return avisar({ tom: 'erro', texto: erroTexto(error) })
    await recarregarQualidade()
    avisar({ tom: 'ok', texto: ok })
  }
  const nome = novo.trim()
  const existe = lista.some((t) => t.nome.toLowerCase() === nome.toLowerCase())
  return (
    <Modal titulo="Tipos de defeito" aoFechar={aoFechar}>
      {q.tipos === null && <p className="mb-3 rounded-xl bg-[#FFF4CC] px-3 py-2 text-[14px]">Falta rodar a migração 8 para editar a lista.</p>}
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {lista.map((t) => (
          <li key={t.nome} className="flex items-center justify-between gap-2 px-3 py-1.5">
            <span className={`text-[15px] ${t.ativo ? 'font-semibold text-slate-900' : 'text-slate-400 line-through'}`}>{t.nome}</span>
            {q.tipos && (
              <button className="btn-sec min-h-10 px-3 text-[13px]"
                onClick={() => rodar(sb.from('cal_qualidade_tipos').update({ ativo: !t.ativo }).eq('nome', t.nome), t.ativo ? `${t.nome} saiu da lista` : `${t.nome} voltou para a lista`)}>
                {t.ativo ? 'Tirar' : 'Voltar'}
              </button>
            )}
          </li>
        ))}
      </ul>
      {q.tipos && (
        <div className="mt-3 flex gap-2">
          <input className="campo flex-1" aria-label="Novo tipo de defeito" placeholder="Novo tipo" maxLength={40} value={novo} onChange={(e) => setNovo(e.target.value)} />
          <button className="btn-pri shrink-0 px-4" disabled={nome.length < 2 || existe}
            onClick={async () => {
              const ordem = Math.max(0, ...lista.filter((t) => t.ordem < 99).map((t) => t.ordem)) + 1
              await rodar(sb.from('cal_qualidade_tipos').insert({ nome, ordem }), `${nome} incluído`)
              setNovo('')
            }}>Incluir</button>
        </div>
      )}
      <p className="mt-3 text-[13px] text-slate-500">Tirar da lista não apaga os registros antigos desse tipo.</p>
    </Modal>
  )
}
