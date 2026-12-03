-- =====================================================================
-- migracao_caldeiraria_9_marco_zero.sql
-- Marco zero: lista das peças atrasadas que o administrador marcou como OK
-- para recomeçar a contagem. Só cria 1 tabela nova. Não altera nenhuma tabela
-- existente (nem apontamentos, nem paradas) e não cria apontamento: as horas
-- do placar não mudam. Desfazer = apagar as linhas desta tabela (botão no app).
-- Pode rodar de novo.
-- =====================================================================
begin;

create table if not exists fluxo_chassis.cal_marco_zero (
  id         uuid primary key default gen_random_uuid(),
  serie      text not null,
  celula_id  uuid not null references fluxo_chassis.cal_celulas (id) on delete cascade,
  peca       text not null,
  line_on    date,                                  -- line-on da peça quando foi marcada (só para consulta)
  em         timestamptz not null default now(),    -- quando o marco zero foi feito
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists cal_marco_zero_uq on fluxo_chassis.cal_marco_zero (serie, celula_id, peca);

alter table fluxo_chassis.cal_marco_zero enable row level security;
drop policy if exists cal_marco_zero_sel on fluxo_chassis.cal_marco_zero;
drop policy if exists cal_marco_zero_ins on fluxo_chassis.cal_marco_zero;
drop policy if exists cal_marco_zero_del on fluxo_chassis.cal_marco_zero;
-- todos que usam o app leem; só o administrador marca e desfaz
create policy cal_marco_zero_sel on fluxo_chassis.cal_marco_zero for select to authenticated using ((select fluxo_chassis._pode_ler()));
create policy cal_marco_zero_ins on fluxo_chassis.cal_marco_zero for insert to authenticated with check ((select fluxo_chassis._eh_admin()));
create policy cal_marco_zero_del on fluxo_chassis.cal_marco_zero for delete to authenticated using ((select fluxo_chassis._eh_admin()));
grant select, insert, delete on fluxo_chassis.cal_marco_zero to authenticated;
grant all on fluxo_chassis.cal_marco_zero to service_role;

drop trigger if exists trg_auditar on fluxo_chassis.cal_marco_zero;
create trigger trg_auditar after insert or update or delete on fluxo_chassis.cal_marco_zero
  for each row execute function fluxo_chassis._trg_auditar();

do $rt$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fluxo_chassis' and tablename = 'cal_marco_zero') then
    alter publication supabase_realtime add table fluxo_chassis.cal_marco_zero;
  end if;
end $rt$;

notify pgrst, 'reload schema';
commit;
