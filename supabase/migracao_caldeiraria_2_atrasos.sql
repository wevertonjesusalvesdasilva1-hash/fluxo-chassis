-- =====================================================================
-- migracao_caldeiraria_2_atrasos.sql
-- Motivo do atraso por etapa (igual ao app de chassis).
-- Rode DEPOIS de migracao_caldeiraria.sql. Só acrescenta colunas; pode rodar de novo.
--
-- Ao concluir uma etapa, o app calcula o previsto pelo tempo padrão (só horas de turno)
-- e, se passou do previsto, pede o motivo. Fica gravado no próprio apontamento.
-- =====================================================================

begin;

alter table fluxo_chassis.cal_apontamentos
  add column if not exists inicio_em      timestamptz,    -- de onde o padrão começou a contar
  add column if not exists previsto_em    timestamptz,    -- quando deveria terminar pelo tempo padrão
  add column if not exists minutos_reais  numeric(8, 1),  -- minutos de turno entre o início e a conclusão
  add column if not exists minutos_atraso numeric(8, 1),  -- reais - padrão (só quando atrasou)
  add column if not exists motivo_atraso  text,
  add column if not exists obs_atraso     text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cal_apontamentos_motivo_atraso_check') then
    alter table fluxo_chassis.cal_apontamentos add constraint cal_apontamentos_motivo_atraso_check
      check (motivo_atraso is null or motivo_atraso in ('Falta de material', 'Máquina/manutenção', 'Arame/gás',
        'Aguardando ponte', 'Qualidade/retrabalho', 'Sem operador', 'Setup/troca de modelo', 'Outro'));
  end if;
end $$;

create index if not exists cal_apontamentos_atraso_idx
  on fluxo_chassis.cal_apontamentos (data_turno) where minutos_atraso > 0;

notify pgrst, 'reload schema';

commit;
