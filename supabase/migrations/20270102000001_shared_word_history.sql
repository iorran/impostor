-- Histórico único de palavras, igual para todas as salas e todos os hosts.
-- Uma palavra usada só volta a ser sorteada depois que as outras saírem.

ALTER TABLE public.word_pairs ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;

-- Aproveita as rodadas que ainda estão registradas
UPDATE public.word_pairs wp SET last_used_at = h.used_at
FROM (
  SELECT word_pair_id, max(used_at) AS used_at
  FROM public.room_word_history GROUP BY word_pair_id
) h
WHERE h.word_pair_id = wp.id
  AND (wp.last_used_at IS NULL OR wp.last_used_at < h.used_at);

-- O app já registra cada rodada em room_word_history; daqui sai a data de uso do par
CREATE OR REPLACE FUNCTION public.mark_word_pair_used()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.word_pairs SET last_used_at = NEW.used_at WHERE id = NEW.word_pair_id;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS on_word_used_mark_pair ON public.room_word_history;
CREATE TRIGGER on_word_used_mark_pair
AFTER INSERT ON public.room_word_history
FOR EACH ROW EXECUTE FUNCTION public.mark_word_pair_used();

NOTIFY pgrst, 'reload schema';
