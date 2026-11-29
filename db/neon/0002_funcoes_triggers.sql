-- Regras de dados (mesmas do Supabase, com usuario_atual() no lugar de auth.uid()).

CREATE OR REPLACE FUNCTION public.tocar_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS
$f$ begin new.updated_at := now(); return new; end; $f$;

CREATE OR REPLACE FUNCTION public.eh_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS
$f$ select exists (select 1 from public.perfis p where p.id = public.usuario_atual() and p.ativo and p.papel = 'admin'); $f$;

CREATE OR REPLACE FUNCTION public.eh_ativo() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS
$f$ select exists (select 1 from public.perfis p where p.id = public.usuario_atual() and p.ativo); $f$;

CREATE OR REPLACE FUNCTION public.normalizar_data_item() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $f$
declare
  ano integer;
begin
  case new.data_precisao
    when 'a_definir' then
      new.data_inicio := null; new.data_fim := null; new.data_hora := null; new.data_periodo := null;
    when 'exata' then
      new.data_fim := new.data_inicio; new.data_periodo := null;
    when 'intervalo' then
      new.data_periodo := null;
    when 'mes' then
      if new.data_inicio is not null then
        new.data_inicio := date_trunc('month', new.data_inicio)::date;
        new.data_fim := (new.data_inicio + interval '1 month - 1 day')::date;
      end if;
      new.data_hora := null; new.data_periodo := null;
    when 'periodo' then
      new.data_hora := null;
      if new.data_inicio is not null and new.data_periodo is not null then
        ano := extract(year from new.data_inicio)::integer;
        case new.data_periodo
          when 's1' then new.data_inicio := make_date(ano, 1, 1);  new.data_fim := make_date(ano, 6, 30);
          when 's2' then new.data_inicio := make_date(ano, 7, 1);  new.data_fim := make_date(ano, 12, 31);
          when 't1' then new.data_inicio := make_date(ano, 1, 1);  new.data_fim := make_date(ano, 3, 31);
          when 't2' then new.data_inicio := make_date(ano, 4, 1);  new.data_fim := make_date(ano, 6, 30);
          when 't3' then new.data_inicio := make_date(ano, 7, 1);  new.data_fim := make_date(ano, 9, 30);
          when 't4' then new.data_inicio := make_date(ano, 10, 1); new.data_fim := make_date(ano, 12, 31);
          when 'meio_ano' then new.data_inicio := make_date(ano, 6, 1); new.data_fim := make_date(ano, 8, 31);
        end case;
      end if;
  end case;
  if new.data_hora is null then new.data_hora_fim := null; end if;
  return new;
end;
$f$;

CREATE OR REPLACE FUNCTION public.impedir_arquivamento_nao_admin() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $f$
begin
  if public.usuario_atual() is null or public.eh_admin() then return new; end if;
  if tg_op = 'INSERT' and new.archived_at is not null then
    raise exception 'Apenas administradores podem arquivar.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.archived_at is distinct from old.archived_at then
    if new.archived_at is null then
      raise exception 'Apenas administradores podem restaurar itens arquivados.' using errcode = '42501';
    end if;
    raise exception 'Apenas administradores podem arquivar.' using errcode = '42501';
  end if;
  return new;
end;
$f$;

CREATE OR REPLACE FUNCTION public.impedir_auto_rebaixamento() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $f$
begin
  if public.usuario_atual() is not null and new.id = public.usuario_atual()
     and (new.papel <> 'admin' or not new.ativo) and old.papel = 'admin' then
    raise exception 'Você não pode remover o seu próprio acesso de administrador.' using errcode = '42501';
  end if;
  return new;
end;
$f$;

CREATE OR REPLACE FUNCTION public.proteger_perfil() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $f$
begin
  if public.usuario_atual() is null or public.eh_admin() then return new; end if;
  if new.id is distinct from old.id
     or new.nome is distinct from old.nome
     or new.email is distinct from old.email
     or new.iniciais is distinct from old.iniciais
     or new.regiao is distinct from old.regiao
     or new.papel is distinct from old.papel
     or new.ativo is distinct from old.ativo
     or new.auth_user_id is distinct from old.auth_user_id
     or (new.precisa_trocar_senha and not old.precisa_trocar_senha) then
    raise exception 'Apenas administradores podem alterar esses dados.' using errcode = '42501';
  end if;
  return new;
end;
$f$;

