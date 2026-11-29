"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { camposDaNovaData } from "@/lib/calendario";
import { comUsuario, executar, umaLinha } from "@/lib/db";
import { atualizar, inserir } from "@/lib/db/sql";
import { errosDeCampo, traduzirErro } from "@/lib/erros";
import { idsSchema } from "@/lib/validacao/frentes";
import { itemParaBanco, itemSchema, moverItemSchema, type MoverItem } from "@/lib/validacao/itens";
import { dadosDoForm } from "@/lib/validacao/usuarios";
import { falha, sucesso, type Resultado } from "@/server/resultado";
import { obterPerfilAtual } from "@/server/sessao";

const SESSAO_EXPIRADA = "Sua sessão expirou. Entre de novo.";
const SO_ADMIN = "Apenas administradores podem arquivar ou excluir itens.";

type ErroPg = { message?: string; code?: string };

/** Itens aparecem em várias telas (frentes, visão geral, por líder). */
function revalidarItens() {
  revalidatePath("/", "layout");
}

export async function criarItem(
  _: Resultado<{ id: string }> | null,
  form: FormData,
): Promise<Resultado<{ id: string }>> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  const parsed = itemSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));

  try {
    const { id } = await comUsuario(perfil.id, async (tx) => {
      const ultimo = await umaLinha<{ ordem: number }>(
        "select ordem from itens where frente_id = $1 order by ordem desc limit 1",
        [parsed.data.frente_id],
        tx,
      );
      return inserir(tx, "itens", {
        ...itemParaBanco(parsed.data),
        ordem: (ultimo?.ordem ?? 0) + 1,
      });
    });
    revalidarItens();
    return sucesso({ id }, `“${parsed.data.titulo}” criado.`);
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
}

export async function editarItem(
  _: Resultado<{ id: string }> | null,
  form: FormData,
): Promise<Resultado<{ id: string }>> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  const id = z.guid().safeParse(form.get("id"));
  if (!id.success) return falha("Item inválido.");
  const parsed = itemSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));

  try {
    await comUsuario(perfil.id, (tx) =>
      atualizar(tx, "itens", itemParaBanco(parsed.data), "id = $1", [id.data]),
    );
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
  revalidarItens();
  return sucesso({ id: id.data }, "Item atualizado.");
}

/** Muda só a data/horário de um item (arrastar ou redimensionar no calendário). */
export async function moverItem(dados: MoverItem): Promise<Resultado> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  const parsed = moverItemSchema.safeParse(dados);
  if (!parsed.success) return falha(parsed.error.issues[0]?.message ?? "Data inválida.");

  try {
    const n = await comUsuario(perfil.id, (tx) =>
      atualizar(tx, "itens", camposDaNovaData(parsed.data), "id = $1 and archived_at is null", [
        parsed.data.id,
      ]),
    );
    if (!n) return falha("Item não encontrado. Talvez tenha sido arquivado.");
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
  revalidarItens();
  return sucesso(undefined);
}

export async function arquivarItem(id: string, arquivar: boolean): Promise<Resultado> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  if (perfil.papel !== "admin") return falha(SO_ADMIN);
  if (!z.guid().safeParse(id).success) return falha("Item inválido.");

  try {
    await comUsuario(perfil.id, (tx) =>
      atualizar(
        tx,
        "itens",
        { archived_at: arquivar ? new Date().toISOString() : null },
        "id = $1",
        [id],
      ),
    );
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
  revalidarItens();
  return sucesso(undefined, arquivar ? "Item arquivado." : "Item restaurado.");
}

export async function excluirItem(id: string): Promise<Resultado> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  if (perfil.papel !== "admin") return falha(SO_ADMIN);
  if (!z.guid().safeParse(id).success) return falha("Item inválido.");

  try {
    const n = await comUsuario(perfil.id, (tx) =>
      executar("delete from itens where id = $1", [id], tx),
    );
    if (!n) return falha("Item não encontrado.");
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
  revalidarItens();
  return sucesso(undefined, "Item excluído definitivamente.");
}

export async function reordenarItens(frenteId: string, ids: string[]): Promise<Resultado> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  const frente = z.guid().safeParse(frenteId);
  const parsed = idsSchema.safeParse(ids);
  if (!frente.success || !parsed.success) return falha("Ordem inválida.");

  try {
    await comUsuario(perfil.id, (tx) =>
      tx.query("select public.reordenar_itens($1, $2::uuid[])", [frente.data, parsed.data]),
    );
  } catch (erro) {
    return falha(traduzirErro(erro as ErroPg));
  }
  revalidatePath(`/frentes/${frente.data}`);
  return sucesso(undefined);
}
