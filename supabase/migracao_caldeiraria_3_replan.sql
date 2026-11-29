-- =====================================================================
-- migracao_caldeiraria_3_replan.sql
-- Guarda a data anterior do replan de cada série, para o app mostrar
-- "Antecipada de 03/12" / "Adiada de 01/12" e não punir no Ranking a
-- máquina puxada em cima da hora.
-- Rode DEPOIS das migrações 1 e 2. Só acrescenta; pode rodar de novo.
-- =====================================================================

begin;

alter table fluxo_chassis.series
  add column if not exists replan_anterior date,         -- replan (ou line-on) que valia antes da última mudança
  add column if not exists replan_mudou_em timestamptz,  -- quando mudou
  add column if not exists replan_vezes    integer not null default 0;

-- Quando o replan (ou o line-on, se não há replan) muda numa série que já estava na tripa,
-- guarda a data antiga. Vale para a planilha e para qualquer edição.
create or replace function fluxo_chassis._trg_series_replan()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_antes date := coalesce(old.line_on_replanejado, old.line_on);
  v_depois date := coalesce(new.line_on_replanejado, new.line_on);
begin
  if old.na_tripa is not null and v_antes is not null and v_depois is distinct from v_antes then
    new.replan_anterior := v_antes;
    new.replan_mudou_em := now();
    new.replan_vezes := coalesce(old.replan_vezes, 0) + 1;
  end if;
  return new;
end $$;

drop trigger if exists trg_series_replan on fluxo_chassis.series;
create trigger trg_series_replan before update of line_on, line_on_replanejado on fluxo_chassis.series
  for each row execute function fluxo_chassis._trg_series_replan();

revoke all on function fluxo_chassis._trg_series_replan() from public, anon;

notify pgrst, 'reload schema';

commit;
