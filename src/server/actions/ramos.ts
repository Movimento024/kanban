"use server";

/**
 * Ações do painel do item: pessoas, tarefas, decisões, opções e notas.
 * Chamadas direto dos componentes (não por formulário). Toda entrada é
 * validada com Zod e toda escrita roda em nome do usuário (triggers do banco).
 * Arquivar/excluir: o banco já barra não-admins; aqui só antecipamos a mensagem.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { comUsuario, executar, umaLinha, type Transacao } from "@/lib/db";
import { atualizar, inserir } from "@/lib/db/sql";
import { gravarAtribuicoes } from "@/server/atribuicoes";
import { traduzirErro } from "@/lib/erros";
import { falha, sucesso, type Resultado } from "@/server/resultado";
import { obterDetalheItem, type DetalheItem } from "@/server/consultas/detalhe-item";
import { obterPerfilAtual, type Perfil } from "@/server/sessao";

const id = z.guid();
const texto = (max: number, rotulo: string) =>
  z.string().trim().min(1, `Escreva ${rotulo}.`).max(max, `Texto muito longo (máx. ${max}).`);
const dataOpcional = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.")
  .nullable();

type Tabela = "tarefas" | "decisoes" | "decisao_opcoes" | "notas";

async function contexto(): Promise<{ perfil: Perfil } | { erro: Resultado<never> }> {
  const perfil = await obterPerfilAtual();
  if (!perfil) return { erro: falha("Sua sessão expirou. Entre de novo.") };
  return { perfil };
}

/** Contagens e avatares aparecem nas listas: revalida as telas. */
function revalidar() {
  revalidatePath("/", "layout");
}

async function emNomeDoUsuario(
  fn: (tx: Transacao, perfil: Perfil) => Promise<unknown>,
  mensagem?: string,
): Promise<Resultado> {
  const ctx = await contexto();
  if ("erro" in ctx) return ctx.erro;
  try {
    await comUsuario(ctx.perfil.id, (tx) => fn(tx, ctx.perfil));
  } catch (erro) {
    return falha(traduzirErro(erro as { message?: string; code?: string }));
  }
  revalidar();
  return sucesso(undefined, mensagem);
}

function invalido(r: z.ZodSafeParseResult<unknown>): Resultado<never> | null {
  return r.success ? null : falha(r.error.issues[0]?.message ?? "Dados inválidos.");
}

// ------------------------------------------------------------------
// Leitura
// ------------------------------------------------------------------

export async function carregarDetalheItem(itemId: string): Promise<Resultado<DetalheItem>> {
  const ctx = await contexto();
  if ("erro" in ctx) return ctx.erro;
  if (!id.safeParse(itemId).success) return falha("Item não encontrado.");
  const detalhe = await obterDetalheItem(itemId);
  if (!detalhe) return falha("Item não encontrado. Ele pode ter sido arquivado ou excluído.");
  return sucesso(detalhe);
}

// ------------------------------------------------------------------
// Pessoas
// ------------------------------------------------------------------

/**
 * Atribui (ou muda o papel de) uma pessoa no item. Como só pode haver um
 * responsável, quem era responsável passa a apoio — ninguém sai do item.
 */
export async function atribuirPessoa(
  itemId: string,
  pessoaId: string,
  papel: "responsavel" | "apoio",
): Promise<Resultado> {
  const v = z
    .object({ itemId: id, pessoaId: id, papel: z.enum(["responsavel", "apoio"]) })
    .safeParse({ itemId, pessoaId, papel });
  if (!v.success) return falha("Dados inválidos.");

  return emNomeDoUsuario((tx) => gravarAtribuicoes(tx, itemId, [pessoaId], papel));
}

/** "Me atribuir": vira responsável se o item não tiver um; senão, apoio. */
export async function meAtribuir(itemId: string): Promise<Resultado> {
  const ctx = await contexto();
  if ("erro" in ctx) return ctx.erro;
  if (!id.safeParse(itemId).success) return falha("Item inválido.");
  const temResponsavel = await umaLinha(
    "select 1 from atribuicoes where item_id = $1 and papel = 'responsavel'",
    [itemId],
  );
  const papel = temResponsavel ? "apoio" : "responsavel";
  const r = await atribuirPessoa(itemId, ctx.perfil.id, papel);
  return r.ok
    ? sucesso(
        undefined,
        papel === "responsavel" ? "Você é o responsável." : "Você entrou como apoio.",
      )
    : r;
}

