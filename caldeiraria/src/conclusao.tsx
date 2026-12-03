// Concluir uma etapa: grava o apontamento, calcula o previsto pelo tempo padrão (só horas de turno)
// e, se passou do previsto, pede o motivo do atraso — igual ao app de chassis.
import { useCallback, useState } from 'react'
import {
  type EstadoPeca, furaFila, inicioDaEtapa, minutosProdutivos, partesLocais, proximoDiaUtil, somarMinutosProdutivos, toleranciaAtraso,
} from './calculo'
import { dataBR, dataHora, duracao, hora, Modal, useAviso } from './componentes/ui'
import { type Dados, useDados } from './dados'
import { useAcesso } from './sessao'
import { primeiroNome } from './placar'
import { ehDuplicado, ehErroDeRede, guardarNaFila, registrarErro } from './rede'
import { erroTexto, sb } from './supabase'
import { MOTIVOS } from './telas/Paradas'

const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase()

export interface Previsto {
  inicio: Date
  previsto: Date
  padrao: number
}

/** Previsto da próxima etapa da peça (null se não há tempo padrão ou ponto de partida). */
export function previstoDa(d: Dados, e: EstadoPeca, agora = d.agora): Previsto | null {
  const padrao = e.proxima?.minutos
  if (!e.proxima || !padrao) return null
  const k = d.postos.filter((p) => p.ativo && p.celula_id === e.peca.celula_id && norm(p.etapa) === norm(e.proxima!.operacao)).length
  const inicio = inicioDaEtapa(e, d.apontamentos, k, agora, d.idxAp)
  if (!inicio) return null
  const temNoite = d.colaboradores.some((c) => c.ativo && c.turno === 'NOITE' && c.celula_id === e.peca.celula_id)
  const previsto = somarMinutosProdutivos(inicio, padrao, d.cfg, e.peca.celula_id, temNoite)
  return { inicio, previsto, padrao }
}

/** A etapa já passou do previsto (mesma regra que pede o motivo do atraso)? */
export function atrasoDaEtapa(d: Dados, e: EstadoPeca, agora = d.agora) {
  const prev = previstoDa(d, e, agora)
  if (!prev) return null
  const temNoite = d.colaboradores.some((c) => c.ativo && c.turno === 'NOITE' && c.celula_id === e.peca.celula_id)
  const reais = Math.round(minutosProdutivos(prev.inicio, agora, d.cfg, e.peca.celula_id, temNoite) * 10) / 10
  const atraso = reais - prev.padrao
  return { ...prev, reais, atraso, passou: atraso > toleranciaAtraso(prev.padrao) }
}

/** Motivo do atraso escolhido antes de confirmar (tela de confirmação). */
export interface MotivoEscolhido {
  motivo: string
  obs: string
}

export interface Pendente {
  id: string
  desfazer?: () => void
  serie: string
  operacao: string
  reais: number
  padrao: number
}

