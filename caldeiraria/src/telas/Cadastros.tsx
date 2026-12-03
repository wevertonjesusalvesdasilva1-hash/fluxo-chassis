import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Turno } from '../calculo'
import { etapasDaCelula } from '../chao'
import { dataHora, Modal, Selo, useAviso, Vazio } from '../componentes/ui'
import { type CelulaRow, type ColaboradorRow, type EquipeRow, type PostoRow, useDados } from '../dados'
import { abasDeCadastro, baixarXlsx } from '../exportar'
import { erroTexto, sb } from '../supabase'
import FimDeSemana from './FimDeSemana'
import MetasParadas from './MetasParadas'

type Aba = 'colaboradores' | 'postos' | 'celulas' | 'fds' | 'metas' | 'historico'
const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase()

export default function Cadastros() {
  const d = useDados()
  const [busca] = useSearchParams()
  const [aba, setAba] = useState<Aba>(() => (['colaboradores', 'postos', 'celulas', 'fds', 'metas', 'historico'].includes(busca.get('aba') ?? '') ? busca.get('aba') as Aba : 'colaboradores'))
  const { aviso, avisar } = useAviso()
  const [exportando, setExportando] = useState(false)

  async function exportar() {
    setExportando(true)
    try {
      await baixarXlsx(
        abasDeCadastro({ equipes: d.equipes, celulas: d.celulas, colaboradores: d.colaboradores, postos: d.postos, quando: dataHora(new Date()) }),
        `cadastros-caldeiraria-${d.hoje}.xlsx`,
      )
      await sb.rpc('registrar_evento', { p_acao: 'EXPORTACAO', p_detalhe: 'cadastros da caldeiraria (colaboradores, postos, células e equipes)' })
    } catch (e) {
      avisar({ texto: erroTexto(e), tom: 'erro' })
    } finally {
      setExportando(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-marinho">Cadastros</h1>
          <p className="text-sm text-slate-500">Mudanças valem na hora para o apontamento e os cálculos, e ficam no histórico.</p>
        </div>
        <button className="btn-sec" onClick={exportar} disabled={exportando}>{exportando ? 'Gerando…' : 'Exportar para Excel'}</button>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
        {([['colaboradores', 'Colaboradores'], ['postos', 'Postos'], ['celulas', 'Células e equipes'], ['fds', 'Fim de semana'], ['metas', 'Metas'], ['historico', 'Histórico']] as const).map(([k, r]) => (
          <button key={k} role="tab" aria-selected={aba === k} onClick={() => setAba(k)}
            className={`min-h-12 shrink-0 border-b-2 px-4 text-[15px] font-medium ${aba === k ? 'border-marinho text-marinho' : 'border-transparent text-slate-500'}`}>
            {r}
          </button>
        ))}
      </div>
      {aba === 'colaboradores' && <Colaboradores avisar={avisar} />}
      {aba === 'postos' && <Postos avisar={avisar} />}
      {aba === 'celulas' && <CelulasEquipes avisar={avisar} />}
      {aba === 'fds' && <FimDeSemana avisar={avisar} />}
      {aba === 'metas' && <MetasParadas avisar={avisar} />}
      {aba === 'historico' && <Historico />}
      {aviso}
    </div>
  )
}

type Avisar = ReturnType<typeof useAviso>['avisar']

// ---------------------------------------------------------------- colaboradores

function Colaboradores({ avisar }: { avisar: Avisar }) {
  const d = useDados()
  const [busca, setBusca] = useState('')
  const [cel, setCel] = useState('')
  const [turno, setTurno] = useState('')
  const [equipe, setEquipe] = useState('')
  const [soAtivos, setSoAtivos] = useState(true)
  const [editar, setEditar] = useState<ColaboradorRow | 'novo' | null>(null)
  const [mover, setMover] = useState<ColaboradorRow | null>(null)

  const lista = d.colaboradores.filter((c) => {
    const ce = c.celula_id ? d.mapaCelulas.get(c.celula_id) : undefined
    return (!busca || norm(c.nome).includes(norm(busca)) || norm(c.posto_funcao).includes(norm(busca)))
      && (!cel || c.celula_id === cel) && (!turno || c.turno === turno)
      && (!equipe || (equipe === '-' ? !ce?.equipe_id : ce?.equipe_id === equipe))
      && (!soAtivos || c.ativo)
  })

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto_auto]">
        <input className="campo" placeholder="Buscar nome ou posto" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar" />
        <select className="campo" value={cel} onChange={(e) => setCel(e.target.value)} aria-label="Célula">
          <option value="">Todas as células</option>
          {d.celulas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
        <select className="campo" value={turno} onChange={(e) => setTurno(e.target.value)} aria-label="Turno">
          <option value="">Dia e noite</option><option value="DIA">Dia</option><option value="NOITE">Noite</option>
        </select>
        <select className="campo" value={equipe} onChange={(e) => setEquipe(e.target.value)} aria-label="Equipe">
          <option value="">Todas as equipes</option>
          {d.equipes.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
          <option value="-">Sem equipe</option>
        </select>
        <label className="flex min-h-12 items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" className="h-5 w-5" checked={soAtivos} onChange={(e) => setSoAtivos(e.target.checked)} /> Só ativos
        </label>
        <button className="btn-pri" onClick={() => setEditar('novo')}>+ Novo colaborador</button>
      </div>
      <p className="text-sm text-slate-500">{lista.length} colaboradores</p>
      {lista.length === 0 ? <Vazio>Ninguém com esses filtros.</Vazio> : (
        <div className="cartao divide-y divide-slate-100">
          {lista.map((c) => (
            <div key={c.id} className={`flex items-center gap-3 px-4 py-2 ${c.ativo ? '' : 'opacity-60'}`}>
              <button className="min-h-12 min-w-0 flex-1 text-left" onClick={() => setEditar(c)}>
                <span className="block truncate font-medium text-slate-800">{c.nome}</span>
                <span className="block truncate text-sm text-slate-500">
                  {c.celula_id ? d.mapaCelulas.get(c.celula_id)?.nome : 'sem célula'} · {c.posto_funcao ?? '—'} · {c.turno === 'DIA' ? 'Dia' : 'Noite'}
                  {!c.ativo && ' · inativo'}{c.user_id && ' · usuário do app'}
                </span>
              </button>
              <button className="btn-sec min-h-10 shrink-0 px-3 text-sm" onClick={() => setMover(c)}>Mover para…</button>
            </div>
          ))}
        </div>
      )}
      {editar && <EditarColaborador colab={editar === 'novo' ? null : editar} aoFechar={() => setEditar(null)} avisar={avisar} />}
      {mover && <MoverColaborador colab={mover} aoFechar={() => setMover(null)} avisar={avisar} />}
    </div>
  )
}

function usePerfis() {
  const [perfis, setPerfis] = useState<{ user_id: string; nome: string; email: string; papel: string }[]>([])
  useEffect(() => {
    sb.from('perfis').select('user_id,nome,email,papel').eq('ativo', true).order('nome').then(({ data }) => setPerfis(data ?? []))
  }, [])
  return perfis
}

function EditarColaborador({ colab, aoFechar, avisar }: { colab: ColaboradorRow | null; aoFechar: () => void; avisar: Avisar }) {
  const d = useDados()
  const perfis = usePerfis()
  const [f, setF] = useState({
    nome: colab?.nome ?? '', celula_id: colab?.celula_id ?? '', posto_funcao: colab?.posto_funcao ?? '',
    turno: (colab?.turno ?? 'DIA') as Turno, ativo: colab?.ativo ?? true,
    horas_liquidas: colab?.horas_liquidas != null ? String(colab.horas_liquidas).replace('.', ',') : '',
    obs: colab?.obs ?? '', user_id: colab?.user_id ?? '',
  })
  const [salvando, setSalvando] = useState(false)
  const postosCel = d.postos.filter((p) => p.celula_id === f.celula_id)

  async function salvar() {
    const nome = f.nome.trim().replace(/\s+/g, ' ')
    if (!nome) return avisar({ texto: 'Informe o nome.', tom: 'erro' })
    const h = f.horas_liquidas.trim() ? Number(f.horas_liquidas.replace(',', '.')) : null
    if (h != null && !(h >= 0 && h <= 24)) return avisar({ texto: 'Horas líquidas entre 0 e 24.', tom: 'erro' })
    const reg = {
      nome: nome.toUpperCase(), celula_id: f.celula_id || null, posto_funcao: f.posto_funcao.trim() || null,
      turno: f.turno, ativo: f.ativo, horas_liquidas: h, obs: f.obs.trim() || null, user_id: f.user_id || null,
    }
    setSalvando(true)
    const { error } = colab
      ? await sb.from('cal_colaboradores').update(reg).eq('id', colab.id)
      : await sb.from('cal_colaboradores').insert(reg)
    setSalvando(false)
    if (error) return avisar({ texto: /cal_colaboradores_nome_uq|duplicate/.test(error.message) ? 'Já existe alguém com esse nome.' : erroTexto(error), tom: 'erro' })
    await d.recarregar(['cadastros'])
    avisar({ texto: colab ? 'Colaborador atualizado' : 'Colaborador incluído', tom: 'ok' })
    aoFechar()
  }

  return (
    <Modal titulo={colab ? 'Editar colaborador' : 'Novo colaborador'} aoFechar={aoFechar}>
      <div className="space-y-3">
        <div><label className="rotulo" htmlFor="c-nome">Nome</label><input id="c-nome" className="campo" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="rotulo" htmlFor="c-cel">Célula</label>
            <select id="c-cel" className="campo" value={f.celula_id} onChange={(e) => setF({ ...f, celula_id: e.target.value })}>
              <option value="">—</option>
              {d.celulas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <div className="rotulo">Turno</div>
            <div className="flex gap-2">
              {(['DIA', 'NOITE'] as const).map((t) => <button key={t} type="button" className={`${f.turno === t ? 'chip-on' : 'chip-off'} flex-1 justify-center`} onClick={() => setF({ ...f, turno: t })}>{t === 'DIA' ? 'Dia' : 'Noite'}</button>)}
            </div>
          </div>
        </div>
        <div>
          <label className="rotulo" htmlFor="c-posto">Posto / função</label>
          <input id="c-posto" className="campo" list="c-postos" value={f.posto_funcao} onChange={(e) => setF({ ...f, posto_funcao: e.target.value })} />
          <datalist id="c-postos">{postosCel.map((p) => <option key={p.id} value={p.nome} />)}</datalist>
          <p className="mt-1 text-xs text-slate-500">Use o nome exato do posto para o app saber quando ele fica sem operador.</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="rotulo" htmlFor="c-horas">Horas líquidas/dia</label>
            <input id="c-horas" className="campo" inputMode="decimal" placeholder={f.turno === 'DIA' ? String(d.cfg.horas_dia).replace('.', ',') : String(d.cfg.horas_noite).replace('.', ',')} value={f.horas_liquidas} onChange={(e) => setF({ ...f, horas_liquidas: e.target.value })} />
          </div>
          <label className="flex min-h-12 items-center gap-3 self-end">
            <input type="checkbox" className="h-5 w-5" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> Ativo (conta na capacidade)
          </label>
        </div>
        <div><label className="rotulo" htmlFor="c-obs">Observação</label><input id="c-obs" className="campo" value={f.obs} onChange={(e) => setF({ ...f, obs: e.target.value })} /></div>
        <div>
          <label className="rotulo" htmlFor="c-user">Usuário do app (para contra-mestre)</label>
          <select id="c-user" className="campo" value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })}>
            <option value="">— nenhum —</option>
            {perfis.map((p) => <option key={p.user_id} value={p.user_id}>{p.nome} · {p.email} ({p.papel})</option>)}
          </select>
          <p className="mt-1 text-xs text-slate-500">Liga o login ao colaborador. Sem isso, o app tenta casar pelo nome do usuário.</p>
        </div>
        <button className="btn-pri w-full" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </Modal>
  )
}

