"use client";

import { useEffect, useState } from "react";
import { sairDoItem, type PessoaPresente } from "@/server/actions/tempo-real";
import { definirItemAberto, EVENTO_PRESENCA } from "@/components/tempo-real/estado";

export type { PessoaPresente };

/**
 * Presença no item: quem mais está com o mesmo item aberto agora.
 * A sincronização periódica (SincronizacaoTempoReal) registra este item como aberto
 * nesta aba e traz a lista das outras pessoas.
 */
export function usePresencaItem(itemId: string | null, eu: PessoaPresente): PessoaPresente[] {
  const [outros, setOutros] = useState<PessoaPresente[]>([]);
  const meuId = eu.id;

  useEffect(() => {
    if (!itemId) return;
    definirItemAberto(itemId);
    function aoReceber(e: Event) {
      const lista = (e as CustomEvent<PessoaPresente[]>).detail;
      setOutros(lista.filter((p) => p.id !== meuId));
    }
    window.addEventListener(EVENTO_PRESENCA, aoReceber);
    return () => {
      window.removeEventListener(EVENTO_PRESENCA, aoReceber);
      definirItemAberto(null);
      setOutros([]);
      void sairDoItem(itemId);
    };
  }, [itemId, meuId]);

  return itemId ? outros : [];
}
