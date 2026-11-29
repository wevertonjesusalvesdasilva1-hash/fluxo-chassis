-- =====================================================================
-- migracao_caldeiraria_4_parada_serie.sql
-- Liga a parada à série/peça parada (ex.: falta de material da B13296 LANÇA).
-- Só acrescenta colunas; pode rodar de novo.
-- =====================================================================

begin;

alter table fluxo_chassis.cal_paradas
  add column if not exists serie text,   -- série parada (opcional; obrigatória no app para falta de material)
  add column if not exists peca  text;   -- peça da célula (ex.: LANÇA PC)

create index if not exists cal_paradas_serie_idx on fluxo_chassis.cal_paradas (serie) where serie is not null;

notify pgrst, 'reload schema';

commit;
