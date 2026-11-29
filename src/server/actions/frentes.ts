"use server";

import { revalidatePath } from "next/cache";
import { comUsuario, umaLinha } from "@/lib/db";
import { atualizar, inserir } from "@/lib/db/sql";
import { errosDeCampo, traduzirErro } from "@/lib/erros";
import { dadosDoForm } from "@/lib/validacao/usuarios";
import {
  editarFrenteSchema,
  excluirFrenteSchema,
  frenteSchema,
  idsSchema,
} from "@/lib/validacao/frentes";
import { falha, sucesso, type Resultado } from "@/server/resultado";
import { obterPerfilAtual } from "@/server/sessao";

const SESSAO_EXPIRADA = "Sua sessão expirou. Entre de novo.";
const SO_ADMIN = "Apenas administradores podem fazer isso.";

type ErroPg = { message?: string; code?: string };

/** As abas ficam no layout: qualquer mudança em frentes revalida tudo. */
function revalidarAbas() {
  revalidatePath("/", "layout");
}

export async function criarFrente(
  _: Resultado<{ id: string }> | null,
  form: FormData,
): Promise<Resultado<{ id: string }>> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  const parsed = frenteSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));

  try {
    const { id } = await comUsuario(perfil.id, async (tx) => {
      // Nova frente entra no fim das abas.
      const ultima = await umaLinha<{ ordem: number }>(
        "select ordem from frentes order by ordem desc limit 1",
        [],
        tx,
      );
      return inserir(tx, "frentes", { ...parsed.data, ordem: (ultima?.ordem ?? 0) + 1 });
    });
    revalidarAbas();
    return sucesso({ id }, `Frente “${parsed.data.nome}” criada.`);
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
}

export async function editarFrente(
  _: Resultado<{ id: string }> | null,
  form: FormData,
): Promise<Resultado<{ id: string }>> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  const parsed = editarFrenteSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));
  const { id, ...dados } = parsed.data;

  try {
    await comUsuario(perfil.id, (tx) => atualizar(tx, "frentes", dados, "id = $1", [id]));
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
  revalidarAbas();
  return sucesso({ id }, "Frente atualizada.");
}

export async function reordenarFrentes(ids: string[]): Promise<Resultado> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  const parsed = idsSchema.safeParse(ids);
  if (!parsed.success) return falha("Ordem inválida.");

  try {
    await comUsuario(perfil.id, (tx) =>
      tx.query("select public.reordenar_frentes($1::uuid[])", [parsed.data]),
    );
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
  revalidarAbas();
  return sucesso(undefined);
}

export async function arquivarFrente(id: string, arquivar: boolean): Promise<Resultado> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  if (perfil.papel !== "admin") return falha(SO_ADMIN);

  try {
    await comUsuario(perfil.id, (tx) =>
      atualizar(
        tx,
        "frentes",
        { archived_at: arquivar ? new Date().toISOString() : null },
        "id = $1",
        [id],
      ),
    );
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
  revalidarAbas();
  return sucesso(
    undefined,
    arquivar ? "Frente arquivada. Os itens dela voltam se você restaurar." : "Frente restaurada.",
  );
}

export async function excluirFrente(_: Resultado | null, form: FormData): Promise<Resultado> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  if (perfil.papel !== "admin") return falha(SO_ADMIN);

  const parsed = excluirFrenteSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));
  const d = parsed.data;

  const frente = await umaLinha<{ nome: string; totalItens: number }>(
    `select nome, (select count(*)::int from itens i where i.frente_id = f.id) as "totalItens"
       from frentes f where f.id = $1`,
    [d.id],
  );
  if (!frente) return falha("Frente não encontrada.");

  if (frente.totalItens > 0 && d.modo === "vazia") {
    return falha("Esta frente tem itens. Escolha mover ou excluir os itens junto.");
  }
  if (d.modo === "excluir_itens" && d.confirmacao.trim() !== frente.nome) {
    return falha("O nome digitado não confere.", {
      confirmacao: `Digite exatamente: ${frente.nome}`,
    });
  }

  try {
    await comUsuario(perfil.id, (tx) =>
      tx.query("select public.excluir_frente($1, $2)", [
        d.id,
        d.modo === "mover" ? d.destino : null,
      ]),
    );
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
  revalidarAbas();
  return sucesso(undefined, `Frente “${frente.nome}” excluída.`);
}
