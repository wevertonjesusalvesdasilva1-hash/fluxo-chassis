import { useState } from 'react'
import { horasDisponiveis, type Turno } from '../calculo'
import { postosDaCelula, useCelulaEscolhida } from '../chao'
import { BotaoCelula, ResumoAzul, TopoAzul } from '../componentes/TopoAzul'
import { dataBR, horas, Modal, useAviso, Vazio } from '../componentes/ui'
import { type ColaboradorRow, useDados } from '../dados'
import { primeiroNome } from '../placar'
import { useAcesso } from '../sessao'
import { erroTexto, sb } from '../supabase'

const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase()

export default function Presenca() {
  const d = useDados()
  const a = useAcesso()
  const { celulaId, setCelulaId, minhas, todas } = useCelulaEscolhida(d, a)
  const [turno, setTurno] = useState<Turno>(d.turnoAtual.turno)
  const data = d.turnoAtual.data
  const [cobrir, setCobrir] = useState<ColaboradorRow | null>(null)
  const [trocar, setTrocar] = useState(false)
  const { aviso, avisar } = useAviso()

  if (!celulaId) return <Vazio>Nenhuma célula cadastrada.</Vazio>
  const pres = new Map(d.presencas.filter((p) => p.data === data && p.turno === turno).map((p) => [p.colaborador_id, p]))
  const postos = postosDaCelula(d, celulaId)
  const idsPostos = new Set(postos.map((p) => p.id))
  const equipe = d.colaboradores
    .filter((c) => c.ativo && c.turno === turno && c.celula_id === celulaId)
    .sort((x, y) => (x.posto_funcao ?? '').localeCompare(y.posto_funcao ?? '') || x.nome.localeCompare(y.nome))
  const vieram = d.colaboradores.filter((c) => {
    const p = pres.get(c.id)
    return c.celula_id !== celulaId && p?.status === 'remanejado' && p.remanejado_para_posto && idsPostos.has(p.remanejado_para_posto)
  })
  const disp = horasDisponiveis(data, turno, d.colaboradores, d.presencas, d.mapaPostos, d.mapaCelulas, d.cfg).get(celulaId)

  async function marcar(c: ColaboradorRow, status: 'presente' | 'faltou' | 'remanejado', posto?: string) {
    const { error } = await sb.from('cal_presencas').upsert(
      { data, turno, colaborador_id: c.id, status, remanejado_para_posto: status === 'remanejado' ? posto : null },
      { onConflict: 'data,turno,colaborador_id' },
    )
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    await d.recarregar(['presencas'])
  }

  const postoDo = (c: ColaboradorRow) => postos.find((p) => norm(p.nome) === norm(c.posto_funcao))

  return (
    <div className="space-y-3">
      <TopoAzul titulo={`Presença · ${dataBR(data)}`}>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="min-w-0 flex-1"><BotaoCelula nome={d.mapaCelulas.get(celulaId)?.nome ?? ''} aoTocar={() => setTrocar(true)} /></div>
        </div>
        <div className="mt-1.5 text-[12px] font-semibold tracking-wide text-white/80 uppercase">Contra-mestre</div>
        <div className="mt-0.5 grid grid-cols-2 gap-1 rounded-xl bg-white/12 p-1" role="group" aria-label="Turno">
          {(['DIA', 'NOITE'] as const).map((t) => {
            const cm = t === 'DIA' ? d.mapaCelulas.get(celulaId)?.cm_dia : d.mapaCelulas.get(celulaId)?.cm_noite
            return (
              <button key={t} onClick={() => setTurno(t)} aria-pressed={t === turno}
                className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-[16px] font-extrabold ${t === turno ? 'bg-white text-marinho' : 'text-white'}`}
                aria-label={`Turno ${t === 'DIA' ? 'dia' : 'noite'}${cm ? ` · ${cm}` : ''}`}>
                <span aria-hidden>{t === 'DIA' ? '☀️' : '🌙'}</span>{cm ? primeiroNome(cm) : t === 'DIA' ? 'Dia' : 'Noite'}
              </button>
            )
          })}
        </div>
        <ResumoAzul itens={[
          { valor: disp?.presentes ?? 0, rotulo: 'presentes' },
          { valor: disp?.faltas ?? 0, rotulo: `falta${(disp?.faltas ?? 0) === 1 ? '' : 's'}`, alerta: (disp?.faltas ?? 0) > 0 },
          { valor: horas(disp?.horas ?? 0), rotulo: 'disponíveis' },
        ]} />
      </TopoAzul>

      {equipe.length === 0 ? (
        <Vazio>Ninguém desta célula no turno {turno === 'DIA' ? 'dia' : 'noite'}.</Vazio>
      ) : (
        <section className="cartao divide-y divide-slate-100 rounded-2xl" aria-label="Equipe do turno">
          {equipe.map((c) => {
            const p = pres.get(c.id)
            const status = p?.status ?? 'presente'
            const destino = p?.remanejado_para_posto ? d.mapaPostos.get(p.remanejado_para_posto) : undefined
            return (
              <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-[15px] font-extrabold ${status === 'faltou' ? 'bg-[#FEF3F2] text-atraso-forte' : status === 'remanejado' ? 'bg-[#E8E6FA] text-marinho' : 'bg-concluir/12 text-[#146c34]'}`} aria-hidden>
                  {c.nome.split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('')}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] leading-tight font-bold break-words text-slate-900">{c.nome}</div>
                  <div className="truncate text-[13px] text-slate-600">
                    {c.posto_funcao ?? '—'}
                    {status === 'remanejado' && destino && ` → ${destino.nome}`}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {status === 'faltou' && a.podeEscrever && (
                    <button className="btn-sec min-h-12 px-3 text-sm" onClick={() => setCobrir(c)}>Quem cobre?</button>
                  )}
                  <button
                    disabled={!a.podeEscrever}
                    onClick={() => marcar(c, status === 'faltou' ? 'presente' : 'faltou')}
                    className={`btn min-w-28 ${status === 'faltou' ? 'bg-atraso-forte text-white' : status === 'remanejado' ? 'bg-marinho text-white' : 'border border-concluir/40 bg-white text-[#146c34]'}`}
                    aria-label={`${c.nome}: ${status}. Tocar para alternar.`}
                  >
                    {status === 'faltou' ? '✕ Faltou' : status === 'remanejado' ? '↪ Remanejado' : '✓ Presente'}
                  </button>
                </div>
              </div>
            )
          })}
        </section>
      )}

      {vieram.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-600">Vieram cobrir</h2>
          <div className="cartao divide-y divide-slate-100 rounded-2xl">
            {vieram.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span><span className="font-medium">{c.nome}</span> <span className="text-sm text-slate-500">→ {d.mapaPostos.get(pres.get(c.id)!.remanejado_para_posto!)?.nome}</span></span>
                {a.podeEscrever && <button className="btn-sec min-h-12 text-sm" onClick={() => marcar(c, 'presente')}>Desfazer</button>}
              </div>
            ))}
          </div>
        </section>
      )}

      {trocar && (
        <Modal titulo="Escolher célula" aoFechar={() => setTrocar(false)}>
          {[['Minhas células', minhas], ['Outras células', todas.filter((c) => !minhas.some((m) => m.id === c.id))]].map(([t, l]) => (l as typeof todas).length > 0 && (
            <div key={t as string} className="mb-4">
              <div className="mb-1.5 text-sm font-semibold tracking-wide text-slate-600 uppercase">{t as string}</div>
              <div className="grid grid-cols-2 gap-2">
                {(l as typeof todas).map((c) => (
                  <button key={c.id} onClick={() => { setCelulaId(c.id); setTrocar(false) }}
                    className={`min-h-12 rounded-xl border px-3 text-left text-[15px] font-bold ${c.id === celulaId ? 'border-marinho bg-marinho text-white' : 'border-slate-300 bg-white text-slate-900'}`}>{c.nome}</button>
                ))}
              </div>
            </div>
          ))}
        </Modal>
      )}
      {cobrir && (
        <Modal titulo={`Cobrir ${cobrir.nome.split(' ')[0]}`} aoFechar={() => setCobrir(null)}>
          <Cobertura
            faltante={cobrir}
            postoSugerido={postoDo(cobrir)?.real?.id ?? null}
            postos={postos.filter((p) => p.real).map((p) => ({ id: p.real!.id, nome: p.nome }))}
            outros={d.colaboradores.filter((c) => c.ativo && c.turno === turno && c.celula_id !== celulaId && (!pres.get(c.id) || pres.get(c.id)!.status === 'presente'))}
            aoRemanejar={async (pessoa, posto) => {
              await marcar(pessoa, 'remanejado', posto)
              setCobrir(null)
              avisar({ texto: `${pessoa.nome.split(' ')[0]} remanejado`, tom: 'ok' })
            }}
          />
        </Modal>
      )}
      {aviso}
    </div>
  )
}

