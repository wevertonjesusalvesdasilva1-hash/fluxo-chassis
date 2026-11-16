-- =====================================================================
-- schema_fluxo_chassis.sql
-- Backend (PostgreSQL 17 / Supabase) do app "Produção" (controle de
-- produção de chassis), recriado por engenharia reversa ESTÁTICA do
-- front-end compilado (app.js) e da documentação (docs.txt).
--
-- Tudo vive no schema `fluxo_chassis`. Nada é criado em `public`.
-- O front deve usar supabase-js com  db: { schema: 'fluxo_chassis' }.
-- Idempotente (create ... if not exists / create or replace / drop ... if
-- exists) e pensado para rodar dentro de UMA transação (begin/commit).
--
-- PROJETO COMPARTILHADO: este script NÃO cria trigger em auth.users, NÃO
-- altera a estrutura de auth.* e NÃO mexe em tabelas de outros schemas.
-- Usuários sem linha em fluxo_chassis.perfis não enxergam nada.
-- Únicas escritas em linhas de auth.* (sempre de usuários que TÊM perfil):
--   * admin_criar_usuario: insert em auth.users + auth.identities
--   * trocar_minha_senha / admin_redefinir_senha: update encrypted_password
--   * desativar/reativar conta (trigger em perfis): banned_until e delete
--     de auth.sessions do usuário
--   * admin_redefinir_mfa: delete de auth.mfa_factors do usuário
--   * admin_anonimizar_usuario: limpa e-mail/identidades do usuário
-- ---------------------------------------------------------------------
-- RISCOS CONHECIDOS
--  1) admin_criar_usuario escreve direto em auth.users/auth.identities
--     (o app original cria usuário por RPC). Depende do formato interno do
--     GoTrue; uma versão futura do Auth pode exigir colunas novas. A senha
--     temporária aleatória é devolvida ao admin em texto (única vez).
--  2) Anonimizar apaga e-mail/identidade em auth.users: se o MESMO usuário
--     também usa outro app do projeto, ele perde o login lá.
--  3) Não há como impedir pelo banco que o GoTrue troque senha por
--     /recover ou /user sem passar por trocar_minha_senha (exigiria trigger
--     em auth.users, proibido aqui). Mitigar no painel do Supabase:
--     desligar "Allow new users to sign up" (cadastro aberto) e os e-mails
--     de recuperação, para este projeto/app.
--  4) Funções auxiliares usadas pelas policies (_pode_ler, _pode_escrever,
--     _eh_admin, _perfil_ativo) precisam de EXECUTE para `authenticated`
--     (policies são avaliadas com o papel de quem consulta). Elas só
--     respondem sobre o PRÓPRIO usuário e são inofensivas via RPC.
--  5) registrar_falha_login é chamável por `anon` (é chamada após login
--     recusado, ainda sem sessão). Tem limite de volume (120/min no total)
--     para não inflar a auditoria.
-- ---------------------------------------------------------------------
-- DÚVIDAS / SUPOSIÇÕES (o bundle não confirma o formato exato)
--  D1. Tipo dos ids (familias, etapas, series, ordens, tempos_padrao): uuid
--      (o front concatena ordem_id+etapa_id como chave React e usa "" como
--      id vazio). Se forem bigint, trocar os tipos e excluir_series(ids).
--  D2. vw_plano_processos: o bundle só lê. Colunas deduzidas dos usos:
--      ordem_id, etapa_id, familia_id, familia, serie, modelo, line_on,
--      prioridade, processo, responsavel, dias_antes, data_plano, real_em,
--      concluido, situacao ('CONCLUÍDO'|'VENCIDO'|'PENDENTE'), nota.
--      data_plano = dia de plano_em (fuso America/Sao_Paulo), ou, sem plano
--      digitado, line_on / entrada_planejada. dias_antes = line_on -
--      data_plano. (O plano "calculado" é feito no navegador, não no banco.)
--  D3. meu_acesso devolve UM objeto jsonb com: existe, ativo, papel, nome,
--      email, user_id, exigir_mfa, mfa_obrigatorio, mfa, trocar_senha,
--      senha_temporaria, senha_expirada, senha_alterada_em,
--      dias_validade_senha, minutos_inatividade, dias_lembrar_dispositivo, aal.
--  D4. usar_dispositivo devolve texto: 'ok' | 'ip_diferente' |
--      'navegador_diferente' | 'invalido' | 'erro' (o front só compara os 3
--      primeiros). A sessão confiável fica em sessoes_confiaveis (docs).
--  D5. admin_criar_usuario e admin_redefinir_senha devolvem a senha
--      temporária como texto puro (o front mostra o retorno em <code>).
--  D6. config_seguranca é lida por TODO perfil ativo mesmo antes do 2º fator
--      (o gate de login lê dias_lembrar_dispositivo antes do aal2). Por isso
--      a policy de SELECT dela não exige MFA. Gravação: só admin com MFA.
--  D7. Dados de produção, perfis etc. ficam bloqueados enquanto a senha for
--      temporária ou vencida (o front já força a troca antes de mostrar o
--      app). Para relaxar, editar _papel().
--  D8. Realtime: o front escuta postgres_changes com schema:'public'. Para
--      funcionar é preciso trocar para schema:'fluxo_chassis' (as tabelas
--      são adicionadas à publicação supabase_realtime no fim deste script).
--  D9. A auditoria registra LOGIN no servidor (meu_acesso, 1x por sessão),
--      pois o front não chama registrar_evento('LOGIN'). Ações aceitas por
--      registrar_evento: LOGOUT, LOGOUT_INATIVIDADE, MFA_ATIVADO, MFA_FALHA,
--      EXPORTACAO.
--  D10. Anonimização: a auditoria é imutável, exceto por esta rotina
--      controlada, que só troca usuario_email do titular por um marcador.
--  D11. Colunas extras (nullable/default) mantidas por segurança:
--      familias.ativo, ordens.acao, apontamentos.updated_by, perfis.* de
--      controle. etapas.operadores_t3 existe (o front testa 'operadores_t3'
--      in etapa).
--  D12. Alertas e revisões gravam resolvido_por / feito_por como e-mail
--      (o front exibe o texto direto).
--  D13. Não desativar automaticamente o ÚLTIMO administrador ativo (evita
--      bloquear o sistema); ele fica registrado como pulado.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Extensões e schema
-- ---------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;
create schema if not exists fluxo_chassis;

-- ---------------------------------------------------------------------
-- 1. Tabelas de configuração (singletons)
-- ---------------------------------------------------------------------
create table if not exists fluxo_chassis.config_seguranca (
  id                       boolean primary key default true check (id),
  exigir_mfa               boolean not null default false,
  dias_validade_senha      integer not null default 30  check (dias_validade_senha between 0 and 365),
  minutos_inatividade      integer not null default 10  check (minutos_inatividade between 0 and 480),
  dias_lembrar_dispositivo integer not null default 30  check (dias_lembrar_dispositivo between 0 and 90),
  dias_desativar_inativo   integer not null default 90  check (dias_desativar_inativo between 0 and 365),
  dias_arquivar            integer not null default 120 check (dias_arquivar between 0 and 730),
  dias_reter_auditoria     integer not null default 365 check (dias_reter_auditoria between 180 and 3650),
  updated_at               timestamptz not null default now()
);

