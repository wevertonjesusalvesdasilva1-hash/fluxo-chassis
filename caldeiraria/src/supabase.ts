import { createClient } from '@supabase/supabase-js'

// Mesmo projeto, mesma chave pública e mesmo schema do app principal.
// Sem storageKey próprio: usa a mesma sessão que o login do app grava neste navegador.
// VITE_SUPABASE_URL só existe em build de teste local; o build publicado usa o projeto real.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://vwkgghtowegikpwzgiez.supabase.co'
const CHAVE_PUBLICA = 'sb_publishable_QFI15v_0Tae2RfaVIXYZdQ_xz1Dn5RH'

export const sb = createClient(SUPABASE_URL, CHAVE_PUBLICA, {
  db: { schema: 'fluxo_chassis' },
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})

export function erroTexto(e: unknown): string {
  if (!e) return ''
  if (typeof e === 'string') return e
  const m = (e as { message?: string }).message ?? String(e)
  if (/row-level security|permission denied|42501/i.test(m)) return 'Sem permissão para isso.'
  if (/cal_apontamentos_concluida_uq|duplicate key/i.test(m)) return 'Essa etapa já foi apontada para esta série.'
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem conexão. Tente de novo.'
  return m
}

/** Busca todas as linhas, de 1000 em 1000 (limite da API). */
export async function todas<T>(
  montar: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await montar(de, de + 999)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}