CREATE OR REPLACE FUNCTION public.validar_decisao() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $f$
begin
  if new.opcao_escolhida_id is not null and not exists (
    select 1 from public.decisao_opcoes o where o.id = new.opcao_escolhida_id and o.decisao_id = new.id
  ) then
    raise exception 'A opção escolhida não pertence a esta decisão.' using errcode = '23514';
  end if;
  if new.status = 'decidida' and (tg_op = 'INSERT' or old.status = 'aberta'
      or old.opcao_escolhida_id is distinct from new.opcao_escolhida_id) then
    new.decidida_em := now();
    new.decidida_por := public.usuario_atual();
  elsif new.status = 'aberta' then
    new.opcao_escolhida_id := null; new.decidida_em := null; new.decidida_por := null;
  end if;
  return new;
end;
$f$;

CREATE OR REPLACE FUNCTION public.validar_tarefa() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $f$
declare
  pai record;
begin
  if new.parent_id is not null then
    select t.item_id, t.parent_id into pai from public.tarefas t where t.id = new.parent_id;
    if pai.parent_id is not null then
      raise exception 'Subtarefas só podem ter um nível.' using errcode = '23514';
    end if;
    if pai.item_id <> new.item_id then
      raise exception 'A subtarefa precisa pertencer ao mesmo item da tarefa.' using errcode = '23514';
    end if;
    if tg_op = 'UPDATE' and exists (select 1 from public.tarefas f where f.parent_id = new.id) then
      raise exception 'Uma tarefa com subtarefas não pode virar subtarefa.' using errcode = '23514';
    end if;
  end if;
  if new.concluida and (tg_op = 'INSERT' or not old.concluida) then
    new.concluida_em := now();
    new.concluida_por := public.usuario_atual();
  elsif not new.concluida then
    new.concluida_em := null; new.concluida_por := null;
  end if;
  return new;
end;
$f$;

CREATE OR REPLACE FUNCTION public.reordenar_frentes(p_ids uuid[]) RETURNS void LANGUAGE sql SET search_path TO '' AS
$f$ update public.frentes f set ordem = o.posicao from unnest(p_ids) with ordinality as o(id, posicao) where f.id = o.id; $f$;

CREATE OR REPLACE FUNCTION public.reordenar_itens(p_frente_id uuid, p_ids uuid[]) RETURNS void LANGUAGE sql SET search_path TO '' AS
$f$ update public.itens i set ordem = o.posicao from unnest(p_ids) with ordinality as o(id, posicao) where i.id = o.id and i.frente_id = p_frente_id; $f$;

