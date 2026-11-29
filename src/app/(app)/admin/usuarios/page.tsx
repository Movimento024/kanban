import { Suspense } from "react";
import type { Metadata } from "next";
import { Skeleton } from "@/components/ui/skeleton";
import { ListaUsuarios } from "@/components/admin/lista-usuarios";
import { consultar } from "@/lib/db";
import { exigirAdmin, type Perfil } from "@/server/sessao";

export const metadata: Metadata = { title: "Usuários · Admin · Movimento 024" };

async function Usuarios() {
  const eu = await exigirAdmin();
  const perfis = await consultar<Perfil>("select * from perfis order by nome").catch(() => null);

  if (!perfis) {
    return (
      <p className="text-destructive text-sm">
        Não foi possível carregar os usuários. Recarregue a página.
      </p>
    );
  }
  return <ListaUsuarios perfis={perfis} meuId={eu.id} />;
}

export default function PaginaUsuarios() {
  return (
    <Suspense
      fallback={
        <div className="grid gap-4">
          <Skeleton className="h-9 w-full max-w-xs" />
          <Skeleton className="h-96 w-full rounded-xl" />
        </div>
      }
    >
      <Usuarios />
    </Suspense>
  );
}
