-- =====================================================================
-- migracao_caldeiraria_6_painel_paradas.sql
-- Painel de paradas: metas por processo e principais ações.
-- Só cria 2 tabelas novas; não altera nenhuma tabela existente (nem as de parada). Pode rodar de novo.
-- =====================================================================

begin;

-- metas por processo ('*' = todos os processos)
create table if not exists fluxo_chassis.cal_metas_paradas (
  processo        text primary key,
  parada_h_mes    numeric(8, 1) check (parada_h_mes is null or parada_h_mes >= 0),   -- horas paradas por mês
  disponibilidade numeric(5, 4) check (disponibilidade is null or (disponibilidade > 0 and disponibilidade <= 1)),
  medio_h         numeric(6, 2) check (medio_h is null or medio_h > 0),              -- tempo médio por parada
  updated_at      timestamptz not null default now()
);
insert into fluxo_chassis.cal_metas_paradas (processo, parada_h_mes, disponibilidade, medio_h) values
  ('*', null, 0.88, 2.6),
  ('TW', 24.0, 0.88, 2.6)
on conflict (processo) do nothing;

-- principais ações contra os motivos de parada
create table if not exists fluxo_chassis.cal_acoes_paradas (
  id          uuid primary key default gen_random_uuid(),
  motivo      text not null,
  acao        text not null check (length(acao) between 2 and 300),
  responsavel text,
  prazo       date,
  status      text not null default 'andamento' check (status in ('andamento', 'concluida')),
  processo    text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

do $t$
declare t text;
begin
  foreach t in array array['cal_metas_paradas', 'cal_acoes_paradas'] loop
    execute format('drop trigger if exists trg_auditar on fluxo_chassis.%I', t);
    execute format('create trigger trg_auditar after insert or update or delete on fluxo_chassis.%I for each row execute function fluxo_chassis._trg_auditar()', t);
    execute format('alter table fluxo_chassis.%I enable row level security', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_sel', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_ins', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_upd', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_del', t);
    -- ler: perfil ativo; gravar: só administrador (supervisor)
    execute format('create policy %I on fluxo_chassis.%I for select to authenticated using ((select fluxo_chassis._pode_ler()))', t || '_sel', t);
    execute format('create policy %I on fluxo_chassis.%I for insert to authenticated with check ((select fluxo_chassis._eh_admin()))', t || '_ins', t);
    execute format('create policy %I on fluxo_chassis.%I for update to authenticated using ((select fluxo_chassis._eh_admin())) with check ((select fluxo_chassis._eh_admin()))', t || '_upd', t);
    execute format('create policy %I on fluxo_chassis.%I for delete to authenticated using ((select fluxo_chassis._eh_admin()))', t || '_del', t);
    execute format('grant select, insert, update, delete on fluxo_chassis.%I to authenticated', t);
    execute format('grant all on fluxo_chassis.%I to service_role', t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fluxo_chassis' and tablename = t) then
      execute format('alter publication supabase_realtime add table fluxo_chassis.%I', t);
    end if;
  end loop;
end $t$;

notify pgrst, 'reload schema';

commit;