CREATE OR REPLACE FUNCTION public.excluir_frente(p_frente_id uuid, p_destino uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql SET search_path TO '' AS $f$
declare
  excluidas integer;
  base integer;
begin
  if not public.eh_admin() then
    raise exception 'Apenas administradores podem excluir frentes.' using errcode = '42501';
  end if;
  if p_destino is not null then
    if p_destino = p_frente_id then
      raise exception 'Escolha uma frente diferente para receber os itens.' using errcode = '23514';
    end if;
    if not exists (select 1 from public.frentes where id = p_destino and archived_at is null) then
      raise exception 'A frente de destino não existe ou está arquivada.' using errcode = '23514';
    end if;
    select coalesce(max(ordem), 0) into base from public.itens where frente_id = p_destino;
    update public.itens set frente_id = p_destino, ordem = base + ordem where frente_id = p_frente_id;
  else
    delete from public.itens where frente_id = p_frente_id;
  end if;
  delete from public.frentes where id = p_frente_id;
  get diagnostics excluidas = row_count;
  if excluidas = 0 then
    raise exception 'Frente não encontrada.' using errcode = '23514';
  end if;
end;
$f$;

CREATE OR REPLACE FUNCTION public.registrar_atividade() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
declare
  linha jsonb;
  anterior jsonb;
  diff_antes jsonb := '{}';
  diff_depois jsonb := '{}';
  chave text;
  v_acao public.acao_atividade;
  v_entidade text;
  v_item_id uuid;
  v_frente_id uuid;
  v_contexto jsonb := '{}';
  v_item record;
  ignorar constant text[] := array['updated_at', 'ordem', 'concluida_em', 'concluida_por', 'decidida_em', 'decidida_por'];
begin
  if tg_op = 'DELETE' then linha := to_jsonb(old); else linha := to_jsonb(new); end if;

  v_entidade := case tg_table_name
    when 'frentes' then 'frente' when 'itens' then 'item' when 'tarefas' then 'tarefa'
    when 'decisoes' then 'decisao' when 'decisao_opcoes' then 'opcao' when 'notas' then 'nota'
    when 'atribuicoes' then 'atribuicao' end;

  if tg_table_name = 'frentes' then
    v_frente_id := (linha ->> 'id')::uuid;
    v_contexto := jsonb_build_object('frente', linha ->> 'nome');
  elsif tg_table_name = 'itens' then
    v_item_id := (linha ->> 'id')::uuid;
    v_frente_id := (linha ->> 'frente_id')::uuid;
    v_contexto := jsonb_build_object('item', linha ->> 'titulo');
  else
    if tg_table_name = 'decisao_opcoes' then
      select d.item_id into v_item_id from public.decisoes d where d.id = (linha ->> 'decisao_id')::uuid;
      if v_item_id is null then return null; end if;
      v_contexto := jsonb_build_object('opcao', linha ->> 'texto',
        'decisao', (select d.pergunta from public.decisoes d where d.id = (linha ->> 'decisao_id')::uuid));
    else
      v_item_id := (linha ->> 'item_id')::uuid;
    end if;

    select i.titulo, i.frente_id into v_item from public.itens i where i.id = v_item_id;
    if not found then return null; end if;
    v_frente_id := v_item.frente_id;
    v_contexto := v_contexto || jsonb_build_object('item', v_item.titulo);

    case tg_table_name
      when 'tarefas' then v_contexto := v_contexto || jsonb_build_object('tarefa', linha ->> 'titulo');
      when 'decisoes' then v_contexto := v_contexto || jsonb_build_object('decisao', linha ->> 'pergunta');
      when 'notas' then v_contexto := v_contexto || jsonb_build_object('nota', left(linha ->> 'texto', 120));
      when 'atribuicoes' then
        v_contexto := v_contexto || jsonb_build_object(
          'pessoa', (select p.nome from public.perfis p where p.id = (linha ->> 'pessoa_id')::uuid),
          'pessoa_id', linha ->> 'pessoa_id', 'papel', linha ->> 'papel');
      else null;
    end case;
  end if;

  if tg_op = 'INSERT' then
    v_acao := case when tg_table_name = 'atribuicoes' then 'atribuiu' else 'criou' end;
  elsif tg_op = 'DELETE' then
    v_acao := case when tg_table_name = 'atribuicoes' then 'desatribuiu' else 'excluiu' end;
  else
    anterior := to_jsonb(old);
    for chave in select jsonb_object_keys(linha) loop
      if not (chave = any (ignorar)) and (linha -> chave) is distinct from (anterior -> chave) then
        diff_antes := diff_antes || jsonb_build_object(chave, anterior -> chave);
        diff_depois := diff_depois || jsonb_build_object(chave, linha -> chave);
      end if;
    end loop;
    if diff_depois = '{}' then return null; end if;

    if diff_depois ? 'archived_at' then
      v_acao := case when (linha ->> 'archived_at') is null then 'restaurou' else 'arquivou' end;
    elsif tg_table_name = 'tarefas' and diff_depois ? 'concluida' then
      v_acao := case when (linha ->> 'concluida')::boolean then 'concluiu' else 'reabriu' end;
    elsif tg_table_name = 'decisoes' and diff_depois ? 'status' then
      v_acao := case when linha ->> 'status' = 'decidida' then 'decidiu' else 'reabriu_decisao' end;
    else
      v_acao := 'editou';
    end if;

    if tg_table_name = 'decisoes' and linha ->> 'opcao_escolhida_id' is not null then
      v_contexto := v_contexto || jsonb_build_object('opcao',
        (select o.texto from public.decisao_opcoes o where o.id = (linha ->> 'opcao_escolhida_id')::uuid));
    end if;
  end if;

  insert into public.atividades (ator_id, acao, entidade, entidade_id, item_id, frente_id, valor_anterior, valor_novo, contexto)
  values (public.usuario_atual(), v_acao, v_entidade, (linha ->> 'id')::uuid, v_item_id, v_frente_id,
    case when tg_op = 'UPDATE' then diff_antes end, case when tg_op = 'UPDATE' then diff_depois end, v_contexto);

  return null;
end;
$f$;

CREATE TRIGGER atribuicoes_atividade AFTER INSERT OR DELETE OR UPDATE ON public.atribuicoes FOR EACH ROW EXECUTE FUNCTION public.registrar_atividade();
CREATE TRIGGER configuracoes_updated_at BEFORE UPDATE ON public.configuracoes FOR EACH ROW EXECUTE FUNCTION public.tocar_updated_at();
CREATE TRIGGER decisao_opcoes_atividade AFTER INSERT OR DELETE OR UPDATE ON public.decisao_opcoes FOR EACH ROW EXECUTE FUNCTION public.registrar_atividade();
CREATE TRIGGER decisao_opcoes_trava_arquivamento BEFORE INSERT OR UPDATE ON public.decisao_opcoes FOR EACH ROW EXECUTE FUNCTION public.impedir_arquivamento_nao_admin();
CREATE TRIGGER decisoes_atividade AFTER INSERT OR DELETE OR UPDATE ON public.decisoes FOR EACH ROW EXECUTE FUNCTION public.registrar_atividade();
CREATE TRIGGER decisoes_trava_arquivamento BEFORE INSERT OR UPDATE ON public.decisoes FOR EACH ROW EXECUTE FUNCTION public.impedir_arquivamento_nao_admin();
CREATE TRIGGER decisoes_updated_at BEFORE UPDATE ON public.decisoes FOR EACH ROW EXECUTE FUNCTION public.tocar_updated_at();
CREATE TRIGGER decisoes_validar BEFORE INSERT OR UPDATE ON public.decisoes FOR EACH ROW EXECUTE FUNCTION public.validar_decisao();
CREATE TRIGGER frentes_atividade AFTER INSERT OR DELETE OR UPDATE ON public.frentes FOR EACH ROW EXECUTE FUNCTION public.registrar_atividade();
CREATE TRIGGER frentes_trava_arquivamento BEFORE INSERT OR UPDATE ON public.frentes FOR EACH ROW EXECUTE FUNCTION public.impedir_arquivamento_nao_admin();
CREATE TRIGGER frentes_updated_at BEFORE UPDATE ON public.frentes FOR EACH ROW EXECUTE FUNCTION public.tocar_updated_at();
CREATE TRIGGER itens_atividade AFTER INSERT OR DELETE OR UPDATE ON public.itens FOR EACH ROW EXECUTE FUNCTION public.registrar_atividade();
CREATE TRIGGER itens_normalizar_data BEFORE INSERT OR UPDATE ON public.itens FOR EACH ROW EXECUTE FUNCTION public.normalizar_data_item();
CREATE TRIGGER itens_trava_arquivamento BEFORE INSERT OR UPDATE ON public.itens FOR EACH ROW EXECUTE FUNCTION public.impedir_arquivamento_nao_admin();
CREATE TRIGGER itens_updated_at BEFORE UPDATE ON public.itens FOR EACH ROW EXECUTE FUNCTION public.tocar_updated_at();
CREATE TRIGGER notas_atividade AFTER INSERT OR DELETE OR UPDATE ON public.notas FOR EACH ROW EXECUTE FUNCTION public.registrar_atividade();
CREATE TRIGGER notas_trava_arquivamento BEFORE INSERT OR UPDATE ON public.notas FOR EACH ROW EXECUTE FUNCTION public.impedir_arquivamento_nao_admin();
CREATE TRIGGER notas_updated_at BEFORE UPDATE ON public.notas FOR EACH ROW EXECUTE FUNCTION public.tocar_updated_at();
CREATE TRIGGER perfis_auto_rebaixamento BEFORE UPDATE ON public.perfis FOR EACH ROW EXECUTE FUNCTION public.impedir_auto_rebaixamento();
CREATE TRIGGER perfis_proteger BEFORE UPDATE ON public.perfis FOR EACH ROW EXECUTE FUNCTION public.proteger_perfil();
CREATE TRIGGER perfis_updated_at BEFORE UPDATE ON public.perfis FOR EACH ROW EXECUTE FUNCTION public.tocar_updated_at();
CREATE TRIGGER tarefas_atividade AFTER INSERT OR DELETE OR UPDATE ON public.tarefas FOR EACH ROW EXECUTE FUNCTION public.registrar_atividade();
CREATE TRIGGER tarefas_trava_arquivamento BEFORE INSERT OR UPDATE ON public.tarefas FOR EACH ROW EXECUTE FUNCTION public.impedir_arquivamento_nao_admin();
CREATE TRIGGER tarefas_updated_at BEFORE UPDATE ON public.tarefas FOR EACH ROW EXECUTE FUNCTION public.tocar_updated_at();
CREATE TRIGGER tarefas_validar BEFORE INSERT OR UPDATE ON public.tarefas FOR EACH ROW EXECUTE FUNCTION public.validar_tarefa();