function MoverColaborador({ colab, aoFechar, avisar }: { colab: ColaboradorRow; aoFechar: () => void; avisar: Avisar }) {
  const d = useDados()
  const [celula, setCelula] = useState(colab.celula_id ?? '')
  const [posto, setPosto] = useState(colab.posto_funcao ?? '')
  const [turno, setTurno] = useState<Turno>(colab.turno)
  const postos = d.postos.filter((p) => p.celula_id === celula && p.ativo)
  async function salvar() {
    const { error } = await sb.from('cal_colaboradores').update({ celula_id: celula || null, posto_funcao: posto || null, turno }).eq('id', colab.id)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    await d.recarregar(['cadastros'])
    avisar({ texto: `${colab.nome.split(' ')[0]} movido`, tom: 'ok' })
    aoFechar()
  }
  return (
    <Modal titulo={`Mover ${colab.nome.split(' ')[0]} para…`} aoFechar={aoFechar}>
      <div className="space-y-4">
        <div>
          <div className="rotulo">Célula</div>
          <div className="flex flex-wrap gap-2">
            {d.celulas.filter((c) => c.ativo).map((c) => (
              <button key={c.id} className={celula === c.id ? 'chip-on' : 'chip-off'} onClick={() => { setCelula(c.id); setPosto('') }}>{c.nome}</button>
            ))}
          </div>
        </div>
        {postos.length > 0 && (
          <div>
            <div className="rotulo">Posto</div>
            <div className="flex flex-wrap gap-2">
              {postos.map((p) => <button key={p.id} className={posto === p.nome ? 'chip-on' : 'chip-off'} onClick={() => setPosto(p.nome)}>{p.nome}</button>)}
            </div>
          </div>
        )}
        <div>
          <div className="rotulo">Turno</div>
          <div className="flex gap-2">
            {(['DIA', 'NOITE'] as const).map((t) => <button key={t} className={`${turno === t ? 'chip-on' : 'chip-off'} flex-1 justify-center`} onClick={() => setTurno(t)}>{t === 'DIA' ? 'Dia' : 'Noite'}</button>)}
          </div>
        </div>
        <button className="btn-pri w-full" onClick={salvar}>Mover</button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- postos

/** Prefixo do modelo usado nas restrições: PC500LC-10M0 → PC500, D51PX-24-U → D51, WA380-6-B → WA380. */
export function prefixoModelo(m: string): string {
  return m.toUpperCase().match(/^[A-Z]+\d+/)?.[0] ?? m.toUpperCase()
}

function Postos({ avisar }: { avisar: Avisar }) {
  const d = useDados()
  const celulas = d.celulas.filter((c) => c.tipo === 'producao' && c.ativo && (d.postos.some((p) => p.celula_id === c.id) || d.tempos.some((t) => t.celula_id === c.id)))
  const [cel, setCel] = useState(celulas[0]?.id ?? '')
  const [editar, setEditar] = useState<PostoRow | 'novo' | null>(null)
  const etapas = etapasDaCelula(d, cel)
  const postos = d.postos.filter((p) => p.celula_id === cel)
  const grupos = [...new Set([...etapas, ...postos.map((p) => p.etapa)])]

  async function alternar(p: PostoRow) {
    const { error } = await sb.from('cal_postos').update({ ativo: !p.ativo }).eq('id', p.id)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    await d.recarregar(['cadastros'])
  }

  return (
    <div className="space-y-3">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {celulas.map((c) => <button key={c.id} className={`${cel === c.id ? 'chip-on' : 'chip-off'} shrink-0`} onClick={() => setCel(c.id)}>{c.nome}</button>)}
      </div>
      <div className="flex justify-end"><button className="btn-pri" disabled={!cel} onClick={() => setEditar('novo')}>+ Novo posto</button></div>
      {grupos.map((g) => {
        const ps = postos.filter((p) => norm(p.etapa) === norm(g))
        return (
          <section key={g}>
            <h3 className="mb-1 text-sm font-semibold text-slate-600">{g}{!etapas.some((e) => norm(e) === norm(g)) && <span className="ml-2 text-ambar">etapa não está no tempo padrão</span>}</h3>
            {ps.length === 0 ? <p className="text-sm text-slate-500">Sem posto cadastrado (o apontamento usa a etapa).</p> : (
              <div className="cartao divide-y divide-slate-100">
                {ps.map((p) => (
                  <div key={p.id} className={`flex items-center gap-3 px-4 py-2 ${p.ativo ? '' : 'opacity-60'}`}>
                    <button className="min-h-12 min-w-0 flex-1 text-left" onClick={() => setEditar(p)}>
                      <span className="block truncate font-medium">{p.nome}</span>
                      <span className="flex flex-wrap gap-1 pt-0.5">
                        {p.so_faz.map((m) => <Selo key={`s${m}`} classe="border-verde/30 bg-verde/10 text-verde">só {m}</Selo>)}
                        {p.nao_faz.map((m) => <Selo key={`n${m}`} classe="border-vermelho/30 bg-vermelho/10 text-vermelho">não {m}</Selo>)}
                        {!p.so_faz.length && !p.nao_faz.length && <span className="text-sm text-slate-500">faz todos os modelos</span>}
                      </span>
                    </button>
                    <button className={`btn min-h-10 shrink-0 px-3 text-sm ${p.ativo ? 'bg-verde/12 text-verde' : 'bg-slate-100 text-slate-500'}`} onClick={() => alternar(p)} aria-label={`${p.nome}: ${p.ativo ? 'ativo' : 'desligado'}`}>
                      {p.ativo ? 'Ligado' : 'Desligado'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )
      })}
      {editar && <EditarPosto posto={editar === 'novo' ? null : editar} celulaId={cel} aoFechar={() => setEditar(null)} avisar={avisar} />}
    </div>
  )
}

function EditarPosto({ posto, celulaId, aoFechar, avisar }: { posto: PostoRow | null; celulaId: string; aoFechar: () => void; avisar: Avisar }) {
  const d = useDados()
  const etapas = etapasDaCelula(d, celulaId)
  const [nome, setNome] = useState(posto?.nome ?? '')
  const [etapa, setEtapa] = useState(posto?.etapa ?? etapas[0] ?? '')
  const [ativo, setAtivo] = useState(posto?.ativo ?? true)
  const [obs, setObs] = useState(posto?.obs ?? '')
  const [so, setSo] = useState<string[]>(posto?.so_faz ?? [])
  const [nao, setNao] = useState<string[]>(posto?.nao_faz ?? [])
  const prefixos = useMemo(() => {
    const s = new Set(d.tempos.filter((t) => t.celula_id === celulaId).map((t) => prefixoModelo(t.modelo)))
    for (const x of [...so, ...nao]) s.add(x.toUpperCase())
    return [...s].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
  }, [d.tempos, celulaId, so, nao])

  // cada toque: todos → só faz → não faz → todos
  function ciclar(m: string) {
    const emSo = so.some((x) => x.toUpperCase() === m)
    const emNao = nao.some((x) => x.toUpperCase() === m)
    if (!emSo && !emNao) {
      if (so.length >= 4) return avisar({ texto: 'No máximo 4 modelos em "só faz".', tom: 'erro' })
      setSo([...so, m])
    } else if (emSo) {
      if (nao.length >= 3) return avisar({ texto: 'No máximo 3 modelos em "não faz".', tom: 'erro' })
      setSo(so.filter((x) => x.toUpperCase() !== m))
      setNao([...nao, m])
    } else setNao(nao.filter((x) => x.toUpperCase() !== m))
  }

  async function salvar() {
    if (!nome.trim() || !etapa) return avisar({ texto: 'Informe nome e etapa.', tom: 'erro' })
    const reg = { celula_id: celulaId, nome: nome.trim(), etapa, ativo, obs: obs.trim() || null, so_faz: so, nao_faz: nao }
    const { error } = posto
      ? await sb.from('cal_postos').update(reg).eq('id', posto.id)
      : await sb.from('cal_postos').insert({ ...reg, ordem: d.postos.filter((p) => p.celula_id === celulaId).length + 1 })
    if (error) return avisar({ texto: /duplicate|unique/.test(error.message) ? 'Já existe um posto com esse nome nessa etapa.' : erroTexto(error), tom: 'erro' })
    await d.recarregar(['cadastros'])
    avisar({ texto: posto ? 'Posto atualizado' : 'Posto incluído', tom: 'ok' })
    aoFechar()
  }

  return (
    <Modal titulo={posto ? 'Editar posto' : 'Novo posto'} aoFechar={aoFechar}>
      <div className="space-y-4">
        <div><label className="rotulo" htmlFor="p-nome">Nome do posto</label><input id="p-nome" className="campo" value={nome} onChange={(e) => setNome(e.target.value)} /></div>
        <div>
          <div className="rotulo">Etapa</div>
          <div className="flex flex-wrap gap-2">
            {[...new Set([...etapas, ...(posto ? [posto.etapa] : [])])].map((e) => <button key={e} className={etapa === e ? 'chip-on' : 'chip-off'} onClick={() => setEtapa(e)}>{e}</button>)}
          </div>
        </div>
        <div>
          <div className="rotulo">Modelos (toque: todos → só faz → não faz)</div>
          <div className="flex flex-wrap gap-2">
            {prefixos.map((m) => {
              const s = so.some((x) => x.toUpperCase() === m)
              const n = nao.some((x) => x.toUpperCase() === m)
              return (
                <button key={m} onClick={() => ciclar(m)}
                  className={`chip ${s ? 'border-verde bg-verde text-white' : n ? 'border-vermelho bg-vermelho text-white' : 'border-slate-300 bg-white text-slate-700'}`}>
                  {s ? '✓ ' : n ? '✕ ' : ''}{m}
                </button>
              )
            })}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {so.length ? `Só faz: ${so.join(', ')}. ` : 'Faz todos. '}{nao.length ? `Não faz: ${nao.join(', ')}.` : ''} Vale por parte do código (PC500 vale para PC500LC-10M0).
          </p>
        </div>
        <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Posto ligado</label>
        <div><label className="rotulo" htmlFor="p-obs">Observação</label><input id="p-obs" className="campo" value={obs} onChange={(e) => setObs(e.target.value)} /></div>
        <button className="btn-pri w-full" onClick={salvar}>Salvar</button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- células e equipes

function CelulasEquipes({ avisar }: { avisar: Avisar }) {
  const d = useDados()
  const [editar, setEditar] = useState<CelulaRow | null>(null)
  const [eqEditar, setEqEditar] = useState<EquipeRow | 'nova' | null>(null)
  return (
    <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
      <section>
        <h2 className="mb-2 font-semibold text-marinho">Células</h2>
        <div className="cartao divide-y divide-slate-100">
          {d.celulas.map((c) => (
            <button key={c.id} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-slate-50" onClick={() => setEditar(c)}>
              <span className="min-w-0">
                <span className="block font-medium">{c.nome}{c.tipo !== 'producao' && <span className="ml-2 text-xs text-slate-500">({c.tipo === 'deck' ? 'deck' : 'indiretos'})</span>}</span>
                <span className="block truncate text-sm text-slate-500">Dia: {c.cm_dia ?? '—'} · Noite: {c.cm_noite ?? '—'}</span>
              </span>
              <span className="shrink-0 text-sm text-slate-600">{c.equipe_id ? d.equipes.find((e) => e.id === c.equipe_id)?.nome : 'Sem equipe'}</span>
            </button>
          ))}
        </div>
      </section>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold text-marinho">Equipes</h2>
          <button className="btn-sec min-h-10 text-sm" onClick={() => setEqEditar('nova')}>+ Nova equipe</button>
        </div>
        <div className="cartao divide-y divide-slate-100">
          {d.equipes.map((e) => (
            <button key={e.id} className="flex min-h-14 w-full flex-col justify-center px-4 py-2 text-left hover:bg-slate-50" onClick={() => setEqEditar(e)}>
              <span className="font-medium">{e.nome}</span>
              <span className="text-sm text-slate-500">{e.contra_mestres ?? '—'} · {d.celulas.filter((c) => c.equipe_id === e.id).length} células</span>
            </button>
          ))}
        </div>
      </section>
      {editar && <EditarCelula celula={editar} aoFechar={() => setEditar(null)} avisar={avisar} />}
      {eqEditar && <EditarEquipe equipe={eqEditar === 'nova' ? null : eqEditar} aoFechar={() => setEqEditar(null)} avisar={avisar} />}
    </div>
  )
}

function EditarCelula({ celula, aoFechar, avisar }: { celula: CelulaRow; aoFechar: () => void; avisar: Avisar }) {
  const d = useDados()
  const [equipe, setEquipe] = useState(celula.equipe_id ?? '')
  const [dia, setDia] = useState(celula.cm_dia ?? '')
  const [noite, setNoite] = useState(celula.cm_noite ?? '')
  async function salvar() {
    const { error } = await sb.from('cal_celulas').update({ equipe_id: equipe || null, cm_dia: dia.trim() || null, cm_noite: noite.trim() || null }).eq('id', celula.id)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    await d.recarregar(['cadastros'])
    avisar({ texto: 'Célula atualizada', tom: 'ok' })
    aoFechar()
  }
  return (
    <Modal titulo={celula.nome} aoFechar={aoFechar}>
      <div className="space-y-4">
        <div>
          <div className="rotulo">Equipe</div>
          <div className="flex flex-wrap gap-2">
            {d.equipes.map((e) => <button key={e.id} className={equipe === e.id ? 'chip-on' : 'chip-off'} onClick={() => setEquipe(e.id)}>{e.nome}</button>)}
            <button className={!equipe ? 'chip-on' : 'chip-off'} onClick={() => setEquipe('')}>Sem equipe</button>
          </div>
        </div>
        <datalist id="cm-nomes">{d.colaboradores.filter((c) => c.ativo).map((c) => <option key={c.id} value={c.nome} />)}</datalist>
        <div><label className="rotulo" htmlFor="cm-dia">Contra-mestre do dia</label><input id="cm-dia" className="campo" list="cm-nomes" value={dia} onChange={(e) => setDia(e.target.value)} /></div>
        <div><label className="rotulo" htmlFor="cm-noite">Contra-mestre da noite</label><input id="cm-noite" className="campo" list="cm-nomes" value={noite} onChange={(e) => setNoite(e.target.value)} /></div>
        <p className="text-xs text-slate-500">O contra-mestre entra no celular já nesta célula quando o nome bate com o colaborador ligado ao usuário dele.</p>
        <button className="btn-pri w-full" onClick={salvar}>Salvar</button>
      </div>
    </Modal>
  )
}

function EditarEquipe({ equipe, aoFechar, avisar }: { equipe: EquipeRow | null; aoFechar: () => void; avisar: Avisar }) {
  const d = useDados()
  const [nome, setNome] = useState(equipe?.nome ?? '')
  const [cms, setCms] = useState(equipe?.contra_mestres ?? '')
  async function salvar() {
    if (!nome.trim()) return avisar({ texto: 'Informe o nome.', tom: 'erro' })
    const reg = { nome: nome.trim(), contra_mestres: cms.trim() || null }
    const { error } = equipe
      ? await sb.from('cal_equipes').update(reg).eq('id', equipe.id)
      : await sb.from('cal_equipes').insert({ ...reg, ordem: d.equipes.length + 1 })
    if (error) return avisar({ texto: /duplicate|unique/.test(error.message) ? 'Já existe uma equipe com esse nome.' : erroTexto(error), tom: 'erro' })
    await d.recarregar(['cadastros'])
    aoFechar()
  }
  return (
    <Modal titulo={equipe ? 'Editar equipe' : 'Nova equipe'} aoFechar={aoFechar}>
      <div className="space-y-4">
        <div><label className="rotulo" htmlFor="eq-nome">Nome</label><input id="eq-nome" className="campo" value={nome} onChange={(e) => setNome(e.target.value)} /></div>
        <div><label className="rotulo" htmlFor="eq-cm">Contra-mestres (texto livre)</label><input id="eq-cm" className="campo" value={cms} onChange={(e) => setCms(e.target.value)} /></div>
        <button className="btn-pri w-full" onClick={salvar}>Salvar</button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- histórico

interface Registro {
  id: number
  em: string
  usuario_email: string | null
  acao: string
  tabela: string | null
  registro_id: string | null
  antes: Record<string, unknown> | null
  depois: Record<string, unknown> | null
  detalhe: string | null
}

const TABELAS: Record<string, string> = {
  cal_colaboradores: 'Colaborador', cal_postos: 'Posto', cal_celulas: 'Célula', cal_equipes: 'Equipe',
  cal_config: 'Parâmetros', cal_tempo_padrao: 'Tempo padrão', cal_dias_extras: 'Fim de semana programado',
}
const CAMPOS: Record<string, string> = {
  nome: 'nome', celula_id: 'célula', posto_funcao: 'posto', turno: 'turno', ativo: 'ativo', horas_liquidas: 'horas',
  obs: 'observação', user_id: 'usuário', equipe_id: 'equipe', cm_dia: 'CM dia', cm_noite: 'CM noite', so_faz: 'só faz',
  nao_faz: 'não faz', etapa: 'etapa', data: 'data', celulas: 'células', motivo: 'motivo', contra_mestres: 'contra-mestres', minutos: 'minutos', meta: 'meta',
}

function Historico() {
  const d = useDados()
  const [regs, setRegs] = useState<Registro[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => {
    sb.from('auditoria').select('id,em,usuario_email,acao,tabela,registro_id,antes,depois,detalhe')
      .or(`tabela.in.(${Object.keys(TABELAS).join(',')}),acao.eq.IMPORTACAO_PLANILHA`)
      .order('id', { ascending: false }).limit(300)
      .then(({ data, error }) => (error ? setErro(erroTexto(error)) : setRegs(data as Registro[])))
  }, [])

  const nomeDe = (tabela: string | null, id: string | null, linha?: Record<string, unknown> | null) => {
    if (!id) return ''
    if (tabela === 'cal_colaboradores') return d.colaboradores.find((c) => c.id === id)?.nome ?? String(linha?.nome ?? '')
    if (tabela === 'cal_postos') return d.mapaPostos.get(id)?.nome ?? String(linha?.nome ?? '')
    if (tabela === 'cal_celulas') return d.mapaCelulas.get(id)?.nome ?? String(linha?.nome ?? '')
    if (tabela === 'cal_equipes') return d.equipes.find((e) => e.id === id)?.nome ?? String(linha?.nome ?? '')
    return ''
  }
  const valor = (campo: string, v: unknown) => {
    if (v == null || v === '') return '—'
    if (campo === 'celula_id') return d.mapaCelulas.get(String(v))?.nome ?? '?'
    if (campo === 'equipe_id') return d.equipes.find((e) => e.id === v)?.nome ?? '?'
    if (typeof v === 'boolean') return v ? 'sim' : 'não'
    if (Array.isArray(v)) return v.join(', ') || '—'
    return String(v)
  }

  if (erro) return <p className="text-sm text-vermelho">{erro}</p>
  if (!regs) return <p className="text-slate-500">Carregando…</p>
  if (!regs.length) return <Vazio>Nenhuma alteração ainda.</Vazio>
  return (
    <div className="cartao divide-y divide-slate-100">
      {regs.map((r) => {
        const campos = Object.keys(r.depois ?? r.antes ?? {}).filter((k) => CAMPOS[k])
        return (
          <div key={r.id} className="px-4 py-2.5 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-medium text-slate-800">
                {r.acao === 'IMPORTACAO_PLANILHA' ? 'Planilha carregada' : `${TABELAS[r.tabela ?? ''] ?? r.tabela} ${r.acao === 'INSERT' ? 'incluído' : r.acao === 'DELETE' ? 'apagado' : 'alterado'}`}
                {' '}<span className="text-slate-600">{nomeDe(r.tabela, r.registro_id, r.depois ?? r.antes)}</span>
              </span>
              <span className="text-slate-500">{dataHora(r.em)} · {r.usuario_email ?? 'sistema'}</span>
            </div>
            {r.acao === 'UPDATE' && campos.length > 0 && (
              <div className="mt-0.5 text-slate-600">
                {campos.map((k) => <div key={k}>{CAMPOS[k]}: <s className="text-slate-400">{valor(k, r.antes?.[k])}</s> → <b>{valor(k, r.depois?.[k])}</b></div>)}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
