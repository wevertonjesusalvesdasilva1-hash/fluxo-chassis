import { Link } from 'react-router-dom'
import { TopoAzul } from '../componentes/TopoAzul'
import { sair, useAcesso } from '../sessao'
import { useSugestoesKuraire } from './Kuraire'

interface Item { to: string; icone: string; titulo: string; texto: string; admin?: boolean; externo?: boolean; contador?: number }

/** Tudo que não é do dia a dia fica aqui, em seções: o dia a dia, Indicadores e Cadastros. */
export default function Mais() {
  const a = useAcesso()
  const sugestoes = useSugestoesKuraire(a.admin)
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
      { to: '/placar-celula', icone: '📺', titulo: 'Placar da Célula', texto: 'Performance de cada célula no turno, para a TV da área (modo TV)' },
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
    ['Minha conta', [
      { to: '/config?aba=conta', icone: '🔑', titulo: 'Trocar minha senha', texto: 'Digite a senha atual e crie uma senha nova', externo: true },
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
      <button onClick={sair} className="min-h-14 w-full rounded-2xl border-2 border-atraso/40 bg-white text-[16px] font-bold text-atraso-forte active:bg-[#FEF3F2]">
        Sair ({papel})
      </button>
    </div>
  )
}