function Cobertura({ faltante, postoSugerido, postos, outros, aoRemanejar }: {
  faltante: ColaboradorRow
  postoSugerido: string | null
  postos: { id: string; nome: string }[]
  outros: ColaboradorRow[]
  aoRemanejar: (pessoa: ColaboradorRow, posto: string) => void
}) {
  const [posto, setPosto] = useState<string | null>(postoSugerido)
  const [busca, setBusca] = useState('')
  const lista = busca.trim()
    ? outros.filter((c) => norm(c.nome).includes(norm(busca))).slice(0, 20)
    : []
  return (
    <div className="space-y-4">
      <div>
        <div className="rotulo">Posto de {faltante.nome.split(' ')[0]}</div>
        <div className="flex flex-wrap gap-2">
          {postos.map((p) => (
            <button key={p.id} className={posto === p.id ? 'chip-on' : 'chip-off'} onClick={() => setPosto(p.id)}>{p.nome}</button>
          ))}
        </div>
      </div>
      <div>
        <label className="rotulo" htmlFor="busca-cobre">Quem vai cobrir?</label>
        <input id="busca-cobre" className="campo" placeholder="Digite o nome" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="mt-2 space-y-2">
          {lista.map((c) => (
            <button key={c.id} disabled={!posto} onClick={() => aoRemanejar(c, posto!)} className="btn-sec w-full justify-between">
              <span className="truncate">{c.nome}</span><span className="text-sm text-azul">Remanejar</span>
            </button>
          ))}
        </div>
      </div>
      {!posto && <p className="text-sm text-ambar">Escolha o posto antes.</p>}
    </div>
  )
}
