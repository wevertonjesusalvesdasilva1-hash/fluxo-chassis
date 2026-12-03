-- =====================================================================
-- migracao_caldeiraria_7_kuraire.sql
-- Kuraire: diferença entre tempo padrão e real (decisões do supervisor) e registro de erros do app.
-- Só cria 3 tabelas novas e 1 função; não altera tabela nenhuma (nem apontamentos, nem paradas).
-- Fixar muda o tempo padrão (cal_tempo_padrao.minutos) só dali para frente: cada apontamento já guarda
-- o tempo padrão da hora em que foi dado, então o passado não é recalculado. Pode rodar de novo.
-- =====================================================================

begin;

-- histórico: cada valor fixado, com a vigência (a partir de quando vale)
create table if not exists fluxo_chassis.cal_kuraire_historico (
  id              uuid primary key default gen_random_uuid(),
  tempo_padrao_id uuid references fluxo_chassis.cal_tempo_padrao (id) on delete set null,
  modelo          text not null,
  celula_id       uuid references fluxo_chassis.cal_celulas (id) on delete set null,
  peca            text not null,
  etapa           integer not null,
  operacao        text,
  minutos_antes   numeric(8, 1),
  minutos_novos   numeric(8, 1) not null check (minutos_novos > 0 and minutos_novos < 10000),
  vigente_desde   timestamptz not null default now(),
  motivo          text not null check (length(motivo) between 3 and 500),
  n_apontamentos  integer,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now()
);
-- decisão do supervisor: 'tempo' = atualizou o tempo padrão; 'eficiencia' = manteve o tempo e criou uma ação
alter table fluxo_chassis.cal_kuraire_historico add column if not exists tipo text not null default 'tempo';
alter table fluxo_chassis.cal_kuraire_historico add column if not exists acao_id uuid;
do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'cal_kuraire_historico_tipo_check') then
    alter table fluxo_chassis.cal_kuraire_historico add constraint cal_kuraire_historico_tipo_check check (tipo in ('tempo', 'eficiencia'));
  end if;
end $c$;
create index if not exists cal_kuraire_historico_tp_idx on fluxo_chassis.cal_kuraire_historico (tempo_padrao_id, vigente_desde desc);

-- parâmetros do fixador (uma linha só)
create table if not exists fluxo_chassis.cal_kuraire_parametros (
  id          integer primary key default 1 check (id = 1),
  min_validos integer not null default 8 check (min_validos between 1 and 100),
  tolerancia  numeric(4, 3) not null default 0.10 check (tolerancia > 0 and tolerancia < 1),
  mesmo_lado  numeric(4, 3) not null default 0.70 check (mesmo_lado > 0 and mesmo_lado <= 1),
  dias        integer not null default 30 check (dias between 1 and 120),
  faixa_min   numeric(4, 2) not null default 0.30 check (faixa_min > 0),
  faixa_max   numeric(4, 2) not null default 3.00 check (faixa_max > 1),
  updated_at  timestamptz not null default now()
);
insert into fluxo_chassis.cal_kuraire_parametros (id) values (1) on conflict (id) do nothing;

-- registro de erros do app (o administrador vê em Mais → Registro de erros)
create table if not exists fluxo_chassis.cal_erros_app (
  id         bigserial primary key,
  em         timestamptz not null default now(),
  usuario    uuid default auth.uid(),
  contexto   text,
  mensagem   text,
  pagina     text,
  navegador  text
);
create index if not exists cal_erros_app_em_idx on fluxo_chassis.cal_erros_app (em desc);

do $t$
declare t text;
begin
  foreach t in array array['cal_kuraire_historico', 'cal_kuraire_parametros', 'cal_erros_app'] loop
    execute format('alter table fluxo_chassis.%I enable row level security', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_sel', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_ins', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_upd', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_del', t);
    execute format('grant all on fluxo_chassis.%I to service_role', t);
  end loop;
end $t$;

-- histórico: todos leem; grava só pela função cal_fixar_kuraire (administrador)
create policy cal_kuraire_historico_sel on fluxo_chassis.cal_kuraire_historico for select to authenticated using ((select fluxo_chassis._pode_ler()));
grant select on fluxo_chassis.cal_kuraire_historico to authenticated;
drop trigger if exists trg_auditar on fluxo_chassis.cal_kuraire_historico;
create trigger trg_auditar after insert or update or delete on fluxo_chassis.cal_kuraire_historico for each row execute function fluxo_chassis._trg_auditar();

-- parâmetros: todos leem; administrador muda
create policy cal_kuraire_parametros_sel on fluxo_chassis.cal_kuraire_parametros for select to authenticated using ((select fluxo_chassis._pode_ler()));
create policy cal_kuraire_parametros_upd on fluxo_chassis.cal_kuraire_parametros for update to authenticated
  using ((select fluxo_chassis._eh_admin())) with check ((select fluxo_chassis._eh_admin()));
grant select, update on fluxo_chassis.cal_kuraire_parametros to authenticated;
drop trigger if exists trg_auditar on fluxo_chassis.cal_kuraire_parametros;
create trigger trg_auditar after insert or update or delete on fluxo_chassis.cal_kuraire_parametros for each row execute function fluxo_chassis._trg_auditar();

