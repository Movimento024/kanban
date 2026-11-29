-- Planejamento (migrado do Supabase em 2026-11-29). Já aplicado no Neon "movimento-024".
-- auth.uid() do Supabase virou public.usuario_atual(): o servidor define o usuário logado
-- em cada transação com  select set_config('app.usuario_id', '<perfis.id>', true).
-- Não há RLS: a autorização é feita no servidor (server actions) + triggers abaixo.

CREATE TYPE public.acao_atividade AS ENUM ('criou','editou','atribuiu','desatribuiu','concluiu','reabriu','decidiu','reabriu_decisao','arquivou','restaurou','excluiu');
CREATE TYPE public.layout_frente AS ENUM ('linha_do_tempo','cadencia','lista');
CREATE TYPE public.papel_atribuicao AS ENUM ('responsavel','apoio');
CREATE TYPE public.papel_usuario AS ENUM ('admin','lider');
CREATE TYPE public.periodo_ano AS ENUM ('s1','s2','t1','t2','t3','t4','meio_ano');
CREATE TYPE public.precisao_data AS ENUM ('exata','intervalo','mes','periodo','a_definir');
CREATE TYPE public.recorrencia AS ENUM ('nenhuma','semanal','quinzenal','mensal');
CREATE TYPE public.regiao_item AS ENUM ('SP','Nordeste','Nacional');
CREATE TYPE public.regiao_pessoa AS ENUM ('SP','Nordeste','SP_Nordeste');
CREATE TYPE public.status_decisao AS ENUM ('aberta','decidida');
CREATE TYPE public.status_item AS ENUM ('ideia','em_definicao','confirmado','realizado','cancelado');

CREATE OR REPLACE FUNCTION public.usuario_atual() RETURNS uuid LANGUAGE sql STABLE AS
$f$ select nullif(current_setting('app.usuario_id', true), '')::uuid $f$;

CREATE TABLE public.perfis (id uuid NOT NULL DEFAULT gen_random_uuid(), nome text NOT NULL, email text NOT NULL, iniciais text NOT NULL, regiao regiao_pessoa NOT NULL, papel papel_usuario DEFAULT 'lider' NOT NULL, ativo boolean DEFAULT true NOT NULL, precisa_trocar_senha boolean DEFAULT true NOT NULL, auth_user_id text UNIQUE, created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL);
CREATE TABLE public.frentes (id uuid DEFAULT gen_random_uuid() NOT NULL, nome text NOT NULL, descricao text, cor text NOT NULL, icone text NOT NULL, ordem integer DEFAULT 0 NOT NULL, layout layout_frente NOT NULL, created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL, created_by uuid DEFAULT public.usuario_atual(), archived_at timestamptz);
CREATE TABLE public.itens (id uuid DEFAULT gen_random_uuid() NOT NULL, frente_id uuid NOT NULL, titulo text NOT NULL, descricao text, regiao regiao_item NOT NULL, local text, status status_item DEFAULT 'ideia' NOT NULL, data_precisao precisao_data DEFAULT 'a_definir' NOT NULL, data_inicio date, data_fim date, data_hora time, data_periodo periodo_ano, data_texto text, recorrencia recorrencia DEFAULT 'nenhuma' NOT NULL, recorrencia_dia_semana smallint, recorrencia_estreia date, recorrencia_texto text, canais text[] DEFAULT '{}' NOT NULL, ordem integer DEFAULT 0 NOT NULL, created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL, created_by uuid DEFAULT public.usuario_atual(), archived_at timestamptz, data_hora_fim time);
CREATE TABLE public.atribuicoes (id uuid DEFAULT gen_random_uuid() NOT NULL, item_id uuid NOT NULL, pessoa_id uuid NOT NULL, papel papel_atribuicao NOT NULL, atribuido_por uuid DEFAULT public.usuario_atual(), created_at timestamptz DEFAULT now() NOT NULL);
CREATE TABLE public.tarefas (id uuid DEFAULT gen_random_uuid() NOT NULL, item_id uuid NOT NULL, parent_id uuid, titulo text NOT NULL, concluida boolean DEFAULT false NOT NULL, concluida_em timestamptz, concluida_por uuid, responsavel_id uuid, prazo date, ordem integer DEFAULT 0 NOT NULL, created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL, created_by uuid DEFAULT public.usuario_atual(), archived_at timestamptz);
CREATE TABLE public.decisoes (id uuid DEFAULT gen_random_uuid() NOT NULL, item_id uuid NOT NULL, pergunta text NOT NULL, status status_decisao DEFAULT 'aberta' NOT NULL, opcao_escolhida_id uuid, decidida_por uuid, decidida_em timestamptz, prazo date, campo_relacionado text, ordem integer DEFAULT 0 NOT NULL, created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL, created_by uuid DEFAULT public.usuario_atual(), archived_at timestamptz);
CREATE TABLE public.decisao_opcoes (id uuid DEFAULT gen_random_uuid() NOT NULL, decisao_id uuid NOT NULL, texto text NOT NULL, ordem integer DEFAULT 0 NOT NULL, created_at timestamptz DEFAULT now() NOT NULL, created_by uuid DEFAULT public.usuario_atual(), archived_at timestamptz);
CREATE TABLE public.notas (id uuid DEFAULT gen_random_uuid() NOT NULL, item_id uuid NOT NULL, autor_id uuid DEFAULT public.usuario_atual(), texto text NOT NULL, created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL, archived_at timestamptz);
CREATE TABLE public.configuracoes (chave text NOT NULL, valor jsonb NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL);
CREATE TABLE public.atividades (id bigint GENERATED ALWAYS AS IDENTITY NOT NULL, ator_id uuid, acao acao_atividade NOT NULL, entidade text NOT NULL, entidade_id uuid NOT NULL, item_id uuid, frente_id uuid, valor_anterior jsonb, valor_novo jsonb, contexto jsonb DEFAULT '{}' NOT NULL, created_at timestamptz DEFAULT now() NOT NULL);

