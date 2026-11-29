import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { pool } from "@/lib/db";

/**
 * Login por e-mail e senha (Better Auth), com usuários e sessões no mesmo banco Neon.
 * Contas são criadas só pelo admin (Admin › Usuários); não há cadastro público.
 * O vínculo com o perfil é `perfis.auth_user_id = auth_user.id`.
 */
export const auth = betterAuth({
  appName: "Movimento 024",
  database: pool,
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  user: { modelName: "auth_user" },
  session: {
    modelName: "auth_session",
    expiresIn: 60 * 60 * 24 * 30, // 30 dias
    updateAge: 60 * 60 * 24, // renova uma vez por dia de uso
  },
  account: { modelName: "auth_account" },
  verification: { modelName: "auth_verification" },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
    maxPasswordLength: 72,
  },
  plugins: [nextCookies()],
});

/** Funções internas do Better Auth usadas pelas ações de admin (criar conta, trocar senha). */
export async function contextoAuth() {
  return auth.$context;
}
