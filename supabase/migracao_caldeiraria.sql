-- =====================================================================
-- migracao_caldeiraria.sql
-- Apontamento de produção da caldeiraria (módulo /caldeiraria).
--
-- Rode DEPOIS de schema_fluxo_chassis.sql, no SQL Editor do Supabase.
-- Só ACRESCENTA: não apaga tabela, coluna nem linha existente.
-- Idempotente: pode rodar de novo sem estragar nada.
--
-- O que muda no que já existe:
--   * fluxo_chassis.series ganha 4 colunas opcionais (a tripa do mês usa a
--     mesma tabela de séries do app; a chave continua sendo a série).
-- O que é novo (tudo com prefixo cal_):
--   cal_config, cal_equipes, cal_celulas, cal_colaboradores, cal_postos,
--   cal_tempo_padrao, cal_apontamentos, cal_paradas, cal_presencas, cal_dias_extras
--   e as funções cal_meu_acesso() e cal_importar(jsonb, text).
--
-- Segurança (mesmas regras do app):
--   * Ler: qualquer perfil ativo com senha em dia e 2º fator (_pode_ler).
--   * Apontar, paradas e presença: líder ou admin (_pode_escrever).
--   * Cadastros, tempo padrão, parâmetros e importação da planilha: só admin.
--   * Apagar apontamento/parada/presença: admin, ou o próprio líder em até
--     12 h (para desfazer engano). Tudo vai para a auditoria.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Tripa: colunas novas em series
-- ---------------------------------------------------------------------
alter table fluxo_chassis.series
  add column if not exists line_on_replanejado date,
  add column if not exists familia_maquina     text,         -- PC, BULLDOZER, WA, GD
  add column if not exists na_tripa            boolean,      -- null = nunca veio da tripa; true = na tripa atual; false = saiu da tripa
  add column if not exists tripa_atualizada_em timestamptz;
create index if not exists series_na_tripa_idx on fluxo_chassis.series (na_tripa) where na_tripa is not null;

-- ---------------------------------------------------------------------
-- 2. Tabelas da caldeiraria
-- ---------------------------------------------------------------------
create table if not exists fluxo_chassis.cal_config (
  id                 boolean primary key default true check (id),
  horas_dia          numeric(5, 2) not null default 8.4 check (horas_dia between 0 and 24),
  horas_noite        numeric(5, 2) not null default 7.5 check (horas_noite between 0 and 24),
  dias_uteis         integer       not null default 22  check (dias_uteis between 0 and 31),
  meta               numeric(5, 4) not null default 0.85 check (meta between 0 and 2),
  virada_dia         time          not null default '06:35',  -- a partir daqui o apontamento é do turno DIA
  virada_noite       time          not null default '18:35',  -- a partir daqui é do turno NOITE (até a virada do dia seguinte)
  periodos           jsonb         not null default '[]'::jsonb, -- aba TURNOS (informativo)
  feriados           date[]        not null default '{}',
  dias_extras        date[]        not null default '{}',     -- sábados/domingos com produção
  updated_at         timestamptz   not null default now()
);

