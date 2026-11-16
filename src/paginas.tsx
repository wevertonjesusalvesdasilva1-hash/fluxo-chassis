import { useMemo, useState } from 'react'
import { etapasAtrasadas, fmt, hm, horaExtra, hojeISO, previsto, statusSerie, tempoEtapa, type EtapaStatus } from './motor'
import { novoId, seriesFiltradas, useApp } from './store'
import type { Serie } from './tipos'

const nomeFam = (est: ReturnType<typeof useApp>['est'], id: string) => est.familias.find(f => f.id === id)?.nome ?? id
const agoraLocal = (d: Date) => `${hojeISO(d)}T${fmt(d.getHours() * 60 + d.getMinutes())}`

function Filtros() {
  const { est, filtros, setFiltros } = useApp()
  const modelos = [...new Set(est.series.map(s => s.modelo))]
  return (
    <div className="filtros">
      <label>Conjunto
        <select value={filtros.familiaId} onChange={e => setFiltros({ familiaId: e.target.value })}>
          <option value="">Todos</option>{est.familias.map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
        </select></label>
      <label>Máquina
        <select value={filtros.modelo} onChange={e => setFiltros({ modelo: e.target.value })}>
          <option value="">Todas</option>{modelos.map(m => <option key={m}>{m}</option>)}
        </select></label>
      <label>Dia
        <input type="date" value={filtros.dia} onChange={e => setFiltros({ dia: e.target.value })} /></label>
      <button className="link" onClick={() => setFiltros({ dia: hojeISO() })}>Hoje</button>
    </div>
  )
}

function useStatus() {
  const { est, planos, agora } = useApp()
  return (s: Serie): EtapaStatus[] => statusSerie(s, est.etapas, planos[s.id] ?? {}, est.apont, agora)
}

export function Producao() {
  const { est, set, filtros, podeEditar, agora } = useApp()
  const status = useStatus()
  const [aba, setAba] = useState<'and' | 'atr' | 'con'>('and')
  const [motivoPara, setMotivoPara] = useState<Serie | null>(null)
  const [txt, setTxt] = useState('')
  const lista = seriesFiltradas(est, filtros).map(s => ({ s, st: status(s) }))
  const concl = (x: { st: EtapaStatus[] }) => x.st.length > 0 && x.st.every(e => e.status === 'entregue')
  const atras = (x: { st: EtapaStatus[] }) => x.st.some(e => e.status === 'atrasada')
  const vis = lista.filter(x => aba === 'con' ? concl(x) : aba === 'atr' ? atras(x) : !concl(x))
  const maxTurno = est.turnos.length

  function alternar(s: Serie, st: EtapaStatus[], e: EtapaStatus) {
    if (!podeEditar) return
    const k = `${s.id}:${e.etapa.id}`
    set(x => ({ ...x, apont: { ...x.apont, [k]: { ...x.apont[k], real: e.real ? undefined : agoraLocal(new Date()) } } }))
    const ultima = st[st.length - 1].etapa.id === e.etapa.id
    if (!e.real && ultima && !est.motivos[s.id] && (etapasAtrasadas(st).length > 0 || e.status === 'atrasada')) setMotivoPara(s)
  }
  return (
    <section>
      <h1>Produção</h1>
      <Filtros />
      <div className="abas">
        {([['and', 'Em andamento'], ['atr', 'Com atraso'], ['con', 'Concluídas']] as const).map(([k, n]) =>
          <button key={k} className={aba === k ? 'on' : ''} onClick={() => setAba(k)}>{n}</button>)}
      </div>
      {vis.length === 0 && <p className="vazio">Nenhuma série neste filtro.</p>}
      {vis.map(({ s, st }) => {
        const prev = previsto(s, est.etapas, est.tempos)
        return (
          <article className="serie" key={s.id}>
            <header>
              <b>{s.serie}</b> <span className="tag">{s.modelo}</span> <span className="tag">{nomeFam(est, s.familiaId)}</span>
              <span className="muted"> LINE ON {s.lineOn.split('-').reverse().slice(0, 2).join('/')}</span>
              <span className="muted"> · previsto {prev.toFixed(1).replace('.', ',')} h</span>
              {maxTurno > 0 && horaExtra(prev, est.turnos) && <span className="hx">Hora extra</span>}
            </header>
            <div className="caixas">
              {st.map(e => (
                <button key={e.etapa.id} className={`cx ${e.status} ${e.etapa.tipo}`} disabled={!podeEditar}
                  title={`${e.etapa.nome} · resp. ${e.etapa.responsavel}`} onClick={() => alternar(s, st, e)}>
                  <span className="nm">{e.etapa.nome}</span>
                  <span className="hr">{e.real ? e.real.slice(11, 16) : fmt(e.plano)}</span>
                </button>
              ))}
            </div>
            {est.motivos[s.id] && <p className="muted">Motivo do atraso: {est.motivos[s.id]}</p>}
          </article>
        )
      })}
      <p className="muted">Agora: {agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · toque numa etapa para marcar como entregue.</p>
      {motivoPara && (
        <div className="modal"><div className="cartao">
          <h3>Motivo do atraso · série {motivoPara.serie}</h3>
          <ul>{etapasAtrasadas(status(motivoPara)).map(x => <li key={x.etapa.id}>{x.etapa.nome}: prazo {fmt(x.plano)}{x.real ? `, entregue ${x.real.slice(11, 16)}` : ''}</li>)}</ul>
          <input autoFocus placeholder="Motivo (sem dados pessoais)" value={txt} onChange={e => setTxt(e.target.value)} />
          <div className="acoes"><button onClick={() => setMotivoPara(null)}>Depois</button>
            <button className="pri" disabled={!txt.trim()} onClick={() => { const id = motivoPara.id; set(x => ({ ...x, motivos: { ...x.motivos, [id]: txt.trim() } })); setTxt(''); setMotivoPara(null) }}>Salvar</button></div>
        </div></div>
      )}
    </section>
  )
}

export function Planejamento() {
  const { est, set, filtros, podeEditar, planos } = useApp()
  const fam = filtros.familiaId || est.familias[0]?.id
  const etapas = est.etapas.filter(e => e.familiaId === fam).sort((a, b) => a.ordem - b.ordem)
  const lista = seriesFiltradas(est, { ...filtros, familiaId: fam, modelo: '' })
  const setStart = (id: string, v: string) => set(x => ({ ...x, series: x.series.map(s => s.id === id ? { ...s, start: v ? hm(v) : undefined } : s) }))
  const setPlano = (sid: string, eid: string, v: string) => set(x => {
    const k = `${sid}:${eid}`; return { ...x, apont: { ...x.apont, [k]: { ...x.apont[k], plano: v ? hm(v) : undefined } } }
  })
  const val = (n?: number) => n == null ? '' : fmt(n)
  return (
    <section>
      <h1>Planejamento</h1>
      <Filtros />
      <p className="muted">Digite o start da primeira série do dia; as etapas seguintes são calculadas. Corrigir um horário recalcula as seguintes.</p>
      <div className="tabela"><table>
        <thead><tr><th>Série</th><th>Start</th>{etapas.map(e => <th key={e.id}>{e.nome}<br /><small>{e.tipo === 'peca' ? 'peça' : `${e.tempo} min`}</small></th>)}</tr></thead>
        <tbody>{lista.map(s => (
          <tr key={s.id}><td><b>{s.serie}</b><br /><small>{s.modelo}</small></td>
            <td><input type="time" disabled={!podeEditar} value={val(s.start)} onChange={e => setStart(s.id, e.target.value)} /></td>
            {etapas.map(e => {
              const dig = est.apont[`${s.id}:${e.id}`]?.plano
              return <td key={e.id}><input type="time" disabled={!podeEditar} className={dig != null ? 'manual' : ''}
                value={val(planos[s.id]?.[e.id])} onChange={ev => setPlano(s.id, e.id, ev.target.value)} /></td>
            })}</tr>))}</tbody></table></div>
      {lista.length === 0 && <p className="vazio">Sem séries neste conjunto e dia.</p>}
    </section>
  )
}

function useAtrasadas() {
  const { est } = useApp()
  const status = useStatus()
  return useMemo(() => est.series.flatMap(s => status(s).filter(x => x.status === 'atrasada').map(x => ({ s, ...x }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [est, status])
}

export function Atrasos() {
  const { est } = useApp()
  const at = useAtrasadas()
  return (
    <section>
      <h1>Atrasos</h1>
      {at.length === 0 && <p className="vazio">Nenhuma etapa atrasada. 🎉</p>}
      <div className="tabela"><table>
        <thead><tr><th>Série</th><th>Conjunto</th><th>Etapa</th><th>Responsável</th><th>Prazo</th><th>Motivo</th></tr></thead>
        <tbody>{at.map(x => <tr key={x.s.id + x.etapa.id}><td>{x.s.serie}</td><td>{nomeFam(est, x.s.familiaId)}</td>
          <td>{x.etapa.nome}</td><td>{x.etapa.responsavel}</td><td>{x.s.dia.slice(5).split('-').reverse().join('/')} {fmt(x.plano)}</td>
          <td>{est.motivos[x.s.id] ?? '—'}</td></tr>)}</tbody></table></div>
    </section>
  )
}

export function Indicadores() {
  const { est } = useApp()
  const at = useAtrasadas()
  const por = (f: (x: (typeof at)[number]) => string) => {
    const m: Record<string, number> = {}; at.forEach(x => { m[f(x)] = (m[f(x)] ?? 0) + 1 })
    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }
  const hoje = hojeISO(); const limite = new Date(); limite.setDate(limite.getDate() + 7)
  const lineOn = est.series.filter(s => s.lineOn >= hoje && s.lineOn <= hojeISO(limite)).sort((a, b) => a.lineOn.localeCompare(b.lineOn))
  const urgentes = [...at].sort((a, b) => a.s.dia.localeCompare(b.s.dia) || (a.plano ?? 0) - (b.plano ?? 0)).slice(0, 5)
  const Barras = ({ dados }: { dados: [string, number][] }) => (
    <div>{dados.length === 0 && <p className="vazio">—</p>}{dados.map(([k, v]) =>
      <div className="barra" key={k}><span>{k}</span><i style={{ width: `${Math.min(100, v * 20)}%` }} /><b>{v}</b></div>)}</div>)
  return (
    <section>
      <h1>Indicadores</h1>
      <div className="grade">
        <div className="cartao"><h3>Vencidos por responsável</h3><Barras dados={por(x => x.etapa.responsavel)} /></div>
        <div className="cartao"><h3>Vencidos por conjunto</h3><Barras dados={por(x => nomeFam(est, x.s.familiaId))} /></div>
        <div className="cartao"><h3>Mais urgentes</h3>{urgentes.length === 0 ? <p className="vazio">—</p> :
          <ul>{urgentes.map(x => <li key={x.s.id + x.etapa.id}>{x.s.serie} · {x.etapa.nome} · {fmt(x.plano)}</li>)}</ul>}</div>
        <div className="cartao"><h3>LINE ON · próximos 7 dias</h3>{lineOn.length === 0 ? <p className="vazio">—</p> :
          <ul>{lineOn.map(s => <li key={s.id}>{s.lineOn.slice(5).split('-').reverse().join('/')} · {s.serie} ({s.modelo})</li>)}</ul>}</div>
      </div>
    </section>
  )
}

export function Series() {
  const { est, set, podeEditar } = useApp()
  const [sel, setSel] = useState<string[]>([])
  const [f, setF] = useState({ serie: '', modelo: '', familiaId: est.familias[0]?.id ?? '', dia: hojeISO(), lineOn: hojeISO() })
  const [msg, setMsg] = useState('')
  function add() {
    if (!f.serie.trim() || !f.modelo.trim()) return
    set(x => ({ ...x, series: [...x.series, { id: novoId(), ...f, serie: f.serie.trim(), modelo: f.modelo.trim(), prioridade: x.series.filter(s => s.familiaId === f.familiaId && s.dia === f.dia).length + 1 }] }))
    setF({ ...f, serie: '' })
  }
  async function importar(file: File) {
    const linhas = (await file.text()).split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    const novas: Serie[] = []; let ign = 0
    for (const l of linhas) {
      const [serie, modelo, conj, dia, lineOn] = l.split(/[;,]/).map(c => c.trim())
      const fam = est.familias.find(x => x.nome.toLowerCase() === (conj ?? '').toLowerCase())
      if (!serie || !modelo || !fam || !/^\d{4}-\d{2}-\d{2}$/.test(dia ?? '')) { ign++; continue }
      novas.push({ id: novoId(), serie, modelo, familiaId: fam.id, dia, lineOn: lineOn || dia, prioridade: 99 })
    }
    set(x => ({ ...x, series: [...x.series, ...novas] }))
    setMsg(`${novas.length} importadas, ${ign} linhas ignoradas (formato: série;modelo;conjunto;AAAA-MM-DD;lineOn).`)
  }
  return (
    <section>
      <h1>Programa de séries</h1>
      {podeEditar && <div className="cartao form">
        <input placeholder="Série" value={f.serie} onChange={e => setF({ ...f, serie: e.target.value })} />
        <input placeholder="Modelo" value={f.modelo} onChange={e => setF({ ...f, modelo: e.target.value })} />
        <select value={f.familiaId} onChange={e => setF({ ...f, familiaId: e.target.value })}>{est.familias.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}</select>
        <input type="date" value={f.dia} onChange={e => setF({ ...f, dia: e.target.value })} />
        <input type="date" title="LINE ON" value={f.lineOn} onChange={e => setF({ ...f, lineOn: e.target.value })} />
        <button className="pri" onClick={add}>Cadastrar</button>
        <label className="arq">Importar CSV<input type="file" accept=".csv,.txt" onChange={e => e.target.files?.[0] && importar(e.target.files[0])} /></label>
        <button disabled={!sel.length} onClick={() => { set(x => ({ ...x, series: x.series.filter(s => !sel.includes(s.id)) })); setSel([]) }}>Excluir ({sel.length})</button>
      </div>}
      {msg && <p className="muted">{msg}</p>}
      <div className="tabela"><table><thead><tr><th></th><th>Série</th><th>Modelo</th><th>Conjunto</th><th>Dia</th><th>LINE ON</th><th>Prior.</th></tr></thead>
        <tbody>{[...est.series].sort((a, b) => a.dia.localeCompare(b.dia)).map(s => <tr key={s.id}>
          <td><input type="checkbox" disabled={!podeEditar} checked={sel.includes(s.id)} onChange={e => setSel(e.target.checked ? [...sel, s.id] : sel.filter(i => i !== s.id))} /></td>
          <td>{s.serie}</td><td>{s.modelo}</td><td>{nomeFam(est, s.familiaId)}</td><td>{s.dia}</td><td>{s.lineOn}</td><td>{s.prioridade}</td></tr>)}</tbody></table></div>
    </section>
  )
}

export function Config() {
  const { est, set, podeEditar, reiniciar } = useApp()
  const [aba, setAba] = useState('fluxo')
  const [fam, setFam] = useState(est.familias[0]?.id ?? '')
  const [novo, setNovo] = useState('')
  const [dest, setDest] = useState(() => localStorage.getItem('destaque') ?? '#140a9a')
  const [tema, setTema] = useState(() => localStorage.getItem('tema') ?? 'light')
  const etapas = est.etapas.filter(e => e.familiaId === fam).sort((a, b) => a.ordem - b.ordem)
  const upEtapa = (id: string, p: Partial<(typeof etapas)[number]>) => set(x => ({ ...x, etapas: x.etapas.map(e => e.id === id ? { ...e, ...p } : e) }))
  const aplicarTema = (t: string) => { setTema(t); localStorage.setItem('tema', t); document.documentElement.dataset.theme = t }
  const aplicarDest = (c: string) => { setDest(c); localStorage.setItem('destaque', c); document.documentElement.style.setProperty('--destaque', c) }
  const abas = ['fluxo', 'turnos', 'responsaveis', 'conta', 'aparencia']
  const nomes: Record<string, string> = { fluxo: 'Fluxo do processo', turnos: 'Turnos', responsaveis: 'Responsáveis', conta: 'Minha conta', aparencia: 'Aparência' }
  return (
    <section>
      <h1>Configurações</h1>
      <div className="abas">{abas.map(a => <button key={a} className={aba === a ? 'on' : ''} onClick={() => setAba(a)}>{nomes[a]}</button>)}</div>
      {aba === 'fluxo' && <>
        <select value={fam} onChange={e => setFam(e.target.value)}>{est.familias.map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}</select>
        <div className="tabela"><table><thead><tr><th>#</th><th>Etapa</th><th>Tipo</th><th>Tempo padrão (min)</th><th>Operadores/turno</th><th>Responsável</th><th>Tempo D65 (ex.)</th></tr></thead>
          <tbody>{etapas.map(e => <tr key={e.id}><td>{e.ordem}</td>
            <td><input disabled={!podeEditar} value={e.nome} onChange={ev => upEtapa(e.id, { nome: ev.target.value })} /></td>
            <td>{e.tipo === 'peca' ? 'Peça' : 'Processo'}</td>
            <td><input type="number" min={0} disabled={!podeEditar || e.tipo === 'peca'} value={e.tempo} onChange={ev => upEtapa(e.id, { tempo: +ev.target.value })} /></td>
            <td><input type="number" min={0} disabled={!podeEditar} value={e.operadores} onChange={ev => upEtapa(e.id, { operadores: +ev.target.value })} /></td>
            <td><select disabled={!podeEditar} value={e.responsavel} onChange={ev => upEtapa(e.id, { responsavel: ev.target.value })}><option>{e.responsavel}</option>{est.responsaveis.filter(r => r !== e.responsavel).map(r => <option key={r}>{r}</option>)}</select></td>
            <td>{e.tipo === 'processo' ? tempoEtapa(e, 'D65', est.tempos) : '—'}</td></tr>)}</tbody></table></div></>}
      {aba === 'turnos' && <div className="tabela"><table><thead><tr><th>Turno</th><th>Entrada</th><th>Saída</th><th>Almoço</th><th>Horas</th></tr></thead>
        <tbody>{est.turnos.map(t => { const h = (hm(t.saida) - hm(t.entrada) - (hm(t.almocoFim) - hm(t.almocoIni))) / 60
          const up = (p: Partial<typeof t>) => set(x => ({ ...x, turnos: x.turnos.map(y => y.id === t.id ? { ...y, ...p } : y) }))
          return <tr key={t.id}><td>{t.nome}</td>
            <td><input type="time" disabled={!podeEditar} value={t.entrada} onChange={e => up({ entrada: e.target.value })} /></td>
            <td><input type="time" disabled={!podeEditar} value={t.saida} onChange={e => up({ saida: e.target.value })} /></td>
            <td><input type="time" disabled={!podeEditar} value={t.almocoIni} onChange={e => up({ almocoIni: e.target.value })} /> – <input type="time" disabled={!podeEditar} value={t.almocoFim} onChange={e => up({ almocoFim: e.target.value })} /></td>
            <td>{h.toFixed(2).replace('.', ',')} h</td></tr> })}</tbody></table></div>}
      {aba === 'responsaveis' && <div className="cartao">
        <ul>{est.responsaveis.map(r => <li key={r}>{r} {podeEditar && <button className="link" onClick={() => set(x => ({ ...x, responsaveis: x.responsaveis.filter(y => y !== r) }))}>remover</button>}</li>)}</ul>
        {podeEditar && <div className="form"><input placeholder="Novo responsável" value={novo} onChange={e => setNovo(e.target.value)} />
          <button className="pri" onClick={() => { if (novo.trim()) { set(x => ({ ...x, responsaveis: [...x.responsaveis, novo.trim()] })); setNovo('') } }}>Adicionar</button></div>}</div>}
      {aba === 'conta' && <div className="cartao"><h3>Perfil (simulação local)</h3>
        <p className="muted">Na versão original o perfil vem do banco. Aqui você alterna para testar as permissões.</p>
        <select value={est.perfil} onChange={e => set(x => ({ ...x, perfil: e.target.value as typeof x.perfil }))}>
          <option value="leitura">Leitura</option><option value="lider">Líder</option><option value="admin">Administrador</option></select>
        <p><button onClick={() => { if (confirm('Restaurar os dados de demonstração?')) reiniciar() }}>Restaurar dados de demonstração</button></p></div>}
      {aba === 'aparencia' && <div className="cartao"><label>Tema <select value={tema} onChange={e => aplicarTema(e.target.value)}><option value="light">Claro</option><option value="dark">Escuro</option></select></label>
        <label> Cor de destaque <input type="color" value={dest} onChange={e => aplicarDest(e.target.value)} /></label></div>}
    </section>
  )
}
