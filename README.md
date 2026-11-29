# Movimento 024 — Planejamento

Dashboard colaborativo do planejamento 2026–2028 do Movimento 024 (SP e Nordeste).

- Visão do produto: [`docs/VISAO_PRODUTO.md`](docs/VISAO_PRODUTO.md)
- Plano técnico original: [`docs/FASE_0_PLANO.md`](docs/FASE_0_PLANO.md) (escrito para o Supabase; o banco atual está em `db/neon/`)

Stack: Next.js 16 (App Router) · Postgres no **Neon** · login com **Better Auth** (e-mail e senha, usuários no mesmo banco) · Tailwind + shadcn/ui · Vercel. Tudo nos planos gratuitos.

> Até nov/2026 o projeto usava Supabase. A migração para o Neon está descrita em [Migração do Supabase](#migração-do-supabase).

## Rodando localmente

Pré-requisitos: Node 20+, pnpm e um Postgres (Docker ou instalado).

```bash
pnpm install

# 1. Postgres local (exemplo com Docker)
docker run -d --name painel-db -p 5432:5432 -e POSTGRES_USER=painel -e POSTGRES_PASSWORD=painel -e POSTGRES_DB=painel postgres:16

# 2. Estrutura do banco + dados iniciais (frentes, itens, decisões)
for f in db/neon/*.sql; do psql postgres://painel:painel@localhost:5432/painel -f "$f"; done
psql postgres://painel:painel@localhost:5432/painel -f supabase/seed.sql
psql postgres://painel:painel@localhost:5432/painel -c "insert into configuracoes values ('limite_sobrecarga','5')"

# 3. Variáveis
cp .env.example .env.local   # ajuste a DATABASE_URL

# 4. Contas de teste (senha: TROCAR-esta-senha-1) e app
pnpm seed:usuarios seed/pessoas.example.json
pnpm dev
```

## Variáveis de ambiente

| Variável             | Local                                  | Produção (Vercel)                                                 |
| -------------------- | -------------------------------------- | ----------------------------------------------------------------- |
| `DATABASE_URL`       | `postgres://...@localhost:5432/painel` | Neon → projeto **movimento-024** → Connect (string com `-pooler`) |
| `BETTER_AUTH_SECRET` | qualquer texto longo                   | texto aleatório de 32+ caracteres (`openssl rand -hex 32`)        |
| `BETTER_AUTH_URL`    | `http://localhost:3000`                | endereço público do painel (ex.: `https://kanban-xxx.vercel.app`) |

Nenhuma delas é pública (`NEXT_PUBLIC_`). Nunca versione `.env*.local`.

## Comandos

| Comando                                        | O que faz                                                      |
| ---------------------------------------------- | -------------------------------------------------------------- |
| `pnpm dev`                                     | servidor de desenvolvimento                                    |
| `pnpm build`                                   | build de produção                                              |
| `pnpm lint` / `pnpm typecheck` / `pnpm format` | qualidade de código                                            |
| `pnpm seed:usuarios [arquivo] [--env arquivo]` | cria contas (login + perfil) a partir de um JSON (idempotente) |
| `pnpm test:permissoes`                         | verifica as regras do banco (triggers) — roda e desfaz         |
| `pnpm test:recorrencia`                        | confere o cálculo da próxima ocorrência (layout Cadência)      |
| `pnpm test:calendario`                         | confere a conversão entre itens e eventos do calendário        |

## Como funciona

- **Banco:** `db/neon/*.sql` em ordem. Schema muda só com um arquivo novo nessa pasta (aplique no Neon pelo console ou `psql`).
- **Acesso aos dados:** `src/lib/db`. Leituras com `consultar`/`umaLinha` (devolvem JSON gerado pelo Postgres); escritas sempre em `comUsuario(perfilId, tx => ...)`, que define `app.usuario_id` na transação — os triggers usam `public.usuario_atual()` para registrar o histórico e aplicar as travas de admin.
- **Permissões:** não há RLS. Toda server action confere o perfil (`obterPerfilAtual`) e o papel; os triggers do banco garantem o resto (arquivar só admin, admin não se rebaixa etc.).
- **Login:** `src/lib/auth.ts` (Better Auth). Tabelas `auth_user`, `auth_session`, `auth_account`, `auth_verification`. O perfil liga ao login por `perfis.auth_user_id`. Não há cadastro público: contas são criadas em Admin › Usuários. Em "Redefinir senha", se o perfil ainda não tem login, ele é criado.
- **Tempo real:** consulta leve a cada 10 s (`buscarNovidades`), só com a aba visível e em uso (para depois de 15 min parado), para não gastar o limite gratuito do Neon. Presença no item pela tabela `presencas`.

## Migração do Supabase

Feita em 29/11/2026. Dados (perfis, frentes, itens, decisões, notas, atribuições, histórico) copiados para o Neon com os mesmos ids. `auth.uid()` virou `public.usuario_atual()`; RLS saiu (checagens nas actions); Realtime virou consulta periódica. Senhas não migram: cada pessoa recebeu uma senha provisória e troca no primeiro acesso. A pasta `supabase/` ficou só como histórico.
