import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";

/**
 * Encerra a sessão quando o perfil foi desativado (redirecionamento automático).
 * O botão "Sair" normal usa a server action `sair`.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = request.nextUrl.searchParams.get("motivo") === "inativo" ? "?motivo=inativo" : "";
  const resposta = NextResponse.redirect(url);

  const r = await auth.api
    .signOut({ headers: request.headers, asResponse: true })
    .catch(() => null);
  // Repassa os cookies apagados pelo Better Auth.
  for (const c of r?.headers.getSetCookie() ?? []) resposta.headers.append("set-cookie", c);
  return resposta;
}
