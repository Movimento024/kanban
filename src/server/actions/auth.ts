"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, contextoAuth } from "@/lib/auth";
import { comUsuario, executar, umaLinha } from "@/lib/db";
import { errosDeCampo, traduzirErro } from "@/lib/erros";
import { dadosDoForm, loginSchema, novaSenhaSchema } from "@/lib/validacao/usuarios";
import { falha, type Resultado } from "@/server/resultado";
import { obterSessao } from "@/server/sessao";

/** Só aceita caminhos internos (evita redirecionar para outro site). */
function destinoSeguro(valor: FormDataEntryValue | null) {
  const s = typeof valor === "string" ? valor : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/";
}

export async function entrar(_: Resultado | null, form: FormData): Promise<Resultado> {
  const parsed = loginSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));

  // Conta desativada não chega nem a abrir sessão.
  const perfil = await umaLinha<{ ativo: boolean; precisa_trocar_senha: boolean }>(
    "select ativo, precisa_trocar_senha from perfis where lower(email) = $1",
    [parsed.data.email],
  );
  if (perfil && !perfil.ativo)
    return falha("Esta conta está desativada. Fale com um administrador.");

  try {
    await auth.api.signInEmail({
      body: { email: parsed.data.email, password: parsed.data.senha },
      headers: await headers(),
    });
  } catch (erro) {
    return falha(traduzirErro(erro as { message?: string }));
  }
  if (!perfil) {
    await auth.api.signOut({ headers: await headers() }).catch(() => {});
    return falha("Sua conta ainda não está liberada. Fale com um administrador.");
  }

  redirect(perfil.precisa_trocar_senha ? "/trocar-senha" : destinoSeguro(form.get("proximo")));
}

export async function sair() {
  await auth.api.signOut({ headers: await headers() }).catch(() => {});
  redirect("/login");
}

/** Troca obrigatória no primeiro acesso (o usuário acabou de entrar com a senha inicial). */
export async function definirNovaSenha(_: Resultado | null, form: FormData): Promise<Resultado> {
  const parsed = novaSenhaSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));

  const sessao = await obterSessao();
  if (!sessao) redirect("/login");
  const perfil = await umaLinha<{ id: string; ativo: boolean }>(
    "select id, ativo from perfis where auth_user_id = $1",
    [sessao.user.id],
  );
  if (!perfil?.ativo) redirect("/sair?motivo=inativo");

  try {
    const ctx = await contextoAuth();
    const hash = await ctx.password.hash(parsed.data.senha);
    await ctx.internalAdapter.updatePassword(sessao.user.id, hash);
    await comUsuario(perfil.id, (tx) =>
      executar("update perfis set precisa_trocar_senha = false where id = $1", [perfil.id], tx),
    );
  } catch (erro) {
    return falha(traduzirErro(erro as { message?: string; code?: string }));
  }
  redirect("/");
}
