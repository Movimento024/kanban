import "server-only";
import { executar, type Transacao } from "@/lib/db";

/**
 * Coloca pessoas num item com um papel (usado aqui e no painel do item).
 * Quem já está no item só muda de papel. Se alguém vira responsável, o
 * responsável anterior passa a apoio (ninguém sai do item).
 */
export async function gravarAtribuicoes(
  tx: Transacao,
  itemId: string,
  pessoaIds: string[],
  papel: "responsavel" | "apoio",
) {
  if (papel === "responsavel") {
    await executar(
      `update atribuicoes set papel = 'apoio'
        where item_id = $1 and papel = 'responsavel' and pessoa_id <> $2`,
      [itemId, pessoaIds[0]],
      tx,
    );
  }
  for (const pessoaId of pessoaIds) {
    await executar(
      `insert into atribuicoes (item_id, pessoa_id, papel) values ($1, $2, $3)
       on conflict (item_id, pessoa_id) do update set papel = excluded.papel`,
      [itemId, pessoaId, papel],
      tx,
    );
  }
}
