import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { umaLinha } from "@/lib/db";
import type { Database } from "@/lib/db/database.types";

export type Perfil = Database["public"]["Tables"]["perfis"]["Row"];

/** Sessão do Better Auth da requisição atual (ou null). Memoizada por requisição. */
export const obterSessao = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

/**
 * Perfil do usuário logado, lido do banco (fonte da verdade).
 * Retorna null se não há sessão ou se o perfil está inativo.
 * Memoizado por requisição.
 */
export const obterPerfilAtual = cache(async (): Promise<Perfil | null> => {
  const sessao = await obterSessao();
  if (!sessao) return null;
  const perfil = await umaLinha<Perfil>("select * from perfis where auth_user_id = $1", [
    sessao.user.id,
  ]);
  if (!perfil || !perfil.ativo) return null;
  return perfil;
});

/** Para páginas: exige usuário logado e ativo. */
export async function exigirPerfil(): Promise<Perfil> {
  const perfil = await obterPerfilAtual();
  if (!perfil) {
    // Sem sessão: vai para o login. Sessão sem perfil ativo: encerra a sessão.
    if (!(await obterSessao())) redirect("/login");
    redirect("/sair?motivo=inativo");
  }
  if (perfil.precisa_trocar_senha) redirect("/trocar-senha");
  return perfil;
}

/** Para páginas de admin. */
export async function exigirAdmin(): Promise<Perfil> {
  const perfil = await exigirPerfil();
  if (perfil.papel !== "admin") redirect("/");
  return perfil;
}
