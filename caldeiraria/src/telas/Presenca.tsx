import { useState } from 'react'
import { horasDisponiveis, type Turno } from '../calculo'
import { postosDaCelula, useCelulaEscolhida } from '../chao'
import { EscolhaCelula } from '../componentes/EscolhaCelula'
import { dataBR, horas, Modal, useAviso, Vazio } from '../componentes/ui'
import { type ColaboradorRow, useDados } from '../dados'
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
  const deck = d.colaboradores.filter((c) => {
    const cel = c.celula_id ? d.mapaCelulas.get(c.celula_id) : undefined
    const p = pres.get(c.id)
    return c.ativo && c.turno === turno && cel?.tipo === 'deck' && (!p || p.status === 'presente')
  })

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
    <div className="space-y-4">
      <EscolhaCelula celulaId={celulaId} minhas={minhas} todas={todas} aoEscolher={setCelulaId} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-marinho">Presença · {dataBR(data)}</h1>
          <p className="text-sm text-slate-500">
            {disp?.presentes ?? 0} presentes · {disp?.faltas ?? 0} faltas · {horas(disp?.horas ?? 0)} disponíveis
          </p>
        </div>
        <div className="flex gap-2" role="group" aria-label="Turno">
          {(['DIA', 'NOITE'] as const).map((t) => (
            <button key={t} className={t === turno ? 'chip-on' : 'chip-off'} onClick={() => setTurno(t)}>{t === 'DIA' ? 'Dia' : 'Noite'}</button>
          ))}
        </div>
      </div>

      {equipe.length === 0 ? (
        <Vazio>Ninguém desta célula no turno {turno === 'DIA' ? 'dia' : 'noite'}.</Vazio>
      ) : (
        <section className="cartao divide-y divide-slate-100" aria-label="Equipe do turno">
          {equipe.map((c) => {
            const p = pres.get(c.id)
            const status = p?.status ?? 'presente'
            const destino = p?.remanejado_para_posto ? d.mapaPostos.get(p.remanejado_para_posto) : undefined
            return (
              <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-800">{c.nome}</div>
                  <div className="truncate text-xs text-slate-500">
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
                    className={`btn min-w-28 ${status === 'faltou' ? 'bg-vermelho text-white' : status === 'remanejado' ? 'bg-azul text-white' : 'bg-verde/12 text-verde'}`}
                    aria-label={`${c.nome}: ${status}. Tocar para alternar.`}
                  >
                    {status === 'faltou' ? 'Faltou' : status === 'remanejado' ? 'Remanejado' : 'Presente'}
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
          <div className="cartao divide-y divide-slate-100">
            {vieram.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span><span className="font-medium">{c.nome}</span> <span className="text-sm text-slate-500">→ {d.mapaPostos.get(pres.get(c.id)!.remanejado_para_posto!)?.nome}</span></span>
                {a.podeEscrever && <button className="btn-sec min-h-12 text-sm" onClick={() => marcar(c, 'presente')}>Desfazer</button>}
              </div>
            ))}
          </div>
        </section>
      )}

      {cobrir && (
        <Modal titulo={`Cobrir ${cobrir.nome.split(' ')[0]}`} aoFechar={() => setCobrir(null)}>
          <Cobertura
            faltante={cobrir}
            postoSugerido={postoDo(cobrir)?.real?.id ?? null}
            postos={postos.filter((p) => p.real).map((p) => ({ id: p.real!.id, nome: p.nome }))}
            deck={deck}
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

function Cobertura({ faltante, postoSugerido, postos, deck, outros, aoRemanejar }: {
  faltante: ColaboradorRow
  postoSugerido: string | null
  postos: { id: string; nome: string }[]
  deck: ColaboradorRow[]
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
        <div className="rotulo">Sugestão: soldadores do DECK no turno</div>
        {deck.length === 0 ? <Vazio>Ninguém disponível no DECK.</Vazio> : (
          <div className="space-y-2">
            {deck.map((c) => (
              <button key={c.id} disabled={!posto} onClick={() => aoRemanejar(c, posto!)} className="btn-sec w-full justify-between">
                <span>{c.nome}</span><span className="text-sm text-azul">Remanejar</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div>
        <label className="rotulo" htmlFor="busca-cobre">Ou outra pessoa do turno</label>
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
