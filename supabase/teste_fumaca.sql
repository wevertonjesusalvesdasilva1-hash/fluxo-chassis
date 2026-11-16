-- Teste de fumaça do schema fluxo_chassis (somente leitura). Rode depois de aplicar os dois arquivos .sql.
-- Resultado esperado: todas as linhas com ok = true.
with esperadas_tabelas(nome) as (values
  ('familias'),('etapas'),('series'),('ordens'),('apontamentos'),('tempos_padrao'),('responsaveis'),
  ('config_producao'),('config_seguranca'),('perfis'),('senha_historico'),('dispositivos'),('alertas'),('revisoes'),('auditoria')),
esperadas_funcoes(nome) as (values
  ('excluir_series'),('registrar_evento'),('registrar_falha_login'),('admin_anonimizar_usuario'),('admin_atualizar_usuario'),
  ('admin_criar_usuario'),('admin_definir_mfa_obrigatorio'),('admin_expirar_todas_senhas'),('admin_listar_usuarios'),
  ('admin_redefinir_mfa'),('admin_redefinir_senha'),('admin_registrar_revisao'),('admin_resolver_alerta'),
  ('confiar_dispositivo'),('meu_acesso'),('revogar_dispositivo'),('trocar_minha_senha'),('usar_dispositivo'))
select 'tabela ' || e.nome as item,
       (c.oid is not null) as existe,
       coalesce(c.relrowsecurity, false) as rls,
       (c.oid is not null and c.relrowsecurity) as ok
from esperadas_tabelas e
left join pg_class c on c.relname = e.nome and c.relnamespace = 'fluxo_chassis'::regnamespace and c.relkind = 'r'
union all
select 'view vw_plano_processos', exists (select 1 from pg_views where schemaname='fluxo_chassis' and viewname='vw_plano_processos'), null,
       exists (select 1 from pg_views where schemaname='fluxo_chassis' and viewname='vw_plano_processos')
union all
select 'funcao ' || f.nome,
       exists (select 1 from pg_proc p where p.pronamespace='fluxo_chassis'::regnamespace and p.proname=f.nome), null,
       exists (select 1 from pg_proc p where p.pronamespace='fluxo_chassis'::regnamespace and p.proname=f.nome)
from esperadas_funcoes f
union all
-- anon não pode ter nenhum privilégio em tabelas do schema
select 'anon sem acesso a tabelas', null, null,
       not exists (select 1 from information_schema.role_table_grants where table_schema='fluxo_chassis' and grantee='anon')
union all
-- schema exposto na API
select 'schema exposto no PostgREST', null, null,
       coalesce((select setconfig::text like '%fluxo_chassis%' from pg_db_role_setting s
                 cross join unnest(s.setconfig) as setconfig
                 where s.setrole = (select oid from pg_roles where rolname='authenticator') and setconfig like 'pgrst.db_schemas=%' limit 1), false)
order by 1;
