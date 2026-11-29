# Caldeiraria (módulo /caldeiraria)

Apontamento de produção da caldeiraria: o contra-mestre aponta pelo celular, o supervisor
acompanha performance por célula e equipe, e a tripa do mês entra pela planilha.

## Como se encaixa no app

- **Mesmo login, mesmas permissões.** Usa a sessão do Supabase que o app principal grava no
  navegador. Sem sessão válida (senha em dia e 2º fator), volta para o login em `/`.
  - `lider` = contra-mestre: aponta, registra paradas e presença.
  - `admin` = supervisor: tudo, mais carregar planilha e editar cadastros.
  - `leitura`: só consulta.
- **Mesmo banco.** Schema `fluxo_chassis`. A tripa usa a tabela `series` (4 colunas novas); o resto
  são tabelas `cal_*` com RLS. Migração: `supabase/migracao_caldeiraria.sql`.
- **Mesmo deploy.** O build vai para `public/caldeiraria/` (a Vercel serve `public/` sem build).

## Antes de usar em produção

1. No SQL Editor do Supabase, rode `supabase/migracao_caldeiraria.sql` (só acrescenta; pode rodar de novo).
2. Entre como administrador e abra **Caldeiraria → Carregar planilha**.
3. Em **Cadastros → Colaboradores**, ligue cada contra-mestre ao usuário dele (campo "Usuário do app"),
   ou deixe o nome do usuário igual ao nome do colaborador.

## Desenvolvimento

```bash
cd caldeiraria
npm ci
npm test                       # cálculos e leitura da planilha
PLANILHA=/caminho/planilha.xlsx npm test   # inclui o teste com a planilha real
npm run build                  # gera public/caldeiraria
```

Sábado, domingo e feriado só contam capacidade para as células e o turno programados em
**Cadastros → Fim de semana** (ou onde houve apontamento/presença registrada no dia).

`src/calculo.ts` tem todas as regras (horas-padrão, performance, atendimento, risco no line-on).
`src/planilha.ts` lê a planilha pelo nome das colunas, não pela posição.
