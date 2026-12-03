// Registrar e encerrar parada, usado na tela Paradas e direto no cartão do Replan.
import { useState } from 'react'
import { type EstadoPeca, obsComOperador, obsComSerie } from './calculo'
import { Modal } from './componentes/ui'
import { AvisoQualidade, type ContextoQualidade, ehQualidade, type Preenchido, RegistroQualidade, salvarQualidade } from './qualidade'
import { registrarErro } from './rede'
import { erroTexto, sb } from './supabase'

export const MOTIVOS = [
  'Falta de material', 'Máquina/manutenção', 'Arame/gás', 'Aguardando ponte',
  'Qualidade/retrabalho', 'Sem operador', 'Setup/troca de modelo', 'Outro',
] as const

/** Ícone de cada motivo (paradas e atrasos). */
export const ICONE_MOTIVO: Record<string, string> = {
  'Falta de material': '📦', 'Máquina/manutenção': '🔧', 'Arame/gás': '🔥', 'Aguardando ponte': '🏗️',
  'Qualidade/retrabalho': '🔍', 'Sem operador': '👷', 'Setup/troca de modelo': '🔄', 'Outro': '✏️',
}
/** Quebra o rótulo depois da barra ("Máquina/ manutenção") para caber no botão. */
export const quebra = (s: string) => s.replace('/', '/\u200b')