ALTER TABLE public.atividades ADD CONSTRAINT atividades_pkey PRIMARY KEY (id);
ALTER TABLE public.atribuicoes ADD CONSTRAINT atribuicoes_pkey PRIMARY KEY (id);
ALTER TABLE public.configuracoes ADD CONSTRAINT configuracoes_pkey PRIMARY KEY (chave);
ALTER TABLE public.decisao_opcoes ADD CONSTRAINT decisao_opcoes_pkey PRIMARY KEY (id);
ALTER TABLE public.decisoes ADD CONSTRAINT decisoes_pkey PRIMARY KEY (id);
ALTER TABLE public.frentes ADD CONSTRAINT frentes_pkey PRIMARY KEY (id);
ALTER TABLE public.itens ADD CONSTRAINT itens_pkey PRIMARY KEY (id);
ALTER TABLE public.notas ADD CONSTRAINT notas_pkey PRIMARY KEY (id);
ALTER TABLE public.perfis ADD CONSTRAINT perfis_pkey PRIMARY KEY (id);
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_pkey PRIMARY KEY (id);
ALTER TABLE public.atribuicoes ADD CONSTRAINT atribuicoes_item_id_pessoa_id_key UNIQUE (item_id, pessoa_id);
ALTER TABLE public.decisao_opcoes ADD CONSTRAINT decisao_opcoes_texto_check CHECK (length(trim(texto)) > 0);
ALTER TABLE public.decisoes ADD CONSTRAINT decisoes_pergunta_check CHECK (length(trim(pergunta)) > 0);
ALTER TABLE public.decisoes ADD CONSTRAINT decisoes_campo_relacionado_check CHECK (campo_relacionado = ANY (ARRAY['local','data']));
ALTER TABLE public.decisoes ADD CONSTRAINT decisoes_status_coerente CHECK (status = 'aberta' OR opcao_escolhida_id IS NOT NULL);
ALTER TABLE public.frentes ADD CONSTRAINT frentes_nome_check CHECK (length(trim(nome)) > 0);
ALTER TABLE public.itens ADD CONSTRAINT itens_recorrencia_dia_semana_check CHECK (recorrencia_dia_semana >= 0 AND recorrencia_dia_semana <= 6);
ALTER TABLE public.itens ADD CONSTRAINT itens_hora_coerente CHECK ((data_hora IS NULL OR data_precisao = ANY (ARRAY['exata'::precisao_data,'intervalo'::precisao_data])) AND (data_hora_fim IS NULL OR data_hora IS NOT NULL) AND (data_hora_fim IS NULL OR data_inicio <> data_fim OR data_hora_fim > data_hora));
ALTER TABLE public.itens ADD CONSTRAINT itens_titulo_check CHECK (length(trim(titulo)) > 0);
ALTER TABLE public.itens ADD CONSTRAINT itens_data_coerente CHECK ((data_precisao = 'a_definir' AND data_inicio IS NULL AND data_fim IS NULL) OR (data_precisao <> 'a_definir' AND data_inicio IS NOT NULL AND data_fim IS NOT NULL AND data_fim >= data_inicio));
ALTER TABLE public.itens ADD CONSTRAINT itens_periodo_coerente CHECK ((data_precisao = 'periodo') = (data_periodo IS NOT NULL));
ALTER TABLE public.notas ADD CONSTRAINT notas_texto_check CHECK (length(trim(texto)) > 0);
ALTER TABLE public.perfis ADD CONSTRAINT perfis_email_key UNIQUE (email);
ALTER TABLE public.perfis ADD CONSTRAINT perfis_nome_check CHECK (length(trim(nome)) > 0);
ALTER TABLE public.perfis ADD CONSTRAINT perfis_iniciais_check CHECK (length(iniciais) BETWEEN 1 AND 3);
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_titulo_check CHECK (length(trim(titulo)) > 0);
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_check CHECK (parent_id IS DISTINCT FROM id);

