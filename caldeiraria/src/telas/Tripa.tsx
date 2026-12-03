import { useMemo, useState } from 'react'
import { estadoDaPeca, type EstadoPeca, indexarConcluidas, lineOnEfetivo, pecasDaTripa, type Situacao } from '../calculo'
import { dataBR, dataHora, Selo, situacaoInfo, Vazio } from '../componentes/ui'
import { useDados } from '../dados'
import { StatusPeca } from '../componentes/StatusPeca'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()

export default function Tripa() {
  const d = useDados()
  const [busca, setBusca] = useState('')
  const [familia, setFamilia] = useState<string | null>(null)
  const [situacao, setSituacao] = useState<Situacao | null>(null)
  const [foraDaTripa, setForaDaTripa] = useState(false)
  const [aberta, setAberta] = useState<EstadoPeca | null>(null)

  // Inclui séries "fora da tripa" quando pedido (os apontamentos continuam lá).
  const estados = useMemo(() => {
    if (!foraDaTripa) return d.estados
    const concl = indexarConcluidas(d.apontamentos)
    return pecasDaTripa(d.series.filter((s) => s.na_tripa === false), d.tempos).map((p) => estadoDaPeca(p, concl, d.hoje, d.marco)).concat(d.estados)
  }, [foraDaTripa, d.estados, d.series, d.tempos, d.apontamentos, d.hoje, d.marco])

  const porSerie = useMemo(() => {
    const m = new Map<string, EstadoPeca[]>()
    for (const e of estados) {
      const l = m.get(e.peca.serie) ?? []
      l.push(e)
      m.set(e.peca.serie, l)
    }
    return m
  }, [estados])

  const familias = [...new Set(d.series.map((s) => s.familia_maquina).filter(Boolean))] as string[]
  const q = norm(busca.trim())
  const linhas = d.series
    .filter((s) => (foraDaTripa ? s.na_tripa != null : s.na_tripa))
    .filter((s) => !familia || s.familia_maquina === familia)
    .filter((s) => !q || norm(s.serie).includes(q) || norm(s.modelo).includes(q))
    .filter((s) => !situacao || (porSerie.get(s.serie) ?? []).some((e) => e.situacao === situacao))
    .sort((a, b) => (lineOnEfetivo(a) ?? '9999').localeCompare(lineOnEfetivo(b) ?? '9999') || a.serie.localeCompare(b.serie))

  const contagem = (s: Situacao) => estados.filter((e) => e.situacao === s).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-marinho">Tripa</h1>
          <p className="text-sm text-slate-500">{linhas.length} séries · toque na peça para ver em que processo está</p>
        </div>
        <input className="campo max-w-xs" placeholder="Buscar série ou modelo" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={`${!familia ? 'chip-on' : 'chip-off'} min-h-10 text-sm`} onClick={() => setFamilia(null)}>Todas</button>
        {familias.map((f) => (
          <button key={f} className={`${familia === f ? 'chip-on' : 'chip-off'} min-h-10 text-sm`} onClick={() => setFamilia(f)}>{f}</button>
        ))}
        <span className="mx-1 w-px bg-slate-300" />
        {(['atrasada', 'andamento', 'pendente', 'entregue'] as const).map((s) => (
          <button key={s} className={`${situacao === s ? 'chip-on' : 'chip-off'} min-h-10 text-sm`} onClick={() => setSituacao(situacao === s ? null : s)}>
            {situacaoInfo[s].rotulo} ({contagem(s)})
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" className="h-5 w-5" checked={foraDaTripa} onChange={(e) => setForaDaTripa(e.target.checked)} />
          Mostrar fora da tripa
        </label>
      </div>

      {linhas.length === 0 ? <Vazio>Nenhuma série. O supervisor carrega a tripa em "Carregar planilha".</Vazio> : (
        <div className="cartao overflow-x-auto">
          <table className="tabela min-w-[720px]">
            <thead>
              <tr><th>Série</th><th>Modelo</th><th>Line-on</th><th>Peças por célula</th></tr>
            </thead>
            <tbody>
              {linhas.slice(0, 400).map((s) => {
                const pecas = (porSerie.get(s.serie) ?? []).sort((a, b) =>
                  (d.mapaCelulas.get(a.peca.celula_id)?.ordem ?? 0) - (d.mapaCelulas.get(b.peca.celula_id)?.ordem ?? 0))
                return (
                  <tr key={s.serie} className={s.na_tripa === false ? 'opacity-60' : ''}>
                    <td className="font-semibold whitespace-nowrap">{s.serie}{s.na_tripa === false && <div className="text-xs font-normal text-slate-500">fora da tripa</div>}</td>
                    <td className="whitespace-nowrap">{s.modelo}<div className="text-xs text-slate-500">{s.familia_maquina}</div></td>
                    <td className="whitespace-nowrap tabular-nums">
                      {dataBR(lineOnEfetivo(s))}
                      {s.line_on_replanejado && s.line_on_replanejado !== s.line_on && <div className="text-xs text-slate-500">orig. {dataBR(s.line_on)}</div>}
                    </td>
                    <td>
                      {pecas.length === 0 ? <span className="text-sm text-ambar">sem tempo padrão para o modelo</span> : (
                        <div className="flex flex-wrap gap-1.5">
                          {pecas.map((e) => (
                            <button key={e.peca.chave} type="button" onClick={() => setAberta(e)} className="cursor-pointer rounded-lg transition hover:brightness-95 hover:ring-2 hover:ring-marinho/30"
                              title="Ver em que processo está">
                              <Selo classe={situacaoInfo[e.situacao].classe}>
                                {d.mapaCelulas.get(e.peca.celula_id)?.nome}{e.peca.peca.includes('CABEÇA') ? ' (cabeça)' : ''}
                                {' · '}
                                {e.marcoZero ? 'OK marco zero' : e.entregueEm ? dataHora(e.entregueEm) : e.situacao === 'andamento' || (e.situacao === 'atrasada' && e.feitas.size) ? `${e.feitas.size}/${e.peca.etapas.length}` : situacaoInfo[e.situacao].rotulo.toLowerCase()}
                              </Selo>
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {linhas.length > 400 && <p className="px-3 py-2 text-sm text-slate-500">Mostrando 400 de {linhas.length}. Use a busca.</p>}
        </div>
      )}
      {aberta && <StatusPeca e={aberta} aoFechar={() => setAberta(null)} />}
    </div>
  )
}