/** Grade de motivos com ícone (3 colunas, botões grandes, 1 toque). */
export function GradeMotivos({ valor, aoMudar }: { valor: string | null; aoMudar: (m: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Motivo">
      {MOTIVOS.map((m) => (
        <button key={m} type="button" onClick={() => aoMudar(m)} aria-pressed={valor === m}
          className={`flex min-h-[68px] flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-1 text-center text-[13px] leading-tight font-bold ${valor === m ? 'border-atraso-forte bg-[#FEF3F2] text-atraso-forte' : 'border-slate-200 bg-white text-slate-800'}`}>
          <span className="text-xl leading-none" aria-hidden>{ICONE_MOTIVO[m]}</span><span className="break-words">{quebra(m)}</span>
        </button>
      ))}
    </div>
  )
}

/** O que o operador faz enquanto a peça não chega (ele não fica parado). */
export const ICONE_ATIVIDADE: Record<string, string> = {
  'Adiantar outra peça': '⏩', '5S / organização': '🧹', 'Treinamento': '🎓', 'Ajudar outro posto': '🤝', 'Manutenção preventiva': '🛠️', 'Outro': '✏️',
}
export const ATIVIDADES = [
  'Adiantar outra peça', '5S / organização', 'Treinamento', 'Ajudar outro posto', 'Manutenção preventiva', 'Outro',
] as const

/**
 * Grava a parada. Sem a migração 4 (colunas serie/peca/enquanto), a série vai na frente da
 * observação e o que o operador faz vai no fim.
 */
export async function registrarParada(p: {
  celula_id: string
  posto_id: string | null
  motivo: string
  obs: string | null
  serie: string | null
  peca: string | null
  enquanto?: string | null
  /** motivo Qualidade: registro com foto ligado a esta parada (o tempo parado fica ligado) */
  qualidade?: { p: Preenchido; ctx: ContextoQualidade; lider_nome: string | null }
}): Promise<string | null> {
  const id = crypto.randomUUID()
  const base = { id, celula_id: p.celula_id, posto_id: p.posto_id, motivo: p.motivo }
  const extras: Record<string, string | null> = {}
  if (p.serie) { extras.serie = p.serie; extras.peca = p.peca }
  if (p.enquanto) extras.enquanto = p.enquanto
  let { error } = await sb.from('cal_paradas').insert({ ...base, obs: p.obs, ...extras })
  if (error && Object.keys(extras).length && /serie|peca|enquanto|column/i.test(error.message)) {
    const obs = obsComOperador(p.serie ? obsComSerie(p.serie, p.peca, p.obs) : p.obs, p.enquanto ?? null)
    ;({ error } = await sb.from('cal_paradas').insert({ ...base, obs }))
  }
  if (error) return erroTexto(error)
  if (p.qualidade) {
    // a parada já está gravada: se o registro falhar, fica no log (sem sinal ele espera no celular)
    const r = await salvarQualidade(p.qualidade.ctx, p.qualidade.p, { lider_nome: p.qualidade.lider_nome, parada_id: id })
    if (r !== 'enviado' && r !== 'guardado') registrarErro('qualidade-parada', r)
  }
  return null
}

/** Escolha do que o operador vai fazer + detalhe. Devolve o texto pronto (ou '' se nada escolhido). */
export function CampoOperador({ obrigatorio, valor, aoMudar }: {
  obrigatorio: boolean
  valor: { atividade: string | null; detalhe: string }
  aoMudar: (v: { atividade: string | null; detalhe: string }) => void
}) {
  return (
    <div>
      <div className="mb-1.5 text-[15px] font-bold text-slate-900">{obrigatorio ? 'O que o operador vai fazer enquanto isso?' : 'O que o operador vai fazer?'} <span className={`text-[13px] font-semibold ${obrigatorio ? 'text-atraso-forte' : 'text-slate-500'}`}>{obrigatorio ? 'obrigatório' : 'opcional'}</span></div>
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="O que o operador vai fazer">
        {ATIVIDADES.map((x) => (
          <button key={x} type="button" onClick={() => aoMudar({ ...valor, atividade: valor.atividade === x ? null : x })} aria-pressed={valor.atividade === x}
            className={`flex min-h-[60px] flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-1 text-center text-[13px] leading-tight font-bold ${valor.atividade === x ? 'border-[#E0A100] bg-[#FFF4CC] text-slate-900' : 'border-slate-200 bg-white text-slate-700'}`}>
            <span className="text-lg leading-none" aria-hidden>{ICONE_ATIVIDADE[x]}</span>{x}
          </button>
        ))}
      </div>
      {valor.atividade && (
        <input className="campo mt-2" value={valor.detalhe} maxLength={200} onChange={(e) => aoMudar({ ...valor, detalhe: e.target.value })}
          placeholder={valor.atividade === 'Adiantar outra peça' ? 'Qual? Ex.: B21007 TW' : valor.atividade === 'Treinamento' ? 'Qual treinamento?' : 'Detalhe (opcional)'} />
      )}
      {obrigatorio && !valor.atividade && <p className="mt-1 text-sm text-ambar">Com falta de peça o operador não fica parado: diga o que ele vai fazer.</p>}
    </div>
  )
}

export const textoOperador = (v: { atividade: string | null; detalhe: string }) =>
  v.atividade ? (v.detalhe.trim() ? `${v.atividade}: ${v.detalhe.trim()}` : v.atividade) : null

export async function encerrarParada(id: string): Promise<string | null> {
  const { error } = await sb.from('cal_paradas').update({ fim: new Date().toISOString() }).eq('id', id)
  return error ? erroTexto(error) : null
}

/** Janela para parar a peça direto do cartão: motivo + o que falta. */
export function PararPeca({ e, ctxQualidade, aoFechar, aoSalvar }: {
  e: EstadoPeca
  ctxQualidade?: ContextoQualidade
  aoFechar: () => void
  aoSalvar: (motivo: string, obs: string, enquanto: string | null, q?: Preenchido) => Promise<void>
}) {
  const [motivo, setMotivo] = useState<string | null>(null)
  const [obs, setObs] = useState('')
  const [operador, setOperador] = useState<{ atividade: string | null; detalhe: string }>({ atividade: null, detalhe: '' })
  const [salvando, setSalvando] = useState(false)
  const material = motivo === 'Falta de material'
  const pode = !!motivo && (!material || (obs.trim().length > 1 && !!operador.atividade))
  const qualidade = ehQualidade(motivo) && !!ctxQualidade
  const [registro, setRegistro] = useState(false)
  if (registro && ctxQualidade) return (
    <RegistroQualidade ctx={ctxQualidade} rotuloBotao="❚❚ Registrar parada" aoFechar={() => setRegistro(false)}
      aoConfirmar={async (q) => { await aoSalvar(motivo!, [q.tipo, obs.trim()].filter(Boolean).join(' · '), textoOperador(operador), q) }} />
  )
  return (
    <Modal titulo={`Parar ${e.peca.serie}`} aoFechar={aoFechar}>
      <p className="mb-3 text-[15px] text-slate-600">{e.peca.modelo} · {e.peca.peca}{e.proxima ? ` · em ${e.proxima.operacao}` : ''}</p>
      <GradeMotivos valor={motivo} aoMudar={setMotivo} />
      <label className="rotulo mt-4" htmlFor="obs-parar">{material ? 'O que falta?' : 'Observação (opcional)'}</label>
      <input id="obs-parar" className="campo" value={obs} onChange={(x) => setObs(x.target.value)} maxLength={300}
        placeholder={material ? 'Ex.: Scase, chapa 12,7, kit de fixação' : ''} />
      {material && obs.trim().length < 2 && <p className="mt-1 text-sm text-ambar">Diga o que falta.</p>}
      {motivo && <div className="mt-4"><CampoOperador obrigatorio={material} valor={operador} aoMudar={setOperador} /></div>}
      {qualidade && <div className="mt-3"><AvisoQualidade /></div>}
      <button className="btn-alerta mt-4 w-full text-base" disabled={!pode || salvando}
        onClick={async () => {
          if (qualidade) return setRegistro(true)
          setSalvando(true); await aoSalvar(motivo!, obs.trim(), textoOperador(operador)); setSalvando(false)
        }}>
        {salvando ? 'Salvando…' : qualidade ? 'Continuar →' : '⏸ Registrar parada'}
      </button>
    </Modal>
  )
}
