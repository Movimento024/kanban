"use server";

import { revalidatePath } from "next/cache";
import { contextoAuth } from "@/lib/auth";
import { comUsuario, executar, pool, umaLinha, type Transacao } from "@/lib/db";
import { errosDeCampo, traduzirErro } from "@/lib/erros";
import {
  criarUsuarioSchema,
  dadosDoForm,
  editarUsuarioSchema,
  gerarIniciais,
  idSchema,
  redefinirSenhaSchema,
} from "@/lib/validacao/usuarios";
import { falha, sucesso, type Resultado } from "@/server/resultado";
import { obterPerfilAtual, type Perfil } from "@/server/sessao";

/** Confirma no banco que quem chama é admin ativo. */
async function admin(): Promise<Perfil | null> {
  const perfil = await obterPerfilAtual();
  return perfil?.papel === "admin" ? perfil : null;
}

const SEM_PERMISSAO = "Apenas administradores podem gerenciar usuários.";
const EMAIL_EM_USO = "Já existe uma conta com este e-mail.";

type ErroPg = { message?: string; code?: string };

/** Cria o login (usuário + senha) no Better Auth e devolve o id dele. */
async function criarLogin(email: string, nome: string, senha: string): Promise<string> {
  const ctx = await contextoAuth();
  const existente = await ctx.internalAdapter.findUserByEmail(email);
  if (existente) throw { code: "email_exists", message: EMAIL_EM_USO };
  const usuario = await ctx.internalAdapter.createUser(
    { email, name: nome, emailVerified: true },
    { method: "admin" },
  );
  await ctx.internalAdapter.linkAccount({
    userId: usuario.id,
    providerId: "credential",
    accountId: usuario.id,
    password: await ctx.password.hash(senha),
  });
  return usuario.id;
}

/** Encerra todas as sessões abertas de um login. */
async function encerrarSessoes(authUserId: string | null, db: Transacao | typeof pool = pool) {
  if (authUserId) await executar(`delete from auth_session where "userId" = $1`, [authUserId], db);
}

export async function criarUsuario(_: Resultado | null, form: FormData): Promise<Resultado> {
  const eu = await admin();
  if (!eu) return falha(SEM_PERMISSAO);

  const parsed = criarUsuarioSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));
  const d = parsed.data;

  const jaTemPerfil = await umaLinha("select 1 from perfis where lower(email) = $1", [d.email]);
  if (jaTemPerfil) return falha(EMAIL_EM_USO, { email: EMAIL_EM_USO });

  let authUserId: string;
  try {
    authUserId = await criarLogin(d.email, d.nome, d.senha);
  } catch (erro) {
    console.error("[admin] criar login:", erro);
    const msg = traduzirErro(erro as ErroPg);
    return falha(msg, /e-mail/.test(msg) ? { email: msg } : undefined);
  }

  try {
    await comUsuario(eu.id, (tx) =>
      executar(
        `insert into perfis (nome, email, iniciais, regiao, papel, precisa_trocar_senha, auth_user_id)
         values ($1, $2, $3, $4, $5, true, $6)`,
        [d.nome, d.email, gerarIniciais(d.nome), d.regiao, d.papel, authUserId],
        tx,
      ),
    );
  } catch (erro) {
    await executar("delete from auth_user where id = $1", [authUserId]).catch(() => {});
    return falha(traduzirErro(erro as ErroPg));
  }

  revalidatePath("/admin/usuarios");
  return sucesso(
    undefined,
    `Conta de ${d.nome} criada. No primeiro acesso será pedida a troca de senha.`,
  );
}