export async function desatribuirPessoa(itemId: string, pessoaId: string): Promise<Resultado> {
  const e = invalido(z.object({ a: id, b: id }).safeParse({ a: itemId, b: pessoaId }));
  if (e) return e;
  return emNomeDoUsuario((tx) =>
    executar(
      "delete from atribuicoes where item_id = $1 and pessoa_id = $2",
      [itemId, pessoaId],
      tx,
    ),
  );
}

// ------------------------------------------------------------------
// Tarefas
// ------------------------------------------------------------------

async function proximaOrdem(
  tx: Transacao,
  tabela: Tabela,
  coluna: "item_id" | "decisao_id" | "parent_id",
  valor: string,
) {
  // Tabela e coluna vêm de listas fixas acima, nunca do usuário.
  const ultima = await umaLinha<{ ordem: number }>(
    `select ordem from ${tabela} where ${coluna} = $1 order by ordem desc limit 1`,
    [valor],
    tx,
  );
  return (ultima?.ordem ?? 0) + 1;
}

export async function criarTarefa(
  itemId: string,
  titulo: string,
  parentId?: string | null,
): Promise<Resultado> {
  const e = invalido(
    z
      .object({ itemId: id, titulo: texto(200, "a tarefa"), parentId: id.nullish() })
      .safeParse({ itemId, titulo, parentId }),
  );
  if (e) return e;
  return emNomeDoUsuario(async (tx) => {
    const ordem = parentId
      ? await proximaOrdem(tx, "tarefas", "parent_id", parentId)
      : await proximaOrdem(tx, "tarefas", "item_id", itemId);
    return inserir(tx, "tarefas", {
      item_id: itemId,
      titulo: titulo.trim(),
      parent_id: parentId ?? null,
      ordem,
    });
  });
}

const edicaoTarefa = z
  .object({
    titulo: texto(200, "a tarefa"),
    concluida: z.boolean(),
    responsavel_id: id.nullable(),
    prazo: dataOpcional,
  })
  .partial();

export async function editarTarefa(
  tarefaId: string,
  dados: z.infer<typeof edicaoTarefa>,
): Promise<Resultado> {
  const v = edicaoTarefa.safeParse(dados);
  const e = invalido(id.safeParse(tarefaId)) ?? invalido(v);
  if (e) return e;
  return emNomeDoUsuario((tx) => atualizar(tx, "tarefas", v.data!, "id = $1", [tarefaId]));
}

// ------------------------------------------------------------------
// Decisões e opções
// ------------------------------------------------------------------

export async function criarDecisao(itemId: string, pergunta: string): Promise<Resultado> {
  const e = invalido(
    z.object({ itemId: id, pergunta: texto(300, "a pergunta") }).safeParse({ itemId, pergunta }),
  );
  if (e) return e;
  return emNomeDoUsuario(async (tx) =>
    inserir(tx, "decisoes", {
      item_id: itemId,
      pergunta: pergunta.trim(),
      ordem: await proximaOrdem(tx, "decisoes", "item_id", itemId),
    }),
  );
}

const edicaoDecisao = z
  .object({
    pergunta: texto(300, "a pergunta"),
    prazo: dataOpcional,
    campo_relacionado: z.enum(["local", "data"]).nullable(),
  })
  .partial();

export async function editarDecisao(
  decisaoId: string,
  dados: z.infer<typeof edicaoDecisao>,
): Promise<Resultado> {
  const v = edicaoDecisao.safeParse(dados);
  const e = invalido(id.safeParse(decisaoId)) ?? invalido(v);
  if (e) return e;
  return emNomeDoUsuario((tx) => atualizar(tx, "decisoes", v.data!, "id = $1", [decisaoId]));
}

/** Escolhe uma opção (a decisão fica "decidida") ou reabre (opcaoId = null). */
export async function decidir(decisaoId: string, opcaoId: string | null): Promise<Resultado> {
  const e = invalido(z.object({ d: id, o: id.nullable() }).safeParse({ d: decisaoId, o: opcaoId }));
  if (e) return e;
  return emNomeDoUsuario(
    (tx) =>
      atualizar(
        tx,
        "decisoes",
        opcaoId
          ? { status: "decidida", opcao_escolhida_id: opcaoId }
          : { status: "aberta", opcao_escolhida_id: null },
        "id = $1",
        [decisaoId],
      ),
    opcaoId ? "Decisão registrada." : "Decisão reaberta.",
  );
}

