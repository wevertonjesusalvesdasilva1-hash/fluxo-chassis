import { Link } from 'react-router-dom'
import { TopoAzul } from '../componentes/TopoAzul'
import { sair, useAcesso } from '../sessao'

/** Tudo que não é do dia a dia fica aqui, para a tela principal ficar simples. */
export default function Mais() {
  const a = useAcesso()
  const itens: { to: string; icone: string; titulo: string; texto: string; admin?: boolean }[] = [
    { to: '/geral', icone: '📋', titulo: 'Geral', texto: 'Todos os componentes: processo atual, entregues e o que falta' },
    { to: '/painel-paradas', icone: '📊', titulo: 'Painel de paradas', texto: 'Gestão: Pareto dos motivos, abertas, mapa do mês, equipes, postos, evolução e ações', admin: true },
    { to: '/atrasos', icone: '⏱', titulo: 'Atrasos', texto: 'Por série e por motivo, com falta de material por célula' },
    { to: '/painel', icone: '📊', titulo: 'Painel', texto: 'Performance e atendimento por equipe e célula' },
    { to: '/tripa', icone: '🗂️', titulo: 'Tripa', texto: 'Todas as séries e a situação de cada peça' },
    { to: '/apontar', icone: '✅', titulo: 'Apontar por posto', texto: 'Escolher o posto e a próxima peça da fila' },
    { to: '/turno', icone: '🏭', titulo: 'Turno ao vivo', texto: 'Postos produzindo, parados ou sem operador' },
    { to: '/cadastros', icone: '👥', titulo: 'Cadastros', texto: 'Colaboradores, postos, células, fim de semana', admin: true },
    { to: '/importar', icone: '📥', titulo: 'Carregar planilha', texto: 'Tripa do mês, tempo padrão e cadastros', admin: true },
  ]
  const papel = a.papel === 'admin' ? 'Administrador' : a.papel === 'lider' ? 'Líder' : 'Leitura'
  const item = (to: string, icone: string, titulo: string, texto: string, externo = false) => {
    const conteudo = (
      <>
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#E8E6FA] text-[22px]" aria-hidden>{icone}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-bold text-slate-900">{titulo}</span>
          <span className="block text-[13px] leading-snug text-slate-600">{texto}</span>
        </span>
        <span className="text-xl text-slate-400" aria-hidden>›</span>
      </>
    )
    const cls = 'flex min-h-16 items-center gap-3 px-3 py-2.5 active:bg-slate-50'
    return externo ? <a key={to} href={to} className={cls}>{conteudo}</a> : <Link key={to} to={to} className={cls}>{conteudo}</Link>
  }
  return (
    <div className="space-y-3">
      <TopoAzul titulo="Mais">
        <p className="mt-0.5 text-[14px] text-white/90">{a.colaborador_nome ?? a.nome ?? 'Usuário'} · <b className="text-white">{papel}</b></p>
      </TopoAzul>
      <div className="cartao divide-y divide-slate-100 rounded-2xl">
        {itens.filter((i) => !i.admin || a.admin).map((i) => item(i.to, i.icone, i.titulo, i.texto))}
      </div>
      {a.admin && (
        <div className="cartao rounded-2xl">{item('/config?aba=usuarios', '⚙️', 'Configurações', 'Usuários, senhas, segundo fator e auditoria', true)}</div>
      )}
      <button onClick={sair} className="min-h-14 w-full rounded-2xl border-2 border-atraso/40 bg-white text-[16px] font-bold text-atraso-forte active:bg-[#FEF3F2]">
        Sair ({papel})
      </button>
    </div>
  )
}
