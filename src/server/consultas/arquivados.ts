import "server-only";
import { connection } from "next/server";
import { consultar } from "@/lib/db";

export type TipoArquivado = "itens" | "tarefas" | "decisoes" | "decisao_opcoes" | "notas";

export type Arquivado = {
  tipo: TipoArquivado;
  id: string;
  titulo: string;
  onde: string;
  arquivadoEm: string;
};

/** Tudo o que está arquivado (frentes ficam em Admin › Frentes), mais recentes primeiro. */
export async function listarArquivados(): Promise<Arquivado[]> {
  await connection();
  return consultar<Arquivado>(
    `select 'itens' as tipo, i.id, i.titulo,
            'Frente ' || coalesce(f.nome, '—') as onde, i.archived_at as "arquivadoEm"
       from itens i left join frentes f on f.id = i.frente_id
      where i.archived_at is not null
     union all
     select 'tarefas', t.id, t.titulo, 'Item ' || coalesce(i.titulo, '—'), t.archived_at
       from tarefas t left join itens i on i.id = t.item_id
      where t.archived_at is not null
     union all
     select 'decisoes', d.id, d.pergunta, 'Item ' || coalesce(i.titulo, '—'), d.archived_at
       from decisoes d left join itens i on i.id = d.item_id
      where d.archived_at is not null
     union all
     select 'decisao_opcoes', o.id, o.texto, 'Decisão ' || coalesce(d.pergunta, '—'), o.archived_at
       from decisao_opcoes o left join decisoes d on d.id = o.decisao_id
      where o.archived_at is not null
     union all
     select 'notas', n.id,
            case when length(n.texto) > 90 then left(n.texto, 90) || '…' else n.texto end,
            'Item ' || coalesce(i.titulo, '—'), n.archived_at
       from notas n left join itens i on i.id = n.item_id
      where n.archived_at is not null
     order by 5 desc`,
  );
}
