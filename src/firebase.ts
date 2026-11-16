import { initializeApp, deleteApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

// A configuração web do Firebase é pública por desenho; quem protege os dados são o login e as regras do Firestore.
const cfg = {
  apiKey: import.meta.env.VITE_FB_API_KEY,
  authDomain: import.meta.env.VITE_FB_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FB_PROJECT_ID,
  appId: import.meta.env.VITE_FB_APP_ID,
}
export const configurado = Boolean(cfg.apiKey && cfg.projectId)
export const app = initializeApp(cfg)
export const auth = getAuth(app)
export const db = getFirestore(app)

/** Instância secundária: o administrador cria contas sem perder a própria sessão. */
export async function comAppSecundario<T>(f: (a: ReturnType<typeof getAuth>) => Promise<T>) {
  const sec = initializeApp(cfg, `sec-${Date.now()}`)
  try { return await f(getAuth(sec)) } finally { await deleteApp(sec) }
}
