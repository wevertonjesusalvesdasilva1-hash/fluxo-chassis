import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { diferencasTripa, modelosSemTempo, type Aba, type Leitura, type Pacote, lerPlanilha } from '../planilha'
import { dataBR, Vazio } from '../componentes/ui'
import { useDados } from '../dados'
import { erroTexto, sb } from '../supabase'

type Parte = 'tripa' | 'tempo' | 'cadastros' | 'parametros'

const ROTULO: Record<Parte, string> = {
  tripa: 'Tripa do mês (PC, BULLDOZER, WA, GD)',
  tempo: 'Tempo padrão (BASE TEMPO PADRÃO)',
  cadastros: 'Cadastros (células e equipes, colaboradores, postos)',
  parametros: 'Parâmetros (horas líquidas, meta, dias úteis, turnos, feriados)',
}

export default function Importar() {
  const d = useDados()
  const [arquivo, setArquivo] = useState<string | null>(null)
  const [leitura, setLeitura] = useState<Leitura | null>(null)
  const [lendo, setLendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [params] = useSearchParams()
  const soTripa = params.get('so') === 'tripa'
  const [partes, setPartes] = useState<Set<Parte>>(new Set(soTripa ? ['tripa'] : ['tripa', 'tempo', 'cadastros', 'parametros']))
  const [modo, setModo] = useState<'manter' | 'substituir' | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState<Record<string, Record<string, unknown>> | null>(null)

  const jaTemCadastros = d.colaboradores.length > 0 || d.postos.length > 0
  const precisaModo = partes.has('cadastros') && jaTemCadastros

  async function ler(f: File) {
    setErro(null)
    setResultado(null)
    setLeitura(null)
    setLendo(true)
    setArquivo(f.name)
    try {
      if (!/\.xlsx$/i.test(f.name)) throw new Error('Escolha um arquivo .xlsx.')
      if (f.size > 15 * 1024 * 1024) throw new Error('Arquivo grande demais (máx. 15 MB).')
      const { default: lerXlsx } = await import('read-excel-file/browser')
      const folhas = await lerXlsx(f)
      setLeitura(lerPlanilha(folhas.map((x) => ({ nome: x.sheet, linhas: x.data as Aba['linhas'] }))))
    } catch (e) {
      setErro(erroTexto(e))
    } finally {
      setLendo(false)
    }
  }

  function montar(p: Pacote): Pacote {
    const out: Pacote = {}
    if (partes.has('parametros') && p.config) out.config = p.config
    if (partes.has('cadastros')) {
      if (p.equipes) out.equipes = p.equipes
      if (p.celulas) out.celulas = p.celulas
      if (p.colaboradores) out.colaboradores = p.colaboradores
      if (p.postos) out.postos = p.postos
    }
    if (partes.has('tempo') && p.tempo_padrao) out.tempo_padrao = p.tempo_padrao
    if (partes.has('tripa') && p.tripa) out.tripa = p.tripa
    return out
  }

  async function enviar() {
    if (!leitura) return
    setEnviando(true)
    setErro(null)
    const { data, error } = await sb.rpc('cal_importar', { p_dados: montar(leitura.pacote), p_cadastros: modo ?? 'manter' })
    setEnviando(false)
    if (error) return setErro(erroTexto(error))
    setResultado(data)
    await d.recarregar()
  }

  const p = leitura?.pacote
  const dif = useMemo(() => (p?.tripa ? diferencasTripa(p.tripa, d.series) : null), [p, d.series])
  const semTempo = p ? modelosSemTempo(p, partes.has('tempo') ? [] : d.tempos.map((t) => t.modelo)) : []
  const contagens: [string, number | undefined][] = p ? [
    ['Séries na tripa', p.tripa?.length], ['Linhas de tempo padrão', p.tempo_padrao?.length], ['Células', p.celulas?.length],
    ['Equipes', p.equipes?.length], ['Colaboradores', p.colaboradores?.length], ['Postos', p.postos?.length],
  ] : []

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-marinho">Carregar planilha</h1>
        <p className="text-sm text-slate-500">
          Suba a planilha <b>TEMPO PADRÃO - PLANO DE PRODUÇÃO.xlsx</b>. A série é a chave da tripa: séries novas entram,
          as existentes têm o line-on atualizado, as que sumiram ficam "fora da tripa". Nenhum apontamento é apagado.
        </p>
      </div>

      <label className="cartao flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 border-dashed p-6 text-center hover:bg-slate-50">
        <span className="font-semibold text-marinho">{lendo ? 'Lendo…' : arquivo ?? 'Escolher arquivo .xlsx'}</span>
        <span className="text-sm text-slate-500">O arquivo é lido aqui no navegador; só os dados vão para o banco.</span>
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) ler(f); e.target.value = '' }} />
      </label>

      {erro && <p className="rounded-xl border border-vermelho/30 bg-red-50 px-4 py-3 text-sm text-vermelho">{erro}</p>}

      {leitura && !resultado && (
        <>
          {dif && partes.has('tripa') && (
            <section className="cartao p-4">
              <h2 className="font-semibold text-marinho">O que muda na tripa</h2>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2"><div className="text-2xl font-bold tabular-nums">{dif.novas.length}</div><div className="text-xs text-slate-500">séries novas</div></div>
                <div className={`rounded-xl p-2 ${dif.mudaram.length ? 'bg-amber-50' : 'bg-slate-50'}`}><div className="text-2xl font-bold tabular-nums text-ambar">{dif.mudaram.length}</div><div className="text-xs text-slate-500">mudaram de replan</div></div>
                <div className="rounded-xl bg-slate-50 p-2"><div className="text-2xl font-bold tabular-nums">{dif.saem.length}</div><div className="text-xs text-slate-500">saem da tripa</div></div>
              </div>
              {dif.mudaram.length > 0 && (
                <div className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                  {dif.mudaram.map((m) => (
                    <div key={m.serie} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <span><b>{m.serie}</b> <span className="text-slate-500">· {m.modelo}</span></span>
                      <span className="shrink-0 tabular-nums">
                        <s className="text-slate-400">{dataBR(m.de)}</s> → <b>{dataBR(m.para)}</b>
                        {m.dias != null && m.dias !== 0 && (
                          <span className={`ml-2 rounded-md px-1.5 py-0.5 text-xs font-semibold ${m.dias > 0 ? 'bg-vermelho/10 text-vermelho' : 'bg-verde/12 text-verde'}`}>
                            {m.dias > 0 ? `+${m.dias}` : m.dias} dia{Math.abs(m.dias) > 1 ? 's' : ''}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {dif.saem.length > 0 && (
                <p className="mt-2 text-sm text-slate-500">
                  Saem da tripa: {dif.saem.slice(0, 12).map((s) => s.serie).join(', ')}{dif.saem.length > 12 ? ` e mais ${dif.saem.length - 12}` : ''}. Os apontamentos delas ficam guardados.
                </p>
              )}
              {dif.voltam.length > 0 && <p className="mt-1 text-sm text-slate-500">Voltam para a tripa: {dif.voltam.join(', ')}.</p>}
            </section>
          )}

          <section className="cartao p-4">
            <h2 className="mb-2 font-semibold text-marinho">O que veio na planilha</h2>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
              {contagens.map(([k, v]) => (
                <div key={k} className="flex justify-between"><span className="text-slate-600">{k}</span><span className="font-semibold tabular-nums">{v ?? '—'}</span></div>
              ))}
            </div>
            {leitura.avisos.length > 0 && (
              <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-ambar">
                {leitura.avisos.map((a) => <li key={a}>{a}</li>)}
              </ul>
            )}
          </section>

          <section className={`cartao p-4 ${semTempo.length ? 'border-ambar/40' : ''}`}>
            <h2 className="font-semibold text-marinho">Modelos da tripa sem tempo padrão</h2>
            {semTempo.length === 0 ? <p className="mt-1 text-sm text-verde">Todos os modelos da tripa têm tempo padrão.</p> : (
              <>
                <p className="mt-1 text-sm text-slate-600">Estas séries entram na tripa, mas não geram peças para apontar até ganharem tempo padrão:</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {semTempo.map((m) => <span key={m} className="rounded-md bg-ambar/12 px-2 py-1 text-sm font-medium text-ambar">{m} ({p!.tripa!.filter((t) => t.modelo === m).length})</span>)}
                </div>
              </>
            )}
          </section>

          <section className="cartao space-y-3 p-4">
            <h2 className="font-semibold text-marinho">O que carregar</h2>
            {(Object.keys(ROTULO) as Parte[]).map((k) => (
              <label key={k} className="flex min-h-12 items-center gap-3">
                <input type="checkbox" className="h-5 w-5" checked={partes.has(k)}
                  onChange={(e) => setPartes((s) => { const n = new Set(s); if (e.target.checked) n.add(k); else n.delete(k); return n })} />
                <span>{ROTULO[k]}</span>
              </label>
            ))}
            {precisaModo && (
              <fieldset className="rounded-xl border border-ambar/40 bg-amber-50/60 p-3">
                <legend className="px-1 text-sm font-semibold text-ambar">Os cadastros já foram mexidos no app. O que fazer?</legend>
                <label className="flex min-h-12 items-start gap-3 py-1">
                  <input type="radio" name="modo" className="mt-1 h-5 w-5" checked={modo === 'manter'} onChange={() => setModo('manter')} />
                  <span><b>Manter o que foi mudado no app</b><br /><span className="text-sm text-slate-600">Só inclui colaboradores, postos e células novos.</span></span>
                </label>
                <label className="flex min-h-12 items-start gap-3 py-1">
                  <input type="radio" name="modo" className="mt-1 h-5 w-5" checked={modo === 'substituir'} onChange={() => setModo('substituir')} />
                  <span><b>Substituir pelos da planilha</b><br /><span className="text-sm text-slate-600">A planilha manda. Quem não está nela fica inativo (não é apagado).</span></span>
                </label>
              </fieldset>
            )}
            <button className="btn-pri w-full" disabled={enviando || partes.size === 0 || (precisaModo && !modo)} onClick={enviar}>
              {enviando ? 'Carregando…' : 'Carregar no sistema'}
            </button>
          </section>
        </>
      )}

      {resultado && (
        <section className="cartao p-4">
          <h2 className="font-semibold text-verde">Planilha carregada</h2>
          <dl className="mt-2 space-y-1 text-sm">
            {Object.entries(resultado).map(([k, v]) => (
              <div key={k} className="flex flex-wrap gap-x-2">
                <dt className="w-32 font-medium capitalize text-slate-600">{k.replace('_', ' ')}</dt>
                <dd>{Object.entries(v).filter(([kk]) => kk !== 'modelos_sem_tempo').map(([kk, vv]) => `${kk.replace(/_/g, ' ')}: ${vv}`).join(' · ')}</dd>
              </div>
            ))}
          </dl>
          <button className="btn-sec mt-4" onClick={() => { setLeitura(null); setResultado(null); setArquivo(null); setModo(null) }}>Carregar outra</button>
        </section>
      )}
      {!leitura && !resultado && !erro && !lendo && <Vazio>Nenhum arquivo escolhido.</Vazio>}
    </div>
  )
}