export function useConcluir(avisar: ReturnType<typeof useAviso>['avisar']) {
  const d = useDados()
  const a = useAcesso()
  const [salvando, setSalvando] = useState<string | null>(null)
  const [perguntar, setPerguntar] = useState<Pendente | null>(null)

  const executar = useCallback(async (e: EstadoPeca, postoId: string | null = null, tipo: 'concluida' | 'retrabalho' = 'concluida', obs?: string, motivo?: MotivoEscolhido) => {
    if (!e.proxima) return
    const agora = new Date()
    const prev = tipo === 'concluida' ? previstoDa(d, e, agora) : null
    // tudo num envio só (com o horário do toque): se não houver sinal, vai para a fila e sobe depois sem duplicar
    const id = crypto.randomUUID()
    const payload: Record<string, unknown> = {
      id, em: agora.toISOString(), serie: e.peca.serie, celula_id: e.peca.celula_id, peca: e.peca.peca, etapa: e.proxima.etapa,
      posto_id: postoId, tipo, contra_mestre: a.colaborador_nome ?? a.nome, obs: obs || null,
    }
    let passou = false, reais = 0
    if (prev) {
      const temNoite = d.colaboradores.some((c) => c.ativo && c.turno === 'NOITE' && c.celula_id === e.peca.celula_id)
      reais = Math.round(minutosProdutivos(prev.inicio, agora, d.cfg, e.peca.celula_id, temNoite) * 10) / 10
      const atraso = reais - prev.padrao
      passou = atraso > toleranciaAtraso(prev.padrao)
      Object.assign(payload, {
        inicio_em: prev.inicio.toISOString(), previsto_em: prev.previsto.toISOString(),
        minutos_reais: reais, minutos_atraso: passou ? Math.round(atraso * 10) / 10 : null,
        ...(passou && motivo ? { motivo_atraso: motivo.motivo, obs_atraso: motivo.obs || null } : {}),
      })
    }
    const rotulo = `${e.peca.serie} · ${e.proxima.operacao}`
    const paraFila = () => {
      guardarNaFila({ id, payload, rotulo, guardadoEm: agora.toISOString() })
      setSalvando(null)
      avisar({ tom: 'ok', texto: `Sem sinal · ${rotulo} guardado no celular, aguardando sinal para enviar` })
    }
    setSalvando(e.peca.chave)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return paraFila()
    let { error } = await sb.from('cal_apontamentos').insert(payload)
    if (error && !ehErroDeRede(error) && !ehDuplicado(error) && /inicio_em|previsto_em|minutos_reais|minutos_atraso|motivo_atraso|obs_atraso|column/i.test(error.message)) {
      // sem a migração 2: grava só o apontamento
      const base = Object.fromEntries(Object.entries(payload).filter(([k]) => !/inicio_em|previsto_em|minutos_reais|minutos_atraso|motivo_atraso|obs_atraso/.test(k)))
      ;({ error } = await sb.from('cal_apontamentos').insert(base))
      passou = false
    }
    if (error && ehErroDeRede(error)) return paraFila()
    if (error && ehDuplicado(error)) {
      // outro líder concluiu antes: mostra quem e quando
      const { data: ja } = await sb.from('cal_apontamentos').select('contra_mestre,em').eq('serie', e.peca.serie).eq('celula_id', e.peca.celula_id)
        .eq('peca', e.peca.peca).eq('etapa', e.proxima.etapa).eq('tipo', 'concluida').maybeSingle()
      setSalvando(null)
      await d.recarregar(['apontamentos'])
      return avisar({ tom: 'erro', texto: ja ? `Já concluída por ${ja.contra_mestre ? primeiroNome(ja.contra_mestre) : 'outro líder'} às ${hora(ja.em)}` : 'Essa etapa já foi concluída por outro líder.' })
    }
    if (error) {
      setSalvando(null)
      registrarErro('concluir', `${rotulo}: ${error.message}`)
      return avisar({ texto: erroTexto(error), tom: 'erro' })
    }
    const data = { id }
    let atrasou: Pendente | null = null
    if (prev && passou && !motivo) atrasou = {
      id: data.id, serie: e.peca.serie, operacao: e.proxima.operacao, reais, padrao: prev.padrao,
      desfazer: async () => {
        setPerguntar(null)
        const { error: y } = await sb.from('cal_apontamentos').delete().eq('id', data.id)
        if (y) avisar({ texto: erroTexto(y), tom: 'erro' })
        await d.recarregar(['apontamentos'])
      },
    }
    setSalvando(null)
    const ultima = e.peca.etapas[e.peca.etapas.length - 1].etapa === e.proxima.etapa
    await d.recarregar(['apontamentos'])
    // atrasou: a janela do motivo já confirma e tem o "desfazer"; o aviso ficaria por cima dela
    if (atrasou) return setPerguntar(atrasou)
    avisar({
      tom: 'ok',
      texto: tipo === 'retrabalho' ? `Retrabalho registrado · ${e.peca.serie}`
        : `Concluído · ${e.peca.serie} ${e.proxima.operacao}${ultima ? ' · peça entregue' : ''}`,
      acao: {
        rotulo: 'Desfazer',
        fazer: async () => {
          setPerguntar(null)
          const { error: x } = await sb.from('cal_apontamentos').delete().eq('id', data.id)
          if (x) avisar({ texto: erroTexto(x), tom: 'erro' })
          await d.recarregar(['apontamentos'])
        },
      },
    })
  }, [d, a, avisar])

  // Antes de concluir: se há peça de replan mais cedo esperando a mesma operação na célula, pergunta.
  const [confirmar, setConfirmar] = useState<{ e: EstadoPeca; postoId: string | null; antes: EstadoPeca[]; motivo?: MotivoEscolhido } | null>(null)
  const concluir = useCallback(async (e: EstadoPeca, postoId: string | null = null, tipo: 'concluida' | 'retrabalho' = 'concluida', obs?: string, motivo?: MotivoEscolhido) => {
    if (tipo === 'concluida') {
      const antes = furaFila(e, d.estados, d.hoje, proximoDiaUtil(d.hoje, d.cfg))
      if (antes.length) return setConfirmar({ e, postoId, antes, motivo })
    }
    return executar(e, postoId, tipo, obs, motivo)
  }, [d, executar])

  const modalConfirmar = confirmar ? (
    <Modal titulo="Peça fora da ordem do replan" aoFechar={() => setConfirmar(null)}>
      <p className="rounded-xl bg-red-50 px-3 py-2 text-[15px] text-vermelho">
        Ainda {confirmar.antes.length === 1 ? 'falta' : 'faltam'} <b>{confirmar.antes.length} peça{confirmar.antes.length > 1 ? 's' : ''}</b> com replan antes,
        esperando <b>{confirmar.e.proxima?.operacao}</b> nesta célula. A {confirmar.e.peca.serie} é do replan de <b>{dataBR(confirmar.e.peca.lineOn)}</b>.
      </p>
      <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
        {confirmar.antes.slice(0, 5).map((x) => (
          <li key={x.peca.chave} className="flex justify-between px-3 py-2 text-[15px]">
            <span><b>{x.peca.serie}</b> <span className="text-slate-500">· {x.peca.modelo}</span></span>
            <span className="font-semibold text-vermelho">Replan {dataBR(x.peca.lineOn)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid gap-2">
        <button className="btn-pri" onClick={() => setConfirmar(null)}>Voltar e fazer a do replan antes</button>
        <button className="btn-sec text-vermelho" onClick={() => { const c = confirmar; setConfirmar(null); executar(c.e, c.postoId, 'concluida', undefined, c.motivo) }}>
          Concluir a {confirmar.e.peca.serie} mesmo assim
        </button>
      </div>
    </Modal>
  ) : null

  const modal = perguntar ? (
    <MotivoAtraso p={perguntar} aoFechar={() => setPerguntar(null)}
      aoSalvar={async (motivo, obs) => {
        const { error } = await sb.from('cal_apontamentos').update({ motivo_atraso: motivo, obs_atraso: obs || null }).eq('id', perguntar.id)
        if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
        setPerguntar(null)
        await d.recarregar(['apontamentos'])
        avisar({ texto: 'Motivo do atraso registrado', tom: 'ok' })
      }} />
  ) : null

  return { concluir, salvando, modal: <>{modalConfirmar}{modal}</> }
}

export function MotivoAtraso({ p, aoFechar, aoSalvar }: { p: Pendente; aoFechar: () => void; aoSalvar: (m: string, obs: string) => void }) {
  const [motivo, setMotivo] = useState<string | null>(null)
  const [obs, setObs] = useState('')
  return (
    <Modal titulo="Por que atrasou?" aoFechar={aoFechar}>
      <p className="rounded-xl bg-red-50 px-3 py-2 text-[15px] text-vermelho">
        {p.desfazer && <>Ok registrado. </>}<b>{p.operacao}</b> da {p.serie} levou <b>{duracao(p.reais)}</b> de turno. O padrão é {duracao(p.padrao)} (<b>+{duracao(p.reais - p.padrao)}</b>).
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {MOTIVOS.map((m) => (
          <button key={m} className={`${motivo === m ? 'chip-on' : 'chip-off'} justify-center text-center ${m === 'Falta de material' ? 'col-span-2' : ''}`} onClick={() => setMotivo(m)}>{m}</button>
        ))}
      </div>
      <label className="rotulo mt-4" htmlFor="obs-atraso">Observação (opcional)</label>
      <input id="obs-atraso" className="campo" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300}
        placeholder={motivo === 'Falta de material' ? 'Qual material?' : ''} />
      <div className="mt-4 grid grid-cols-[1fr_2fr] gap-2">
        <button className="btn-sec" onClick={aoFechar}>Depois</button>
        <button className="btn-pri" disabled={!motivo} onClick={() => aoSalvar(motivo!, obs.trim())}>Registrar motivo</button>
      </div>
      {p.desfazer && (
        <button className="mt-3 w-full text-center text-sm text-slate-500 underline underline-offset-2" onClick={p.desfazer}>
          Dei o ok por engano: desfazer
        </button>
      )}
    </Modal>
  )
}

/** Texto curto do previsto para o cartão: "Previsto 14:30" ou "Passou do previsto (14:30)". */
export function TextoPrevisto({ p, agora }: { p: Previsto | null; agora: Date }) {
  if (!p) return null
  const passou = agora > p.previsto
  const quando = partesLocais(p.previsto).data === partesLocais(agora).data ? hora(p.previsto) : dataHora(p.previsto)
  return (
    <span className={passou ? 'font-semibold text-vermelho' : 'text-slate-600'}>
      {passou ? `Passou do previsto (${quando})` : `Previsto ${quando}`}
    </span>
  )
}
