import "server-only";
import { connection } from "next/server";
import { consultar } from "@/lib/db";
import type { Database } from "@/lib/db/database.types";

type Tabelas = Database["public"]["Tables"];
export type PessoaResumo = Pick<
  Tabelas["perfis"]["Row"],
  "id" | "nome" | "iniciais" | "regiao" | "ativo"
>;

export type ItemResumo = Pick<
  Tabelas["itens"]["Row"],
  | "id"
  | "frente_id"
  | "titulo"
  | "descricao"
  | "data_hora"
  | "data_hora_fim"
  | "status"
  | "regiao"
  | "local"
  | "ordem"
  | "data_precisao"
  | "data_inicio"
  | "data_fim"
  | "data_periodo"
  | "data_texto"
  | "recorrencia"
  | "recorrencia_dia_semana"
  | "recorrencia_estreia"
  | "recorrencia_texto"
  | "canais"
> & {
  responsavel: PessoaResumo | null;
  apoio: PessoaResumo[];
  tarefasTotal: number;
  tarefasConcluidas: number;
  decisoesAbertas: number;
};

/** Item + responsável, apoio e contagens (tarefas e decisões ativas). `where` usa o alias `i`. */
const SELECT_ITENS = (where: string) => `
  select
    i.id, i.frente_id, i.titulo, i.descricao, i.status, i.regiao, i.local, i.ordem,
    i.data_hora, i.data_hora_fim, i.data_precisao, i.data_inicio, i.data_fim, i.data_periodo,
    i.data_texto, i.recorrencia, i.recorrencia_dia_semana, i.recorrencia_estreia,
    i.recorrencia_texto, i.canais,
    (select json_build_object('id', p.id, 'nome', p.nome, 'iniciais', p.iniciais,
                              'regiao', p.regiao, 'ativo', p.ativo)
       from atribuicoes a join perfis p on p.id = a.pessoa_id
      where a.item_id = i.id and a.papel = 'responsavel' limit 1) as responsavel,
    coalesce((select json_agg(json_build_object('id', p.id, 'nome', p.nome, 'iniciais', p.iniciais,
                                                'regiao', p.regiao, 'ativo', p.ativo)
                              order by a.created_at)
                from atribuicoes a join perfis p on p.id = a.pessoa_id
               where a.item_id = i.id and a.papel = 'apoio'), '[]'::json) as apoio,
    (select count(*)::int from tarefas t where t.item_id = i.id and t.archived_at is null)
      as "tarefasTotal",
    (select count(*)::int from tarefas t
      where t.item_id = i.id and t.archived_at is null and t.concluida) as "tarefasConcluidas",
    (select count(*)::int from decisoes d
      where d.item_id = i.id and d.archived_at is null and d.status = 'aberta') as "decisoesAbertas"
  from itens i
  where ${where}
  order by i.ordem, i.created_at`;

/** Itens ativos de uma frente, com responsável, apoio e contagens. */
export async function listarItensDaFrente(frenteId: string): Promise<ItemResumo[]> {
  await connection();
  return consultar<ItemResumo>(SELECT_ITENS("i.frente_id = $1 and i.archived_at is null"), [
    frenteId,
  ]);
}

/** Itens ativos de todas as frentes ativas (Visão geral, Por líder). */
export async function listarItensAtivos(): Promise<ItemResumo[]> {
  await connection();
  return consultar<ItemResumo>(
    SELECT_ITENS(
      `i.archived_at is null
       and exists (select 1 from frentes f where f.id = i.frente_id and f.archived_at is null)`,
    ),
  );
}
