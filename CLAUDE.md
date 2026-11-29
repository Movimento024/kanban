# Movimento 024 — Planejamento

@AGENTS.md

Dashboard web colaborativo para o planejamento 2026–2028 do Movimento 024 (SP e Nordeste).
Especificação completa: `docs/VISAO_PRODUTO.md`. Plano técnico e esquema: `docs/FASE_0_PLANO.md`.

## Regras de trabalho

- Trabalhar **uma fase por vez** (seção 11 da visão). Ao fim de cada fase: rodar, verificar o aceite, commitar e entregar resumo (feito / como testar / pendente / riscos). Não avançar sem confirmação do Vitor.
- **Não inventar regra de negócio.** Se não está na visão, perguntar.
- Toda a interface em **português do Brasil**, incluindo mensagens de erro (sem jargão técnico).

## Stack

- Next.js (App Router, TypeScript estrito) — front e back no mesmo projeto. Server actions para mutações, route handlers só quando necessário. **Nada de back separado.**
- Postgres no Neon (driver `pg`, módulo `src/lib/db`). Login com Better Auth (e-mail/senha), usuários no mesmo banco. Tempo real por consulta periódica. Sem RLS.
- Tailwind CSS + shadcn/ui, ícones `lucide-react`.
- Zod para validar toda entrada no servidor.
- Deploy na Vercel. Tudo nos planos gratuitos.
- Gerenciador de pacotes: **pnpm**.

## Convenções

- Código (variáveis, funções, tabelas, colunas, enums) em **português sem acento**, `snake_case` no banco e `camelCase` no TS. Componentes React em `PascalCase`.
- Fuso: `America/Sao_Paulo`. Datas "de calendário" ficam em colunas `date` (sem fuso); instantes em `timestamptz`. Formatar sempre com os helpers de `src/lib/datas`.
- Toda tabela de domínio: `id uuid`, `created_at`, `updated_at`, `created_by`, `archived_at` (nulo = ativo).
- Toda mutação: server action → confere o perfil (`obterPerfilAtual`) e o papel → valida com Zod → grava com `comUsuario(perfil.id, tx => ...)` (define `app.usuario_id`, que os triggers leem com `public.usuario_atual()`). Funções internas do Better Auth (`contextoAuth`) só em ações de admin, depois de checar `papel = 'admin'`.
- Server actions retornam `{ ok: true, data } | { ok: false, erro: string }` — nunca lançam para a UI.
- Histórico (tabela `atividades`) é gravado por **triggers no banco**, não pelo app.
- Permissões: checagem nas server actions + triggers no banco. Esconder botão na UI é só conveniência.
- Schema muda **apenas** por arquivo novo em `db/neon/` (nunca editar um já aplicado); atualize `src/lib/db/database.types.ts` à mão.
- Mobile first: testar toda tela em largura de celular.
- Páginas: o componente da página é síncrono e a parte que lê dados fica num componente async dentro de `<Suspense>` com skeleton (ver `admin/usuarios/page.tsx`). Proteção de rota: `exigirPerfil()` / `exigirAdmin()` de `src/server/sessao.ts`.
- Formulários: `useActionState` + `useErrosCampos` (erros por campo somem ao editar); inputs controlados quando o valor precisa sobreviver a um erro.
- Next 16: `src/proxy.ts` (não `middleware.ts`) e Cache Components ligado — toda leitura de dados/cookies dentro de `<Suspense>` com skeleton. Consultar `node_modules/next/dist/docs/` antes de usar APIs do Next.

## Segurança

- `DATABASE_URL` e `BETTER_AUTH_SECRET` só no servidor; nunca em variável `NEXT_PUBLIC_*`, nunca importadas por componente client (`import "server-only"`).
- Nada de senha ou e-mail real versionado. `seed/pessoas.local.json` e `.env*.local` estão no `.gitignore`.

## Comandos

Ver tabela no `README.md`. Antes de commitar: `pnpm lint && pnpm typecheck && pnpm build`; se mexeu no banco, `pnpm test:permissoes`.
