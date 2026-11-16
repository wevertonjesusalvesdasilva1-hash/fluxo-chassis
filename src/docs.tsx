export function Docs() {
  return (
    <section className="doc">
      <h1>Documentação</h1>
      <p>O <b>Fluxo Chassis</b> substitui a planilha de plano de produção dos chassis (processos e peças): mostra em que etapa está cada série, o que está atrasado, quem responde por cada etapa e quanto tempo falta.</p>
      <h2>Arquitetura</h2>
      <p>Aplicativo web estático (React + TypeScript + Vite) hospedado na Vercel. Esta versão guarda os dados no próprio navegador (localStorage), sem servidor e sem login. Não há envio de dados para terceiros.</p>
      <h2>Telas</h2>
      <ul>
        <li><b>Produção</b>: séries com etapas em caixinhas. Verde entregue, azul pode fazer, vermelha atrasada, tracejada aguardando a anterior. Um toque marca entregue. Abas Em andamento, Com atraso e Concluídas.</li>
        <li><b>Planejamento</b>: o líder digita o start da primeira série do dia e o sistema calcula as etapas seguintes.</li>
        <li><b>Atrasos</b>, <b>Indicadores</b>, <b>Séries</b> (cadastro, exclusão e importação CSV) e <b>Configurações</b>.</li>
      </ul>
      <h2>Regras de programação</h2>
      <ul>
        <li>Peças chegam a qualquer momento; o plano delas é o digitado.</li>
        <li>Cada processo começa quando o anterior termina (plano do anterior + tempo padrão) e nunca antes da última peça que vem antes dele.</li>
        <li>O tempo padrão vem do par modelo + processo; se não houver, usa o do processo.</li>
        <li>Séries do mesmo conjunto e dia passam em fila, por prioridade.</li>
        <li>Se o líder corrige um plano à mão, as etapas seguintes recalculam. Sem start não há plano.</li>
        <li>Etapa atrasada: passou do horário planejado sem entrega (minutos contam). O motivo é pedido uma vez, na última etapa, se alguma atrasou.</li>
      </ul>
      <pre>Previsto da série = soma do tempo padrão dos processos
Horas de um turno  = saída − entrada − almoço
Hora extra quando Previsto &gt; horas do maior turno</pre>
      <h2>Perfis</h2>
      <table><thead><tr><th>Ação</th><th>Leitura</th><th>Líder</th><th>Admin</th></tr></thead><tbody>
        <tr><td>Ver produção, planejamento e indicadores</td><td>Sim</td><td>Sim</td><td>Sim</td></tr>
        <tr><td>Marcar etapas, planejar, cadastrar séries, editar fluxo e turnos</td><td>Não</td><td>Sim</td><td>Sim</td></tr>
      </tbody></table>
      <h2>Importação CSV</h2>
      <p>Uma linha por série: <code>série;modelo;conjunto;AAAA-MM-DD;lineOn</code>.</p>
      <h2>Limites desta versão</h2>
      <p>Sem banco de dados compartilhado, sem duas etapas e sem auditoria no servidor. Perfil simulado em Configurações › Minha conta.</p>
    </section>
  )
}

export function Privacidade() {
  return (
    <section className="doc">
      <h1>Privacidade</h1>
      <p>Esta versão não coleta dados pessoais e não usa cookies de rastreio. Tudo o que você digita fica salvo apenas neste navegador.</p>
      <p>Evite escrever dados pessoais nos campos livres (observação, motivo do atraso).</p>
    </section>
  )
}
