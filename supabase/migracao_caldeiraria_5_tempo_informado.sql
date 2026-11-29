-- =====================================================================
-- migracao_caldeiraria_5_tempo_informado.sql
-- "Soldando acima do tempo padrão": o contra-mestre informa quanto tempo o operador
-- está levando numa etapa e o app compara com o tempo padrão.
-- Só acrescenta; pode rodar de novo.
-- =====================================================================

begin;

create table if not exists fluxo_chassis.cal_tempos_informados (
  id            uuid primary key default gen_random_uuid(),
  serie         text not null,
  celula_id     uuid not null references fluxo_chassis.cal_celulas (id) on delete restrict,
  peca          text not null,
  etapa         integer not null,
  operacao      text,
  minutos       numeric(8, 1) not null check (minutos > 0 and minutos < 10000), -- quanto o operador está levando
  minutos_padrao numeric(8, 1),                                                  -- padrão da etapa no momento
  obs           text,
  em            timestamptz not null default now(),
  data_turno    date,
  turno         text check (turno in ('DIA', 'NOITE')),
  created_by    uuid,
  created_at    timestamptz not null default now()
);
create index if not exists cal_tempos_informados_serie_idx on fluxo_chassis.cal_tempos_informados (serie, celula_id);

-- carimbo do autor e do turno (como nos apontamentos)
create or replace function fluxo_chassis._cal_trg_tempo_informado()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare t record;
begin
  new.em := coalesce(new.em, now());
  new.created_by := auth.uid();
  new.created_at := now();
  select * into t from fluxo_chassis._cal_turno(new.em);
  new.turno := t.turno;
  new.data_turno := t.data_turno;
  return new;
end $$;

drop trigger if exists trg_cal_tempo_informado on fluxo_chassis.cal_tempos_informados;
create trigger trg_cal_tempo_informado before insert on fluxo_chassis.cal_tempos_informados
  for each row execute function fluxo_chassis._cal_trg_tempo_informado();
drop trigger if exists trg_auditar on fluxo_chassis.cal_tempos_informados;
create trigger trg_auditar after insert or update or delete on fluxo_chassis.cal_tempos_informados
  for each row execute function fluxo_chassis._trg_auditar();

-- mesmas regras do chão de fábrica: ler = perfil ativo; gravar = líder/admin; apagar = admin ou o autor em 12 h
alter table fluxo_chassis.cal_tempos_informados enable row level security;
drop policy if exists cal_tempos_informados_sel on fluxo_chassis.cal_tempos_informados;
drop policy if exists cal_tempos_informados_ins on fluxo_chassis.cal_tempos_informados;
drop policy if exists cal_tempos_informados_del on fluxo_chassis.cal_tempos_informados;
create policy cal_tempos_informados_sel on fluxo_chassis.cal_tempos_informados for select to authenticated
  using ((select fluxo_chassis._pode_ler()));
create policy cal_tempos_informados_ins on fluxo_chassis.cal_tempos_informados for insert to authenticated
  with check ((select fluxo_chassis._pode_escrever()));
create policy cal_tempos_informados_del on fluxo_chassis.cal_tempos_informados for delete to authenticated
  using (fluxo_chassis._cal_pode_apagar(created_by, created_at));

grant select, insert, delete on fluxo_chassis.cal_tempos_informados to authenticated;
grant all on fluxo_chassis.cal_tempos_informados to service_role;
revoke all on function fluxo_chassis._cal_trg_tempo_informado() from public, anon;

do $rt$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'fluxo_chassis' and tablename = 'cal_tempos_informados') then
    alter publication supabase_realtime add table fluxo_chassis.cal_tempos_informados;
  end if;
end $rt$;

notify pgrst, 'reload schema';

commit;
