import "server-only";
import { connection } from "next/server";
import { consultar, umaLinha } from "@/lib/db";
import type { Database } from "@/lib/db/database.types";
import type { PessoaResumo } from "@/server/consultas/itens";

type T = Database["public"]["Tables"];

export type ItemCompleto = T["itens"]["Row"] & {
  frente: Pick<T["frentes"]["Row"], "id" | "nome" | "cor" | "icone" | "layout"> | null;
};
export type Atribuicao = Pick<T["atribuicoes"]["Row"], "id" | "papel" | "created_at"> & {
  pessoa: PessoaResumo;
};
export type Tarefa = T["tarefas"]["Row"];
export type Opcao = T["decisao_opcoes"]["Row"];
export type Decisao = T["decisoes"]["Row"] & { opcoes: Opcao[] };
export type Nota = T["notas"]["Row"] & {
  autor: Pick<PessoaResumo, "id" | "nome" | "iniciais" | "regiao"> | null;
};
export type Atividade = T["atividades"]["Row"] & { ator: { nome: string } | null };

export type DetalheItem = {
  item: ItemCompleto;
  atribuicoes: Atribuicao[];
  tarefas: Tarefa[];
  decisoes: Decisao[];
  notas: Nota[];
  atividades: Atividade[];
  pessoas: PessoaResumo[];
};

const porOrdem = <X extends { ordem: number; created_at: string }>(a: X, b: X) =>
  a.ordem - b.ordem || a.created_at.localeCompare(b.created_at);

/** Tudo o que o painel do item precisa. Retorna null se não existir ou estiver arquivado. */
export async function obterDetalheItem(id: string): Promise<DetalheItem | null> {
  await connection();
  const [item, atribuicoes, tarefas, decisoes, notas, atividades, pessoas] = await Promise.all([
    umaLinha<ItemCompleto>(
      `select i.*,
              (select json_build_object('id', f.id, 'nome', f.nome, 'cor', f.cor,
                                        'icone', f.icone, 'layout', f.layout)
                 from frentes f where f.id = i.frente_id) as frente
         from itens i where i.id = $1`,
      [id],
    ),
    consultar<Atribuicao>(
      `select a.id, a.papel, a.created_at,
              json_build_object('id', p.id, 'nome', p.nome, 'iniciais', p.iniciais,
                                'regiao', p.regiao, 'ativo', p.ativo) as pessoa
         from atribuicoes a join perfis p on p.id = a.pessoa_id
        where a.item_id = $1`,
      [id],
    ),
    consultar<Tarefa>("select * from tarefas where item_id = $1 and archived_at is null", [id]),
    consultar<Decisao>(
      `select d.*,
              coalesce((select json_agg(o) from decisao_opcoes o where o.decisao_id = d.id),
                       '[]'::json) as opcoes
         from decisoes d
        where d.item_id = $1 and d.archived_at is null`,
      [id],
    ),
    consultar<Nota>(
      `select n.*,
              (select json_build_object('id', p.id, 'nome', p.nome, 'iniciais', p.iniciais,
                                        'regiao', p.regiao)
                 from perfis p where p.id = n.autor_id) as autor
         from notas n
        where n.item_id = $1 and n.archived_at is null
        order by n.created_at`,
      [id],
    ),
    consultar<Atividade>(
      `select a.*, (select json_build_object('nome', p.nome) from perfis p where p.id = a.ator_id)
                     as ator
         from atividades a
        where a.item_id = $1
        order by a.created_at desc
        limit 50`,
      [id],
    ),
    consultar<PessoaResumo>(
      "select id, nome, iniciais, regiao, ativo from perfis where ativo order by nome",
    ),
  ]);

  if (!item || item.archived_at) return null;

  // Subtarefas cujo pai foi arquivado também saem do painel.
  const ativas = new Set(tarefas.map((t) => t.id));
  return {
    item,
    atribuicoes: atribuicoes.sort(
      (a, b) =>
        Number(b.papel === "responsavel") - Number(a.papel === "responsavel") ||
        a.pessoa.nome.localeCompare(b.pessoa.nome),
    ),
    tarefas: tarefas.filter((t) => !t.parent_id || ativas.has(t.parent_id)).sort(porOrdem),
    decisoes: decisoes.sort(porOrdem).map((d) => ({
      ...d,
      // A opção escolhida continua visível mesmo se for arquivada depois.
      opcoes: d.opcoes
        .filter((o) => !o.archived_at || o.id === d.opcao_escolhida_id)
        .sort(porOrdem),
    })),
    notas,
    atividades,
    pessoas,
  };
}