-- erros: qualquer usuário ativo grava; só o administrador lê e apaga
create policy cal_erros_app_ins on fluxo_chassis.cal_erros_app for insert to authenticated with check ((select fluxo_chassis._pode_ler()));
create policy cal_erros_app_sel on fluxo_chassis.cal_erros_app for select to authenticated using ((select fluxo_chassis._eh_admin()));
create policy cal_erros_app_del on fluxo_chassis.cal_erros_app for delete to authenticated using ((select fluxo_chassis._eh_admin()));
grant select, insert, delete on fluxo_chassis.cal_erros_app to authenticated;
grant usage on sequence fluxo_chassis.cal_erros_app_id_seq to authenticated;

-- fixar (ou voltar) um kuraire: troca o tempo padrão e grava o histórico juntos
create or replace function fluxo_chassis.cal_fixar_kuraire(p_tempo_padrao_id uuid, p_minutos numeric, p_motivo text, p_n integer default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare tp fluxo_chassis.cal_tempo_padrao; v_id uuid;
begin
  if not fluxo_chassis._eh_admin() then
    raise exception 'Só o administrador pode fixar o kuraire.' using errcode = '42501';
  end if;
  if p_minutos is null or p_minutos <= 0 or p_minutos >= 10000 then
    raise exception 'Kuraire inválido.' using errcode = '22023';
  end if;
  if p_motivo is null or length(trim(p_motivo)) < 3 then
    raise exception 'Informe o motivo.' using errcode = '22023';
  end if;
  select * into tp from fluxo_chassis.cal_tempo_padrao where id = p_tempo_padrao_id for update;
  if not found then
    raise exception 'Tempo padrão não encontrado.' using errcode = '22023';
  end if;
  insert into fluxo_chassis.cal_kuraire_historico (tempo_padrao_id, modelo, celula_id, peca, etapa, operacao, minutos_antes, minutos_novos, motivo, n_apontamentos)
  values (tp.id, tp.modelo, tp.celula_id, tp.peca, tp.etapa, tp.operacao, tp.minutos, round(p_minutos, 1), trim(p_motivo), p_n)
  returning id into v_id;
  update fluxo_chassis.cal_tempo_padrao set minutos = round(p_minutos, 1) where id = tp.id;
  return v_id;
end $$;
revoke all on function fluxo_chassis.cal_fixar_kuraire(uuid, numeric, text, integer) from public, anon;
grant execute on function fluxo_chassis.cal_fixar_kuraire(uuid, numeric, text, integer) to authenticated;

-- "é baixa eficiência": o tempo padrão não muda; cria a ação (Principais ações, migração 6) e grava a decisão
create or replace function fluxo_chassis.cal_decidir_eficiencia(
  p_tempo_padrao_id uuid, p_tipo_acao text, p_acao text, p_responsavel text, p_prazo date, p_motivo text, p_n integer default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare tp fluxo_chassis.cal_tempo_padrao; v_acao uuid;
begin
  if not fluxo_chassis._eh_admin() then
    raise exception 'Só o supervisor/administrador decide.' using errcode = '42501';
  end if;
  if p_tipo_acao not in ('Treinamento', 'Método', 'Posto/equipamento', 'Outro') then
    raise exception 'Tipo de ação inválido.' using errcode = '22023';
  end if;
  if p_responsavel is null or length(trim(p_responsavel)) < 2 or p_prazo is null then
    raise exception 'Informe responsável e prazo.' using errcode = '22023';
  end if;
  if to_regclass('fluxo_chassis.cal_acoes_paradas') is null then
    raise exception 'Falta rodar a migração 6 (Principais ações).' using errcode = '22023';
  end if;
  select * into tp from fluxo_chassis.cal_tempo_padrao where id = p_tempo_padrao_id;
  if not found then
    raise exception 'Tempo padrão não encontrado.' using errcode = '22023';
  end if;
  insert into fluxo_chassis.cal_acoes_paradas (motivo, acao, responsavel, prazo, status)
  values ('Baixa eficiência · ' || p_tipo_acao,
          coalesce(nullif(trim(p_acao), ''), p_tipo_acao) || ' — ' || tp.modelo || ' ' || coalesce(tp.operacao, '') || ' (' || tp.peca || ')',
          trim(p_responsavel), p_prazo, 'andamento')
  returning id into v_acao;
  insert into fluxo_chassis.cal_kuraire_historico (tempo_padrao_id, modelo, celula_id, peca, etapa, operacao, minutos_antes, minutos_novos, motivo, n_apontamentos, tipo, acao_id)
  values (tp.id, tp.modelo, tp.celula_id, tp.peca, tp.etapa, tp.operacao, tp.minutos, tp.minutos,
          coalesce(nullif(trim(p_motivo), ''), 'Baixa eficiência · ' || p_tipo_acao), p_n, 'eficiencia', v_acao);
  return v_acao;
end $$;
revoke all on function fluxo_chassis.cal_decidir_eficiencia(uuid, text, text, text, date, text, integer) from public, anon;
grant execute on function fluxo_chassis.cal_decidir_eficiencia(uuid, text, text, text, date, text, integer) to authenticated;

do $rt$
declare t text;
begin
  foreach t in array array['cal_kuraire_historico', 'cal_kuraire_parametros', 'cal_tempo_padrao'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fluxo_chassis' and tablename = t) then
      execute format('alter publication supabase_realtime add table fluxo_chassis.%I', t);
    end if;
  end loop;
end $rt$;

notify pgrst, 'reload schema';

commit;
