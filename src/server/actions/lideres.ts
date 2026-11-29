"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { comUsuario, executar } from "@/lib/db";
import { gravarAtribuicoes } from "@/server/atribuicoes";
import { traduzirErro } from "@/lib/erros";
import { falha, sucesso, type Resultado } from "@/server/resultado";
import { obterPerfilAtual } from "@/server/sessao";

const SESSAO_EXPIRADA = "Sua sessão expirou. Entre de novo.";

const atribuicaoSchema = z
  .object({
    itemId: z.guid(),
    pessoaIds: z.array(z.guid()).min(1, "Escolha pelo menos uma pessoa.").max(30),
    papel: z.enum(["responsavel", "apoio"]),
  })
  .refine((d) => d.papel === "apoio" || d.pessoaIds.length === 1, {
    message: "Só uma pessoa pode ser a responsável pelo item.",
  });

/** Atribuição rápida (aba Por líder): coloca uma ou mais pessoas num item. */
export async function atribuirPessoas(
  itemId: string,
  pessoaIds: string[],
  papel: "responsavel" | "apoio",
): Promise<Resultado> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  const v = atribuicaoSchema.safeParse({ itemId, pessoaIds, papel });
  if (!v.success) return falha(v.error.issues[0]?.message ?? "Dados inválidos.");

  try {
    await comUsuario(perfil.id, (tx) => gravarAtribuicoes(tx, itemId, v.data.pessoaIds, papel));
  } catch (erro) {
    return falha(traduzirErro(erro as { message?: string; code?: string }));
  }

  revalidatePath("/", "layout");
  const n = v.data.pessoaIds.length;
  return sucesso(
    undefined,
    papel === "responsavel"
      ? "Responsável definido."
      : n === 1
        ? "Pessoa adicionada como apoio."
        : `${n} pessoas adicionadas como apoio.`,
  );
}

/** Quem passa deste número de itens como responsável aparece como sobrecarregado (só admin). */
export async function definirLimiteSobrecarga(limite: number): Promise<Resultado> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return falha(SESSAO_EXPIRADA);
  if (perfil.papel !== "admin") return falha("Apenas administradores podem mudar o limite.");
  const v = z.number().int().min(1, "Mínimo 1.").max(50, "Máximo 50.").safeParse(limite);
  if (!v.success) return falha(v.error.issues[0]?.message ?? "Limite inválido.");

  try {
    const n = await comUsuario(perfil.id, (tx) =>
      executar(
        "update configuracoes set valor = to_jsonb($1::int) where chave = 'limite_sobrecarga'",
        [v.data],
        tx,
      ),
    );
    if (!n) return falha("Não foi possível salvar o limite.");
  } catch (erro) {
    return falha(traduzirErro(erro as { message?: string; code?: string }));
  }

  revalidatePath("/lideres");
  return sucesso(undefined, `Limite atualizado para ${v.data} itens.`);
}
