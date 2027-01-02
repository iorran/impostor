-- Votação, revelação e placar.
-- Pode rodar antes de publicar o app: a versão antiga continua funcionando.

ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS round_phase TEXT NOT NULL DEFAULT 'playing'
  CHECK (round_phase IN ('playing', 'voting', 'revealed'));

ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS score INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS voted_round INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.votes (
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  round_number INT NOT NULL,
  voter_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  voted_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  PRIMARY KEY (room_id, round_number, voter_id, voted_id)
);

-- Os votos só podem ser lidos depois da revelação, e só são gravados por cast_vote
ALTER TABLE public.votes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Votes are visible after reveal" ON public.votes;
CREATE POLICY "Votes are visible after reveal" ON public.votes FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.rooms r
    WHERE r.id = votes.room_id
      AND (r.round_number > votes.round_number OR r.round_phase = 'revealed')
  )
);
GRANT SELECT ON public.votes TO anon, authenticated;

-- Toda rodada nova volta para a fase de conversa
CREATE OR REPLACE FUNCTION public.reset_round_phase()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.round_number <> OLD.round_number THEN
    NEW.round_phase := 'playing';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS on_new_round_reset_phase ON public.rooms;
CREATE TRIGGER on_new_round_reset_phase
BEFORE UPDATE ON public.rooms
FOR EACH ROW EXECUTE FUNCTION public.reset_round_phase();

-- Revela a rodada e soma os pontos uma única vez.
-- Inocente: 1 ponto por impostor acertado. Impostor que escapa: 2 pontos.
-- O impostor é pego quando está entre os mais votados; em caso de empate, escapa.
CREATE OR REPLACE FUNCTION public.finish_round(p_room_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_round INT;
  v_impostors INT;
BEGIN
  UPDATE public.rooms SET round_phase = 'revealed'
  WHERE id = p_room_id AND round_phase = 'voting'
  RETURNING round_number INTO v_round;
  IF v_round IS NULL THEN RETURN; END IF;

  -- Ninguém votou: revela sem pontuar
  IF NOT EXISTS (
    SELECT 1 FROM public.votes WHERE room_id = p_room_id AND round_number = v_round
  ) THEN RETURN; END IF;

  SELECT count(*) INTO v_impostors FROM public.player_words
  WHERE room_id = p_room_id AND round_number = v_round AND is_impostor;

  WITH tally AS (
    SELECT w.player_id, w.is_impostor,
      (SELECT count(*) FROM public.votes v
       WHERE v.room_id = p_room_id AND v.round_number = v_round
         AND v.voted_id = w.player_id) AS received
    FROM public.player_words w
    WHERE w.room_id = p_room_id AND w.round_number = v_round
  ),
  points AS (
    SELECT t.player_id,
      CASE
        WHEN NOT t.is_impostor THEN (
          SELECT count(*) FROM public.votes v
          JOIN tally target ON target.player_id = v.voted_id AND target.is_impostor
          WHERE v.room_id = p_room_id AND v.round_number = v_round
            AND v.voter_id = t.player_id
        )
        WHEN t.received > 0 AND (
          SELECT count(*) FROM tally o
          WHERE o.player_id <> t.player_id AND o.received >= t.received
        ) < v_impostors THEN 0
        ELSE 2
      END AS earned
    FROM tally t
  )
  UPDATE public.players p SET score = p.score + points.earned
  FROM points WHERE p.id = points.player_id AND points.earned > 0;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_round(UUID) FROM PUBLIC, anon, authenticated;

-- Registra (ou troca) o voto. Quando o último jogador vota, a rodada é revelada.
CREATE OR REPLACE FUNCTION public.cast_vote(
  p_room_id UUID, p_round INT, p_voter_id UUID, p_voted_ids UUID[]
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_room public.rooms;
  v_voters INT;
  v_votes INT;
BEGIN
  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
  IF v_room.id IS NULL OR v_room.round_number <> p_round OR v_room.round_phase <> 'voting' THEN
    RAISE EXCEPTION 'A votação já foi encerrada';
  END IF;

  SELECT count(*) INTO v_voters FROM public.player_words
  WHERE room_id = p_room_id AND round_number = p_round;

  IF NOT EXISTS (
    SELECT 1 FROM public.player_words
    WHERE room_id = p_room_id AND round_number = p_round AND player_id = p_voter_id
  ) THEN
    RAISE EXCEPTION 'Você não está nesta rodada';
  END IF;

  -- Precisa escolher um nome por impostor, sem repetir e sem votar em si mesmo
  SELECT count(*) INTO v_votes FROM public.player_words
  WHERE room_id = p_room_id AND round_number = p_round
    AND player_id = ANY (p_voted_ids) AND player_id <> p_voter_id;
  IF v_votes <> LEAST(v_room.num_impostors, v_voters - 1)
     OR v_votes <> cardinality(p_voted_ids) THEN
    RAISE EXCEPTION 'Voto inválido';
  END IF;

  DELETE FROM public.votes
  WHERE room_id = p_room_id AND round_number = p_round AND voter_id = p_voter_id;
  INSERT INTO public.votes (room_id, round_number, voter_id, voted_id)
  SELECT p_room_id, p_round, p_voter_id, unnest(p_voted_ids);
  UPDATE public.players SET voted_round = p_round WHERE id = p_voter_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.player_words w
    JOIN public.players p ON p.id = w.player_id
    WHERE w.room_id = p_room_id AND w.round_number = p_round AND p.voted_round <> p_round
  ) THEN
    PERFORM public.finish_round(p_room_id);
  END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION public.cast_vote(UUID, INT, UUID, UUID[]) TO anon, authenticated;

-- O host encerra a votação sem esperar quem falta
CREATE OR REPLACE FUNCTION public.close_voting(p_room_id UUID, p_host_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.rooms
  WHERE id = p_room_id AND host_player_id = p_host_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Apenas o host pode encerrar a votação'; END IF;
  PERFORM public.finish_round(p_room_id);
END;
$$;
GRANT EXECUTE ON FUNCTION public.close_voting(UUID, UUID) TO anon, authenticated;

-- Quando o host sai, o jogador mais antigo da sala assume
CREATE OR REPLACE FUNCTION public.pass_host_on_leave()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_new_host UUID;
BEGIN
  IF OLD.is_host AND NOT EXISTS (
    SELECT 1 FROM public.players WHERE room_id = OLD.room_id AND is_host
  ) THEN
    SELECT id INTO v_new_host FROM public.players
    WHERE room_id = OLD.room_id ORDER BY joined_at, id LIMIT 1;
    IF v_new_host IS NOT NULL THEN
      UPDATE public.players SET is_host = true WHERE id = v_new_host;
      UPDATE public.rooms SET host_player_id = v_new_host WHERE id = OLD.room_id;
    END IF;
  END IF;
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS on_player_delete_pass_host ON public.players;
CREATE TRIGGER on_player_delete_pass_host
AFTER DELETE ON public.players
FOR EACH ROW EXECUTE FUNCTION public.pass_host_on_leave();

-- Faz a API do Supabase enxergar as mudanças na hora
NOTIFY pgrst, 'reload schema';
