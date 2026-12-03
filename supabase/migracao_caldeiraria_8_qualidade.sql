-- =====================================================================
-- migracao_caldeiraria_8_qualidade.sql
-- Registro de qualidade com foto e descrição.
-- Só cria 3 tabelas novas (registros, fotos e tipos de defeito). Não altera nenhuma
-- tabela existente (nem apontamentos, nem paradas). Pode rodar de novo.
-- =====================================================================

begin;

-- tipos de defeito (lista editável pelo administrador)
create table if not exists fluxo_chassis.cal_qualidade_tipos (
  nome       text primary key check (length(nome) between 2 and 40),
  ordem      integer not null default 0,
  ativo      boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into fluxo_chassis.cal_qualidade_tipos (nome, ordem) values
  ('Porosidade', 1), ('Trinca', 2), ('Mordedura', 3), ('Falta de fusão', 4), ('Respingo', 5),
  ('Dimensional', 6), ('Empeno', 7), ('Peça recebida com defeito', 8), ('Outro', 99)
on conflict (nome) do nothing;

-- registros de qualidade (o id vem do celular: reenviar sem sinal não duplica)
create table if not exists fluxo_chassis.cal_qualidade (
  id              uuid primary key default gen_random_uuid(),
  em              timestamptz not null default now(),          -- quando o líder registrou
  origem          text not null check (origem in ('atraso', 'parada')),
  serie           text,
  modelo          text,
  peca            text,
  etapa           integer,
  operacao        text,
  posto_id        uuid references fluxo_chassis.cal_postos (id) on delete set null,
  celula_id       uuid references fluxo_chassis.cal_celulas (id) on delete set null,
  equipe_id       uuid references fluxo_chassis.cal_equipes (id) on delete set null,
  lider_nome      text,
  apontamento_id  uuid,                                          -- conclusão atrasada ligada
  parada_id       uuid,                                          -- parada ligada (tempo parado)
  tipo            text not null check (length(tipo) between 2 and 40),
  descricao       text not null check (length(trim(descricao)) between 20 and 1000),
  acao            text check (acao is null or acao in ('Retrabalho no posto', 'Peça segregada', 'Chamei a qualidade')),
  status          text not null default 'aberto' check (status in ('aberto', 'qualidade', 'resolvido')),
  causa           text check (causa is null or length(causa) <= 1000),
  acao_corretiva  text check (acao_corretiva is null or length(acao_corretiva) <= 1000),
  created_by      uuid default auth.uid(),
  atualizado_por  uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists cal_qualidade_em_idx on fluxo_chassis.cal_qualidade (em desc);
create index if not exists cal_qualidade_parada_idx on fluxo_chassis.cal_qualidade (parada_id);

-- fotos (já comprimidas no celular; a miniatura vai separada para a lista abrir rápido)
create table if not exists fluxo_chassis.cal_qualidade_fotos (
  id          uuid primary key default gen_random_uuid(),
  registro_id uuid not null references fluxo_chassis.cal_qualidade (id) on delete cascade,
  ordem       integer not null default 1 check (ordem between 1 and 3),
  miniatura   text not null check (length(miniatura) < 200000),
  imagem      text not null check (length(imagem) < 2500000),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists cal_qualidade_fotos_reg_idx on fluxo_chassis.cal_qualidade_fotos (registro_id, ordem);

-- quem grava a data de atualização e quem mudou o status
create or replace function fluxo_chassis._cal_qualidade_upd() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.atualizado_por := auth.uid();
  return new;
end $$;
drop trigger if exists trg_cal_qualidade_upd on fluxo_chassis.cal_qualidade;
create trigger trg_cal_qualidade_upd before update on fluxo_chassis.cal_qualidade
  for each row execute function fluxo_chassis._cal_qualidade_upd();

do $t$
declare t text;
begin
  foreach t in array array['cal_qualidade', 'cal_qualidade_fotos', 'cal_qualidade_tipos'] loop
    execute format('alter table fluxo_chassis.%I enable row level security', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_sel', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_ins', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_upd', t);
    execute format('drop policy if exists %I on fluxo_chassis.%I', t || '_del', t);
    execute format('create policy %I on fluxo_chassis.%I for select to authenticated using ((select fluxo_chassis._pode_ler()))', t || '_sel', t);
    execute format('grant all on fluxo_chassis.%I to service_role', t);
  end loop;
end $t$;

-- registros: líder e administrador registram; só o administrador (supervisor) muda status, causa e ação
create policy cal_qualidade_ins on fluxo_chassis.cal_qualidade for insert to authenticated with check ((select fluxo_chassis._pode_escrever()));
create policy cal_qualidade_upd on fluxo_chassis.cal_qualidade for update to authenticated
  using ((select fluxo_chassis._eh_admin())) with check ((select fluxo_chassis._eh_admin()));
create policy cal_qualidade_del on fluxo_chassis.cal_qualidade for delete to authenticated using ((select fluxo_chassis._eh_admin()));
grant select, insert, update, delete on fluxo_chassis.cal_qualidade to authenticated;
drop trigger if exists trg_auditar on fluxo_chassis.cal_qualidade;
create trigger trg_auditar after insert or update or delete on fluxo_chassis.cal_qualidade for each row execute function fluxo_chassis._trg_auditar();

-- fotos: entram junto com o registro; só o administrador apaga (sem auditoria linha a linha: são imagens)
create policy cal_qualidade_fotos_ins on fluxo_chassis.cal_qualidade_fotos for insert to authenticated with check ((select fluxo_chassis._pode_escrever()));
create policy cal_qualidade_fotos_del on fluxo_chassis.cal_qualidade_fotos for delete to authenticated using ((select fluxo_chassis._eh_admin()));
grant select, insert, delete on fluxo_chassis.cal_qualidade_fotos to authenticated;

-- tipos de defeito: só o administrador edita
create policy cal_qualidade_tipos_ins on fluxo_chassis.cal_qualidade_tipos for insert to authenticated with check ((select fluxo_chassis._eh_admin()));
create policy cal_qualidade_tipos_upd on fluxo_chassis.cal_qualidade_tipos for update to authenticated
  using ((select fluxo_chassis._eh_admin())) with check ((select fluxo_chassis._eh_admin()));
create policy cal_qualidade_tipos_del on fluxo_chassis.cal_qualidade_tipos for delete to authenticated using ((select fluxo_chassis._eh_admin()));
grant select, insert, update, delete on fluxo_chassis.cal_qualidade_tipos to authenticated;
drop trigger if exists trg_auditar on fluxo_chassis.cal_qualidade_tipos;
create trigger trg_auditar after insert or update or delete on fluxo_chassis.cal_qualidade_tipos for each row execute function fluxo_chassis._trg_auditar();

-- tempo real só para registros e tipos (as fotos são buscadas quando abre)
do $rt$
declare t text;
begin
  foreach t in array array['cal_qualidade', 'cal_qualidade_tipos'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fluxo_chassis' and tablename = t) then
      execute format('alter publication supabase_realtime add table fluxo_chassis.%I', t);
    end if;
  end loop;
end $rt$;

notify pgrst, 'reload schema';

commit;
