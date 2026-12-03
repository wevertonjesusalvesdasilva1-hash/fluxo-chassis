import { useMemo, useState } from 'react'
import { type EstadoPeca, estadoDaPeca, indexarConcluidas, pecasDaTripa, serieDaParada, type Situacao } from '../calculo'
import { dataBR, dataHora, duracao, Selo, situacaoInfo, useAviso, Vazio } from '../componentes/ui'
import { useDados } from '../dados'

type Coluna = 'serie' | 'modelo' | 'celula' | 'replan' | 'situacao' | 'processo' | 'entregue' | 'atraso'
const ORDEM_SITUACAO: Record<Situacao, number> = { atrasada: 0, andamento: 1, pendente: 2, entregue: 3 }
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()

interface Linha {
  e: EstadoPeca
  celula: string
  familia: string
  original: string | null
  etapaAtual: number | null // posição (1..n) da próxima etapa
  atrasoMin: number
  parada: string | null
  quando: Map<number, string> // etapa -> instante da conclusão
}

/** Lista geral, estilo planilha: uma linha por componente (série × peça de cada célula). */
export default function Geral() {
  const d = useDados()
  const { aviso, avisar } = useAviso()
  const [busca, setBusca] = useState('')
  const [cel, setCel] = useState('')
  const [fam, setFam] = useState('')
  const [sit, setSit] = useState<Situacao | ''>('')
  const [de, setDe] = useState('')
  const [ate, setAte] = useState('')
  const [foraTripa, setForaTripa] = useState(false)
  const [ordem, setOrdem] = useState<{ col: Coluna; asc: boolean }>({ col: 'replan', asc: true })
  const [limite, setLimite] = useState(300)
  const [verFiltros, setVerFiltros] = useState(false)

  const linhas = useMemo<Linha[]>(() => {
    const concl = indexarConcluidas(d.apontamentos)
    const series = d.series.filter((s) => (foraTripa ? s.na_tripa != null : s.na_tripa))
    const info = new Map(d.series.map((s) => [s.serie, s]))
    const estados = foraTripa ? pecasDaTripa(series, d.tempos).map((p) => estadoDaPeca(p, concl, d.hoje, d.marco)) : d.estados
    const atraso = new Map<string, number>()
    for (const a of d.apontamentos)
      if ((a.minutos_atraso ?? 0) > 0) {
        const k = `${a.serie}|${a.celula_id}|${a.peca}`
        atraso.set(k, (atraso.get(k) ?? 0) + (a.minutos_atraso ?? 0))
      }
    const paradas = new Map<string, string>()
    for (const p of d.paradas)
      if (!p.fim) {
        const sp = serieDaParada(p)
        if (sp.serie) paradas.set(`${sp.serie}|${p.celula_id}`,
          `${p.motivo}${sp.texto ? `: ${sp.texto}` : ''}${sp.enquanto ? ` · Operador: ${sp.enquanto}` : ''} · parada há ${duracao(d.minParada(p))}`)
      }
    return estados.map((e) => {
      const s = info.get(e.peca.serie)
      const quando = new Map<number, string>()
      for (const [et, ap] of concl.get(e.peca.chave) ?? []) quando.set(et, ap.em)
      return {
        e,
        celula: d.mapaCelulas.get(e.peca.celula_id)?.nome ?? '?',
        familia: s?.familia_maquina ?? '',
        original: s?.line_on ?? null,
        etapaAtual: e.proxima ? e.peca.etapas.findIndex((t) => t.etapa === e.proxima!.etapa) + 1 : null,
        atrasoMin: atraso.get(e.peca.chave) ?? 0,
        parada: paradas.get(`${e.peca.serie}|${e.peca.celula_id}`) ?? null,
        quando,
      }
    })
  }, [d, foraTripa])

  const familias = [...new Set(linhas.map((l) => l.familia).filter(Boolean))].sort()
  const celulas = d.celulas.filter((c) => linhas.some((l) => l.e.peca.celula_id === c.id)).sort((a, b) => a.ordem - b.ordem)
  const q = norm(busca.trim())
  const filtradas = linhas
    .filter((l) => !q || norm(l.e.peca.serie).includes(q) || norm(l.e.peca.modelo).includes(q))
    .filter((l) => !cel || l.e.peca.celula_id === cel)
    .filter((l) => !fam || l.familia === fam)
    .filter((l) => !sit || l.e.situacao === sit)
    .filter((l) => (!de || (l.e.peca.lineOn ?? '') >= de) && (!ate || (l.e.peca.lineOn ?? '9999') <= ate))

  const chave = (l: Linha): string | number => {
    switch (ordem.col) {
      case 'serie': return l.e.peca.serie
      case 'modelo': return l.e.peca.modelo
      case 'celula': return d.mapaCelulas.get(l.e.peca.celula_id)?.ordem ?? 999
      case 'replan': return l.e.peca.lineOn ?? '9999'
      case 'situacao': return ORDEM_SITUACAO[l.e.situacao]
      case 'processo': return l.e.entregueEm ? 999 : (l.etapaAtual ?? 0) / l.e.peca.etapas.length
      case 'entregue': return l.e.entregueEm ?? '9999'
      case 'atraso': return -l.atrasoMin
    }
  }
  const ordenadas = [...filtradas].sort((a, b) => {
    const x = chave(a)
    const y = chave(b)
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
    return (ordem.asc ? c : -c) || a.e.peca.serie.localeCompare(b.e.peca.serie) || a.celula.localeCompare(b.celula)
  })

  const conta = (s: Situacao) => filtradas.filter((l) => l.e.situacao === s).length
  const total = filtradas.length

  async function exportar() {
    try {
      const { default: escrever } = await import('write-excel-file/browser')
      const cab = ['Série', 'Modelo', 'Família', 'Célula', 'Peça', 'Replan', 'Line-on original', 'Situação', 'Processo atual',
        'Etapa', 'Etapas feitas', 'Entregue em', 'Obs', 'Atraso (min)', 'Detalhe das etapas']
      const dados = ordenadas.map((l) => [
        l.e.peca.serie, l.e.peca.modelo, l.familia, l.celula, l.e.peca.peca, l.e.peca.lineOn ?? '', l.original ?? '',
        l.e.entregueEm ? 'OK' : l.parada ? 'PARADA' : situacaoInfo[l.e.situacao].rotulo, l.e.marcoZero ? 'Marco zero' : l.e.entregueEm ? 'Entregue' : l.e.proxima?.operacao ?? '',
        l.etapaAtual ? `${l.etapaAtual} de ${l.e.peca.etapas.length}` : '', `${l.e.feitas.size}/${l.e.peca.etapas.length}`,
        l.e.entregueEm ? dataHora(l.e.entregueEm) : '', l.parada ?? '', Math.round(l.atrasoMin) || '',
        l.e.peca.etapas.map((t) => `${t.operacao}${l.quando.get(t.etapa) ? ` ✓ ${dataHora(l.quando.get(t.etapa)!)}` : ''}`).join(' | '),
      ])
      // Obs logo depois do processo atual, como na tela
      const ordemCols = [0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 9, 10, 11, 13, 14]
      const cabO = ordemCols.map((i) => cab[i])
      const dadosO = dados.map((r) => ordemCols.map((i) => r[i]))
      // como na planilha: linha verde-clara = entregue (OK), vermelha = parada
      const fundo = (l: Linha) => (l.parada ? '#FFC7CE' : l.e.entregueEm ? '#C6EFCE' : undefined)
      const sheet = [
        cabO.map((v) => ({ value: v, fontWeight: 'bold' as const })),
        ...dadosO.map((r, i) => {
          const f = fundo(ordenadas[i])
          return r.map((v) => ({ value: v === '' ? null : v, ...(f ? { backgroundColor: f } : {}) }))
        }),
      ]
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const blob = await (escrever as any)(sheet, { sheet: 'Geral', columns: [10, 18, 10, 16, 18, 11, 11, 12, 16, 45, 9, 9, 14, 10, 80].map((width) => ({ width })), stickyRowsCount: 1 }).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `geral-caldeiraria-${d.hoje}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (e) {
      avisar({ texto: String((e as Error).message ?? e), tom: 'erro' })
    }
  }

  const Th = ({ col, children, className = '' }: { col?: Coluna; children: React.ReactNode; className?: string }) => (
    <th className={`whitespace-nowrap ${col ? 'cursor-pointer select-none hover:text-marinho' : ''} ${className}`}
      onClick={() => col && setOrdem((o) => ({ col, asc: o.col === col ? !o.asc : true }))}>
      {children}{col && ordem.col === col ? (ordem.asc ? ' ▲' : ' ▼') : ''}
    </th>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Geral</h1>
          <p className="text-slate-500">Cada componente: onde está, o que falta e o que foi entregue</p>
        </div>
        <button className="btn-sec" onClick={exportar} disabled={!total}>Exportar para Excel</button>
      </div>

      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {(['atrasada', 'andamento', 'pendente', 'entregue'] as const).map((s) => (
          <button key={s} onClick={() => setSit(sit === s ? '' : s)}
            className={`cartao rounded-xl px-2 py-2 text-left sm:rounded-2xl sm:p-3 ${sit === s ? 'ring-2 ring-marinho' : ''}`}>
            <div className="truncate text-xs text-slate-500 sm:text-sm">{situacaoInfo[s].rotulo}</div>
            <div className={`text-xl font-bold tabular-nums sm:text-2xl ${s === 'atrasada' ? 'text-vermelho' : s === 'entregue' ? 'text-verde' : s === 'andamento' ? 'text-azul' : 'text-slate-700'}`}>{conta(s)}</div>
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <input className="campo flex-1" placeholder="Buscar série ou modelo" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar" />
        <button className={`btn-sec shrink-0 md:hidden ${cel || fam || de || ate || foraTripa ? 'border-marinho' : ''}`} onClick={() => setVerFiltros((v) => !v)}>
          Filtros{cel || fam || de || ate || foraTripa ? ' •' : ''}
        </button>
      </div>
      <div className={`${verFiltros ? 'flex' : 'hidden'} flex-wrap items-center gap-2 md:flex`}>
        <select className="campo w-auto min-w-48" value={cel} onChange={(e) => setCel(e.target.value)} aria-label="Célula">
          <option value="">Todas as células</option>
          {celulas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
        <select className="campo w-auto min-w-48" value={fam} onChange={(e) => setFam(e.target.value)} aria-label="Família">
          <option value="">Todas as famílias</option>
          {familias.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Replan de <input type="date" className="campo min-h-12 w-auto" value={de} onChange={(e) => setDe(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          até <input type="date" className="campo min-h-12 w-auto" value={ate} onChange={(e) => setAte(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" className="h-5 w-5" checked={foraTripa} onChange={(e) => setForaTripa(e.target.checked)} /> Incluir séries que saíram da tripa
        </label>
      </div>

      {total === 0 ? <Vazio>Nenhum componente com esses filtros.</Vazio> : (
        <div className="cartao overflow-x-auto rounded-2xl">
          <table className="tabela min-w-[1100px]">
            <thead className="sticky top-0 z-10">
              <tr>
                <Th col="serie" className="sticky left-0 z-20 bg-slate-50">Série</Th>
                <Th col="modelo">Modelo</Th>
                <Th col="celula">Célula · peça</Th>
                <Th col="replan">Replan</Th>
                <Th col="situacao">Situação</Th>
                <Th col="processo">Processo atual</Th>
                <Th>Obs</Th>
                <Th>Etapas</Th>
                <Th col="entregue">Entregue em</Th>
                <Th col="atraso" className="text-right">Atraso</Th>
              </tr>
            </thead>
            <tbody>
              {ordenadas.slice(0, limite).map((l) => (
                <tr key={l.e.peca.chave} className={l.parada ? 'bg-[#FFC7CE]' : l.e.entregueEm ? 'bg-[#C6EFCE]' : ''}>
                  <td className={`sticky left-0 z-10 font-bold whitespace-nowrap ${l.parada ? 'bg-[#FFC7CE]' : l.e.entregueEm ? 'bg-[#C6EFCE]' : 'bg-white'}`}>{l.e.peca.serie}</td>
                  <td className="whitespace-nowrap">{l.e.peca.modelo}<div className="text-xs text-slate-500">{l.familia}</div></td>
                  <td className="whitespace-nowrap">{l.celula}<div className="text-xs text-slate-500">{l.e.peca.peca}</div></td>
                  <td className="whitespace-nowrap tabular-nums">
                    {dataBR(l.e.peca.lineOn)}
                    {l.original && l.original !== l.e.peca.lineOn && <div className="text-xs text-slate-500">orig. {dataBR(l.original)}</div>}
                  </td>
                  <td>
                    {l.e.entregueEm ? <span className="font-extrabold text-[#006100]">OK</span>
                      : l.parada ? <span className="font-extrabold text-[#9C0006]">PARADA</span>
                      : <Selo classe={situacaoInfo[l.e.situacao].classe}>{situacaoInfo[l.e.situacao].rotulo}</Selo>}
                  </td>
                  <td className="whitespace-nowrap">
                    {l.e.entregueEm ? <span className="font-semibold text-verde">{l.e.marcoZero ? '✓ Marco zero' : '✓ Entregue'}</span> : (
                      <>
                        <b>{l.e.proxima?.operacao}</b>
                        <div className="text-xs text-slate-500">etapa {l.etapaAtual} de {l.e.peca.etapas.length}</div>
                      </>
                    )}
                  </td>
                  <td className="min-w-56 max-w-80 font-medium text-[#9C0006]">{l.parada ?? ''}</td>
                  <td>
                    <div className="flex gap-1">
                      {l.e.peca.etapas.map((t) => {
                        const feita = l.e.feitas.has(t.etapa)
                        const atual = l.e.proxima?.etapa === t.etapa
                        return (
                          <span key={t.etapa} title={`${t.operacao}${l.quando.get(t.etapa) ? ` · ${dataHora(l.quando.get(t.etapa)!)}` : ''}`}
                            className={`h-6 min-w-6 rounded px-1 text-center text-[10px] leading-6 font-bold ${feita ? 'bg-verde text-white' : atual ? 'bg-[#FFC20E] text-slate-900' : 'bg-slate-200 text-slate-500'}`}>
                            {t.operacao.split(' ').map((w) => w[0]).join('').slice(0, 3)}
                          </span>
                        )
                      })}
                    </div>
                  </td>
                  <td className="whitespace-nowrap tabular-nums">{l.e.entregueEm ? dataHora(l.e.entregueEm) : '—'}</td>
                  <td className="text-right whitespace-nowrap tabular-nums text-vermelho">{l.atrasoMin ? `+${duracao(l.atrasoMin)}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {ordenadas.length > limite && (
            <div className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-slate-500">
              <span>Mostrando {limite} de {ordenadas.length}.</span>
              <button className="btn-sec min-h-10 text-sm" onClick={() => setLimite((x) => x + 300)}>Mostrar mais</button>
            </div>
          )}
        </div>
      )}
      <p className="text-xs text-slate-500">
        Linha verde = entregue (OK). Linha vermelha = parada (a Obs diz o que falta). Toque no título da coluna para ordenar.
        Caixinhas: verde = feita, amarela = processo atual, cinza = falta.
      </p>
      {aviso}
    </div>
  )
}