export async function criarOpcao(decisaoId: string, textoOpcao: string): Promise<Resultado> {
  const e = invalido(
    z.object({ d: id, t: texto(200, "a opção") }).safeParse({ d: decisaoId, t: textoOpcao }),
  );
  if (e) return e;
  return emNomeDoUsuario(async (tx) =>
    inserir(tx, "decisao_opcoes", {
      decisao_id: decisaoId,
      texto: textoOpcao.trim(),
      ordem: await proximaOrdem(tx, "decisao_opcoes", "decisao_id", decisaoId),
    }),
  );
}

export async function editarOpcao(opcaoId: string, textoOpcao: string): Promise<Resultado> {
  const e = invalido(
    z.object({ o: id, t: texto(200, "a opção") }).safeParse({ o: opcaoId, t: textoOpcao }),
  );
  if (e) return e;
  return emNomeDoUsuario((tx) =>
    atualizar(tx, "decisao_opcoes", { texto: textoOpcao.trim() }, "id = $1", [opcaoId]),
  );
}

// ------------------------------------------------------------------
// Notas
// ------------------------------------------------------------------

export async function criarNota(itemId: string, textoNota: string): Promise<Resultado> {
  const e = invalido(
    z.object({ i: id, t: texto(4000, "a nota") }).safeParse({ i: itemId, t: textoNota }),
  );
  if (e) return e;
  return emNomeDoUsuario((tx) =>
    inserir(tx, "notas", { item_id: itemId, texto: textoNota.trim() }),
  );
}

export async function editarNota(notaId: string, textoNota: string): Promise<Resultado> {
  const e = invalido(
    z.object({ n: id, t: texto(4000, "a nota") }).safeParse({ n: notaId, t: textoNota }),
  );
  if (e) return e;
  return emNomeDoUsuario((tx) =>
    atualizar(tx, "notas", { texto: textoNota.trim() }, "id = $1", [notaId]),
  );
}

// ------------------------------------------------------------------
// Item: campo único (ex.: aplicar o local escolhido numa decisão)
// ------------------------------------------------------------------

export async function definirLocalItem(itemId: string, local: string): Promise<Resultado> {
  const e = invalido(
    z.object({ i: id, l: texto(120, "o local") }).safeParse({ i: itemId, l: local }),
  );
  if (e) return e;
  return emNomeDoUsuario(
    (tx) => atualizar(tx, "itens", { local: local.trim() }, "id = $1", [itemId]),
    `Local atualizado para “${local.trim()}”.`,
  );
}

// ------------------------------------------------------------------
// Arquivar / restaurar / excluir (só admin)
// ------------------------------------------------------------------

const tabelaSchema = z.enum(["tarefas", "decisoes", "decisao_opcoes", "notas"]);
const NOMES: Record<Tabela, string> = {
  tarefas: "Tarefa",
  decisoes: "Decisão",
  decisao_opcoes: "Opção",
  notas: "Nota",
};

export async function arquivarRamo(
  tabela: Tabela,
  ramoId: string,
  arquivar: boolean,
): Promise<Resultado> {
  const e = invalido(z.object({ t: tabelaSchema, i: id }).safeParse({ t: tabela, i: ramoId }));
  if (e) return e;
  const ctx = await contexto();
  if ("erro" in ctx) return ctx.erro;
  if (ctx.perfil.papel !== "admin") return falha("Apenas administradores podem arquivar.");
  return emNomeDoUsuario(
    (tx) =>
      atualizar(
        tx,
        tabela,
        { archived_at: arquivar ? new Date().toISOString() : null },
        "id = $1",
        [ramoId],
      ),
    `${NOMES[tabela]} ${arquivar ? "arquivada" : "restaurada"}.`,
  );
}

export async function excluirRamo(tabela: Tabela, ramoId: string): Promise<Resultado> {
  const e = invalido(z.object({ t: tabelaSchema, i: id }).safeParse({ t: tabela, i: ramoId }));
  if (e) return e;
  const ctx = await contexto();
  if ("erro" in ctx) return ctx.erro;
  if (ctx.perfil.papel !== "admin") return falha("Apenas administradores podem excluir.");
  return emNomeDoUsuario(
    (tx) => executar(`delete from ${tabela} where id = $1`, [ramoId], tx),
    `${NOMES[tabela]} excluída definitivamente.`,
  );
}
