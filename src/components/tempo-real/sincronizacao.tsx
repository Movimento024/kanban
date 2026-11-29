"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { buscarNovidades, type AtividadeNova } from "@/server/actions/tempo-real";
import { anunciarPresentes, obterItemAberto } from "@/components/tempo-real/estado";

/** Evento de janela disparado a cada nova linha em `atividades` (detail = a linha). */
export const EVENTO_ATIVIDADE = "m024:atividade";
export type AtividadeTempoReal = AtividadeNova;

/** De quanto em quanto tempo pergunta ao servidor se algo mudou. */
const INTERVALO_MS = 10_000;
/** Sem mexer na página por este tempo, para de perguntar (economiza o banco gratuito). */
const OCIOSO_MS = 15 * 60_000;
/** Espera as mudanças em sequência (ex.: várias atribuições) antes de atualizar a tela. */
const ESPERA_MS = 600;

/**
 * Tempo real por consulta periódica: só enquanto a aba está visível e a pessoa está usando.
 * Ao chegar histórico novo, avisa o painel do item e atualiza os dados da tela sem recarregar.
 */
export function SincronizacaoTempoReal() {
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    let ultimoId: number | null = null;
    let versao: string | null = null;
    let ultimoUso = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let espera: ReturnType<typeof setTimeout> | undefined;
    let ativo = true;
    let emAndamento = false;

    const atualizarTela = () => {
      clearTimeout(espera);
      espera = setTimeout(() => routerRef.current.refresh(), ESPERA_MS);
    };

    async function verificar() {
      if (!ativo || emAndamento) return;
      if (document.visibilityState !== "visible" || Date.now() - ultimoUso > OCIOSO_MS) return;
      emAndamento = true;
      try {
        const r = await buscarNovidades(ultimoId, obterItemAberto());
        if (!ativo || !r.ok) return;
        const { atividades, presentes } = r.data;
        const primeira = ultimoId === null;
        for (const a of atividades) {
          window.dispatchEvent(new CustomEvent(EVENTO_ATIVIDADE, { detail: a }));
        }
        if (!primeira && (atividades.length > 0 || r.data.versao !== versao)) atualizarTela();
        ultimoId = r.data.ultimoId;
        versao = r.data.versao;
        anunciarPresentes(presentes);
      } finally {
        emAndamento = false;
      }
    }

    function agendar() {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await verificar();
        if (ativo) agendar();
      }, INTERVALO_MS);
    }

    // Voltou para a aba ou voltou a usar depois de ocioso: verifica na hora.
    function aoUsar() {
      const estavaOcioso = Date.now() - ultimoUso > OCIOSO_MS;
      ultimoUso = Date.now();
      if (estavaOcioso) void verificar();
    }
    function aoMudarVisibilidade() {
      if (document.visibilityState === "visible") {
        ultimoUso = Date.now();
        void verificar();
      }
    }

    const eventosDeUso = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    eventosDeUso.forEach((e) => window.addEventListener(e, aoUsar, { passive: true }));
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    void verificar();
    agendar();

    return () => {
      ativo = false;
      clearTimeout(timer);
      clearTimeout(espera);
      eventosDeUso.forEach((e) => window.removeEventListener(e, aoUsar));
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
    };
  }, []);

  return null;
}
