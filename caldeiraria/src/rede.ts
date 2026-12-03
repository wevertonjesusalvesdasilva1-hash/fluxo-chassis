// Rede: fila de apontamentos sem sinal ("aguardando sinal") e registro de erros para o administrador.
import { sb } from './supabase'

/** Erro de rede (sem sinal, conexão caiu) — diferente de erro do banco (regra, permissão). */
export function ehErroDeRede(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const m = String((e as { message?: string })?.message ?? e ?? '')
  return /Failed to fetch|NetworkError|Load failed|network|ERR_INTERNET|ERR_NETWORK|timeout|AbortError/i.test(m)
}
export const ehDuplicado = (e: unknown) => /cal_apontamentos_concluida_uq|duplicate key|23505/i.test(String((e as { message?: string; code?: string })?.message ?? '') + String((e as { code?: string })?.code ?? ''))

// ------------------------------------------------------------------ fila "aguardando sinal"

export interface ItemFila {
  id: string // mesmo id do apontamento: reenviar nunca duplica
  payload: Record<string, unknown>
  rotulo: string // "B10953 · TW LATERAL"
  guardadoEm: string
}
const CHAVE = 'cal-fila-apontamentos'
const EVENTO = 'cal-fila-mudou'

export function lerFila(): ItemFila[] {
  try { return JSON.parse(localStorage.getItem(CHAVE) ?? '[]') as ItemFila[] } catch { return [] }
}
function gravarFila(l: ItemFila[]) {
  try { localStorage.setItem(CHAVE, JSON.stringify(l)) } catch { /* sem armazenamento: segue sem fila */ }
  window.dispatchEvent(new Event(EVENTO))
}
export function guardarNaFila(item: ItemFila) {
  const l = lerFila().filter((x) => x.id !== item.id)
  l.push(item)
  gravarFila(l)
}
export function ouvirFila(fn: () => void) {
  window.addEventListener(EVENTO, fn)
  window.addEventListener('storage', fn)
  return () => { window.removeEventListener(EVENTO, fn); window.removeEventListener('storage', fn) }
}

let enviando = false
/**
 * Envia o que está na fila. Mesmo id = mesmo apontamento: se já chegou, o banco recusa a cópia e o item sai da fila.
 * Se outro líder concluiu a mesma etapa antes, o item sai da fila e volta em "conflitos".
 */
export async function enviarFila(): Promise<{ enviados: number; conflitos: string[]; recusados: string[] }> {
  const res = { enviados: 0, conflitos: [] as string[], recusados: [] as string[] }
  if (enviando) return res
  enviando = true
  try {
    for (const item of lerFila()) {
      let { error } = await sb.from('cal_apontamentos').insert(item.payload)
      if (error && /inicio_em|previsto_em|minutos_reais|minutos_atraso|motivo_atraso|obs_atraso|column/i.test(error.message)) {
        // sem a migração 2: envia só o apontamento
        const base = Object.fromEntries(Object.entries(item.payload).filter(([k]) => !/inicio_em|previsto_em|minutos_reais|minutos_atraso|motivo_atraso|obs_atraso/.test(k)))
        ;({ error } = await sb.from('cal_apontamentos').insert(base))
      }
      if (error && ehErroDeRede(error)) break // ainda sem sinal: tenta de novo depois
      if (error) {
        if (/cal_apontamentos_pkey/i.test(error.message)) { /* já tinha chegado: ok */ } else if (ehDuplicado(error)) res.conflitos.push(item.rotulo)
        else { res.recusados.push(`${item.rotulo}: ${error.message}`); registrarErro('fila', `${item.rotulo}: ${error.message}`) }
      } else res.enviados++
      gravarFila(lerFila().filter((x) => x.id !== item.id))
    }
  } finally {
    enviando = false
  }
  return res
}

// ------------------------------------------------------------------ registro de erros (visível ao administrador)

const ultimos = new Map<string, number>()
/** Grava o erro em cal_erros_app (migração 7). Repetições iguais em 10 min não são gravadas de novo. Nunca quebra a tela. */
export function registrarErro(contexto: string, mensagem: string) {
  const k = `${contexto}|${mensagem}`.slice(0, 300)
  const agora = Date.now()
  if ((ultimos.get(k) ?? 0) > agora - 10 * 60000) return
  ultimos.set(k, agora)
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  void Promise.resolve(sb.from('cal_erros_app').insert({
    contexto: contexto.slice(0, 60), mensagem: mensagem.slice(0, 1000),
    pagina: typeof location !== 'undefined' ? location.hash.slice(0, 120) : null,
    navegador: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 200) : null,
  })).catch(() => { /* sem a migração 7 ou sem sinal: ignora */ })
}

/** Liga o registro dos erros de JavaScript não tratados. */
export function vigiarErros() {
  window.addEventListener('error', (e) => registrarErro('js', `${e.message} @ ${e.filename}:${e.lineno}`))
  window.addEventListener('unhandledrejection', (e) => registrarErro('promessa', String((e.reason as Error)?.message ?? e.reason)))
}