export async function editarUsuario(_: Resultado | null, form: FormData): Promise<Resultado> {
  const eu = await admin();
  if (!eu) return falha(SEM_PERMISSAO);

  const parsed = editarUsuarioSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));
  const d = parsed.data;

  const atual = await umaLinha<{ email: string; auth_user_id: string | null }>(
    "select email, auth_user_id from perfis where id = $1",
    [d.id],
  );
  if (!atual) return falha("Usuário não encontrado.");

  try {
    // Triggers validam (ex.: admin não se rebaixa); o login acompanha o e-mail novo.
    await comUsuario(eu.id, async (tx) => {
      await executar(
        `update perfis set nome = $1, email = $2, iniciais = $3, regiao = $4, papel = $5
          where id = $6`,
        [d.nome, d.email, gerarIniciais(d.nome), d.regiao, d.papel, d.id],
        tx,
      );
      if (atual.auth_user_id && atual.email !== d.email) {
        await executar(
          `update auth_user set email = $1, name = $2, "updatedAt" = now() where id = $3`,
          [d.email, d.nome, atual.auth_user_id],
          tx,
        );
      }
    });
  } catch (erro) {
    const e = erro as ErroPg;
    if (e.code === "23505") return falha(EMAIL_EM_USO, { email: EMAIL_EM_USO });
    return falha(traduzirErro(e));
  }

  revalidatePath("/admin/usuarios");
  return sucesso(undefined, "Dados atualizados.");
}

export async function alterarAtivo(id: string, ativo: boolean): Promise<Resultado> {
  const eu = await admin();
  if (!eu) return falha(SEM_PERMISSAO);
  if (!idSchema.safeParse({ id }).success) return falha("Usuário inválido.");

  try {
    await comUsuario(eu.id, async (tx) => {
      const alvo = await umaLinha<{ auth_user_id: string | null }>(
        "select auth_user_id from perfis where id = $1",
        [id],
        tx,
      );
      if (!alvo) throw { message: "Usuário não encontrado." };
      await executar("update perfis set ativo = $1 where id = $2", [ativo, id], tx);
      // Desativada: derruba as sessões abertas na hora.
      if (!ativo) await encerrarSessoes(alvo.auth_user_id, tx);
    });
  } catch (erro) {
    const e = erro as ErroPg;
    return falha(e.code ? traduzirErro(e) : (e.message ?? traduzirErro(e)));
  }

  revalidatePath("/admin/usuarios");
  return sucesso(undefined, ativo ? "Conta reativada." : "Conta desativada.");
}

/**
 * Define uma senha provisória (a pessoa troca no próximo acesso).
 * Se o perfil ainda não tem login (ex.: veio da migração), o login é criado aqui.
 */
export async function redefinirSenha(_: Resultado | null, form: FormData): Promise<Resultado> {
  const eu = await admin();
  if (!eu) return falha(SEM_PERMISSAO);

  const parsed = redefinirSenhaSchema.safeParse(dadosDoForm(form));
  if (!parsed.success) return falha("Confira os campos.", errosDeCampo(parsed.error));

  const alvo = await umaLinha<Pick<Perfil, "id" | "nome" | "email" | "auth_user_id">>(
    "select id, nome, email, auth_user_id from perfis where id = $1",
    [parsed.data.id],
  );
  if (!alvo) return falha("Usuário não encontrado.");

  try {
    let authUserId = alvo.auth_user_id;
    if (authUserId) {
      const ctx = await contextoAuth();
      await ctx.internalAdapter.updatePassword(
        authUserId,
        await ctx.password.hash(parsed.data.senha),
      );
      await encerrarSessoes(authUserId);
    } else {
      authUserId = await criarLogin(alvo.email, alvo.nome, parsed.data.senha);
    }
    await comUsuario(eu.id, (tx) =>
      executar(
        "update perfis set precisa_trocar_senha = true, auth_user_id = $1 where id = $2",
        [authUserId, alvo.id],
        tx,
      ),
    );
  } catch (erro) {
    console.error("[admin] redefinir senha:", erro);
    const msg = traduzirErro(erro as ErroPg);
    return falha(msg, { senha: msg });
  }

  revalidatePath("/admin/usuarios");
  return sucesso(undefined, "Senha redefinida. No próximo acesso será pedida a troca.");
}
