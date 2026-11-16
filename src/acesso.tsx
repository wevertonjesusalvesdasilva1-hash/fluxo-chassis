import { useEffect, useState } from 'react'
import { createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { collection, doc, onSnapshot, updateDoc, writeBatch } from 'firebase/firestore'
import { NavLink } from 'react-router-dom'
import { auth, comAppSecundario, db } from './firebase'
import { useApp, useSessao, type PerfilDoc } from './store'
import type { Perfil } from './tipos'

export const senhaForte = (s: string) =>
  s.length >= 8 && !/\s/.test(s) && [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(s)).length >= 3

const msgErro = (e: unknown) => {
  const c = (e as { code?: string }).code ?? ''
  if (/invalid-credential|wrong-password|user-not-found/.test(c)) return 'E-mail ou senha incorretos.'
  if (/too-many-requests/.test(c)) return 'Muitas tentativas. Aguarde alguns minutos.'
  if (/email-already-in-use/.test(c)) return 'Esse e-mail já tem conta.'
  if (/permission-denied/.test(c)) return 'Sem permissão: o administrador inicial já foi criado.'
  return (e as Error).message
}

export function Login() {
  const [email, setEmail] = useState(''); const [senha, setSenha] = useState(''); const [nome, setNome] = useState('')
  const [primeiro, setPrimeiro] = useState(false); const [erro, setErro] = useState(''); const [ocupado, setOcupado] = useState(false)
  async function enviar(ev: React.FormEvent) {
    ev.preventDefault(); setErro(''); setOcupado(true)
    try {
      if (!primeiro) await signInWithEmailAndPassword(auth, email.trim(), senha)
      else {
        if (!senhaForte(senha)) throw new Error('Senha: mínimo 8 caracteres, 3 de 4 tipos (maiúscula, minúscula, número, símbolo), sem espaços.')
        const c = await createUserWithEmailAndPassword(auth, email.trim(), senha)
        const b = writeBatch(db)
        b.set(doc(db, 'config', 'init'), { criadoPor: c.user.uid })
        b.set(doc(db, 'perfis', c.user.uid), { nome: nome.trim() || email, email: email.trim(), perfil: 'admin', ativo: true })
        await b.commit()
      }
    } catch (e) { setErro(msgErro(e)) } finally { setOcupado(false) }
  }
  return (
    <main className="login">
      <form className="cartao" onSubmit={enviar}>
        <h1>Fluxo Chassis</h1>
        <p className="muted">{primeiro ? 'Primeiro acesso: criar o administrador' : 'Entre com sua conta'}</p>
        {primeiro && <label>Nome<input value={nome} onChange={e => setNome(e.target.value)} required /></label>}
        <label>E-mail<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
        <label>Senha<input type="password" autoComplete={primeiro ? 'new-password' : 'current-password'} value={senha} onChange={e => setSenha(e.target.value)} required /></label>
        {erro && <p className="erro">{erro}</p>}
        <button className="pri" disabled={ocupado}>{primeiro ? 'Criar administrador' : 'Entrar'}</button>
        <button type="button" className="link" onClick={() => { setPrimeiro(!primeiro); setErro('') }}>{primeiro ? 'Já tenho conta' : 'Primeiro acesso do sistema'}</button>
        {!primeiro && <button type="button" className="link" disabled={!email} onClick={() => sendPasswordResetEmail(auth, email).then(() => setErro('Se o e-mail existir, enviamos o link de redefinição.')).catch(e => setErro(msgErro(e)))}>Esqueci a senha</button>}
        <p className="muted"><NavLink to="/privacidade">Aviso de privacidade</NavLink> · <NavLink to="/docs">Documentação</NavLink></p>
      </form>
    </main>
  )
}

export function SemAcesso() {
  const s = useSessao()
  return (
    <main className="login"><div className="cartao">
      <h1>Acesso pendente</h1>
      <p>{s.fase === 'inativo' ? 'Sua conta está desativada.' : 'Sua conta ainda não tem perfil. Peça a um administrador para cadastrá-la.'}</p>
      <button onClick={() => signOut(auth)}>Sair</button>
    </div></main>
  )
}

type Linha = PerfilDoc & { uid: string }

export function Usuarios() {
  const { user } = useApp()
  const [lista, setLista] = useState<Linha[]>([])
  const [f, setF] = useState({ nome: '', email: '', senha: '', perfil: 'lider' as Perfil })
  const [msg, setMsg] = useState('')
  useEffect(() => onSnapshot(collection(db, 'perfis'), s => setLista(s.docs.map(d => ({ uid: d.id, ...(d.data() as PerfilDoc) })))), [])
  async function criar() {
    setMsg('')
    if (!senhaForte(f.senha)) { setMsg('Senha temporária fraca: 8+ caracteres, 3 de 4 tipos, sem espaços.'); return }
    try {
      const uid = await comAppSecundario(async a => (await createUserWithEmailAndPassword(a, f.email.trim(), f.senha)).user.uid)
      await writeBatch(db).set(doc(db, 'perfis', uid), { nome: f.nome.trim(), email: f.email.trim(), perfil: f.perfil, ativo: true }).commit()
      setMsg('Conta criada. Informe a senha temporária à pessoa (e peça para trocá-la em "Esqueci a senha").'); setF({ ...f, nome: '', email: '', senha: '' })
    } catch (e) { setMsg(msgErro(e)) }
  }
  return (
    <div>
      <div className="cartao form">
        <input placeholder="Nome" value={f.nome} onChange={e => setF({ ...f, nome: e.target.value })} />
        <input placeholder="E-mail" type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
        <input placeholder="Senha temporária" value={f.senha} onChange={e => setF({ ...f, senha: e.target.value })} />
        <select value={f.perfil} onChange={e => setF({ ...f, perfil: e.target.value as Perfil })}><option value="leitura">Leitura</option><option value="lider">Líder</option><option value="admin">Administrador</option></select>
        <button className="pri" disabled={!f.nome || !f.email || !f.senha} onClick={criar}>Criar conta</button>
      </div>
      {msg && <p className="muted">{msg}</p>}
      <div className="tabela"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Situação</th></tr></thead>
        <tbody>{lista.map(u => <tr key={u.uid}><td>{u.nome}</td><td>{u.email}</td>
          <td><select disabled={u.uid === user.uid} value={u.perfil} onChange={e => updateDoc(doc(db, 'perfis', u.uid), { perfil: e.target.value })}><option value="leitura">Leitura</option><option value="lider">Líder</option><option value="admin">Administrador</option></select></td>
          <td><button disabled={u.uid === user.uid} onClick={() => updateDoc(doc(db, 'perfis', u.uid), { ativo: !u.ativo })}>{u.ativo ? 'Desativar' : 'Reativar'}</button></td></tr>)}</tbody></table></div>
    </div>
  )
}