ALTER TABLE public.atividades ADD CONSTRAINT atividades_ator_id_fkey FOREIGN KEY (ator_id) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.atribuicoes ADD CONSTRAINT atribuicoes_item_id_fkey FOREIGN KEY (item_id) REFERENCES itens(id) ON DELETE CASCADE;
ALTER TABLE public.atribuicoes ADD CONSTRAINT atribuicoes_pessoa_id_fkey FOREIGN KEY (pessoa_id) REFERENCES perfis(id) ON DELETE CASCADE;
ALTER TABLE public.atribuicoes ADD CONSTRAINT atribuicoes_atribuido_por_fkey FOREIGN KEY (atribuido_por) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.decisao_opcoes ADD CONSTRAINT decisao_opcoes_decisao_id_fkey FOREIGN KEY (decisao_id) REFERENCES decisoes(id) ON DELETE CASCADE;
ALTER TABLE public.decisao_opcoes ADD CONSTRAINT decisao_opcoes_created_by_fkey FOREIGN KEY (created_by) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.decisoes ADD CONSTRAINT decisoes_created_by_fkey FOREIGN KEY (created_by) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.decisoes ADD CONSTRAINT decisoes_item_id_fkey FOREIGN KEY (item_id) REFERENCES itens(id) ON DELETE CASCADE;
ALTER TABLE public.decisoes ADD CONSTRAINT decisoes_decidida_por_fkey FOREIGN KEY (decidida_por) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.decisoes ADD CONSTRAINT decisoes_opcao_escolhida_fk FOREIGN KEY (opcao_escolhida_id) REFERENCES decisao_opcoes(id);
ALTER TABLE public.frentes ADD CONSTRAINT frentes_created_by_fkey FOREIGN KEY (created_by) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.itens ADD CONSTRAINT itens_frente_id_fkey FOREIGN KEY (frente_id) REFERENCES frentes(id) ON DELETE RESTRICT;
ALTER TABLE public.itens ADD CONSTRAINT itens_created_by_fkey FOREIGN KEY (created_by) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.notas ADD CONSTRAINT notas_item_id_fkey FOREIGN KEY (item_id) REFERENCES itens(id) ON DELETE CASCADE;
ALTER TABLE public.notas ADD CONSTRAINT notas_autor_id_fkey FOREIGN KEY (autor_id) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_responsavel_id_fkey FOREIGN KEY (responsavel_id) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_created_by_fkey FOREIGN KEY (created_by) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_concluida_por_fkey FOREIGN KEY (concluida_por) REFERENCES perfis(id) ON DELETE SET NULL;
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES tarefas(id) ON DELETE CASCADE;
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_item_id_fkey FOREIGN KEY (item_id) REFERENCES itens(id) ON DELETE CASCADE;

CREATE INDEX atividades_frente_idx ON public.atividades (frente_id, created_at DESC);
CREATE INDEX atividades_item_idx ON public.atividades (item_id, created_at DESC);
CREATE INDEX atividades_ator_idx ON public.atividades (ator_id, created_at DESC);
CREATE INDEX atividades_created_idx ON public.atividades (created_at DESC);
CREATE INDEX atribuicoes_pessoa_idx ON public.atribuicoes (pessoa_id);
CREATE UNIQUE INDEX atribuicoes_um_responsavel ON public.atribuicoes (item_id) WHERE (papel = 'responsavel');
CREATE INDEX decisao_opcoes_decisao_idx ON public.decisao_opcoes (decisao_id, ordem);
CREATE INDEX decisoes_item_idx ON public.decisoes (item_id, ordem);
CREATE INDEX itens_data_idx ON public.itens (data_inicio);
CREATE INDEX itens_frente_idx ON public.itens (frente_id, ordem);
CREATE INDEX notas_item_idx ON public.notas (item_id, created_at);
CREATE INDEX tarefas_responsavel_idx ON public.tarefas (responsavel_id);
CREATE INDEX tarefas_item_idx ON public.tarefas (item_id, ordem);
