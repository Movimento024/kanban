/**
 * Verifica as regras de permissão que ficam no banco (triggers), sem passar pela UI.
 * Roda tudo dentro de uma transação desfeita no final: não altera os dados.
 *
 *   pnpm test:permissoes            (usa a DATABASE_URL do .env.local)
 *
 * Precisa de pelo menos um admin e um líder ativos e de um item ativo no banco.
 * As demais regras (quem pode chamar cada ação) ficam nas server actions.
 */
import { config } from "dotenv";
import { Pool, type PoolClient } from "pg";

config({ path: ".env.local", quiet: true });

let falhas = 0;
function verificar(descricao: string, ok: boolean, detalhe?: string) {
  console.log(`${ok ? "✓" : "✗"} ${descricao}${!ok && detalhe ? ` — ${detalhe}` : ""}`);
  if (!ok) falhas++;
}

async function como(db: PoolClient, perfilId: string) {
  await db.query("select set_config('app.usuario_id', $1, true)", [perfilId]);
}

async function bloqueado(db: PoolClient, sql: string, params: unknown[] = []) {
  await db.query("savepoint t");
  try {
    await db.query(sql, params);
    await db.query("release savepoint t");
    return false;
  } catch (e) {
    await db.query("rollback to savepoint t");
    return (e as { code?: string }).code === "42501";
  }
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = await pool.connect();
  try {
    await db.query("begin");
    const { rows: admins } = await db.query(
      "select id from perfis where papel = 'admin' and ativo limit 1",
    );
    const { rows: lideres } = await db.query(
      "select id, nome from perfis where papel = 'lider' and ativo limit 1",
    );
    const { rows: itens } = await db.query(
      "select id from itens where archived_at is null limit 1",
    );
    if (!admins[0] || !lideres[0] || !itens[0])
      throw new Error("Precisa de um admin, um líder e um item ativos.");
    const [admin, lider, item] = [admins[0].id, lideres[0], itens[0].id];

    await como(db, lider.id);
    await db.query("update itens set local = 'Teste' where id = $1", [item]);
    const { rows: hist } = await db.query(
      "select ator_id from atividades where item_id = $1 order by id desc limit 1",
      [item],
    );
    verificar("Líder edita item e o histórico registra quem foi", hist[0]?.ator_id === lider.id);
    verificar(
      "Líder não arquiva item",
      await bloqueado(db, "update itens set archived_at = now() where id = $1", [item]),
    );
    verificar(
      "Líder não muda o próprio papel",
      await bloqueado(db, "update perfis set papel = 'admin' where id = $1", [lider.id]),
    );
    verificar(
      "Líder não exclui frente",
      await bloqueado(db, "select public.excluir_frente(gen_random_uuid())"),
    );

    await como(db, admin);
    await db.query("savepoint a");
    let arquivou = true;
    try {
      await db.query("update itens set archived_at = now() where id = $1", [item]);
    } catch {
      arquivou = false;
    }
    await db.query("rollback to savepoint a");
    verificar("Admin arquiva item", arquivou);
    verificar(
      "Admin não remove o próprio acesso de admin",
      await bloqueado(db, "update perfis set papel = 'lider' where id = $1", [admin]),
    );
  } finally {
    await db.query("rollback");
    db.release();
    await pool.end();
  }
  console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
