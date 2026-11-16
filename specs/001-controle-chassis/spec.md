# Especificação: Fluxo Chassis (recriação do controle de produção)

Origem: engenharia reversa do app público "Produção" (docs em /docs e bundle público). Telas autenticadas não foram vistas; o comportamento vem da documentação e do código do bundle.

## Histórias
1. Produção: ver cada série com etapas em caixinhas (verde entregue, azul pode fazer, vermelha atrasada, tracejada aguardando); um toque marca entregue. Filtros conjunto, máquina, dia; abas Em andamento, Com atraso, Concluídas; previsto em horas e aviso de hora extra.
2. Planejamento: líder digita o start da primeira série do dia; o sistema calcula as etapas seguintes; edição manual recalcula as seguintes.
3. Atrasos: lista das etapas vencidas e motivos; motivo pedido uma vez, na última etapa, se houve atraso.
4. Indicadores: vencidos por responsável e por conjunto, mais urgentes, LINE ON dos próximos 7 dias.
5. Séries: cadastro, exclusão, importação CSV.
6. Configurações: fluxo (etapas, operadores, tempo padrão), turnos, responsáveis, aparência (tema, cor de destaque).
7. Perfis: leitura, líder, administrador (leitura não grava).
8. Docs e privacidade públicas.

## Regras
- Peça: sem espera, plano digitado. Processo começa no plano do anterior + tempo padrão, nunca antes da última peça anterior.
- Tempo: par modelo+processo, senão padrão do processo.
- Mesmo conjunto e dia: séries em fila por prioridade.
- Atrasada: passou do horário planejado sem entrega (minutos contam).
- Previsto = soma dos tempos; turno = saída − entrada − almoço; hora extra se previsto > maior turno.

## Fora do escopo desta versão
Supabase, 2FA, auditoria no servidor: dados locais no navegador (localStorage) com dados de demonstração.
