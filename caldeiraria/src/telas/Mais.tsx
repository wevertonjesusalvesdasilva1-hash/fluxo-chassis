import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Modal } from '../componentes/ui'
import { erroTexto, sb } from '../supabase'
import { TopoAzul } from '../componentes/TopoAzul'
import { sair, useAcesso } from '../sessao'
import { useSugestoesKuraire } from './Kuraire'

interface Item { to: string; icone: string; titulo: string; texto: string; admin?: boolean; externo?: boolean; contador?: number }

/** Tudo que não é do dia a dia fica aqui, em seções: o dia a dia, Indicadores e Cadastros. */
export default function Mais() {
  const a = useAcesso()
  const sugestoes = useSugestoesKuraire(a.admin)
  const [trocarSenha, setTrocarSenha] = useState(false)
  const secoes: [string | null, Item[]][] = [
    [null, [
      { to: '/geral', icone: '📋', titulo: 'Geral', texto: 'Todos os componentes: processo atual, entregues e o que falta' },
      { to: '/atrasos', icone: '⏱', titulo: 'Atrasos', texto: 'Por série e por motivo, com falta de material por célula' },
      { to: '/tripa', icone: '🗂️', titulo: 'Tripa', texto: 'Todas as séries e a situação de cada peça' },
      { to: '/apontar', icone: '✅', titulo: 'Apontar por posto', texto: 'Escolher o posto e a próxima peça da fila' },
      { to: '/qualidade', icone: '🔍', titulo: 'Qualidade', texto: a.admin ? 'Registros com foto: abertos, com a qualidade e resolvidos' : 'Registros de qualidade com foto da sua equipe' },
      { to: '/turno', icone: '🏭', titulo: 'Turno ao vivo', texto: 'Postos produzindo, parados ou sem operador' },
    ]],
    ['Indicadores', [
      { to: '/placar-celula', icone: '📺', titulo: 'Performance da Célula', texto: 'Performance de cada célula no turno, para a TV da área (modo TV)' },
      { to: '/kuraire', icone: '⏲️', titulo: 'Kuraire', texto: a.admin ? 'Kuraire entregue × plano, diferença de tempo padrão e histórico' : 'Kuraire entregue × plano da sua equipe', contador: sugestoes },
      { to: '/painel-paradas', icone: '📉', titulo: 'Painel de paradas', texto: 'Pareto dos motivos, abertas, mapa do mês, equipes, postos, evolução e ações', admin: true },
      { to: '/painel', icone: '📊', titulo: 'Painel', texto: 'Performance e atendimento por equipe e célula' },
    ]],
    ['Cadastros', [
      { to: '/cadastros', icone: '👥', titulo: 'Colaboradores e postos', texto: 'Colaboradores, postos, células, equipes e fim de semana', admin: true },
      { to: '/cadastros?aba=metas', icone: '🎯', titulo: 'Metas', texto: 'Metas de parada por processo e parâmetros da diferença de tempo padrão', admin: true },
      { to: '/config?aba=usuarios', icone: '⚙️', titulo: 'Configurações', texto: 'Usuários, senhas, segundo fator e auditoria', admin: true, externo: true },
      { to: '/importar', icone: '📥', titulo: 'Carregar planilha', texto: 'Tripa do mês, tempo padrão e cadastros', admin: true },
      { to: '/marco-zero', icone: '🏁', titulo: 'Marco zero', texto: 'Marcar todas as peças atrasadas como OK (e desfazer)', admin: true },
      { to: '/erros', icone: '🧯', titulo: 'Registro de erros', texto: 'Falhas de atualização e de envio dos aparelhos', admin: true },
    ]],
  ]
  const papel = a.papel === 'admin' ? 'Administrador' : a.papel === 'lider' ? 'Líder' : 'Leitura'
  const item = (i: Item) => {
    const conteudo = (
      <>
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#E8E6FA] text-[22px]" aria-hidden>{i.icone}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-[16px] font-bold text-slate-900">
            {i.titulo}
            {!!i.contador && <span className="rounded-full bg-komatsu px-2 text-[12px] leading-5 font-extrabold text-slate-900" title="Sugestões de ajuste pendentes">{i.contador}</span>}
          </span>
          <span className="block text-[13px] leading-snug text-slate-600">{i.texto}</span>
        </span>
        <span className="text-xl text-slate-400" aria-hidden>›</span>
      </>
    )
    const cls = 'flex min-h-16 items-center gap-3 px-3 py-2.5 active:bg-slate-50'
    return i.externo ? <a key={i.to} href={i.to} className={cls}>{conteudo}</a> : <Link key={i.to} to={i.to} className={cls}>{conteudo}</Link>
  }
  return (
    <div className="space-y-3">
      <TopoAzul titulo="Mais">
        <p className="mt-0.5 text-[14px] text-white/90">{a.colaborador_nome ?? a.nome ?? 'Usuário'} · <b className="text-white">{papel}</b></p>
      </TopoAzul>
      {secoes.map(([titulo, itens]) => {
        const vis = itens.filter((i) => !i.admin || a.admin)
        if (!vis.length) return null
        return (
          <section key={titulo ?? 'dia'} aria-label={titulo ?? 'Dia a dia'}>
            {titulo && <h2 className="mb-1.5 px-1 text-[13px] font-bold tracking-wide text-slate-600 uppercase">{titulo}</h2>}
            <div className="cartao divide-y divide-slate-100 rounded-2xl">{vis.map(item)}</div>
          </section>
        )
      })}
      {a.admin && (
        <section aria-label="Minha conta">
          <h2 className="mb-1.5 px-1 text-[13px] font-bold tracking-wide text-slate-600 uppercase">Minha conta</h2>
          <div className="cartao rounded-2xl">
            <button onClick={() => setTrocarSenha(true)} className="flex min-h-16 w-full items-center gap-3 px-3 py-2.5 text-left active:bg-slate-50">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#E8E6FA] text-[22px]" aria-hidden>🔑</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-bold text-slate-900">Trocar minha senha</span>
                <span className="block text-[13px] leading-snug text-slate-600">Digite a senha atual e crie uma senha nova</span>
              </span>
              <span className="text-xl text-slate-400" aria-hidden>›</span>
            </button>
          </div>
        </section>
      )}
      {trocarSenha && <ModalTrocarSenha aoFechar={() => setTrocarSenha(false)} />}
      <button onClick={sair} className="min-h-14 w-full rounded-2xl border-2 border-atraso/40 bg-white text-[16px] font-bold text-atraso-forte active:bg-[#FEF3F2]">
        Sair ({papel})
      </button>
    </div>
  )
}

