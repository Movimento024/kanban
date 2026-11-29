import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { consultar, umaLinha } from "@/lib/db";
import type { Database } from "@/lib/db/database.types";

export type Frente = Database["public"]["Tables"]["frentes"]["Row"];

/** Frentes ativas, na ordem das abas. Memoizado por requisição. */
export const listarFrentes = cache(async (): Promise<Frente[]> => {
  await connection();
  return consultar<Frente>(
    "select * from frentes where archived_at is null order by ordem, created_at",
  );
});

/** Todas as frentes, inclusive arquivadas (Admin › Frentes), com a contagem de itens. */
export async function listarTodasFrentes() {
  await connection();
  return consultar<Frente & { totalItens: number }>(
    `select f.*, (select count(*)::int from itens i where i.frente_id = f.id) as "totalItens"
       from frentes f
      order by f.archived_at nulls first, f.ordem`,
  );
}

export const obterFrente = cache(async (id: string): Promise<Frente | null> => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  await connection();
  return umaLinha<Frente>("select * from frentes where id = $1", [id]);
});
