import { Link } from 'react-router-dom'
import { sair, useAcesso } from '../sessao'

/** Tudo que não é do dia a dia fica aqui, para a tela principal ficar simples. */
export default function Mais() {
  const a = useAcesso()
  const itens: { to: string; titulo: string; texto: string; admin?: boolean }[] = [
    { to: '/geral', titulo: 'Geral', texto: 'Lista de todos os componentes: processo atual, entregues e o que falta' },
    { to: '/atrasos', titulo: 'Atrasos', texto: 'Por série e por motivo, com falta de material por célula' },
    { to: '/painel', titulo: 'Painel', texto: 'Performance e atendimento por equipe e célula' },
    { to: '/tripa', titulo: 'Tripa', texto: 'Todas as séries e a situação de cada peça' },
    { to: '/apontar', titulo: 'Apontar por posto', texto: 'Escolher o posto e a próxima peça da fila' },
    { to: '/turno', titulo: 'Turno ao vivo', texto: 'Postos produzindo, parados ou sem operador' },
    { to: '/cadastros', titulo: 'Cadastros', texto: 'Colaboradores, postos, células, fim de semana', admin: true },
    { to: '/importar', titulo: 'Carregar planilha', texto: 'Tripa do mês, tempo padrão e cadastros', admin: true },
  ]
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Mais</h1>
      <div className="cartao divide-y divide-slate-100 rounded-2xl">
        {itens.filter((i) => !i.admin || a.admin).map((i) => (
          <Link key={i.to} to={i.to} className="flex min-h-16 items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
            <span>
              <span className="block font-medium text-slate-900">{i.titulo}</span>
              <span className="block text-sm text-slate-500">{i.texto}</span>
            </span>
            <span className="text-slate-400">›</span>
          </Link>
        ))}
      </div>
      <div className="cartao divide-y divide-slate-100 rounded-2xl">
        {a.admin && (
          <a href="/config?aba=usuarios" className="flex min-h-16 items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
            <span>
              <span className="block font-medium text-slate-900">Configurações</span>
              <span className="block text-sm text-slate-500">Usuários, senhas, segundo fator e auditoria</span>
            </span>
            <span className="text-slate-400">›</span>
          </a>
        )}
        <button onClick={sair} className="flex min-h-14 w-full items-center px-4 text-left text-vermelho">Sair ({a.papel === 'admin' ? 'Administrador' : a.papel === 'lider' ? 'Líder' : 'Leitura'})</button>
      </div>
    </div>
  )
}
