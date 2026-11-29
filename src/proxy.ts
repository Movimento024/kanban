import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

const ROTAS_PUBLICAS = ["/login", "/sair"];

/**
 * Redirecionamento rápido: sem cookie de sessão, vai para o login.
 * Isto é só conveniência de navegação: as páginas (exigirPerfil/exigirAdmin) e as
 * actions validam a sessão e o perfil no banco (ativo, papel, troca de senha).
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const publica = ROTAS_PUBLICAS.some((r) => pathname === r || pathname.startsWith(`${r}/`));
  if (publica || getSessionCookie(request)) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?proximo=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
