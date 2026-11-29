import "server-only";
import { subDays } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { connection } from "next/server";
import { consultar } from "@/lib/db";
import { FUSO } from "@/lib/datas";
import { TIPOS_ACAO, type FiltrosAtividade } from "@/lib/atividade/filtros";
import type { Database } from "@/lib/db/database.types";
import type { PessoaResumo } from "@/server/consultas/itens";

export type AtividadeFeed = Database["public"]["Tables"]["atividades"]["Row"] & {
  ator: Pick<PessoaResumo, "nome" | "iniciais" | "regiao" | "ativo"> | null;
};

export const POR_PAGINA = 40;

/** Início do período no fuso de São Paulo. */
function desde(periodo: FiltrosAtividade["periodo"]): string | null {
  if (!periodo) return null;
  const agora = TZDate.tz(FUSO);
  const inicioHoje = new TZDate(agora.getFullYear(), agora.getMonth(), agora.getDate(), FUSO);
  const dias = { hoje: 0, "7d": 6, "30d": 29 }[periodo];
  return subDays(inicioHoje, dias).toISOString();
}

/**
 * Feed da aba Atividade, do mais recente para o mais antigo. `antesDe` (id) pagina:
 * ids crescem com o tempo, então "id < antesDe" traz a página seguinte.
 */
export async function listarAtividades(
  filtros: FiltrosAtividade,
  antesDe?: number,
): Promise<{ atividades: AtividadeFeed[]; temMais: boolean }> {
  await connection();
  const condicoes: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (filtros.pessoa) condicoes.push(`a.ator_id = ${p(filtros.pessoa)}`);
  if (filtros.frente) condicoes.push(`a.frente_id = ${p(filtros.frente)}`);
  if (filtros.tipo) condicoes.push(`a.acao::text = any(${p(TIPOS_ACAO[filtros.tipo].acoes)})`);
  const inicio = desde(filtros.periodo);
  if (inicio) condicoes.push(`a.created_at >= ${p(inicio)}`);
  if (antesDe) condicoes.push(`a.id < ${p(antesDe)}`);

  const dados = await consultar<AtividadeFeed>(
    `select a.*,
            (select json_build_object('nome', pe.nome, 'iniciais', pe.iniciais,
                                      'regiao', pe.regiao, 'ativo', pe.ativo)
               from perfis pe where pe.id = a.ator_id) as ator
       from atividades a
      ${condicoes.length ? `where ${condicoes.join(" and ")}` : ""}
      order by a.id desc
      limit ${POR_PAGINA + 1}`,
    params,
  );
  return { atividades: dados.slice(0, POR_PAGINA), temMais: dados.length > POR_PAGINA };
}

/** Pessoas para o filtro (inclui inativas: o histórico continua delas). */
export async function listarPessoasDoHistorico() {
  await connection();
  return consultar<{ id: string; nome: string }>("select id, nome from perfis order by nome");
}