/** Troca de senha do próprio usuário dentro da Caldeiraria (as regras de senha ficam no banco). */
function ModalTrocarSenha({ aoFechar }: { aoFechar: () => void }) {
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [conf, setConf] = useState('')
  const [ver, setVer] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  const diferentes = conf.length > 0 && nova !== conf
  const pode = atual.length > 0 && nova.length > 0 && nova === conf && !salvando
  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    if (!pode) return
    setSalvando(true); setErro(null)
    const { error } = await sb.rpc('trocar_minha_senha', { p_atual: atual, p_nova: nova })
    setSalvando(false)
    if (error) { setErro(erroTexto(error)); return }
    setOk(true)
  }
  if (ok) {
    return (
      <Modal titulo="Senha trocada" aoFechar={aoFechar}>
        <p className="text-[16px] font-bold text-slate-900">Senha trocada ✅</p>
        <p className="mt-1 text-sm text-slate-600">Use a senha nova no próximo login. Você continua conectado neste aparelho.</p>
        <button className="btn-pri mt-4 w-full" onClick={aoFechar}>Fechar</button>
      </Modal>
    )
  }
  const tipo = ver ? 'text' : 'password'
  return (
    <Modal titulo="Trocar minha senha" aoFechar={aoFechar}>
      <form onSubmit={salvar}>
        <h2 className="text-[18px] font-bold text-slate-900">Trocar minha senha</h2>
        <label className="rotulo mt-3" htmlFor="ts-atual">Senha atual</label>
        <input id="ts-atual" className="campo" type={tipo} autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} />
        <label className="rotulo mt-3" htmlFor="ts-nova">Senha nova</label>
        <input id="ts-nova" className="campo" type={tipo} autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} />
        <label className="rotulo mt-3" htmlFor="ts-conf">Repita a senha nova</label>
        <input id="ts-conf" className="campo" type={tipo} autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} />
        {diferentes && <p className="mt-1 text-sm text-atraso-forte">As duas senhas novas não são iguais.</p>}
        <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={ver} onChange={(e) => setVer(e.target.checked)} /> Mostrar senhas
        </label>
        {erro && <p className="mt-3 rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm text-atraso-forte" role="alert">{erro}</p>}
        <button type="submit" className="btn-pri mt-4 w-full" disabled={!pode}>{salvando ? 'Salvando…' : 'Salvar senha nova'}</button>
        <p className="mt-2 text-xs text-slate-500">A senha nova não pode repetir as 12 últimas nem parecer com seu nome ou e-mail.</p>
      </form>
    </Modal>
  )
}
