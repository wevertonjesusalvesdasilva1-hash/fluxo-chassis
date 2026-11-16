-- Fluxo Chassis: dados de PRODUÇÃO (tabelas, view, RLS, função excluir_series).
-- Tudo no schema fluxo_chassis. Depende de schema_fluxo_chassis.sql (perfis e helpers de acesso).
-- Colunas deduzidas do bundle compilado do app original; ver notas em cada tabela.

create schema if not exists fluxo_chassis;

-- ---------------------------------------------------------------- helpers (idempotentes)
-- Se o outro arquivo já define estes nomes, a última definição vale; o contrato é o mesmo.
create or replace function fluxo_chassis.eh_ativo() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fluxo_chassis.perfis p
                 where p.user_id = auth.uid() and p.ativo and p.arquivada_em is null and p.anonimizada_em is null)
$$;
create or replace function fluxo_chassis.eh_lider() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fluxo_chassis.perfis p
                 where p.user_id = auth.uid() and p.ativo and p.arquivada_em is null and p.anonimizada_em is null
                   and p.papel in ('lider','admin'))
$$;

-- ---------------------------------------------------------------- tabelas
create table if not exists fluxo_chassis.familias (
  id bigint generated always as identity primary key,
  nome text not null,
  ordem int not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists fluxo_chassis.etapas (
  id bigint generated always as identity primary key,
  familia_id bigint not null references fluxo_chassis.familias(id) on delete cascade,
  nome text not null,
  tipo text not null default 'processo' check (tipo in ('peca','processo')),
  ordem int not null default 0,
  ativo boolean not null default true,
  responsavel text,
  operadores_t1 int, operadores_t2 int, operadores_t3 int,
  horas_padrao numeric(8,2),
  created_at timestamptz not null default now()
);
create index if not exists etapas_familia_idx on fluxo_chassis.etapas(familia_id, ordem);

create table if not exists fluxo_chassis.series (
  id bigint generated always as identity primary key,
  serie text not null unique,
  modelo text not null,
  entrada_planejada date,
  line_on date,
  cliente text,
  ordem_producao text,
  destino text,
  obs text,
  created_at timestamptz not null default now()
);

create table if not exists fluxo_chassis.ordens (
  id bigint generated always as identity primary key,
  serie_id bigint not null references fluxo_chassis.series(id) on delete cascade,
  familia_id bigint not null references fluxo_chassis.familias(id) on delete cascade,
  prioridade int not null default 3,
  start_em timestamptz,
  pend1 text, pend1_resp text, pend1_prazo date,
  pend2 text, pend2_resp text, pend2_prazo date,
  motivo text,
  acao text,
  replanejamentos int not null default 0,
  inicio_original timestamptz,
  replanejado_em timestamptz,
  created_at timestamptz not null default now(),
  unique (serie_id, familia_id)
);
create index if not exists ordens_familia_idx on fluxo_chassis.ordens(familia_id);

create table if not exists fluxo_chassis.apontamentos (
  ordem_id bigint not null references fluxo_chassis.ordens(id) on delete cascade,
  etapa_id bigint not null references fluxo_chassis.etapas(id) on delete cascade,
  plano_em timestamptz,
  plano_ok boolean not null default false,
  real_em timestamptz,
  real_ok boolean not null default false,
  nota text,
  updated_at timestamptz not null default now(),
  primary key (ordem_id, etapa_id)
);

create table if not exists fluxo_chassis.tempos_padrao (
  id bigint generated always as identity primary key,
  modelo text not null,
  etapa_id bigint not null references fluxo_chassis.etapas(id) on delete cascade,
  horas numeric(8,2),
  unique (modelo, etapa_id)
);

create table if not exists fluxo_chassis.responsaveis (
  nome text primary key,
  ordem int not null default 0
);

create table if not exists fluxo_chassis.config_producao (
  id boolean primary key default true check (id),
  turnos jsonb not null default '[]'::jsonb
);
insert into fluxo_chassis.config_producao (id, turnos) values (true,
  '[{"ativo":true,"inicio":"06:00","fim":"15:00","almoco_inicio":"11:00","almoco_fim":"12:00"},
    {"ativo":true,"inicio":"15:00","fim":"00:00","almoco_inicio":"19:00","almoco_fim":"20:00"},
    {"ativo":false,"inicio":"00:00","fim":"06:00","almoco_inicio":null,"almoco_fim":null}]'::jsonb)
on conflict (id) do nothing;

-- updated_at dos apontamentos
create or replace function fluxo_chassis.trg_apont_updated() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists apont_updated on fluxo_chassis.apontamentos;
create trigger apont_updated before insert or update on fluxo_chassis.apontamentos
  for each row execute function fluxo_chassis.trg_apont_updated();

-- ---------------------------------------------------------------- view do plano de processos
-- situacao: 'CONCLUÍDO' | 'VENCIDO' | 'PENDENTE' (valores lidos do front-end).
create or replace view fluxo_chassis.vw_plano_processos with (security_invoker = true) as
select
  o.id as ordem_id, e.id as etapa_id, o.familia_id, f.nome as familia,
  e.nome as processo, e.responsavel,
  s.modelo, s.serie, s.line_on, o.prioridade,
  case when d.data_plano is not null and s.line_on is not null then s.line_on - d.data_plano end as dias_antes,
  d.data_plano,
  a.real_em,
  (a.real_em is not null or coalesce(a.real_ok, false)) as concluido,
  case
    when a.real_em is not null or coalesce(a.real_ok, false) then 'CONCLUÍDO'
    when d.data_plano is not null and d.data_plano < (now() at time zone 'America/Sao_Paulo')::date then 'VENCIDO'
    else 'PENDENTE'
  end as situacao,
  a.nota
from fluxo_chassis.ordens o
join fluxo_chassis.series s on s.id = o.serie_id
join fluxo_chassis.familias f on f.id = o.familia_id
join fluxo_chassis.etapas e on e.familia_id = o.familia_id and e.tipo = 'processo' and e.ativo
left join fluxo_chassis.apontamentos a on a.ordem_id = o.id and a.etapa_id = e.id
left join lateral (
  select coalesce((a.plano_em at time zone 'America/Sao_Paulo')::date,
                  (o.start_em at time zone 'America/Sao_Paulo')::date) as data_plano
) d on true;

-- ---------------------------------------------------------------- RLS
do $$
declare t text;
begin
  foreach t in array array['familias','etapas','series','ordens','apontamentos','tempos_padrao','responsaveis','config_producao']
  loop
    execute format('alter table fluxo_chassis.%I enable row level security', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t||'_sel', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t||'_ins', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t||'_upd', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t||'_del', t);
    execute format('create policy %I on fluxo_chassis.%I for select to authenticated using (fluxo_chassis.eh_ativo())', t||'_sel', t);
    execute format('create policy %I on fluxo_chassis.%I for insert to authenticated with check (fluxo_chassis.eh_lider())', t||'_ins', t);
    execute format('create policy %I on fluxo_chassis.%I for update to authenticated using (fluxo_chassis.eh_lider()) with check (fluxo_chassis.eh_lider())', t||'_upd', t);
    execute format('create policy %I on fluxo_chassis.%I for delete to authenticated using (fluxo_chassis.eh_lider())', t||'_del', t);
  end loop;
end $$;

-- auditoria nas tabelas de produção, se a função do outro arquivo existir
do $$
declare t text;
begin
  if to_regprocedure('fluxo_chassis.trg_auditar()') is not null then
    foreach t in array array['familias','etapas','series','ordens','apontamentos','tempos_padrao','responsaveis','config_producao']
    loop
      execute format('drop trigger if exists auditar on fluxo_chassis.%I', t);
      execute format('create trigger auditar after insert or update or delete on fluxo_chassis.%I for each row execute function fluxo_chassis.trg_auditar()', t);
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------- excluir_series(ids)
create or replace function fluxo_chassis.excluir_series(ids bigint[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not fluxo_chassis.eh_lider() then raise exception 'Sem permissão para excluir séries'; end if;
  delete from fluxo_chassis.series where id = any(ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function fluxo_chassis.excluir_series(bigint[]) from public, anon;
grant execute on function fluxo_chassis.excluir_series(bigint[]) to authenticated;

-- ---------------------------------------------------------------- grants
grant usage on schema fluxo_chassis to authenticated, service_role;
grant select, insert, update, delete on all tables in schema fluxo_chassis to authenticated;
grant select on fluxo_chassis.vw_plano_processos to authenticated;
grant usage on all sequences in schema fluxo_chassis to authenticated;

-- ---------------------------------------------------------------- tempo real (o app escuta apontamentos, ordens etc.)
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['apontamentos','ordens','series','etapas','familias','tempos_padrao','responsaveis','config_producao']
    loop
      begin
        execute format('alter publication supabase_realtime add table fluxo_chassis.%I', t);
      exception when duplicate_object then null;
      end;
    end loop;
  end if;
end $$;
