import { useMemo, useState } from 'react'
import { type DiaProgramado, ehDiaUtil, proximoDiaUtil, somarDias, type Turno } from '../calculo'
import { dataBR, Modal, useAviso, Vazio } from '../componentes/ui'
import { useDados } from '../dados'
import { erroTexto, sb } from '../supabase'

const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const diaSemana = (d: string) => SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()]
const rotuloTurno = (t: Turno | null) => (t === 'DIA' ? 'turno dia' : t === 'NOITE' ? 'turno noite' : 'dia e noite')

/**
 * Programar sábado/domingo (ou feriado) para atender o line-on do próximo dia útil.
 * Só as células e o turno programados ganham capacidade nesse dia.
 */
export default function FimDeSemana({ avisar }: { avisar: ReturnType<typeof useAviso>['avisar'] }) {
  const d = useDados()
  const [programar, setProgramar] = useState<string | null>(null)
  const cfg = d.cfg
  const programados = cfg.programados ?? []

  // próximos dias sem produção normal (fins de semana das próximas 5 semanas e feriados) + os já programados
  const dias = useMemo(() => {
    const s = new Set<string>()
    for (let i = 0; i <= 35; i++) {
      const x = somarDias(d.hoje, i)
      if (!ehDiaUtil(x, cfg)) s.add(x)
    }
    for (const p of programados) if (p.data >= d.hoje) s.add(p.data)
    return [...s].sort()
  }, [d.hoje, cfg, programados])

  // peças que ainda faltam com line-on no próximo dia útil (ex.: segunda); as já atrasadas ficam à parte
  const pendentesAte = (dia: string) => {
    const alvo = proximoDiaUtil(dia, cfg)
    const porCel = new Map<string, number>()
    let atrasadas = 0
    for (const e of d.estados) {
      if (e.entregueEm || !e.peca.lineOn) continue
      if (e.peca.lineOn > dia && e.peca.lineOn <= alvo) porCel.set(e.peca.celula_id, (porCel.get(e.peca.celula_id) ?? 0) + 1)
      else if (e.peca.lineOn <= dia) atrasadas++
    }
    return { alvo, porCel, atrasadas }
  }

  async function cancelar(p: DiaProgramado) {
    const { error } = await sb.from('cal_dias_extras').delete().eq('id', p.id!)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    await d.recarregar(['config'])
    avisar({ texto: 'Programação cancelada', tom: 'ok' })
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Sábado, domingo e feriado não contam capacidade. Programe aqui quando uma célula for trabalhar para atender o
        line-on do próximo dia útil: só as células e o turno escolhidos entram nas horas disponíveis desse dia.
      </p>
      {dias.length === 0 ? <Vazio>Nenhum fim de semana nas próximas semanas.</Vazio> : dias.map((dia) => {
        const progs = programados.filter((p) => p.data === dia)
        const { alvo, porCel, atrasadas } = pendentesAte(dia)
        const total = [...porCel.values()].reduce((a, b) => a + b, 0)
        const feriado = cfg.feriados.includes(dia)
        return (
          <section key={dia} className={`cartao p-4 ${progs.length ? 'border-azul/40' : ''}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-marinho">
                  {diaSemana(dia)[0].toUpperCase() + diaSemana(dia).slice(1)} {dataBR(dia)}{feriado && ' · feriado'}
                </h3>
                <p className="text-sm text-slate-500">
                  {total ? `${total} peça${total > 1 ? 's' : ''} com line-on de ${diaSemana(alvo)} ${dataBR(alvo)} ainda não entregue${total > 1 ? 's' : ''}` : `nenhuma peça com line-on de ${diaSemana(alvo)} ${dataBR(alvo)}`}
                  {dia <= d.hoje && atrasadas > 0 && ` · ${atrasadas} já atrasada${atrasadas > 1 ? 's' : ''}`}
                </p>
              </div>
              <button className="btn-pri" onClick={() => setProgramar(dia)}>{progs.length ? 'Programar outro turno' : 'Programar'}</button>
            </div>
            {progs.map((p) => (
              <div key={p.id} className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-azul/8 px-3 py-2 text-sm">
                <span>
                  <b className="text-azul">Programado · {rotuloTurno(p.turno)}</b>
                  {' · '}
                  {p.celulas.length ? p.celulas.map((c) => d.mapaCelulas.get(c)?.nome ?? '?').join(', ') : 'todas as células'}
                  {p.motivo && <span className="text-slate-500"> · {p.motivo}</span>}
                </span>
                <button className="btn-perigo min-h-10 px-3 text-sm" onClick={() => cancelar(p)}>Cancelar</button>
              </div>
            ))}
          </section>
        )
      })}
      {programar && (
        <Programar dia={programar} pendentes={pendentesAte(programar)} aoFechar={() => setProgramar(null)} avisar={avisar} />
      )}
    </div>
  )
}

function Programar({ dia, pendentes, aoFechar, avisar }: {
  dia: string
  pendentes: { alvo: string; porCel: Map<string, number>; atrasadas: number }
  aoFechar: () => void
  avisar: ReturnType<typeof useAviso>['avisar']
}) {
  const d = useDados()
  const celulas = d.celulas.filter((c) => c.ativo && c.tipo === 'producao')
  const ocupados = new Set((d.cfg.programados ?? []).filter((p) => p.data === dia).map((p) => p.turno ?? 'AMBOS'))
  const [turno, setTurno] = useState<Turno | null>(ocupados.has('DIA') ? 'NOITE' : 'DIA')
  const [sel, setSel] = useState<Set<string>>(() => new Set(celulas.filter((c) => pendentes.porCel.has(c.id)).map((c) => c.id)))
  const [motivo, setMotivo] = useState(`Atender line-on de ${diaSemana(pendentes.alvo)} ${dataBR(pendentes.alvo)}`)
  const [salvando, setSalvando] = useState(false)
  const todas = sel.size === celulas.length

  async function salvar() {
    if (sel.size === 0) return avisar({ texto: 'Escolha ao menos uma célula.', tom: 'erro' })
    setSalvando(true)
    const { error } = await sb.from('cal_dias_extras').insert({
      data: dia, turno, celulas: todas ? [] : [...sel], motivo: motivo.trim() || null,
    })
    setSalvando(false)
    if (error)
      return avisar({ texto: /duplicate|unique/.test(error.message) ? 'Esse turno já está programado nesse dia. Cancele o atual para refazer.' : erroTexto(error), tom: 'erro' })
    await d.recarregar(['config'])
    avisar({ texto: `${diaSemana(dia)} ${dataBR(dia)} programado`, tom: 'ok' })
    aoFechar()
  }

  return (
    <Modal titulo={`Programar ${diaSemana(dia)} ${dataBR(dia)}`} aoFechar={aoFechar}>
      <div className="space-y-4">
        <div>
          <div className="rotulo">Turno</div>
          <div className="flex gap-2">
            {(['DIA', 'NOITE', null] as const).map((t) => (
              <button key={t ?? 'ambos'} className={`${turno === t ? 'chip-on' : 'chip-off'} flex-1 justify-center`} onClick={() => setTurno(t)}>
                {t === 'DIA' ? 'Dia' : t === 'NOITE' ? 'Noite' : 'Dia e noite'}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="rotulo mb-0">Células que vão trabalhar</span>
            <button className="text-sm font-medium text-azul" onClick={() => setSel(todas ? new Set() : new Set(celulas.map((c) => c.id)))}>
              {todas ? 'Limpar' : 'Todas'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {celulas.map((c) => {
              const n = pendentes.porCel.get(c.id)
              return (
                <button key={c.id} className={sel.has(c.id) ? 'chip-on' : 'chip-off'}
                  onClick={() => setSel((s) => { const x = new Set(s); if (x.has(c.id)) x.delete(c.id); else x.add(c.id); return x })}>
                  {c.nome}{n ? <span className={`ml-1.5 text-sm ${sel.has(c.id) ? 'text-white/75' : 'text-vermelho'}`}>{n}</span> : null}
                </button>
              )
            })}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            O número é de peças com line-on de {diaSemana(pendentes.alvo)} {dataBR(pendentes.alvo)} ainda não entregues; essas células já vêm marcadas.
          </p>
        </div>
        <div>
          <label className="rotulo" htmlFor="prog-motivo">Motivo</label>
          <input id="prog-motivo" className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200} />
        </div>
        <button className="btn-pri w-full" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Programar'}</button>
      </div>
    </Modal>
  )
}
