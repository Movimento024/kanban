"use server";

import { z } from "zod";
import { consultar, executar, umaLinha } from "@/lib/db";
import type { Database } from "@/lib/db/database.types";
import type { RegiaoPessoa } from "@/lib/constantes";
import { falha, sucesso, type Resultado } from "@/server/resultado";
import { obterPerfilAtual } from "@/server/sessao";

export type AtividadeNova = Database["public"]["Tables"]["atividades"]["Row"];
export type PessoaPresente = { id: string; nome: string; iniciais: string; regiao: RegiaoPessoa };

export type Novidades = {
  /** Maior id de `atividades` até agora (use no próximo pedido). */
  ultimoId: number;
  /** Muda quando frentes/itens mudam (inclui reordenações, que não entram no histórico). */
  versao: string;
  atividades: AtividadeNova[];
  presentes: PessoaPresente[];
};

const entrada = z.object({
  ultimoId: z.number().int().min(0).nullable(),
  itemAberto: z.guid().nullable(),
});

/**
 * Consulta leve feita periodicamente pelas abas abertas (substitui o Supabase Realtime):
 * devolve o histórico novo desde `ultimoId`, uma "versão" de frentes/itens e quem mais
 * está com o mesmo item aberto (e registra a minha presença nele).
 */
export async function buscarNovidades(
  ultimoId: number | null,
  itemAberto: string | null,
): Promise<Resultado<Novidades>> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha("Sua sessão expirou. Entre de novo.");
  const v = entrada.safeParse({ ultimoId, itemAberto });
  if (!v.success) return falha("Dados inválidos.");

  try {
    if (v.data.itemAberto) {
      await executar(
        `insert into presencas (item_id, perfil_id) values ($1, $2)
         on conflict (item_id, perfil_id) do update set visto_em = now()`,
        [v.data.itemAberto, perfil.id],
      ).catch(() => 0); // item excluído no meio do caminho: ignora
    }

    const [estado, atividades, presentes] = await Promise.all([
      umaLinha<{ ultimo_id: number; versao: string }>(
        `select coalesce((select max(id) from atividades), 0)::int as ultimo_id,
                concat_ws('|', (select max(updated_at) from itens), (select count(*) from itens),
                               (select max(updated_at) from frentes), (select count(*) from frentes))
                  as versao`,
      ),
      v.data.ultimoId === null
        ? Promise.resolve([])
        : consultar<AtividadeNova>("select * from atividades where id > $1 order by id limit 100", [
            v.data.ultimoId,
          ]),
      v.data.itemAberto
        ? consultar<PessoaPresente>(
            `select p.id, p.nome, p.iniciais, p.regiao
               from presencas pr join perfis p on p.id = pr.perfil_id
              where pr.item_id = $1 and pr.perfil_id <> $2 and p.ativo
                and pr.visto_em > now() - interval '30 seconds'
              order by p.nome`,
            [v.data.itemAberto, perfil.id],
          )
        : Promise.resolve([]),
    ]);

    return sucesso({
      ultimoId: estado?.ultimo_id ?? 0,
      versao: estado?.versao ?? "",
      atividades,
      presentes,
    });
  } catch {
    return falha("Sem conexão com o servidor.");
  }
}

/** Ao fechar o item, sai da lista de presença na hora. */
export async function sairDoItem(itemId: string): Promise<void> {
  const perfil = await obterPerfilAtual();
  if (!perfil || !z.guid().safeParse(itemId).success) return;
  await executar("delete from presencas where item_id = $1 and perfil_id = $2", [
    itemId,
    perfil.id,
  ]).catch(() => 0);
}
