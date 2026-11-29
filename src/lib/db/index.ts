import "server-only";
import { Pool, type PoolClient } from "pg";

/**
 * Acesso ao Postgres (Neon). Substitui o cliente do Supabase.
 *
 * - Leituras: `consultar`/`umaLinha` devolvem as linhas já como JSON gerado pelo
 *   próprio Postgres (datas em ISO, bigint como número), no mesmo formato que o
 *   Supabase devolvia — as telas não precisam mudar.
 * - Escritas: sempre dentro de `comUsuario(perfilId, ...)`, que abre uma transação e
 *   define `app.usuario_id`. Os triggers leem esse valor via `public.usuario_atual()`
 *   (autor do histórico, travas de admin, quem concluiu/decidiu).
 */

const globalParaPool = globalThis as unknown as { __poolPainel?: Pool };

export const pool =
  globalParaPool.__poolPainel ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: process.env.VERCEL ? 3 : 10,
    idleTimeoutMillis: 10_000,
  });
if (process.env.NODE_ENV !== "production") globalParaPool.__poolPainel = pool;

type Executor = Pick<PoolClient, "query"> | Pool;

/** Executa um SELECT e devolve as linhas como objetos JSON (formato do Supabase). */
export async function consultar<T>(
  sql: string,
  params: unknown[] = [],
  db: Executor = pool,
): Promise<T[]> {
  const { rows } = await db.query<{ r: T[] }>(
    `select coalesce(json_agg(x), '[]'::json) as r from (${sql}) x`,
    params,
  );
  return rows[0]?.r ?? [];
}

/** Primeira linha do SELECT, ou null. */
export async function umaLinha<T>(
  sql: string,
  params: unknown[] = [],
  db: Executor = pool,
): Promise<T | null> {
  const linhas = await consultar<T>(sql, params, db);
  return linhas[0] ?? null;
}

/** Comando sem retorno de linhas (INSERT/UPDATE/DELETE). Devolve quantas linhas afetou. */
export async function executar(
  sql: string,
  params: unknown[] = [],
  db: Executor = pool,
): Promise<number> {
  const r = await db.query(sql, params);
  return r.rowCount ?? 0;
}

export type Transacao = PoolClient;

/**
 * Roda `fn` numa transação "em nome" do perfil informado. Se `fn` lançar, desfaz tudo
 * e relança o erro do Postgres (com `code` e `message`, que `traduzirErro` entende).
 */
export async function comUsuario<T>(
  perfilId: string,
  fn: (tx: Transacao) => Promise<T>,
): Promise<T> {
  const cliente = await pool.connect();
  try {
    await cliente.query("begin");
    await cliente.query("select set_config('app.usuario_id', $1, true)", [perfilId]);
    const resultado = await fn(cliente);
    await cliente.query("commit");
    return resultado;
  } catch (erro) {
    await cliente.query("rollback").catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}