create table if not exists fluxo_chassis.config_producao (
  id         boolean primary key default true check (id),
  turnos     jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. Perfis e segurança de contas
-- ---------------------------------------------------------------------
create table if not exists fluxo_chassis.perfis (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  email             text not null,
  nome              text not null,
  papel             text not null default 'leitura' check (papel in ('leitura', 'lider', 'admin')),
  ativo             boolean not null default true,
  mfa_obrigatorio   boolean not null default true,
  senha_temporaria  boolean not null default false,
  senha_alterada_em timestamptz,
  senha_expira_em   timestamptz,           -- usado para expirar à força (expirar todas)
  ultimo_acesso     timestamptz,
  ultimo_session_id uuid,
  reativado_em      timestamptz,
  desativado_em     timestamptz,
  desativado_motivo text,
  arquivada_em      timestamptz,
  anonimizada_em    timestamptz,
  criado_por        uuid,
  criado_em         timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists perfis_email_uq
  on fluxo_chassis.perfis (lower(email)) where anonimizada_em is null;

create table if not exists fluxo_chassis.senha_historico (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references fluxo_chassis.perfis (user_id) on delete cascade,
  senha_hash text not null,
  criado_em  timestamptz not null default now()
);
create index if not exists senha_historico_user_idx
  on fluxo_chassis.senha_historico (user_id, criado_em desc);

create table if not exists fluxo_chassis.dispositivos (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references fluxo_chassis.perfis (user_id) on delete cascade,
  token_hash      text not null,           -- sha256 hex do token guardado no navegador
  nome            text,
  ip              text,
  user_agent_hash text,
  criado_em       timestamptz not null default now(),
  ultimo_uso      timestamptz,
  expira_em       timestamptz not null,
  revogado_em     timestamptz,
  unique (user_id, token_hash)
);

create table if not exists fluxo_chassis.sessoes_confiaveis (
  session_id     uuid primary key,         -- claim session_id do JWT (auth.sessions.id)
  user_id        uuid not null references fluxo_chassis.perfis (user_id) on delete cascade,
  dispositivo_id uuid not null references fluxo_chassis.dispositivos (id) on delete cascade,
  criado_em      timestamptz not null default now()
);

create table if not exists fluxo_chassis.alertas (
  id           bigint generated always as identity primary key,
  tipo         text not null check (tipo in ('LOGIN_FALHAS', 'NOVO_ADMIN', 'MFA_REDEFINIDO', 'SENHAS_EXPIRADAS')),
  mensagem     text not null,
  dados        jsonb,
  em           timestamptz not null default now(),
  resolvido_em timestamptz,
  resolvido_por text
);
create index if not exists alertas_em_idx on fluxo_chassis.alertas (em desc);

create table if not exists fluxo_chassis.revisoes (
  id        bigint generated always as identity primary key,
  tipo      text not null check (tipo in ('acessos', 'vulnerabilidades')),
  nota      text,
  feito_em  timestamptz not null default now(),
  feito_por text
);
create index if not exists revisoes_feito_em_idx on fluxo_chassis.revisoes (feito_em desc);

create table if not exists fluxo_chassis.auditoria (
  id            bigint generated always as identity primary key,
  em            timestamptz not null default now(),
  user_id       uuid,                       -- sem FK de propósito (a trilha sobrevive à conta)
  usuario_email text,
  acao          text not null,
  tabela        text,
  registro_id   text,
  antes         jsonb,
  depois        jsonb,
  detalhe       text,
  ip            text
);
create index if not exists auditoria_em_idx       on fluxo_chassis.auditoria (em desc);
create index if not exists auditoria_acao_idx     on fluxo_chassis.auditoria (acao, em desc);
create index if not exists auditoria_user_idx     on fluxo_chassis.auditoria (user_id);
create index if not exists auditoria_registro_idx on fluxo_chassis.auditoria (registro_id);
create index if not exists auditoria_email_idx    on fluxo_chassis.auditoria (lower(usuario_email));

-- ---------------------------------------------------------------------
-- 3. Dados de produção
-- ---------------------------------------------------------------------
create table if not exists fluxo_chassis.familias (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null unique,       -- T.FRAME, MAIN FRAME...
  ordem          integer not null default 0,
  lider_dia      text,
  lider_noite    text,
  resp_material  text,
  ativo          boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists fluxo_chassis.responsaveis (
  nome  text primary key,                    -- o front faz upsert por nome
  ordem integer not null default 0
);

create table if not exists fluxo_chassis.etapas (
  id             uuid primary key default gen_random_uuid(),
  familia_id     uuid not null references fluxo_chassis.familias (id) on delete cascade,
  tipo           text not null check (tipo in ('peca', 'processo')),
  nome           text not null,
  ordem          integer not null default 0,
  ativo          boolean not null default true,
  responsavel    text,
  operadores_t1  integer check (operadores_t1 is null or operadores_t1 >= 0),
  operadores_t2  integer check (operadores_t2 is null or operadores_t2 >= 0),
  operadores_t3  integer check (operadores_t3 is null or operadores_t3 >= 0),
  horas_padrao   numeric(8, 2) check (horas_padrao is null or horas_padrao >= 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists etapas_familia_idx on fluxo_chassis.etapas (familia_id, ordem);

create table if not exists fluxo_chassis.tempos_padrao (
  id         uuid primary key default gen_random_uuid(),
  familia_id uuid not null references fluxo_chassis.familias (id) on delete cascade,
  etapa_id   uuid not null references fluxo_chassis.etapas (id) on delete cascade,
  modelo     text not null,
  horas      numeric(8, 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (etapa_id, modelo)
);
create index if not exists tempos_padrao_familia_idx on fluxo_chassis.tempos_padrao (familia_id);

create table if not exists fluxo_chassis.series (
  id                uuid primary key default gen_random_uuid(),
  serie             text not null unique,
  modelo            text not null,
  entrada_planejada date,
  line_on           date,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists series_line_on_idx on fluxo_chassis.series (line_on, serie);

create table if not exists fluxo_chassis.ordens (
  id               uuid primary key default gen_random_uuid(),
  serie_id         uuid not null references fluxo_chassis.series (id) on delete cascade,
  familia_id       uuid not null references fluxo_chassis.familias (id) on delete cascade,
  prioridade       smallint not null default 3 check (prioridade between 1 and 3),
  start_em         timestamptz,
  pend1            text,
  pend1_resp       text,
  pend1_prazo      date,
  pend2            text,
  pend2_resp       text,
  pend2_prazo      date,
  motivo           text,
  acao             text,
  replanejamentos  integer not null default 0,
  inicio_original  timestamptz,
  replanejado_em   timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (serie_id, familia_id)             -- onConflict: 'serie_id,familia_id'
);
create index if not exists ordens_familia_idx on fluxo_chassis.ordens (familia_id);

create table if not exists fluxo_chassis.apontamentos (
  ordem_id   uuid not null references fluxo_chassis.ordens (id) on delete cascade,
  etapa_id   uuid not null references fluxo_chassis.etapas (id) on delete cascade,
  plano_em   timestamptz,
  plano_ok   boolean not null default false,
  real_em    timestamptz,
  real_ok    boolean not null default false,
  nota       text,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (ordem_id, etapa_id)          -- upsert/match por (ordem_id, etapa_id)
);
create index if not exists apontamentos_etapa_idx on fluxo_chassis.apontamentos (etapa_id);

-- ---------------------------------------------------------------------
-- 4. Funções internas (helpers). Todas security definer + search_path vazio
-- ---------------------------------------------------------------------
create or replace function fluxo_chassis._cfg()
returns fluxo_chassis.config_seguranca
language sql stable security definer set search_path = ''
as $$ select c from fluxo_chassis.config_seguranca c limit 1 $$;

create or replace function fluxo_chassis._hdr(p_nome text)
returns text
language plpgsql stable set search_path = ''
as $$
declare v json;
begin
  v := nullif(current_setting('request.headers', true), '')::json;
  return v ->> p_nome;
exception when others then
  return null;
end $$;

create or replace function fluxo_chassis._ip()
returns text
language sql stable set search_path = ''
as $$
  select nullif(btrim(split_part(coalesce(fluxo_chassis._hdr('x-forwarded-for'), fluxo_chassis._hdr('cf-connecting-ip'), ''), ',', 1)), '')
$$;

-- hash do navegador tolerante a atualização de versão (remove números)
create or replace function fluxo_chassis._ua_hash()
returns text
language sql stable set search_path = ''
as $$
  select encode(sha256(convert_to(regexp_replace(coalesce(fluxo_chassis._hdr('user-agent'), ''), '[0-9._]+', '', 'g'), 'UTF8')), 'hex')
$$;

create or replace function fluxo_chassis._session_id()
returns uuid
language plpgsql stable set search_path = ''
as $$
begin
  return nullif(auth.jwt() ->> 'session_id', '')::uuid;
exception when others then
  return null;
end $$;

create or replace function fluxo_chassis._senha_expirada(p_expira timestamptz, p_alterada timestamptz, p_dias integer)
returns boolean
language sql stable set search_path = ''
as $$
  select coalesce(p_expira <= now(), false)
      or (coalesce(p_dias, 0) > 0 and p_alterada is not null
          and p_alterada + make_interval(days => p_dias) <= now())
$$;

-- Sessão passou pelo 2º fator? (aal2 ou dispositivo confiável válido)
create or replace function fluxo_chassis._sessao_forte(p_user uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare v_sess uuid;
begin
  if coalesce(auth.jwt() ->> 'aal', '') = 'aal2' then
    return true;
  end if;
  v_sess := fluxo_chassis._session_id();
  if v_sess is null then
    return false;
  end if;
  return exists (
    select 1
    from fluxo_chassis.sessoes_confiaveis sc
    join fluxo_chassis.dispositivos d on d.id = sc.dispositivo_id
    where sc.session_id = v_sess
      and sc.user_id = p_user
      and d.user_id = p_user
      and d.revogado_em is null
      and d.expira_em > now()
  );
end $$;

-- Exigência de MFA: obrigatório no perfil, ligado para todos, ou já cadastrado
create or replace function fluxo_chassis._mfa_ok(p_user uuid, p_obrigatorio boolean, p_global boolean)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare v_exige boolean;
begin
  v_exige := coalesce(p_obrigatorio, false) or coalesce(p_global, false)
             or exists (select 1 from auth.mfa_factors f
                        where f.user_id = p_user and f.status = 'verified');
  if not v_exige then
    return true;
  end if;
  return fluxo_chassis._sessao_forte(p_user);
end $$;

-- Papel da conta ativa, SEM exigir MFA nem senha em dia (uso: config_seguranca, gate de login)
create or replace function fluxo_chassis._papel_base()
returns text
language sql stable security definer set search_path = ''
as $$
  select p.papel
  from fluxo_chassis.perfis p
  where p.user_id = auth.uid()
    and p.ativo and p.arquivada_em is null and p.anonimizada_em is null
$$;

-- Papel efetivo: conta ativa + senha em dia + MFA satisfeito. Senão, null.
create or replace function fluxo_chassis._papel()
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  p fluxo_chassis.perfis;
  c fluxo_chassis.config_seguranca;
begin
  if v_uid is null then
    return null;
  end if;
  select * into p from fluxo_chassis.perfis x
   where x.user_id = v_uid and x.ativo and x.arquivada_em is null and x.anonimizada_em is null;
  if not found then
    return null;
  end if;
  c := fluxo_chassis._cfg();
  if p.senha_temporaria
     or fluxo_chassis._senha_expirada(p.senha_expira_em, p.senha_alterada_em, c.dias_validade_senha) then
    return null;
  end if;
  if not fluxo_chassis._mfa_ok(v_uid, p.mfa_obrigatorio, c.exigir_mfa) then
    return null;
  end if;
  return p.papel;
end $$;

create or replace function fluxo_chassis._perfil_ativo()  returns boolean language sql stable security definer set search_path = ''
as $$ select fluxo_chassis._papel_base() is not null $$;
create or replace function fluxo_chassis._pode_ler()      returns boolean language sql stable security definer set search_path = ''
as $$ select fluxo_chassis._papel() is not null $$;
create or replace function fluxo_chassis._pode_escrever() returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(fluxo_chassis._papel() in ('lider', 'admin'), false) $$;
create or replace function fluxo_chassis._eh_admin()      returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(fluxo_chassis._papel() = 'admin', false) $$;

-- Nomes públicos dos helpers de RLS (contrato com dados_producao.sql)
create or replace function fluxo_chassis.eh_ativo()  returns boolean language sql stable security definer set search_path = ''
as $$ select fluxo_chassis._pode_ler() $$;
create or replace function fluxo_chassis.eh_lider()  returns boolean language sql stable security definer set search_path = ''
as $$ select fluxo_chassis._pode_escrever() $$;   -- líder OU admin
create or replace function fluxo_chassis.eh_admin()  returns boolean language sql stable security definer set search_path = ''
as $$ select fluxo_chassis._eh_admin() $$;
create or replace function fluxo_chassis.mfa_ok()    returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select fluxo_chassis._mfa_ok(p.user_id, p.mfa_obrigatorio, (fluxo_chassis._cfg()).exigir_mfa)
                         from fluxo_chassis.perfis p where p.user_id = auth.uid()), false) $$;

create or replace function fluxo_chassis._exigir_admin()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not fluxo_chassis._eh_admin() then
    raise exception 'Acesso negado: apenas administradores.' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

-- E-mail de uma conta (perfis) ou do JWT
create or replace function fluxo_chassis._email_de(p_user uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.email from fluxo_chassis.perfis p where p.user_id = p_user),
                  case when p_user is not distinct from auth.uid() then auth.jwt() ->> 'email' end)
$$;

create or replace function fluxo_chassis._auditar(
  p_acao text, p_user uuid, p_email text, p_tabela text, p_registro text,
  p_antes jsonb, p_depois jsonb, p_detalhe text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into fluxo_chassis.auditoria (user_id, usuario_email, acao, tabela, registro_id, antes, depois, detalhe, ip)
  values (p_user, p_email, p_acao, p_tabela, p_registro, p_antes, p_depois, left(p_detalhe, 1000), fluxo_chassis._ip());
end $$;

-- Atalho: ação do usuário logado
create or replace function fluxo_chassis._auditar_ator(p_acao text, p_detalhe text default null, p_registro text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform fluxo_chassis._auditar(p_acao, auth.uid(), fluxo_chassis._email_de(auth.uid()), null, p_registro, null, null, p_detalhe);
end $$;

create or replace function fluxo_chassis._alertar(p_tipo text, p_mensagem text, p_dados jsonb default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into fluxo_chassis.alertas (tipo, mensagem, dados) values (p_tipo, p_mensagem, p_dados);
end $$;

-- Senha temporária aleatória (14 caracteres, atende a política)
create or replace function fluxo_chassis._gerar_senha()
returns text
language plpgsql volatile set search_path = ''
as $$
declare
  v_min text := 'abcdefghijkmnpqrstuvwxyz';
  v_mai text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_num text := '23456789';
  v_sim text := '@#$%&*+-=?';
  v_all text;
  v_b   bytea;
  v_res text;
  i     integer;
begin
  v_all := v_min || v_mai || v_num || v_sim;
  v_b   := extensions.gen_random_bytes(16);
  v_res := substr(v_mai, 1 + (get_byte(v_b, 0) % length(v_mai)), 1)
        || substr(v_min, 1 + (get_byte(v_b, 1) % length(v_min)), 1)
        || substr(v_num, 1 + (get_byte(v_b, 2) % length(v_num)), 1)
        || substr(v_sim, 1 + (get_byte(v_b, 3) % length(v_sim)), 1);
  for i in 4..13 loop
    v_res := v_res || substr(v_all, 1 + (get_byte(v_b, i) % length(v_all)), 1);
  end loop;
  -- embaralha (ordem por uuid aleatório criptográfico)
  select string_agg(ch, '' order by gen_random_uuid()) into v_res
  from regexp_split_to_table(v_res, '') as ch;
  return v_res;
end $$;

-- Política de senha: 8+, 3 de 4 tipos, sem espaços, sem nome/e-mail, sem sequências
create or replace function fluxo_chassis._validar_senha(p_senha text, p_email text, p_nome text)
returns void
language plpgsql immutable set search_path = ''
as $$
declare
  v_l    text := lower(coalesce(p_senha, ''));
  v_tipos integer;
  v_seq  text;
  v_tok  text;
  v_loc  text;
  i      integer;
begin
  if p_senha is null or length(p_senha) < 8 then
    raise exception 'A senha precisa ter pelo menos 8 caracteres.';
  end if;
  if p_senha ~ '\s' then
    raise exception 'A senha não pode ter espaços.';
  end if;
  v_tipos := (case when p_senha ~ '[a-z]' then 1 else 0 end)
           + (case when p_senha ~ '[A-Z]' then 1 else 0 end)
           + (case when p_senha ~ '[0-9]' then 1 else 0 end)
           + (case when p_senha ~ '[^a-zA-Z0-9]' then 1 else 0 end);
  if v_tipos < 3 then
    raise exception 'Use 3 tipos de caractere: minúscula, maiúscula, número ou símbolo.';
  end if;
  if p_senha ~ '(.)\1\1' then
    raise exception 'A senha não pode ter 3 caracteres iguais seguidos.';
  end if;
  foreach v_seq in array array['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'] loop
    for i in 1..(length(v_seq) - 3) loop
      if position(substr(v_seq, i, 4) in v_l) > 0 or position(reverse(substr(v_seq, i, 4)) in v_l) > 0 then
        raise exception 'A senha não pode ter sequências óbvias (ex.: 1234, abcd, qwer).';
      end if;
    end loop;
  end loop;
  foreach v_tok in array array['senha', 'password', 'komatsu'] loop
    if position(v_tok in v_l) > 0 then
      raise exception 'A senha é previsível demais.';
    end if;
  end loop;
  for v_tok in select t from regexp_split_to_table(lower(coalesce(p_nome, '')), '[^a-z0-9à-ú]+') as t loop
    if length(v_tok) >= 3 and position(v_tok in v_l) > 0 then
      raise exception 'A senha não pode conter seu nome.';
    end if;
  end loop;
  v_loc := split_part(lower(coalesce(p_email, '')), '@', 1);
  if length(v_loc) >= 3 and position(v_loc in v_l) > 0 then
    raise exception 'A senha não pode conter seu e-mail.';
  end if;
end $$;

-- Mantém o acesso do GoTrue em sincronia com perfis.ativo (ban + sessões)
create or replace function fluxo_chassis._sincronizar_auth(p_user uuid, p_ativo boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_ativo then
    update auth.users set banned_until = null where id = p_user;
  else
    update auth.users set banned_until = 'infinity'::timestamptz where id = p_user;
    delete from auth.sessions where user_id = p_user;
  end if;
end $$;

-- Revoga todos os dispositivos confiáveis de uma conta
create or replace function fluxo_chassis._revogar_dispositivos(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update fluxo_chassis.dispositivos set revogado_em = now()
   where user_id = p_user and revogado_em is null;
  delete from fluxo_chassis.sessoes_confiaveis where user_id = p_user;
end $$;

-- ---------------------------------------------------------------------
-- 5. Funções de trigger
-- ---------------------------------------------------------------------
create or replace function fluxo_chassis._trg_touch()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function fluxo_chassis._trg_apontamentos_autor()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

-- Replanejamento: contador, início original e data da última mudança do START
create or replace function fluxo_chassis._trg_ordens_replanejar()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  if old.start_em is not null and new.start_em is not null and new.start_em is distinct from old.start_em then
    new.replanejamentos := coalesce(old.replanejamentos, 0) + 1;
    new.inicio_original := coalesce(old.inicio_original, old.start_em);
    new.replanejado_em  := now();
  end if;
  return new;
end $$;

-- Auditoria genérica: usuário, antes/depois só dos campos alterados
create or replace function fluxo_chassis._trg_auditar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_ign    text[] := array['updated_at', 'updated_by', 'ultimo_acesso', 'ultimo_session_id', 'ultimo_uso', 'token_hash', 'user_agent_hash'];
  v_row    jsonb;
  v_old    jsonb;
  v_new    jsonb;
  v_antes  jsonb;
  v_depois jsonb;
  v_reg    text;
begin
  if tg_op = 'INSERT' then
    v_row := to_jsonb(new);
    v_depois := v_row - v_ign;
  elsif tg_op = 'DELETE' then
    v_row := to_jsonb(old);
    v_antes := v_row - v_ign;
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_row := v_new;
    select coalesce(jsonb_object_agg(n.key, o.value), '{}'::jsonb),
           coalesce(jsonb_object_agg(n.key, n.value), '{}'::jsonb)
      into v_antes, v_depois
      from jsonb_each(v_new - v_ign) as n
      left join jsonb_each(v_old - v_ign) as o on o.key = n.key
     where n.value is distinct from o.value;
    if v_depois = '{}'::jsonb then
      return new;                         -- nada relevante mudou
    end if;
  end if;

  if tg_table_name = 'apontamentos' then
    v_reg := (v_row ->> 'ordem_id') || '/' || (v_row ->> 'etapa_id');
  else
    v_reg := coalesce(v_row ->> 'id', v_row ->> 'user_id', v_row ->> 'nome');
  end if;

  insert into fluxo_chassis.auditoria (user_id, usuario_email, acao, tabela, registro_id, antes, depois, ip)
  values (auth.uid(), auth.jwt() ->> 'email', tg_op, tg_table_name, v_reg, v_antes, v_depois, fluxo_chassis._ip());

  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- Auditoria imutável (exceto manutenção controlada por GUC local à transação)
create or replace function fluxo_chassis._trg_auditoria_imutavel()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if coalesce(current_setting('fluxo_chassis.manutencao', true), '') = 'on' then
    if tg_op = 'TRUNCATE' then
      return null;
    end if;
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'A trilha de auditoria não pode ser alterada nem apagada.' using errcode = '42501';
end $$;

-- Perfis: alerta de novo administrador
create or replace function fluxo_chassis._trg_perfis_novo_admin()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.papel = 'admin' and (tg_op = 'INSERT' or old.papel is distinct from 'admin') then
    perform fluxo_chassis._alertar(
      'NOVO_ADMIN',
      'A conta ' || new.email || ' (' || new.nome || ') passou a ser administradora.',
      jsonb_build_object('user_id', new.user_id, 'email', new.email));
  end if;
  return new;
end $$;

-- Perfis: ativar/desativar reflete no Auth (ban + derruba sessões)
create or replace function fluxo_chassis._trg_perfis_sync_auth()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.ativo is distinct from old.ativo
     or (new.anonimizada_em is not null and old.anonimizada_em is null) then
    perform fluxo_chassis._sincronizar_auth(
      new.user_id, new.ativo and new.anonimizada_em is null);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 6. Triggers
-- ---------------------------------------------------------------------
do $trg$
declare t text;
begin
  -- updated_at
  foreach t in array array['familias', 'etapas', 'tempos_padrao', 'series', 'config_seguranca', 'config_producao', 'perfis'] loop
    execute format('drop trigger if exists trg_touch on fluxo_chassis.%I', t);
    execute format('create trigger trg_touch before update on fluxo_chassis.%I for each row execute function fluxo_chassis._trg_touch()', t);
  end loop;

  -- auditoria de alterações (produção + tabelas de segurança do ND do front)
  foreach t in array array['familias', 'etapas', 'series', 'ordens', 'apontamentos', 'tempos_padrao',
                           'responsaveis', 'config_producao', 'config_seguranca', 'perfis', 'dispositivos'] loop
    execute format('drop trigger if exists trg_auditar on fluxo_chassis.%I', t);
    execute format('create trigger trg_auditar after insert or update or delete on fluxo_chassis.%I for each row execute function fluxo_chassis._trg_auditar()', t);
  end loop;
end $trg$;

drop trigger if exists trg_apontamentos_autor on fluxo_chassis.apontamentos;
create trigger trg_apontamentos_autor before insert or update on fluxo_chassis.apontamentos
  for each row execute function fluxo_chassis._trg_apontamentos_autor();

drop trigger if exists trg_ordens_replanejar on fluxo_chassis.ordens;
create trigger trg_ordens_replanejar before update on fluxo_chassis.ordens
  for each row execute function fluxo_chassis._trg_ordens_replanejar();

drop trigger if exists trg_auditoria_imutavel on fluxo_chassis.auditoria;
create trigger trg_auditoria_imutavel before update or delete on fluxo_chassis.auditoria
  for each row execute function fluxo_chassis._trg_auditoria_imutavel();

drop trigger if exists trg_auditoria_imutavel_trunc on fluxo_chassis.auditoria;
create trigger trg_auditoria_imutavel_trunc before truncate on fluxo_chassis.auditoria
  for each statement execute function fluxo_chassis._trg_auditoria_imutavel();

drop trigger if exists trg_perfis_novo_admin on fluxo_chassis.perfis;
create trigger trg_perfis_novo_admin after insert or update of papel on fluxo_chassis.perfis
  for each row execute function fluxo_chassis._trg_perfis_novo_admin();

drop trigger if exists trg_perfis_sync_auth on fluxo_chassis.perfis;
create trigger trg_perfis_sync_auth after update of ativo, anonimizada_em on fluxo_chassis.perfis
  for each row execute function fluxo_chassis._trg_perfis_sync_auth();

-- ---------------------------------------------------------------------
-- 7. RLS: ligado em tudo, negado por padrão
-- ---------------------------------------------------------------------
do $rls$
declare t text;
begin
  foreach t in array array['config_seguranca', 'config_producao', 'perfis', 'senha_historico', 'dispositivos',
                           'sessoes_confiaveis', 'alertas', 'revisoes', 'auditoria',
                           'familias', 'responsaveis', 'etapas', 'tempos_padrao', 'series', 'ordens', 'apontamentos'] loop
    execute format('alter table fluxo_chassis.%I enable row level security', t);
  end loop;

  -- Produção: leitura para perfil ativo; gravação só líder/admin
  foreach t in array array['familias', 'etapas', 'series', 'ordens', 'apontamentos', 'tempos_padrao', 'responsaveis'] loop
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_sel', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_ins', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_upd', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_del', t);
    execute format('create policy %I on fluxo_chassis.%I for select to authenticated using ((select fluxo_chassis._pode_ler()))', t || '_sel', t);
    execute format('create policy %I on fluxo_chassis.%I for insert to authenticated with check ((select fluxo_chassis._pode_escrever()))', t || '_ins', t);
    execute format('create policy %I on fluxo_chassis.%I for update to authenticated using ((select fluxo_chassis._pode_escrever())) with check ((select fluxo_chassis._pode_escrever()))', t || '_upd', t);
    execute format('create policy %I on fluxo_chassis.%I for delete to authenticated using ((select fluxo_chassis._pode_escrever()))', t || '_del', t);
  end loop;
end $rls$;

-- config_producao: lê qualquer perfil ativo; atualiza líder/admin; sem insert/delete
drop policy if exists config_producao_sel on fluxo_chassis.config_producao;
drop policy if exists config_producao_upd on fluxo_chassis.config_producao;
create policy config_producao_sel on fluxo_chassis.config_producao for select to authenticated
  using ((select fluxo_chassis._pode_ler()));
create policy config_producao_upd on fluxo_chassis.config_producao for update to authenticated
  using ((select fluxo_chassis._pode_escrever())) with check ((select fluxo_chassis._pode_escrever()));

-- config_seguranca: leitura por conta ativa (gate de login, ver D6); escrita só admin
drop policy if exists config_seguranca_sel on fluxo_chassis.config_seguranca;
drop policy if exists config_seguranca_upd on fluxo_chassis.config_seguranca;
create policy config_seguranca_sel on fluxo_chassis.config_seguranca for select to authenticated
  using ((select fluxo_chassis._perfil_ativo()));
create policy config_seguranca_upd on fluxo_chassis.config_seguranca for update to authenticated
  using ((select fluxo_chassis._eh_admin())) with check ((select fluxo_chassis._eh_admin()));

-- perfis: admin vê todos; cada um vê o próprio. Sem gravação direta.
drop policy if exists perfis_sel on fluxo_chassis.perfis;
create policy perfis_sel on fluxo_chassis.perfis for select to authenticated
  using ((select fluxo_chassis._eh_admin())
         or (user_id = (select auth.uid()) and (select fluxo_chassis._pode_ler())));

-- dispositivos: o dono vê os seus; admin vê todos. Sem gravação direta.
drop policy if exists dispositivos_sel on fluxo_chassis.dispositivos;
create policy dispositivos_sel on fluxo_chassis.dispositivos for select to authenticated
  using ((select fluxo_chassis._eh_admin())
         or (user_id = (select auth.uid()) and (select fluxo_chassis._pode_ler())));

-- alertas, revisoes, auditoria: só admin lê; ninguém grava direto
drop policy if exists alertas_sel on fluxo_chassis.alertas;
create policy alertas_sel on fluxo_chassis.alertas for select to authenticated
  using ((select fluxo_chassis._eh_admin()));
drop policy if exists revisoes_sel on fluxo_chassis.revisoes;
create policy revisoes_sel on fluxo_chassis.revisoes for select to authenticated
  using ((select fluxo_chassis._eh_admin()));
drop policy if exists auditoria_sel on fluxo_chassis.auditoria;
create policy auditoria_sel on fluxo_chassis.auditoria for select to authenticated
  using ((select fluxo_chassis._eh_admin()));

-- senha_historico e sessoes_confiaveis: RLS ligado e SEM policies (só funções definer)

-- ---------------------------------------------------------------------
-- 8. View do plano de processos (ver D2)
-- ---------------------------------------------------------------------
create or replace view fluxo_chassis.vw_plano_processos
with (security_invoker = true) as
select
  o.id                as ordem_id,
  e.id                as etapa_id,
  o.familia_id,
  f.nome              as familia,
  o.serie_id,
  s.serie,
  s.modelo,
  s.line_on,
  s.entrada_planejada,
  o.prioridade,
  o.start_em,
  e.nome              as processo,
  e.ordem             as etapa_ordem,
  e.responsavel,
  d.data_plano,
  case when d.data_plano is not null and s.line_on is not null
       then (s.line_on - d.data_plano) end as dias_antes,
  a.plano_em,
  a.real_em,
  (a.real_em is not null or coalesce(a.real_ok, false)) as concluido,
  a.nota,
  case
    when a.real_em is not null or coalesce(a.real_ok, false) then 'CONCLUÍDO'
    when a.plano_em is not null and a.plano_em < now() then 'VENCIDO'
    when a.plano_em is null and d.data_plano is not null
         and d.data_plano < (now() at time zone 'America/Sao_Paulo')::date then 'VENCIDO'
    else 'PENDENTE'
  end as situacao
from fluxo_chassis.ordens o
join fluxo_chassis.series   s on s.id = o.serie_id
join fluxo_chassis.familias f on f.id = o.familia_id
join fluxo_chassis.etapas   e on e.familia_id = o.familia_id and e.tipo = 'processo' and e.ativo
left join fluxo_chassis.apontamentos a on a.ordem_id = o.id and a.etapa_id = e.id
cross join lateral (
  select coalesce((a.plano_em at time zone 'America/Sao_Paulo')::date, s.line_on, s.entrada_planejada) as data_plano
) d;

-- ---------------------------------------------------------------------
-- 9. RPCs públicas
-- ---------------------------------------------------------------------

-- 9.1 Dados de produção ------------------------------------------------
create or replace function fluxo_chassis.excluir_series(ids uuid[])
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare n integer;
begin
  if not fluxo_chassis._pode_escrever() then
    raise exception 'Sem permissão para excluir séries.' using errcode = '42501';
  end if;
  with d as (delete from fluxo_chassis.series s where s.id = any (ids) returning 1)
  select count(*) into n from d;
  return n;
end $$;

-- 9.2 Auditoria / login -----------------------------------------------
create or replace function fluxo_chassis.registrar_evento(p_acao text, p_detalhe text default null)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from fluxo_chassis.perfis where user_id = v_uid) then
    return;
  end if;
  if p_acao not in ('LOGOUT', 'LOGOUT_INATIVIDADE', 'MFA_ATIVADO', 'MFA_FALHA', 'EXPORTACAO') then
    raise exception 'Ação de auditoria não permitida.' using errcode = '22023';
  end if;
  if p_acao = 'EXPORTACAO' and not fluxo_chassis._pode_ler() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  perform fluxo_chassis._auditar_ator(p_acao, p_detalhe);
end $$;

create or replace function fluxo_chassis.registrar_falha_login(p_email text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_email text := lower(left(btrim(coalesce(p_email, '')), 200));
  v_uid   uuid;
  v_n     integer;
begin
  if v_email = '' then
    return;
  end if;
  -- trava de volume (chamável por anon)
  if (select count(*) from fluxo_chassis.auditoria
       where acao = 'LOGIN_FALHA' and em > now() - interval '1 minute') >= 120 then
    return;
  end if;
  select user_id into v_uid from fluxo_chassis.perfis where lower(email) = v_email limit 1;
  perform fluxo_chassis._auditar('LOGIN_FALHA', v_uid, v_email, null, null, null, null, null);

  select count(*) into v_n from fluxo_chassis.auditoria
   where acao = 'LOGIN_FALHA' and lower(usuario_email) = v_email and em > now() - interval '15 minutes';
  if v_n >= 5 and not exists (
       select 1 from fluxo_chassis.alertas
        where tipo = 'LOGIN_FALHAS' and resolvido_em is null
          and dados ->> 'email' = v_email and em > now() - interval '15 minutes') then
    perform fluxo_chassis._alertar(
      'LOGIN_FALHAS',
      v_n || ' logins recusados em 15 minutos para ' || v_email || '. Possível tentativa de invasão.',
      jsonb_build_object('email', v_email, 'tentativas', v_n));
  end if;
end $$;

-- 9.3 Acesso do próprio usuário ---------------------------------------
create or replace function fluxo_chassis.meu_acesso()
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  p       fluxo_chassis.perfis;
  c       fluxo_chassis.config_seguranca;
  v_sess  uuid;
  v_ativo boolean;
  v_exp   boolean;
  v_fator boolean;
begin
  if v_uid is null then
    return jsonb_build_object('existe', false, 'ativo', false);
  end if;
  select * into p from fluxo_chassis.perfis x where x.user_id = v_uid;
  if not found then
    return jsonb_build_object('existe', false, 'ativo', false);
  end if;
  c := fluxo_chassis._cfg();
  v_ativo := p.ativo and p.arquivada_em is null and p.anonimizada_em is null;
  v_sess  := fluxo_chassis._session_id();

  if v_ativo then
    if v_sess is not null and p.ultimo_session_id is distinct from v_sess then
      update fluxo_chassis.perfis set ultimo_acesso = now(), ultimo_session_id = v_sess where user_id = v_uid;
      perform fluxo_chassis._auditar('LOGIN', v_uid, p.email, null, null, null, null, null);
    elsif p.ultimo_acesso is null or p.ultimo_acesso < now() - interval '10 minutes' then
      update fluxo_chassis.perfis set ultimo_acesso = now() where user_id = v_uid;
    end if;
  end if;

  v_exp   := fluxo_chassis._senha_expirada(p.senha_expira_em, p.senha_alterada_em, c.dias_validade_senha);
  v_fator := exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified');

  return jsonb_build_object(
    'existe',                   true,
    'ativo',                    v_ativo,
    'user_id',                  v_uid,
    'email',                    p.email,
    'nome',                     p.nome,
    'papel',                    p.papel,
    'mfa_obrigatorio',          p.mfa_obrigatorio,
    'exigir_mfa',               (p.mfa_obrigatorio or coalesce(c.exigir_mfa, false)),
    'mfa',                      v_fator,
    'trocar_senha',             (p.senha_temporaria or v_exp),
    'senha_temporaria',         p.senha_temporaria,
    'senha_expirada',           v_exp,
    'senha_alterada_em',        p.senha_alterada_em,
    'dias_validade_senha',      c.dias_validade_senha,
    'minutos_inatividade',      c.minutos_inatividade,
    'dias_lembrar_dispositivo', c.dias_lembrar_dispositivo,
    'aal',                      auth.jwt() ->> 'aal'
  );
end $$;

create or replace function fluxo_chassis.trocar_minha_senha(p_atual text, p_nova text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  p       fluxo_chassis.perfis;
  c       fluxo_chassis.config_seguranca;
  v_hash  text;
  v_norm_a text;
  v_norm_n text;
  v_novo  text;
begin
  if v_uid is null then
    raise exception 'Sessão inválida.' using errcode = '28000';
  end if;
  select * into p from fluxo_chassis.perfis x
   where x.user_id = v_uid and x.ativo and x.arquivada_em is null and x.anonimizada_em is null;
  if not found then
    raise exception 'Conta sem acesso.' using errcode = '42501';
  end if;
  c := fluxo_chassis._cfg();

  -- limite de tentativas erradas
  if (select count(*) from fluxo_chassis.auditoria
       where acao = 'SENHA_FALHA' and user_id = v_uid and em > now() - interval '15 minutes') >= 5 then
    raise exception 'Muitas tentativas. Aguarde alguns minutos.';
  end if;

  select u.encrypted_password into v_hash from auth.users u where u.id = v_uid;
  if v_hash is null or extensions.crypt(coalesce(p_atual, ''), v_hash) <> v_hash then
    perform fluxo_chassis._auditar('SENHA_FALHA', v_uid, p.email, null, null, null, null, null);
    raise exception 'Senha atual incorreta.';
  end if;

  perform fluxo_chassis._validar_senha(p_nova, p.email, p.nome);

  if extensions.crypt(p_nova, v_hash) = v_hash then
    raise exception 'A nova senha precisa ser diferente da atual.';
  end if;
  v_norm_a := regexp_replace(lower(p_atual), '[^a-z]', '', 'g');
  v_norm_n := regexp_replace(lower(p_nova),  '[^a-z]', '', 'g');
  if v_norm_a <> '' and (v_norm_a = v_norm_n
       or (length(v_norm_a) >= 6 and (position(v_norm_a in v_norm_n) > 0 or position(v_norm_n in v_norm_a) > 0))) then
    raise exception 'A nova senha é parecida demais com a anterior.';
  end if;

  if exists (select 1
               from (select h.senha_hash from fluxo_chassis.senha_historico h
                      where h.user_id = v_uid order by h.criado_em desc, h.id desc limit 12) x
              where extensions.crypt(p_nova, x.senha_hash) = x.senha_hash) then
    raise exception 'Não repita nenhuma das 12 últimas senhas.';
  end if;

  v_novo := extensions.crypt(p_nova, extensions.gen_salt('bf'));
  update auth.users set encrypted_password = v_novo, updated_at = now() where id = v_uid;

  insert into fluxo_chassis.senha_historico (user_id, senha_hash) values (v_uid, v_novo);
  delete from fluxo_chassis.senha_historico h
   where h.user_id = v_uid
     and h.id not in (select h2.id from fluxo_chassis.senha_historico h2
                       where h2.user_id = v_uid order by h2.criado_em desc, h2.id desc limit 12);

  update fluxo_chassis.perfis
     set senha_temporaria = false,
         senha_alterada_em = now(),
         senha_expira_em = null
   where user_id = v_uid;

  perform fluxo_chassis._auditar('SENHA_ALTERADA', v_uid, p.email, null, null, null, null, null);
end $$;

-- 9.4 Dispositivos confiáveis -----------------------------------------
create or replace function fluxo_chassis.confiar_dispositivo(p_token text, p_nome text default null)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  c     fluxo_chassis.config_seguranca;
  v_id  uuid;
  v_sess uuid := fluxo_chassis._session_id();
begin
  if v_uid is null or fluxo_chassis._papel() is null then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'Confirme o código de duas etapas antes de confiar neste dispositivo.' using errcode = '42501';
  end if;
  c := fluxo_chassis._cfg();
  if coalesce(c.dias_lembrar_dispositivo, 0) <= 0 then
    raise exception 'Dispositivo confiável está desligado.';
  end if;
  if p_token is null or length(p_token) < 32 then
    raise exception 'Token inválido.';
  end if;

  insert into fluxo_chassis.dispositivos (user_id, token_hash, nome, ip, user_agent_hash, ultimo_uso, expira_em)
  values (v_uid, encode(sha256(convert_to(p_token, 'UTF8')), 'hex'), left(p_nome, 80),
          fluxo_chassis._ip(), fluxo_chassis._ua_hash(), now(),
          now() + make_interval(days => c.dias_lembrar_dispositivo))
  on conflict (user_id, token_hash) do update
     set revogado_em = null, ultimo_uso = now(),
         expira_em = excluded.expira_em, ip = excluded.ip, user_agent_hash = excluded.user_agent_hash
  returning id into v_id;

  if v_sess is not null then
    insert into fluxo_chassis.sessoes_confiaveis (session_id, user_id, dispositivo_id)
    values (v_sess, v_uid, v_id)
    on conflict (session_id) do update set dispositivo_id = excluded.dispositivo_id;
  end if;
  return v_id;
end $$;

create or replace function fluxo_chassis.usar_dispositivo(p_token text)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_sess uuid := fluxo_chassis._session_id();
  d      fluxo_chassis.dispositivos;
  v_ip   text := fluxo_chassis._ip();
  v_email text;
begin
  if v_uid is null or v_sess is null then
    return 'erro';
  end if;
  if fluxo_chassis._papel_base() is null then
    return 'erro';
  end if;
  v_email := fluxo_chassis._email_de(v_uid);

  select * into d from fluxo_chassis.dispositivos x
   where x.user_id = v_uid
     and x.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and x.revogado_em is null and x.expira_em > now();
  if not found then
    perform fluxo_chassis._auditar('DISPOSITIVO_RECUSADO', v_uid, v_email, null, null, null, null, 'dispositivo desconhecido ou expirado');
    return 'invalido';
  end if;

  if d.ip is not null and v_ip is not null and d.ip <> v_ip then
    perform fluxo_chassis._auditar('DISPOSITIVO_RECUSADO', v_uid, v_email, null, null, null, null, 'ip diferente');
    return 'ip_diferente';
  end if;
  if d.user_agent_hash is not null and d.user_agent_hash <> fluxo_chassis._ua_hash() then
    perform fluxo_chassis._auditar('DISPOSITIVO_RECUSADO', v_uid, v_email, null, null, null, null, 'navegador diferente');
    return 'navegador_diferente';
  end if;

  insert into fluxo_chassis.sessoes_confiaveis (session_id, user_id, dispositivo_id)
  values (v_sess, v_uid, d.id)
  on conflict (session_id) do update set dispositivo_id = excluded.dispositivo_id, user_id = excluded.user_id;
  update fluxo_chassis.dispositivos set ultimo_uso = now() where id = d.id;
  perform fluxo_chassis._auditar('LOGIN_DISPOSITIVO_CONFIAVEL', v_uid, v_email, null, null, null, null, d.nome);
  return 'ok';
end $$;

create or replace function fluxo_chassis.revogar_dispositivo(p_id uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  d     fluxo_chassis.dispositivos;
begin
  if fluxo_chassis._papel() is null then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  select * into d from fluxo_chassis.dispositivos x where x.id = p_id;
  if not found then
    raise exception 'Dispositivo não encontrado.';
  end if;
  if d.user_id <> v_uid and not fluxo_chassis._eh_admin() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  update fluxo_chassis.dispositivos set revogado_em = now() where id = p_id and revogado_em is null;
  delete from fluxo_chassis.sessoes_confiaveis where dispositivo_id = p_id;
end $$;

-- 9.5 Administração ----------------------------------------------------
create or replace function fluxo_chassis.admin_listar_usuarios()
returns table (
  user_id uuid, email text, nome text, papel text, ativo boolean,
  mfa boolean, mfa_obrigatorio boolean, trocar_senha boolean, senha_expirada boolean,
  senha_alterada_em timestamptz, ultimo_acesso timestamptz, criado_em timestamptz,
  desativado_em timestamptz, desativado_motivo text,
  arquivada_em timestamptz, anonimizada_em timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare c fluxo_chassis.config_seguranca;
begin
  perform fluxo_chassis._exigir_admin();
  c := fluxo_chassis._cfg();
  return query
  select p.user_id, p.email, p.nome, p.papel, p.ativo,
         exists (select 1 from auth.mfa_factors f where f.user_id = p.user_id and f.status = 'verified'),
         p.mfa_obrigatorio,
         (p.senha_temporaria or fluxo_chassis._senha_expirada(p.senha_expira_em, p.senha_alterada_em, c.dias_validade_senha)),
         fluxo_chassis._senha_expirada(p.senha_expira_em, p.senha_alterada_em, c.dias_validade_senha),
         p.senha_alterada_em, p.ultimo_acesso, p.criado_em,
         p.desativado_em, p.desativado_motivo, p.arquivada_em, p.anonimizada_em
    from fluxo_chassis.perfis p
   order by (p.anonimizada_em is not null), lower(p.nome);
end $$;

create or replace function fluxo_chassis.admin_criar_usuario(p_email text, p_nome text, p_papel text)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_nome  text := btrim(coalesce(p_nome, ''));
  v_id    uuid := gen_random_uuid();
  v_senha text;
  v_hash  text;
begin
  v_admin := fluxo_chassis._exigir_admin();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail inválido.';
  end if;
  if v_nome = '' then
    raise exception 'Informe o nome.';
  end if;
  if p_papel is null or p_papel not in ('leitura', 'lider', 'admin') then
    raise exception 'Perfil inválido.';
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = v_email) then
    raise exception 'Já existe uma conta com este e-mail no projeto (pode ser de outro app). Vincule-a manualmente em fluxo_chassis.perfis.';
  end if;

  v_senha := fluxo_chassis._gerar_senha();
  v_hash  := extensions.crypt(v_senha, extensions.gen_salt('bf'));

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email, v_hash, now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('email_verified', true), now(), now(),
    '', '', '', '', '', '', '', '');

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
          'email', now(), now(), now());

  insert into fluxo_chassis.perfis (user_id, email, nome, papel, ativo, mfa_obrigatorio, senha_temporaria, criado_por)
  values (v_id, v_email, v_nome, p_papel, true, true, true, v_admin);

  insert into fluxo_chassis.senha_historico (user_id, senha_hash) values (v_id, v_hash);
  return v_senha;
end $$;

create or replace function fluxo_chassis.admin_atualizar_usuario(
  p_user uuid, p_nome text, p_papel text, p_ativo boolean, p_motivo text default null)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid;
  p       fluxo_chassis.perfis;
  v_ativo boolean;
  v_nome  text := btrim(coalesce(p_nome, ''));
begin
  v_admin := fluxo_chassis._exigir_admin();
  select * into p from fluxo_chassis.perfis x where x.user_id = p_user for update;
  if not found then
    raise exception 'Usuário não encontrado.';
  end if;
  if p.anonimizada_em is not null then
    raise exception 'Conta anonimizada não pode ser alterada.';
  end if;
  if v_nome = '' then
    raise exception 'Informe o nome.';
  end if;
  if p_papel is null or p_papel not in ('leitura', 'lider', 'admin') then
    raise exception 'Perfil inválido.';
  end if;
  v_ativo := coalesce(p_ativo, p.ativo);

  if p_user = v_admin and (not v_ativo or p_papel <> 'admin') then
    raise exception 'Você não pode desativar nem rebaixar a sua própria conta.';
  end if;
  if p.papel = 'admin' and p.ativo and (p_papel <> 'admin' or not v_ativo)
     and not exists (select 1 from fluxo_chassis.perfis o
                      where o.user_id <> p_user and o.papel = 'admin' and o.ativo
                        and o.arquivada_em is null and o.anonimizada_em is null) then
    raise exception 'Precisa existir pelo menos um administrador ativo.';
  end if;

  update fluxo_chassis.perfis
     set nome = v_nome,
         papel = p_papel,
         ativo = v_ativo,
         desativado_em = case when v_ativo then null when p.ativo then now() else p.desativado_em end,
         desativado_motivo = case when v_ativo then null
                                  when p.ativo then nullif(btrim(coalesce(p_motivo, '')), '')
                                  else coalesce(nullif(btrim(coalesce(p_motivo, '')), ''), p.desativado_motivo) end,
         arquivada_em = case when v_ativo then null else p.arquivada_em end,
         reativado_em = case when v_ativo and not p.ativo then now() else p.reativado_em end
   where user_id = p_user;
end $$;

create or replace function fluxo_chassis.admin_definir_mfa_obrigatorio(p_user uuid, p_obrigatorio boolean)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform fluxo_chassis._exigir_admin();
  update fluxo_chassis.perfis set mfa_obrigatorio = coalesce(p_obrigatorio, true) where user_id = p_user;
  if not found then
    raise exception 'Usuário não encontrado.';
  end if;
end $$;

create or replace function fluxo_chassis.admin_redefinir_senha(p_user uuid)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid;
  p       fluxo_chassis.perfis;
  v_senha text;
  v_hash  text;
begin
  v_admin := fluxo_chassis._exigir_admin();
  select * into p from fluxo_chassis.perfis x where x.user_id = p_user;
  if not found or p.anonimizada_em is not null then
    raise exception 'Usuário não encontrado.';
  end if;
  v_senha := fluxo_chassis._gerar_senha();
  v_hash  := extensions.crypt(v_senha, extensions.gen_salt('bf'));

  update auth.users set encrypted_password = v_hash, updated_at = now() where id = p_user;
  delete from auth.sessions where user_id = p_user;       -- derruba as sessões
  update fluxo_chassis.perfis set senha_temporaria = true, senha_expira_em = null where user_id = p_user;
  insert into fluxo_chassis.senha_historico (user_id, senha_hash) values (p_user, v_hash);

  perform fluxo_chassis._auditar('SENHA_REDEFINIDA', v_admin, fluxo_chassis._email_de(v_admin),
                                 'perfis', p_user::text, null, null, p.email);
  return v_senha;
end $$;

create or replace function fluxo_chassis.admin_redefinir_mfa(p_user uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid;
  p       fluxo_chassis.perfis;
begin
  v_admin := fluxo_chassis._exigir_admin();
  select * into p from fluxo_chassis.perfis x where x.user_id = p_user;
  if not found or p.anonimizada_em is not null then
    raise exception 'Usuário não encontrado.';
  end if;
  delete from auth.mfa_factors where user_id = p_user;
  delete from auth.sessions    where user_id = p_user;
  perform fluxo_chassis._revogar_dispositivos(p_user);

  perform fluxo_chassis._auditar('MFA_REDEFINIDO', v_admin, fluxo_chassis._email_de(v_admin),
                                 'perfis', p_user::text, null, null, p.email);
  perform fluxo_chassis._alertar('MFA_REDEFINIDO',
    'As duas etapas da conta ' || p.email || ' foram redefinidas por ' || coalesce(fluxo_chassis._email_de(v_admin), 'um administrador') || '.',
    jsonb_build_object('user_id', p_user, 'email', p.email, 'por', v_admin));
end $$;

create or replace function fluxo_chassis.admin_expirar_todas_senhas(p_motivo text default null)
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid;
  n       integer;
  v_mot   text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  v_admin := fluxo_chassis._exigir_admin();
  update fluxo_chassis.perfis set senha_expira_em = now()
   where anonimizada_em is null and arquivada_em is null;
  get diagnostics n = row_count;
  update fluxo_chassis.dispositivos set revogado_em = now() where revogado_em is null;
  delete from fluxo_chassis.sessoes_confiaveis;

  perform fluxo_chassis._auditar('SENHAS_EXPIRADAS', v_admin, fluxo_chassis._email_de(v_admin),
                                 null, null, null, null, v_mot);
  perform fluxo_chassis._alertar('SENHAS_EXPIRADAS',
    'Todas as senhas foram expiradas' || coalesce(' (motivo: ' || v_mot || ')', '') || '.',
    jsonb_build_object('por', v_admin, 'contas', n));
  return n;
end $$;

create or replace function fluxo_chassis.admin_anonimizar_usuario(p_user uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid;
  p       fluxo_chassis.perfis;
  v_novo  text;
begin
  v_admin := fluxo_chassis._exigir_admin();
  select * into p from fluxo_chassis.perfis x where x.user_id = p_user for update;
  if not found then
    raise exception 'Usuário não encontrado.';
  end if;
  if p.anonimizada_em is not null then
    return;
  end if;
  if p.ativo then
    raise exception 'Desative a conta antes de anonimizar.';
  end if;
  v_novo := 'anonimizado-' || substr(p_user::text, 1, 8) || '@anonimizado.invalid';

  perform fluxo_chassis._revogar_dispositivos(p_user);
  delete from fluxo_chassis.senha_historico where user_id = p_user;

  -- Auth: apaga identidade/segredos do titular (ver risco 2 no topo)
  delete from auth.mfa_factors where user_id = p_user;
  delete from auth.sessions    where user_id = p_user;
  delete from auth.identities  where user_id = p_user;
  update auth.users
     set email = v_novo, phone = null, raw_user_meta_data = '{}'::jsonb,
         encrypted_password = extensions.crypt(encode(extensions.gen_random_bytes(24), 'hex'), extensions.gen_salt('bf')),
         banned_until = 'infinity'::timestamptz, updated_at = now()
   where id = p_user;

  update fluxo_chassis.perfis
     set nome = 'Usuário anonimizado', email = v_novo, ativo = false,
         anonimizada_em = now(), ultimo_session_id = null
   where user_id = p_user;

  -- troca controlada do e-mail na trilha (ver D10)
  perform set_config('fluxo_chassis.manutencao', 'on', true);
  update fluxo_chassis.auditoria set usuario_email = v_novo where user_id = p_user;
  perform set_config('fluxo_chassis.manutencao', 'off', true);
  update fluxo_chassis.alertas
     set mensagem = replace(mensagem, p.email, v_novo), dados = null
   where dados ->> 'email' = p.email;

  perform fluxo_chassis._auditar('ANONIMIZADA', v_admin, fluxo_chassis._email_de(v_admin),
                                 'perfis', p_user::text, null, null, null);
end $$;

create or replace function fluxo_chassis.admin_registrar_revisao(p_tipo text, p_nota text default null)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid;
  v_email text;
begin
  v_admin := fluxo_chassis._exigir_admin();
  if p_tipo is null or p_tipo not in ('acessos', 'vulnerabilidades') then
    raise exception 'Tipo de revisão inválido.';
  end if;
  v_email := fluxo_chassis._email_de(v_admin);
  insert into fluxo_chassis.revisoes (tipo, nota, feito_por) values (p_tipo, left(p_nota, 4000), v_email);
  perform fluxo_chassis._auditar(
    case p_tipo when 'acessos' then 'REVISAO_ACESSOS' else 'REVISAO_VULNERABILIDADES' end,
    v_admin, v_email, null, null, null, null, left(p_nota, 500));
end $$;

create or replace function fluxo_chassis.admin_resolver_alerta(p_id bigint)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid;
  v_email text;
begin
  v_admin := fluxo_chassis._exigir_admin();
  v_email := fluxo_chassis._email_de(v_admin);
  update fluxo_chassis.alertas
     set resolvido_em = now(), resolvido_por = v_email
   where id = p_id and resolvido_em is null;
  if found then
    perform fluxo_chassis._auditar('ALERTA_RESOLVIDO', v_admin, v_email, 'alertas', p_id::text, null, null, null);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 10. Rotina diária (interna; agendada por pg_cron quando existir)
-- ---------------------------------------------------------------------
create or replace function fluxo_chassis._rotina_diaria()
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  c        fluxo_chassis.config_seguranca;
  r        record;
  v_desat  integer := 0;
  v_arq    integer := 0;
  v_pulou  integer := 0;
  v_aud    integer := 0;
begin
  c := fluxo_chassis._cfg();

  -- 1) desativa contas sem acesso há dias_desativar_inativo dias (padrão 90)
  if coalesce(c.dias_desativar_inativo, 0) > 0 then
    for r in
      select p.user_id, p.email, p.papel
        from fluxo_chassis.perfis p
       where p.ativo and p.arquivada_em is null and p.anonimizada_em is null
         and greatest(coalesce(p.ultimo_acesso, '-infinity'::timestamptz),
                      coalesce(p.reativado_em,  '-infinity'::timestamptz),
                      p.criado_em) < now() - make_interval(days => c.dias_desativar_inativo)
    loop
      if r.papel = 'admin' and not exists (
           select 1 from fluxo_chassis.perfis o
            where o.user_id <> r.user_id and o.papel = 'admin' and o.ativo
              and o.arquivada_em is null and o.anonimizada_em is null) then
        v_pulou := v_pulou + 1;                      -- D13: último admin ativo
        continue;
      end if;
      update fluxo_chassis.perfis
         set ativo = false, desativado_em = now(),
             desativado_motivo = 'Sem acesso há mais de ' || c.dias_desativar_inativo || ' dias'
       where user_id = r.user_id;
      perform fluxo_chassis._auditar('DESATIVADO_INATIVIDADE', r.user_id, r.email, 'perfis', r.user_id::text, null, null, null);
      v_desat := v_desat + 1;
    end loop;
  end if;

  -- 2) arquiva contas desativadas sem acesso há dias_arquivar dias (padrão 120)
  if coalesce(c.dias_arquivar, 0) > 0 then
    for r in
      select p.user_id, p.email
        from fluxo_chassis.perfis p
       where not p.ativo and p.arquivada_em is null and p.anonimizada_em is null
         and greatest(coalesce(p.ultimo_acesso, '-infinity'::timestamptz),
                      coalesce(p.reativado_em,  '-infinity'::timestamptz),
                      p.criado_em) < now() - make_interval(days => c.dias_arquivar)
    loop
      update fluxo_chassis.perfis set arquivada_em = now() where user_id = r.user_id;
      perform fluxo_chassis._auditar('ARQUIVADA', r.user_id, r.email, 'perfis', r.user_id::text, null, null, null);
      v_arq := v_arq + 1;
    end loop;
  end if;

  -- 3) limpeza de dispositivos confiáveis vencidos/revogados e sessões órfãs
  delete from fluxo_chassis.dispositivos
   where expira_em < now() - interval '30 days'
      or revogado_em < now() - interval '30 days';
  delete from fluxo_chassis.sessoes_confiaveis sc
   where not exists (select 1 from auth.sessions s where s.id = sc.session_id)
      or exists (select 1 from fluxo_chassis.dispositivos d
                  where d.id = sc.dispositivo_id and (d.revogado_em is not null or d.expira_em <= now()));

  -- 4) apaga auditoria vencida (padrão 365 dias; nunca menos de 180)
  perform set_config('fluxo_chassis.manutencao', 'on', true);
  delete from fluxo_chassis.auditoria
   where em < now() - make_interval(days => greatest(coalesce(c.dias_reter_auditoria, 365), 180));
  get diagnostics v_aud = row_count;
  perform set_config('fluxo_chassis.manutencao', 'off', true);

  return jsonb_build_object('desativadas', v_desat, 'arquivadas', v_arq,
                            'admin_ultimo_pulado', v_pulou, 'auditoria_apagada', v_aud);
end $$;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- 06:15 UTC = 03:15 em Brasília. cron.schedule com o mesmo nome atualiza o job.
    execute $q$select cron.schedule('fluxo_chassis_rotina_diaria', '15 6 * * *', 'select fluxo_chassis._rotina_diaria()')$q$;
  else
    raise notice 'pg_cron não instalado: agende fluxo_chassis._rotina_diaria() por outro meio.';
  end if;
exception when others then
  raise notice 'Não foi possível agendar a rotina diária: %', sqlerrm;
end $cron$;

-- ---------------------------------------------------------------------
-- 11. Grants (negado por padrão; anon sem acesso a dados)
-- ---------------------------------------------------------------------
revoke all on all tables    in schema fluxo_chassis from public, anon, authenticated;
revoke all on all sequences in schema fluxo_chassis from public, anon, authenticated;
revoke all on all functions in schema fluxo_chassis from public, anon, authenticated;

grant usage on schema fluxo_chassis to anon, authenticated, service_role;

-- tabelas (RLS faz o filtro fino)
grant select, insert, update, delete on
  fluxo_chassis.familias, fluxo_chassis.etapas, fluxo_chassis.series, fluxo_chassis.ordens,
  fluxo_chassis.apontamentos, fluxo_chassis.tempos_padrao, fluxo_chassis.responsaveis
  to authenticated;
grant select, update on fluxo_chassis.config_producao, fluxo_chassis.config_seguranca to authenticated;
grant select on
  fluxo_chassis.perfis, fluxo_chassis.dispositivos, fluxo_chassis.alertas,
  fluxo_chassis.revisoes, fluxo_chassis.auditoria, fluxo_chassis.vw_plano_processos
  to authenticated;

-- service_role (backend confiável; ignora RLS)
grant all on all tables    in schema fluxo_chassis to service_role;
grant all on all sequences in schema fluxo_chassis to service_role;
grant execute on all functions in schema fluxo_chassis to service_role;

-- RPCs públicas
grant execute on function
  fluxo_chassis.excluir_series(uuid[]),
  fluxo_chassis.registrar_evento(text, text),
  fluxo_chassis.meu_acesso(),
  fluxo_chassis.trocar_minha_senha(text, text),
  fluxo_chassis.confiar_dispositivo(text, text),
  fluxo_chassis.usar_dispositivo(text),
  fluxo_chassis.revogar_dispositivo(uuid),
  fluxo_chassis.admin_listar_usuarios(),
  fluxo_chassis.admin_criar_usuario(text, text, text),
  fluxo_chassis.admin_atualizar_usuario(uuid, text, text, boolean, text),
  fluxo_chassis.admin_definir_mfa_obrigatorio(uuid, boolean),
  fluxo_chassis.admin_redefinir_senha(uuid),
  fluxo_chassis.admin_redefinir_mfa(uuid),
  fluxo_chassis.admin_expirar_todas_senhas(text),
  fluxo_chassis.admin_anonimizar_usuario(uuid),
  fluxo_chassis.admin_registrar_revisao(text, text),
  fluxo_chassis.admin_resolver_alerta(bigint)
  to authenticated;

-- única RPC chamável sem sessão (login recusado)
grant execute on function fluxo_chassis.registrar_falha_login(text) to anon, authenticated;

-- helpers usados pelas policies (avaliadas com o papel de quem consulta; ver risco 4)
grant execute on function
  fluxo_chassis._pode_ler(), fluxo_chassis._pode_escrever(),
  fluxo_chassis._eh_admin(), fluxo_chassis._perfil_ativo(),
  fluxo_chassis.eh_ativo(), fluxo_chassis.eh_lider(), fluxo_chassis.eh_admin(), fluxo_chassis.mfa_ok()
  to authenticated;
-- Observação: as demais funções "_*" (inclui _rotina_diaria, _auditar, _gerar_senha,
-- funções de trigger) NÃO têm EXECUTE para anon/authenticated/public.
-- _papel/_papel_base/_mfa_ok/_sessao_forte/_cfg são chamadas por dentro das funções
-- definer e das helpers acima (que rodam como dono), logo não precisam de grant.

-- ---------------------------------------------------------------------
-- 12. Realtime (ver D8): publica as tabelas de produção
-- ---------------------------------------------------------------------
do $rt$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['apontamentos', 'ordens', 'series'] loop
      if not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'fluxo_chassis' and tablename = t) then
        execute format('alter publication supabase_realtime add table fluxo_chassis.%I', t);
      end if;
    end loop;
  end if;
end $rt$;

-- ---------------------------------------------------------------------
-- 13. Seed mínimo (nenhum dado de produção, nenhum usuário)
-- ---------------------------------------------------------------------
insert into fluxo_chassis.config_seguranca (id) values (true)
on conflict (id) do nothing;

insert into fluxo_chassis.config_producao (id, turnos) values (
  true,
  '[{"ativo":true,"inicio":"06:00","fim":"15:00","almoco_inicio":"11:00","almoco_fim":"12:00"},
    {"ativo":true,"inicio":"15:00","fim":"00:00","almoco_inicio":"19:00","almoco_fim":"20:00"},
    {"ativo":false,"inicio":"00:00","fim":"06:00","almoco_inicio":null,"almoco_fim":null}]'::jsonb)
on conflict (id) do nothing;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- APLICAR SEPARADAMENTE (não faz parte da transação acima):
--
-- 1) Expor o schema na API (rodar uma vez, como postgres):
--      alter role authenticator set pgrst.db_schemas = 'public, graphql_public, fluxo_chassis';
--      notify pgrst, 'reload config';
--    (ajuste a lista se o projeto já expõe outros schemas)
--
-- 2) Front: createClient(url, key, { db: { schema: 'fluxo_chassis' } }) e, no
--    canal realtime, trocar schema:'public' por schema:'fluxo_chassis'.
--
-- 3) Primeiro administrador, a partir de um e-mail JÁ existente em auth.users
--    (a conta precisa de papel/perfil; com mfa_obrigatorio = true ele será
--    levado a cadastrar o Google Authenticator no primeiro acesso):
--
-- insert into fluxo_chassis.perfis
--   (user_id, email, nome, papel, ativo, mfa_obrigatorio, senha_temporaria, senha_alterada_em)
-- select u.id, lower(u.email), 'Nome do Administrador', 'admin', true, true, false, now()
--   from auth.users u
--  where lower(u.email) = lower('admin@exemplo.com')
-- on conflict (user_id) do update set papel = 'admin', ativo = true;
--
-- 4) Vincular outro usuário já existente no projeto (sem criar senha):
--
-- insert into fluxo_chassis.perfis (user_id, email, nome, papel, mfa_obrigatorio, senha_alterada_em)
-- select u.id, lower(u.email), 'Nome', 'lider', true, now()
--   from auth.users u where lower(u.email) = lower('pessoa@exemplo.com');
--
-- 5) Painel Supabase (Auth): desligar cadastro aberto ("Allow new users to sign up")
--    e habilitar MFA TOTP (Authentication > Providers/MFA).
-- =====================================================================
