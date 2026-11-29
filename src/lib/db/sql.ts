import "server-only";
import type { Transacao } from "@/lib/db";

/** Nomes de tabela/coluna vêm sempre do código, nunca do usuário — mesmo assim, conferimos. */
function ident(nome: string) {
  if (!/^[a-z_][a-z0-9_]*$/.test(nome)) throw new Error(`Identificador inválido: ${nome}`);
  return nome;
}

type Dados = Record<string, unknown>;

/** INSERT a partir de um objeto { coluna: valor } (undefined é ignorado). Devolve a linha criada. */
export async function inserir<R = { id: string }>(
  tx: Transacao,
  tabela: string,
  dados: Dados,
  retornar = "id",
): Promise<R> {
  const entradas = Object.entries(dados).filter(([, v]) => v !== undefined);
  const colunas = entradas.map(([c]) => ident(c)).join(", ");
  const valores = entradas.map((_, i) => `$${i + 1}`).join(", ");
  const { rows } = await tx.query(
    `insert into ${ident(tabela)} (${colunas}) values (${valores}) returning ${retornar}`,
    entradas.map(([, v]) => v),
  );
  return rows[0] as R;
}

/**
 * UPDATE a partir de um objeto { coluna: valor } (undefined é ignorado).
 * `where` usa parâmetros numerados a partir de $1 (são deslocados automaticamente).
 * Devolve quantas linhas foram alteradas.
 */
export async function atualizar(
  tx: Transacao,
  tabela: string,
  dados: Dados,
  where: string,
  params: unknown[],
): Promise<number> {
  const entradas = Object.entries(dados).filter(([, v]) => v !== undefined);
  if (!entradas.length) return 0;
  const n = entradas.length;
  const sets = entradas.map(([c], i) => `${ident(c)} = $${i + 1}`).join(", ");
  const whereDeslocado = where.replace(/\$(\d+)/g, (_, d) => `$${Number(d) + n}`);
  const r = await tx.query(`update ${ident(tabela)} set ${sets} where ${whereDeslocado}`, [
    ...entradas.map(([, v]) => v),
    ...params,
  ]);
  return r.rowCount ?? 0;
}
