-- Presença no item (quem está com o mesmo item aberto agora). Substitui o Presence do Supabase.
-- Cada aba aberta renova a linha a cada ~10 s; quem não renova em 30 s some da lista.
CREATE TABLE public.presencas (
  item_id uuid NOT NULL REFERENCES public.itens(id) ON DELETE CASCADE,
  perfil_id uuid NOT NULL REFERENCES public.perfis(id) ON DELETE CASCADE,
  visto_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, perfil_id)
);
