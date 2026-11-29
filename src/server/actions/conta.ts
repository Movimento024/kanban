"use server";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { errosDeCampo, traduzirErro } from "@/lib/erros";
import { dadosDoForm, trocarSenhaSchema } from "@/lib/validacao/usuarios";
import { falha, sucesso, type Resultado } from "@/server/resultado";
import { obterPerfilAtual } from "@/server/sessao";

export async function trocarMinhaSenha(_: Resultado | null, form: FormData): Promise<Resultado> {
  const parsed = trocarSenhaSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));

  const perfil = await obterPerfilAtual();
  if (!perfil) return falha("Sua sessão expirou. Entre de novo.");

  try {
    // O Better Auth confere a senha atual antes de trocar.
    await auth.api.changePassword({
      body: {
        currentPassword: parsed.data.senha_atual,
        newPassword: parsed.data.senha,
        revokeOtherSessions: true,
      },
      headers: await headers(),
    });
  } catch (erro) {
    const msg = traduzirErro(erro as { message?: string });
    if (msg === "Senha atual incorreta.") return falha(msg, { senha_atual: msg });
    return falha(msg, { senha: msg });
  }
  return sucesso(undefined, "Senha alterada.");
}
