import "server-only";
import { connection } from "next/server";
import { consultar, umaLinha } from "@/lib/db";
import type { Database } from "@/lib/db/database.types";
import { listarItensAtivos, type ItemResumo, type PessoaResumo } from "@/server/consultas/itens";

type T = Database["public"]["Tables"];

export type TarefaResumo = Pick<
  T["tarefas"]["Row"],
  "id" | "titulo" | "concluida" | "prazo" | "responsavel_id" | "item_id" | "parent_id"
>;
export type DecisaoResumo = Pick<T["decisoes"]["Row"], "id" | "pergunta" | "prazo" | "item_id">;

/** Tudo o que a Visão geral e o Por líder precisam, das frentes ativas. */
export type Panorama = {
  itens: ItemResumo[];
  tarefas: TarefaResumo[];
  decisoesAbertas: DecisaoResumo[];
  pessoas: PessoaResumo[];
  limiteSobrecarga: number;
};

export const LIMITE_SOBRECARGA_PADRAO = 5;

export async function obterPanorama(): Promise<Panorama> {
  await connection();
  const [itens, tarefas, decisoes, pessoas, limite] = await Promise.all([
    listarItensAtivos(),
    consultar<TarefaResumo>(
      `select id, titulo, concluida, prazo, responsavel_id, item_id, parent_id
         from tarefas where archived_at is null
        order by prazo nulls last, ordem`,
    ),
    consultar<DecisaoResumo>(
      `select id, pergunta, prazo, item_id
         from decisoes where status = 'aberta' and archived_at is null
        order by prazo nulls last, created_at`,
    ),
    consultar<PessoaResumo>(
      "select id, nome, iniciais, regiao, ativo from perfis where ativo order by nome",
    ),
    umaLinha<{ valor: unknown }>(
      "select valor from configuracoes where chave = 'limite_sobrecarga'",
    ),
  ]);

  // Só o que pertence a itens ativos (de frentes ativas); subtarefa de tarefa arquivada sai junto.
  const ativos = new Set(itens.map((i) => i.id));
  const tarefasAtivas = new Set(tarefas.map((t) => t.id));
  const valor = Number(limite?.valor);

  return {
    itens,
    tarefas: tarefas.filter(
      (t) => ativos.has(t.item_id) && (!t.parent_id || tarefasAtivas.has(t.parent_id)),
    ),
    decisoesAbertas: decisoes.filter((d) => ativos.has(d.item_id)),
    pessoas,
    limiteSobrecarga: Number.isInteger(valor) && valor > 0 ? valor : LIMITE_SOBRECARGA_PADRAO,
  };
}