create table if not exists fluxo_chassis.cal_equipes (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null unique,
  contra_mestres text,
  ordem          integer not null default 0,
  ativo          boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists fluxo_chassis.cal_celulas (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null unique,
  equipe_id  uuid references fluxo_chassis.cal_equipes (id) on delete set null,
  cm_dia     text,                              -- contra-mestre do dia (nome)
  cm_noite   text,                              -- contra-mestre da noite (nome)
  tipo       text not null default 'producao' check (tipo in ('producao', 'deck', 'indiretos')),
  ordem      integer not null default 0,
  ativo      boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists fluxo_chassis.cal_colaboradores (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null,
  celula_id      uuid references fluxo_chassis.cal_celulas (id) on delete set null,
  posto_funcao   text,
  turno          text not null default 'DIA' check (turno in ('DIA', 'NOITE')),
  ativo          boolean not null default true,
  horas_liquidas numeric(5, 2) check (horas_liquidas is null or horas_liquidas between 0 and 24),
  obs            text,
  user_id        uuid references fluxo_chassis.perfis (user_id) on delete set null, -- liga o contra-mestre ao usuário do app
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists cal_colaboradores_nome_uq on fluxo_chassis.cal_colaboradores (upper(btrim(nome)));
create index if not exists cal_colaboradores_celula_idx on fluxo_chassis.cal_colaboradores (celula_id, turno);

create table if not exists fluxo_chassis.cal_postos (
  id         uuid primary key default gen_random_uuid(),
  celula_id  uuid not null references fluxo_chassis.cal_celulas (id) on delete cascade,
  etapa      text not null,                     -- nome da operação (TW, SAW, TW LATERAL...)
  nome       text not null,
  so_faz     text[] not null default '{}',      -- vazio = faz todos; vale por parte do código
  nao_faz    text[] not null default '{}',
  ativo      boolean not null default true,
  obs        text,
  ordem      integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (celula_id, etapa, nome)
);

create table if not exists fluxo_chassis.cal_tempo_padrao (
  id         uuid primary key default gen_random_uuid(),
  celula_id  uuid not null references fluxo_chassis.cal_celulas (id) on delete cascade,
  peca       text not null,
  modelo     text not null,
  etapa      integer not null check (etapa > 0),
  operacao   text not null,
  tipo       text not null default 'OUTRO' check (tipo in ('TW', 'SAW', 'RAW', 'USINAGEM', 'OUTRO')),
  minutos    numeric(8, 2) check (minutos is null or minutos >= 0),   -- null = sem tempo ainda
  celula_mao_obra_id uuid references fluxo_chassis.cal_celulas (id) on delete set null, -- quem faz a etapa (RAW -> Robôs); null = a própria célula
  ativo      boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (celula_id, peca, modelo, etapa)
);
create index if not exists cal_tempo_padrao_modelo_idx on fluxo_chassis.cal_tempo_padrao (modelo);

create table if not exists fluxo_chassis.cal_apontamentos (
  id            uuid primary key default gen_random_uuid(),
  serie         text not null,                  -- texto, sem FK: apontamento nunca some junto com a série
  celula_id     uuid not null references fluxo_chassis.cal_celulas (id) on delete restrict,
  peca          text not null,
  etapa         integer not null,
  operacao      text,
  modelo        text,
  minutos       numeric(8, 2),                  -- tempo padrão no momento do apontamento
  celula_mao_obra_id uuid references fluxo_chassis.cal_celulas (id) on delete set null, -- célula que recebe as horas-padrão
  posto_id      uuid references fluxo_chassis.cal_postos (id) on delete set null,
  tipo          text not null default 'concluida' check (tipo in ('concluida', 'retrabalho')),
  em            timestamptz not null default now(),
  turno         text check (turno in ('DIA', 'NOITE')),
  data_turno    date,
  contra_mestre text,
  obs           text,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists cal_apontamentos_concluida_uq
  on fluxo_chassis.cal_apontamentos (serie, celula_id, peca, etapa) where tipo = 'concluida';
create index if not exists cal_apontamentos_data_idx on fluxo_chassis.cal_apontamentos (data_turno, celula_id);

create table if not exists fluxo_chassis.cal_paradas (
  id            uuid primary key default gen_random_uuid(),
  celula_id     uuid not null references fluxo_chassis.cal_celulas (id) on delete restrict,
  posto_id      uuid references fluxo_chassis.cal_postos (id) on delete set null,
  motivo        text not null check (motivo in ('Falta de material', 'Máquina/manutenção', 'Arame/gás', 'Aguardando ponte',
                                                 'Qualidade/retrabalho', 'Sem operador', 'Setup/troca de modelo', 'Outro')),
  inicio        timestamptz not null default now(),
  fim           timestamptz,
  turno         text check (turno in ('DIA', 'NOITE')),
  data_turno    date,
  obs           text,
  created_by    uuid,
  encerrada_por uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (fim is null or fim >= inicio)
);
create index if not exists cal_paradas_abertas_idx on fluxo_chassis.cal_paradas (celula_id) where fim is null;
create index if not exists cal_paradas_data_idx on fluxo_chassis.cal_paradas (data_turno);

create table if not exists fluxo_chassis.cal_presencas (
  id                    uuid primary key default gen_random_uuid(),
  data                  date not null,
  turno                 text not null check (turno in ('DIA', 'NOITE')),
  colaborador_id        uuid not null references fluxo_chassis.cal_colaboradores (id) on delete cascade,
  status                text not null default 'presente' check (status in ('presente', 'faltou', 'remanejado')),
  remanejado_para_posto uuid references fluxo_chassis.cal_postos (id) on delete set null,
  created_by            uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (data, turno, colaborador_id),
  check (status <> 'remanejado' or remanejado_para_posto is not null)
);

-- ---------------------------------------------------------------------
-- 3. Funções internas
-- ---------------------------------------------------------------------

-- Turno e data do turno de um instante (fuso de São Paulo).
-- Noite que passa da meia-noite pertence à data em que começou.
create or replace function fluxo_chassis._cal_turno(p_em timestamptz, out turno text, out data_turno date)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_local timestamp := p_em at time zone 'America/Sao_Paulo';
  v_hora  time := v_local::time;
  c fluxo_chassis.cal_config;
begin
  select * into c from fluxo_chassis.cal_config where id;
  if not found then
    c.virada_dia := '06:35'; c.virada_noite := '18:35';
  end if;
  if v_hora >= c.virada_dia and v_hora < c.virada_noite then
    turno := 'DIA';   data_turno := v_local::date;
  elsif v_hora >= c.virada_noite then
    turno := 'NOITE'; data_turno := v_local::date;
  else
    turno := 'NOITE'; data_turno := v_local::date - 1;
  end if;
end $$;

-- Apontamento: valida contra a tripa e o tempo padrão, preenche turno, autor e tempo.
create or replace function fluxo_chassis._cal_trg_apontamento()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_modelo text;
  tp fluxo_chassis.cal_tempo_padrao;
  t record;
begin
  if tg_op = 'UPDATE' then
    -- só observação e posto podem ser corrigidos; o resto é a história do apontamento
    if new.serie is distinct from old.serie or new.celula_id is distinct from old.celula_id
       or new.peca is distinct from old.peca or new.etapa is distinct from old.etapa
       or new.tipo is distinct from old.tipo or new.em is distinct from old.em
       or new.created_by is distinct from old.created_by then
      raise exception 'Apontamento não pode ser alterado; apague e aponte de novo.' using errcode = '22023';
    end if;
    new.updated_at := now();
    return new;
  end if;

  select s.modelo into v_modelo from fluxo_chassis.series s where s.serie = new.serie;
  if v_modelo is null then
    raise exception 'Série % não está cadastrada.', new.serie using errcode = '22023';
  end if;
  select * into tp from fluxo_chassis.cal_tempo_padrao x
   where x.celula_id = new.celula_id and x.peca = new.peca and x.modelo = v_modelo and x.etapa = new.etapa;
  if not found then
    raise exception 'A peça % (%) não tem a etapa % nesta célula.', new.peca, v_modelo, new.etapa using errcode = '22023';
  end if;
  if new.posto_id is not null and not exists (
       select 1 from fluxo_chassis.cal_postos p where p.id = new.posto_id and p.celula_id = new.celula_id) then
    raise exception 'O posto não é desta célula.' using errcode = '22023';
  end if;

  new.em         := coalesce(new.em, now());
  if new.em > now() + interval '5 minutes' then
    raise exception 'Não dá para apontar no futuro.' using errcode = '22023';
  end if;
  new.modelo     := v_modelo;
  new.operacao   := tp.operacao;
  new.minutos    := case when new.tipo = 'concluida' then tp.minutos else null end;
  new.celula_mao_obra_id := coalesce(tp.celula_mao_obra_id, new.celula_id);
  select * into t from fluxo_chassis._cal_turno(new.em);
  new.turno      := t.turno;
  new.data_turno := t.data_turno;
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  return new;
end $$;

-- Parada: turno, autor, quem encerrou.
create or replace function fluxo_chassis._cal_trg_parada()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare t record;
begin
  if new.posto_id is not null and not exists (
       select 1 from fluxo_chassis.cal_postos p where p.id = new.posto_id and p.celula_id = new.celula_id) then
    raise exception 'O posto não é desta célula.' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then
    new.inicio     := coalesce(new.inicio, now());
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if new.fim is not null and old.fim is null then
      new.encerrada_por := auth.uid();
    end if;
  end if;
  select * into t from fluxo_chassis._cal_turno(new.inicio);
  new.turno      := t.turno;
  new.data_turno := t.data_turno;
  new.updated_at := now();
  return new;
end $$;

-- Presença: autor e carimbo.
create or replace function fluxo_chassis._cal_trg_presenca()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  new.created_by := auth.uid();
  new.updated_at := now();
  if new.status <> 'remanejado' then
    new.remanejado_para_posto := null;
  end if;
  return new;
end $$;

-- Pode apagar? admin sempre; líder só o que ele mesmo lançou nas últimas 12 h.
create or replace function fluxo_chassis._cal_pode_apagar(p_autor uuid, p_criado timestamptz)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select fluxo_chassis._eh_admin()
      or (fluxo_chassis._pode_escrever() and p_autor = auth.uid() and p_criado > now() - interval '12 hours')
$$;

-- ---------------------------------------------------------------------
-- 4. Triggers
-- ---------------------------------------------------------------------
do $trg$
declare t text;
begin
  foreach t in array array['cal_config', 'cal_equipes', 'cal_celulas', 'cal_colaboradores', 'cal_postos', 'cal_tempo_padrao'] loop
    execute format('drop trigger if exists trg_touch on fluxo_chassis.%I', t);
    execute format('create trigger trg_touch before update on fluxo_chassis.%I for each row execute function fluxo_chassis._trg_touch()', t);
  end loop;
  -- histórico (quem mudou, quando, de -> para) na auditoria que já existe
  foreach t in array array['cal_config', 'cal_equipes', 'cal_celulas', 'cal_colaboradores', 'cal_postos', 'cal_tempo_padrao',
                           'cal_apontamentos', 'cal_paradas', 'cal_presencas'] loop
    execute format('drop trigger if exists trg_auditar on fluxo_chassis.%I', t);
    execute format('create trigger trg_auditar after insert or update or delete on fluxo_chassis.%I for each row execute function fluxo_chassis._trg_auditar()', t);
  end loop;
end $trg$;

drop trigger if exists trg_cal_apontamento on fluxo_chassis.cal_apontamentos;
create trigger trg_cal_apontamento before insert or update on fluxo_chassis.cal_apontamentos
  for each row execute function fluxo_chassis._cal_trg_apontamento();
drop trigger if exists trg_cal_parada on fluxo_chassis.cal_paradas;
create trigger trg_cal_parada before insert or update on fluxo_chassis.cal_paradas
  for each row execute function fluxo_chassis._cal_trg_parada();
drop trigger if exists trg_cal_presenca on fluxo_chassis.cal_presencas;
create trigger trg_cal_presenca before insert or update on fluxo_chassis.cal_presencas
  for each row execute function fluxo_chassis._cal_trg_presenca();

-- ---------------------------------------------------------------------
-- 5. RLS (negado por padrão)
-- ---------------------------------------------------------------------
do $rls$
declare t text;
begin
  foreach t in array array['cal_config', 'cal_equipes', 'cal_celulas', 'cal_colaboradores', 'cal_postos', 'cal_tempo_padrao',
                           'cal_apontamentos', 'cal_paradas', 'cal_presencas'] loop
    execute format('alter table fluxo_chassis.%I enable row level security', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_sel', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_ins', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_upd', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_del', t);
    execute format('create policy %I on fluxo_chassis.%I for select to authenticated using ((select fluxo_chassis._pode_ler()))', t || '_sel', t);
  end loop;

  -- cadastros: só admin grava
  foreach t in array array['cal_equipes', 'cal_celulas', 'cal_colaboradores', 'cal_postos', 'cal_tempo_padrao'] loop
    execute format('create policy %I on fluxo_chassis.%I for insert to authenticated with check ((select fluxo_chassis._eh_admin()))', t || '_ins', t);
    execute format('create policy %I on fluxo_chassis.%I for update to authenticated using ((select fluxo_chassis._eh_admin())) with check ((select fluxo_chassis._eh_admin()))', t || '_upd', t);
    execute format('create policy %I on fluxo_chassis.%I for delete to authenticated using ((select fluxo_chassis._eh_admin()))', t || '_del', t);
  end loop;
  execute 'create policy cal_config_upd on fluxo_chassis.cal_config for update to authenticated using ((select fluxo_chassis._eh_admin())) with check ((select fluxo_chassis._eh_admin()))';

  -- chão de fábrica: líder ou admin grava; apagar só admin ou o autor em até 12 h
  foreach t in array array['cal_apontamentos', 'cal_paradas', 'cal_presencas'] loop
    execute format('create policy %I on fluxo_chassis.%I for insert to authenticated with check ((select fluxo_chassis._pode_escrever()))', t || '_ins', t);
    execute format('create policy %I on fluxo_chassis.%I for update to authenticated using ((select fluxo_chassis._pode_escrever())) with check ((select fluxo_chassis._pode_escrever()))', t || '_upd', t);
    execute format('create policy %I on fluxo_chassis.%I for delete to authenticated using (fluxo_chassis._cal_pode_apagar(created_by, created_at))', t || '_del', t);
  end loop;
end $rls$;

-- ---------------------------------------------------------------------
-- 6. RPCs
-- ---------------------------------------------------------------------

-- Quem sou eu na caldeiraria: papel efetivo (null = sem acesso), colaborador ligado e células.
create or replace function fluxo_chassis.cal_meu_acesso()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_papel text := fluxo_chassis._papel();
  v_nome  text;
  v_col   fluxo_chassis.cal_colaboradores;
  v_cels  jsonb;
begin
  if v_papel is null then
    return null;
  end if;
  select p.nome into v_nome from fluxo_chassis.perfis p where p.user_id = auth.uid();
  select * into v_col from fluxo_chassis.cal_colaboradores c
   where c.user_id = auth.uid()
      or (c.user_id is null and upper(btrim(c.nome)) = upper(btrim(v_nome)))
   order by (c.user_id is not null) desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'turno', x.turno) order by x.ordem), '[]'::jsonb) into v_cels
    from (
      select c.id, c.ordem, 'DIA' as turno from fluxo_chassis.cal_celulas c
       where c.ativo and v_col.nome is not null and upper(btrim(c.cm_dia)) = upper(btrim(v_col.nome))
      union all
      select c.id, c.ordem, 'NOITE' from fluxo_chassis.cal_celulas c
       where c.ativo and v_col.nome is not null and upper(btrim(c.cm_noite)) = upper(btrim(v_col.nome))
    ) x;
  return jsonb_build_object(
    'papel', v_papel,
    'nome', v_nome,
    'colaborador_id', v_col.id,
    'colaborador_nome', v_col.nome,
    'celulas', v_cels);
end $$;

-- Importação da planilha (só admin). p_dados pode ter as chaves:
--   config, equipes, celulas, colaboradores, postos, tempo_padrao, tripa
-- p_cadastros: 'substituir' (planilha manda; o que sumiu fica inativo)
--              'manter'     (só inclui o que é novo; não mexe no que já foi editado no app)
-- A tripa segue sempre a regra: inclui séries novas, atualiza line-on/replanejado,
-- marca "fora da tripa" as que sumiram e nunca apaga nada.
create or replace function fluxo_chassis.cal_importar(p_dados jsonb, p_cadastros text default 'manter')
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_subst boolean;
  r jsonb;
  v_id uuid;
  v_cel uuid;
  v_eq uuid;
  v_res jsonb := '{}'::jsonb;
  n_ins integer; n_upd integer; n_fora integer; n_mod integer;
  v_sem_tempo jsonb;
  v_familias text[];
begin
  if not fluxo_chassis._eh_admin() then
    raise exception 'Só o administrador pode carregar a planilha.' using errcode = '42501';
  end if;
  if p_cadastros not in ('substituir', 'manter') then
    raise exception 'Modo de cadastros inválido.' using errcode = '22023';
  end if;
  v_subst := p_cadastros = 'substituir';

  -- parâmetros (aba CARGA × CAPACIDADE e TURNOS): sempre atualiza o que vier
  if p_dados ? 'config' then
    r := p_dados -> 'config';
    insert into fluxo_chassis.cal_config (id) values (true) on conflict (id) do nothing;
    update fluxo_chassis.cal_config set
      horas_dia   = coalesce((r ->> 'horas_dia')::numeric, horas_dia),
      horas_noite = coalesce((r ->> 'horas_noite')::numeric, horas_noite),
      dias_uteis  = coalesce((r ->> 'dias_uteis')::integer, dias_uteis),
      meta        = coalesce((r ->> 'meta')::numeric, meta),
      periodos    = coalesce(r -> 'periodos', periodos),
      feriados    = coalesce((select array_agg(x::date) from jsonb_array_elements_text(r -> 'feriados') x), feriados),
      dias_extras = coalesce((select array_agg(x::date) from jsonb_array_elements_text(r -> 'dias_extras') x), dias_extras)
    where id;
  end if;

  -- equipes
  if p_dados ? 'equipes' then
    n_ins := 0; n_upd := 0;
    for r in select * from jsonb_array_elements(p_dados -> 'equipes') loop
      select id into v_id from fluxo_chassis.cal_equipes where nome = r ->> 'nome';
      if v_id is null then
        insert into fluxo_chassis.cal_equipes (nome, contra_mestres, ordem)
        values (r ->> 'nome', r ->> 'contra_mestres', coalesce((r ->> 'ordem')::int, 0));
        n_ins := n_ins + 1;
      elsif v_subst then
        update fluxo_chassis.cal_equipes set contra_mestres = r ->> 'contra_mestres', ativo = true where id = v_id;
        n_upd := n_upd + 1;
      end if;
    end loop;
    v_res := v_res || jsonb_build_object('equipes', jsonb_build_object('novas', n_ins, 'atualizadas', n_upd));
  end if;

  -- células
  if p_dados ? 'celulas' then
    n_ins := 0; n_upd := 0;
    for r in select * from jsonb_array_elements(p_dados -> 'celulas') loop
      v_eq := null;
      if nullif(r ->> 'equipe', '') is not null then
        select id into v_eq from fluxo_chassis.cal_equipes where nome = r ->> 'equipe';
        if v_eq is null then
          insert into fluxo_chassis.cal_equipes (nome) values (r ->> 'equipe') returning id into v_eq;
        end if;
      end if;
      select id into v_id from fluxo_chassis.cal_celulas where nome = r ->> 'nome';
      if v_id is null then
        insert into fluxo_chassis.cal_celulas (nome, equipe_id, cm_dia, cm_noite, tipo, ordem)
        values (r ->> 'nome', v_eq, nullif(r ->> 'cm_dia', ''), nullif(r ->> 'cm_noite', ''),
                coalesce(r ->> 'tipo', 'producao'), coalesce((r ->> 'ordem')::int, 0));
        n_ins := n_ins + 1;
      elsif v_subst then
        update fluxo_chassis.cal_celulas set equipe_id = v_eq, cm_dia = nullif(r ->> 'cm_dia', ''),
               cm_noite = nullif(r ->> 'cm_noite', ''), tipo = coalesce(r ->> 'tipo', tipo),
               ordem = coalesce((r ->> 'ordem')::int, ordem), ativo = true
         where id = v_id;
        n_upd := n_upd + 1;
      end if;
    end loop;
    v_res := v_res || jsonb_build_object('celulas', jsonb_build_object('novas', n_ins, 'atualizadas', n_upd));
  end if;

  -- colaboradores (chave: nome)
  if p_dados ? 'colaboradores' then
    n_ins := 0; n_upd := 0;
    for r in select * from jsonb_array_elements(p_dados -> 'colaboradores') loop
      v_cel := null;
      if nullif(r ->> 'celula', '') is not null then
        select id into v_cel from fluxo_chassis.cal_celulas where nome = r ->> 'celula';
        if v_cel is null then
          insert into fluxo_chassis.cal_celulas (nome, tipo, ordem)
          values (r ->> 'celula', case when upper(r ->> 'celula') = 'INDIRETOS' then 'indiretos'
                                       when upper(r ->> 'celula') = 'DECK' then 'deck' else 'producao' end, 999)
          returning id into v_cel;
        end if;
      end if;
      select id into v_id from fluxo_chassis.cal_colaboradores where upper(btrim(nome)) = upper(btrim(r ->> 'nome'));
      if v_id is null then
        insert into fluxo_chassis.cal_colaboradores (nome, celula_id, posto_funcao, turno, ativo, horas_liquidas, obs)
        values (btrim(r ->> 'nome'), v_cel, nullif(r ->> 'posto_funcao', ''), coalesce(r ->> 'turno', 'DIA'),
                coalesce((r ->> 'ativo')::boolean, true), (r ->> 'horas_liquidas')::numeric, nullif(r ->> 'obs', ''));
        n_ins := n_ins + 1;
      elsif v_subst then
        update fluxo_chassis.cal_colaboradores set celula_id = v_cel, posto_funcao = nullif(r ->> 'posto_funcao', ''),
               turno = coalesce(r ->> 'turno', turno), ativo = coalesce((r ->> 'ativo')::boolean, true),
               horas_liquidas = (r ->> 'horas_liquidas')::numeric, obs = nullif(r ->> 'obs', '')
         where id = v_id;
        n_upd := n_upd + 1;
      end if;
    end loop;
    n_fora := 0;
    if v_subst then
      update fluxo_chassis.cal_colaboradores c set ativo = false
       where c.ativo and not exists (select 1 from jsonb_array_elements(p_dados -> 'colaboradores') x
                                      where upper(btrim(x ->> 'nome')) = upper(btrim(c.nome)));
      get diagnostics n_fora = row_count;
    end if;
    v_res := v_res || jsonb_build_object('colaboradores', jsonb_build_object('novos', n_ins, 'atualizados', n_upd, 'desativados', n_fora));
  end if;

  -- postos (chave: célula + etapa + nome)
  if p_dados ? 'postos' then
    n_ins := 0; n_upd := 0;
    for r in select * from jsonb_array_elements(p_dados -> 'postos') loop
      select id into v_cel from fluxo_chassis.cal_celulas where nome = r ->> 'celula';
      if v_cel is null then
        insert into fluxo_chassis.cal_celulas (nome, ordem) values (r ->> 'celula', 999) returning id into v_cel;
      end if;
      select id into v_id from fluxo_chassis.cal_postos where celula_id = v_cel and etapa = r ->> 'etapa' and nome = r ->> 'nome';
      if v_id is null then
        insert into fluxo_chassis.cal_postos (celula_id, etapa, nome, so_faz, nao_faz, ativo, obs, ordem)
        values (v_cel, r ->> 'etapa', r ->> 'nome',
                coalesce((select array_agg(x) from jsonb_array_elements_text(r -> 'so_faz') x), '{}'),
                coalesce((select array_agg(x) from jsonb_array_elements_text(r -> 'nao_faz') x), '{}'),
                coalesce((r ->> 'ativo')::boolean, true), nullif(r ->> 'obs', ''), coalesce((r ->> 'ordem')::int, 0));
        n_ins := n_ins + 1;
      elsif v_subst then
        update fluxo_chassis.cal_postos set
          so_faz  = coalesce((select array_agg(x) from jsonb_array_elements_text(r -> 'so_faz') x), '{}'),
          nao_faz = coalesce((select array_agg(x) from jsonb_array_elements_text(r -> 'nao_faz') x), '{}'),
          ativo = coalesce((r ->> 'ativo')::boolean, true), obs = nullif(r ->> 'obs', ''),
          ordem = coalesce((r ->> 'ordem')::int, ordem)
         where id = v_id;
        n_upd := n_upd + 1;
      end if;
    end loop;
    n_fora := 0;
    if v_subst then
      update fluxo_chassis.cal_postos p set ativo = false
       where p.ativo and not exists (
         select 1 from jsonb_array_elements(p_dados -> 'postos') x
          join fluxo_chassis.cal_celulas c on c.nome = x ->> 'celula'
         where c.id = p.celula_id and x ->> 'etapa' = p.etapa and x ->> 'nome' = p.nome);
      get diagnostics n_fora = row_count;
    end if;
    v_res := v_res || jsonb_build_object('postos', jsonb_build_object('novos', n_ins, 'atualizados', n_upd, 'desativados', n_fora));
  end if;

  -- tempo padrão (planilha é a referência; o que sumiu fica inativo)
  if p_dados ? 'tempo_padrao' then
    n_ins := 0;
    for r in select * from jsonb_array_elements(p_dados -> 'tempo_padrao') loop
      select id into v_cel from fluxo_chassis.cal_celulas where nome = r ->> 'celula';
      if v_cel is null then
        insert into fluxo_chassis.cal_celulas (nome, ordem) values (r ->> 'celula', 999) returning id into v_cel;
      end if;
      v_eq := null;  -- reaproveitada: célula da mão de obra
      if nullif(r ->> 'celula_mao_obra', '') is not null and r ->> 'celula_mao_obra' <> r ->> 'celula' then
        select id into v_eq from fluxo_chassis.cal_celulas where nome = r ->> 'celula_mao_obra';
        if v_eq is null then
          insert into fluxo_chassis.cal_celulas (nome, ordem) values (r ->> 'celula_mao_obra', 999) returning id into v_eq;
        end if;
      end if;
      insert into fluxo_chassis.cal_tempo_padrao (celula_id, peca, modelo, etapa, operacao, tipo, minutos, celula_mao_obra_id, ativo)
      values (v_cel, r ->> 'peca', r ->> 'modelo', (r ->> 'etapa')::int, r ->> 'operacao',
              coalesce(nullif(r ->> 'tipo', ''), 'OUTRO'), (r ->> 'minutos')::numeric, v_eq, true)
      on conflict (celula_id, peca, modelo, etapa) do update
        set operacao = excluded.operacao, tipo = excluded.tipo, minutos = excluded.minutos,
            celula_mao_obra_id = excluded.celula_mao_obra_id, ativo = true
        where (fluxo_chassis.cal_tempo_padrao.operacao, fluxo_chassis.cal_tempo_padrao.tipo,
               fluxo_chassis.cal_tempo_padrao.minutos, fluxo_chassis.cal_tempo_padrao.celula_mao_obra_id,
               fluxo_chassis.cal_tempo_padrao.ativo)
              is distinct from (excluded.operacao, excluded.tipo, excluded.minutos, excluded.celula_mao_obra_id, true);
      n_ins := n_ins + 1;
    end loop;
    update fluxo_chassis.cal_tempo_padrao t set ativo = false
     where t.ativo and not exists (
       select 1 from jsonb_array_elements(p_dados -> 'tempo_padrao') x
        join fluxo_chassis.cal_celulas c on c.nome = x ->> 'celula'
       where c.id = t.celula_id and x ->> 'peca' = t.peca and x ->> 'modelo' = t.modelo and (x ->> 'etapa')::int = t.etapa);
    get diagnostics n_fora = row_count;
    v_res := v_res || jsonb_build_object('tempo_padrao', jsonb_build_object('linhas', n_ins, 'desativadas', n_fora));
  end if;

  -- tripa (chave: série). Só mexe nas famílias de máquina que vieram na planilha.
  if p_dados ? 'tripa' then
    select coalesce(array_agg(distinct x ->> 'familia'), '{}') into v_familias
      from jsonb_array_elements(p_dados -> 'tripa') x;
    with dados as (
      select distinct on (btrim(x ->> 'serie'))
             btrim(x ->> 'serie') as serie, btrim(x ->> 'modelo') as modelo, x ->> 'familia' as familia,
             nullif(x ->> 'line_on', '')::date as line_on, nullif(x ->> 'line_on_replanejado', '')::date as replan
        from jsonb_array_elements(p_dados -> 'tripa') x
       where nullif(btrim(x ->> 'serie'), '') is not null and nullif(btrim(x ->> 'modelo'), '') is not null
       order by btrim(x ->> 'serie')
    ), novos as (
      insert into fluxo_chassis.series (serie, modelo, line_on, line_on_replanejado, familia_maquina, na_tripa, tripa_atualizada_em)
      select d.serie, d.modelo, d.line_on, d.replan, d.familia, true, now() from dados d
       where not exists (select 1 from fluxo_chassis.series s where s.serie = d.serie)
      returning 1
    )
    select count(*) into n_ins from novos;

    with dados as (
      select distinct on (btrim(x ->> 'serie'))
             btrim(x ->> 'serie') as serie, btrim(x ->> 'modelo') as modelo, x ->> 'familia' as familia,
             nullif(x ->> 'line_on', '')::date as line_on, nullif(x ->> 'line_on_replanejado', '')::date as replan
        from jsonb_array_elements(p_dados -> 'tripa') x
       where nullif(btrim(x ->> 'serie'), '') is not null and nullif(btrim(x ->> 'modelo'), '') is not null
       order by btrim(x ->> 'serie')
    )
    select count(*) filter (where s.modelo is distinct from d.modelo) into n_mod
      from dados d join fluxo_chassis.series s on s.serie = d.serie;

    with dados as (
      select distinct on (btrim(x ->> 'serie'))
             btrim(x ->> 'serie') as serie, btrim(x ->> 'modelo') as modelo, x ->> 'familia' as familia,
             nullif(x ->> 'line_on', '')::date as line_on, nullif(x ->> 'line_on_replanejado', '')::date as replan
        from jsonb_array_elements(p_dados -> 'tripa') x
       where nullif(btrim(x ->> 'serie'), '') is not null and nullif(btrim(x ->> 'modelo'), '') is not null
       order by btrim(x ->> 'serie')
    ), upd as (
      update fluxo_chassis.series s
         set modelo = d.modelo, line_on = d.line_on, line_on_replanejado = d.replan,
             familia_maquina = d.familia, na_tripa = true, tripa_atualizada_em = now()
        from dados d
       where s.serie = d.serie
         and (s.modelo, s.line_on, s.line_on_replanejado, s.familia_maquina, s.na_tripa)
             is distinct from (d.modelo, d.line_on, d.replan, d.familia, true)
         and s.tripa_atualizada_em is distinct from now()      -- não conta as recém-inseridas
      returning 1
    )
    select count(*) into n_upd from upd;

    with fora as (
      update fluxo_chassis.series s set na_tripa = false, tripa_atualizada_em = now()
       where s.na_tripa
         and s.familia_maquina = any (v_familias)
         and not exists (select 1 from jsonb_array_elements(p_dados -> 'tripa') x where btrim(x ->> 'serie') = s.serie)
      returning 1
    )
    select count(*) into n_fora from fora;

    select coalesce(jsonb_agg(distinct s.modelo order by s.modelo), '[]'::jsonb) into v_sem_tempo
      from fluxo_chassis.series s
     where s.na_tripa
       and not exists (select 1 from fluxo_chassis.cal_tempo_padrao t where t.modelo = s.modelo and t.ativo);

    v_res := v_res || jsonb_build_object('tripa', jsonb_build_object(
      'novas', n_ins, 'atualizadas', n_upd, 'fora_da_tripa', n_fora, 'modelo_trocado', n_mod,
      'modelos_sem_tempo', v_sem_tempo));
  end if;

  perform fluxo_chassis._auditar_ator('IMPORTACAO_PLANILHA', left(v_res::text, 1000));
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- 6b. Fim de semana / feriado programado (ex.: atender line-on de segunda)
--     Dia fora do calendário só conta capacidade para as células e o turno programados.
-- ---------------------------------------------------------------------
create table if not exists fluxo_chassis.cal_dias_extras (
  id         uuid primary key default gen_random_uuid(),
  data       date not null,
  turno      text check (turno in ('DIA', 'NOITE')),          -- null = dia e noite
  celulas    uuid[] not null default '{}',                    -- vazio = todas as células
  motivo     text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists cal_dias_extras_uq on fluxo_chassis.cal_dias_extras (data, coalesce(turno, 'AMBOS'));

create or replace function fluxo_chassis._cal_trg_dia_extra()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_cal_dia_extra on fluxo_chassis.cal_dias_extras;
create trigger trg_cal_dia_extra before insert or update on fluxo_chassis.cal_dias_extras
  for each row execute function fluxo_chassis._cal_trg_dia_extra();
drop trigger if exists trg_auditar on fluxo_chassis.cal_dias_extras;
create trigger trg_auditar after insert or update or delete on fluxo_chassis.cal_dias_extras
  for each row execute function fluxo_chassis._trg_auditar();

alter table fluxo_chassis.cal_dias_extras enable row level security;
drop policy if exists cal_dias_extras_sel on fluxo_chassis.cal_dias_extras;
drop policy if exists cal_dias_extras_ins on fluxo_chassis.cal_dias_extras;
drop policy if exists cal_dias_extras_upd on fluxo_chassis.cal_dias_extras;
drop policy if exists cal_dias_extras_del on fluxo_chassis.cal_dias_extras;
create policy cal_dias_extras_sel on fluxo_chassis.cal_dias_extras for select to authenticated using ((select fluxo_chassis._pode_ler()));
create policy cal_dias_extras_ins on fluxo_chassis.cal_dias_extras for insert to authenticated with check ((select fluxo_chassis._eh_admin()));
create policy cal_dias_extras_upd on fluxo_chassis.cal_dias_extras for update to authenticated using ((select fluxo_chassis._eh_admin())) with check ((select fluxo_chassis._eh_admin()));
create policy cal_dias_extras_del on fluxo_chassis.cal_dias_extras for delete to authenticated using ((select fluxo_chassis._eh_admin()));
grant select, insert, update, delete on fluxo_chassis.cal_dias_extras to authenticated;
grant all on fluxo_chassis.cal_dias_extras to service_role;
revoke all on function fluxo_chassis._cal_trg_dia_extra() from public, anon;

-- ---------------------------------------------------------------------
-- 7. Grants
-- ---------------------------------------------------------------------
grant select, insert, update, delete on
  fluxo_chassis.cal_equipes, fluxo_chassis.cal_celulas, fluxo_chassis.cal_colaboradores,
  fluxo_chassis.cal_postos, fluxo_chassis.cal_tempo_padrao,
  fluxo_chassis.cal_apontamentos, fluxo_chassis.cal_paradas, fluxo_chassis.cal_presencas
  to authenticated;
grant select, update on fluxo_chassis.cal_config to authenticated;
grant all on
  fluxo_chassis.cal_config, fluxo_chassis.cal_equipes, fluxo_chassis.cal_celulas, fluxo_chassis.cal_colaboradores,
  fluxo_chassis.cal_postos, fluxo_chassis.cal_tempo_padrao,
  fluxo_chassis.cal_apontamentos, fluxo_chassis.cal_paradas, fluxo_chassis.cal_presencas
  to service_role;

revoke all on function fluxo_chassis._cal_turno(timestamptz), fluxo_chassis._cal_trg_apontamento(),
  fluxo_chassis._cal_trg_parada(), fluxo_chassis._cal_trg_presenca(),
  fluxo_chassis.cal_meu_acesso(), fluxo_chassis.cal_importar(jsonb, text),
  fluxo_chassis._cal_pode_apagar(uuid, timestamptz)
  from public, anon;
grant execute on function fluxo_chassis.cal_meu_acesso(), fluxo_chassis.cal_importar(jsonb, text),
  fluxo_chassis._cal_pode_apagar(uuid, timestamptz)
  to authenticated;
grant execute on all functions in schema fluxo_chassis to service_role;

-- ---------------------------------------------------------------------
-- 8. Tempo real
-- ---------------------------------------------------------------------
do $rt$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['cal_apontamentos', 'cal_paradas', 'cal_presencas', 'cal_colaboradores', 'cal_dias_extras',
                             'cal_postos', 'cal_celulas', 'series'] loop
      if not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'fluxo_chassis' and tablename = t) then
        execute format('alter publication supabase_realtime add table fluxo_chassis.%I', t);
      end if;
    end loop;
  end if;
end $rt$;

-- ---------------------------------------------------------------------
-- 9. Seed mínimo
-- ---------------------------------------------------------------------
insert into fluxo_chassis.cal_config (id) values (true) on conflict (id) do nothing;

notify pgrst, 'reload schema';

commit;
