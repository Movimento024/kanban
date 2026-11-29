/**
 * Cria as contas (login + perfil) a partir de um arquivo JSON.
 *
 *   pnpm seed:usuarios                       → usa seed/pessoas.local.json
 *   pnpm seed:usuarios seed/outro.json       → usa outro arquivo
 *   pnpm seed:usuarios seed/x.json --env .env.producao.local
 *
 * É idempotente: quem já tem perfil com o mesmo e-mail é pulado.
 * Rode apenas na sua máquina (usa a DATABASE_URL direto).
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { config } from "dotenv";
import { betterAuth } from "better-auth";
import { Pool } from "pg";
import { z } from "zod";

const args = process.argv.slice(2);
const iEnv = args.indexOf("--env");
const arquivoEnv = iEnv >= 0 ? args[iEnv + 1] : ".env.local";
if (iEnv >= 0) args.splice(iEnv, 2);
config({ path: arquivoEnv, quiet: true });

const pessoaSchema = z.object({
  nome: z.string().trim().min(1),
  email: z.email(),
  regiao: z.enum(["SP", "Nordeste", "SP_Nordeste"]),
  papel: z.enum(["admin", "lider"]),
  senha_inicial: z.string().min(8),
});

function iniciais(nome: string) {
  const partes = nome.trim().split(/\s+/);
  const primeira = partes[0][0];
  const ultima = partes.length > 1 ? partes[partes.length - 1][0] : "";
  return (primeira + ultima).toUpperCase();
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error(`Defina DATABASE_URL em ${arquivoEnv}.`);
  const arquivo = args[0] ?? "seed/pessoas.local.json";
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  if (basename(arquivo).includes("example") && !local) {
    throw new Error("O arquivo de exemplo só pode ser usado no banco local.");
  }
  console.log(`Usando ${arquivoEnv} (${local ? "banco local" : "banco da nuvem"})`);

  const pessoas = z.array(pessoaSchema).parse(JSON.parse(readFileSync(arquivo, "utf8")));
  const pool = new Pool({ connectionString: url });
  const auth = betterAuth({
    database: pool,
    secret: process.env.BETTER_AUTH_SECRET ?? "seed-local",
    user: { modelName: "auth_user" },
    session: { modelName: "auth_session" },
    account: { modelName: "auth_account" },
    verification: { modelName: "auth_verification" },
    emailAndPassword: { enabled: true },
  });
  const ctx = await auth.$context;

  let criadas = 0;
  for (const p of pessoas) {
    const email = p.email.toLowerCase();
    const { rowCount } = await pool.query("select 1 from perfis where lower(email) = $1", [email]);
    if (rowCount) {
      console.log(`· ${p.nome}: já existe, pulando`);
      continue;
    }
    const usuario = await ctx.internalAdapter.createUser(
      { email, name: p.nome, emailVerified: true },
      { method: "admin" },
    );
    await ctx.internalAdapter.linkAccount({
      userId: usuario.id,
      providerId: "credential",
      accountId: usuario.id,
      password: await ctx.password.hash(p.senha_inicial),
    });
    await pool.query(
      `insert into perfis (nome, email, iniciais, regiao, papel, precisa_trocar_senha, auth_user_id)
       values ($1, $2, $3, $4, $5, true, $6)`,
      [p.nome, email, iniciais(p.nome), p.regiao, p.papel, usuario.id],
    );
    console.log(`✓ ${p.nome} (${p.papel})`);
    criadas++;
  }
  console.log(`\n${criadas} conta(s) criada(s).`);
  await pool.end();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
