"use client";

/**
 * Estado compartilhado (no navegador) entre a sincronização periódica e o painel do item:
 * qual item está aberto nesta aba e quem mais está com ele aberto.
 */
import type { PessoaPresente } from "@/server/actions/tempo-real";

export const EVENTO_PRESENCA = "m024:presenca";

let itemAberto: string | null = null;

export function definirItemAberto(id: string | null) {
  itemAberto = id;
}
export function obterItemAberto() {
  return itemAberto;
}

export function anunciarPresentes(pessoas: PessoaPresente[]) {
  window.dispatchEvent(new CustomEvent(EVENTO_PRESENCA, { detail: pessoas }));
}
