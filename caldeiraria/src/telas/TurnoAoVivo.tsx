import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { diaProgramado, ehDiaUtil, minutosParados, resumir } from '../calculo'
import { situacaoDosPostos, useCelulaEscolhida } from '../chao'
import { EscolhaCelula } from '../componentes/EscolhaCelula'
import { Barra, dataBR, duracao, horas, pct, Selo } from '../componentes/ui'
import { useDados } from '../dados'
import { useAcesso } from '../sessao'

const corStatus = {
  produzindo: 'bg-verde/12 text-verde border-verde/30',
  parado: 'bg-vermelho/10 text-vermelho border-vermelho/30',
  'sem operador': 'bg-ambar/12 text-ambar border-ambar/30',
} as const

export default function TurnoAoVivo() {
  const d = useDados()
  const a = useAcesso()
  const { celulaId, setCelulaId, minhas, todas } = useCelulaEscolhida(d, a)
  const { turno, data } = d.turnoAtual

  const r = useMemo(() => resumir({
    periodo: { de: data, ate: data, turno }, agora: d.agora, cfg: d.cfg, celulas: d.celulas, equipes: d.equipes,
    colaboradores: d.colaboradores, presencas: d.presencas, postos: d.postos, apontamentos: d.apontamentos,
    paradas: d.paradas, estados: d.estados,
  }), [d, data, turno])

  if (!celulaId) return <p className="text-slate-500">Nenhuma célula cadastrada. O supervisor precisa carregar a planilha.</p>
  const cel = d.mapaCelulas.get(celulaId)!
  const linha = r.celulas.find((c) => c.id === celulaId)
  const postos = situacaoDosPostos(d, celulaId, data, turno)
  const abertas = d.paradas.filter((p) => !p.fim && p.celula_id === celulaId)
  const doTurno = d.apontamentos.filter((x) => x.celula_id === celulaId && x.data_turno === data && x.turno === turno && x.tipo === 'concluida')
  const entreguesTurno = d.estados.filter((e) => e.peca.celula_id === celulaId && e.entregueEm && doTurno.some((x) => x.em === e.entregueEm && x.serie === e.peca.serie)).length
  const planoHoras = (linha?.horasDisponiveis ?? 0) * d.cfg.meta
  const semOperador = postos.filter((p) => p.status === 'sem operador').length
  const cm = turno === 'DIA' ? cel.cm_dia : cel.cm_noite

  return (
    <div className="space-y-4">
      <EscolhaCelula celulaId={celulaId} minhas={minhas} todas={todas} aoEscolher={setCelulaId} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold text-marinho">{cel.nome}</h1>
        <p className="text-sm text-slate-500">
          Turno {turno === 'DIA' ? 'dia' : 'noite'} · {dataBR(data)}{cm ? ` · ${cm.split(' ')[0]}` : ''}
        </p>
      </div>

      {!ehDiaUtil(data, d.cfg) && (
        diaProgramado(d.cfg, data, turno, celulaId)
          ? <p className="rounded-xl border border-azul/30 bg-azul/8 px-4 py-3 text-sm text-azul">
              Turno programado fora do calendário{(() => { const m = d.cfg.programados?.find((p) => p.data === data && (!p.turno || p.turno === turno))?.motivo; return m ? `: ${m}` : '' })()}.
            </p>
          : <p className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-600">
              Dia sem programação para esta célula. Se a equipe estiver trabalhando, a capacidade conta a partir do primeiro apontamento ou presença.
            </p>
      )}

      <section className="cartao p-4" aria-label="Plano × realizado">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-sm text-slate-500">Realizado × plano do turno</div>
            <div className="mt-1 text-3xl font-semibold tabular-nums text-marinho">
              {horas(linha?.horasPadrao ?? 0)} <span className="text-lg font-normal text-slate-400">de {horas(planoHoras)}</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-sm text-slate-500">Peças entregues</div>
            <div className="text-3xl font-semibold tabular-nums text-marinho">{entreguesTurno}</div>
          </div>
        </div>
        <div className="mt-3">
          <Barra valor={linha?.performance ?? null} cor={linha?.cor ?? 'neutro'} meta={d.cfg.meta} />
          <p className="mt-1 text-xs text-slate-500">
            Performance = horas-padrão ÷ {horas(linha?.horasDisponiveis ?? 0)} disponíveis ({linha?.presentes ?? 0} presentes). Meta {pct(d.cfg.meta)}.
          </p>
        </div>
      </section>

      {(abertas.length > 0 || (linha?.faltas ?? 0) > 0 || semOperador > 0) && (
        <section className="space-y-2" aria-label="Alertas">
          {abertas.map((p) => (
            <Link key={p.id} to="/paradas" className="flex items-center justify-between gap-3 rounded-xl border border-vermelho/30 bg-red-50 px-4 py-3 text-vermelho">
              <span className="font-medium">Parada: {p.posto_id ? d.mapaPostos.get(p.posto_id)?.nome : 'célula'} · {p.motivo}</span>
              <span className="tabular-nums">{duracao(minutosParados(p, d.agora))}</span>
            </Link>
          ))}
          {(linha?.faltas ?? 0) > 0 && (
            <Link to="/presenca" className="flex items-center justify-between rounded-xl border border-ambar/30 bg-amber-50 px-4 py-3 text-ambar">
              <span className="font-medium">{linha!.faltas} falta{linha!.faltas > 1 ? 's' : ''} no turno</span>
              <span>{semOperador > 0 ? `${semOperador} posto${semOperador > 1 ? 's' : ''} sem operador` : 'ver'}</span>
            </Link>
          )}
        </section>
      )}

      <Link to="/apontar" className="btn-ok min-h-16 w-full text-lg">Apontar produção</Link>

      <section className="cartao divide-y divide-slate-100" aria-label="Postos">
        {postos.map((p) => (
          <div key={p.posto.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <div className="truncate font-medium text-slate-800">{p.posto.nome}</div>
              <div className="truncate text-xs text-slate-500">
                {p.posto.etapa}
                {p.operadores.length > 0 && ` · ${p.presentes.map((c) => c.nome.split(' ')[0]).join(', ') || 'ninguém presente'}`}
                {p.cobertura.length > 0 && ` · cobrindo: ${p.cobertura.map((c) => c.nome.split(' ')[0]).join(', ')}`}
              </div>
            </div>
            <Selo classe={corStatus[p.status]}>{p.status === 'produzindo' ? 'Produzindo' : p.status === 'parado' ? 'Parado' : 'Sem operador'}</Selo>
          </div>
        ))}
      </section>
    </div>
  )
}
