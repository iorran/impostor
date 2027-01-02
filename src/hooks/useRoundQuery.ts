import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Quem recebeu palavra na rodada, ou seja, quem pode votar e ser votado */
export const useRoundPlayerIds = (
  roomId: string | undefined,
  roundNumber: number | undefined
) =>
  useQuery({
    queryKey: ["roundPlayers", roomId, roundNumber],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("player_words")
        .select("player_id")
        .eq("room_id", roomId!)
        .eq("round_number", roundNumber!);
      if (error) throw error;
      return data.map((row) => row.player_id as string);
    },
    enabled: !!roomId && !!roundNumber,
    // Logo após o início da rodada a lista pode chegar vazia
    refetchInterval: (query) => (query.state.data?.length ? false : 500),
  });

export interface RoundResult {
  impostorIds: string[];
  votes: { voter_id: string; voted_id: string }[];
}

/** Papéis e votos: só é consultado depois da revelação */
export const useRoundResult = (
  roomId: string | undefined,
  roundNumber: number | undefined,
  revealed: boolean
) =>
  useQuery({
    queryKey: ["roundResult", roomId, roundNumber],
    queryFn: async (): Promise<RoundResult> => {
      const [impostors, votes] = await Promise.all([
        supabase
          .from("player_words")
          .select("player_id")
          .eq("room_id", roomId!)
          .eq("round_number", roundNumber!)
          .eq("is_impostor", true),
        supabase
          .from("votes")
          .select("voter_id, voted_id")
          .eq("room_id", roomId!)
          .eq("round_number", roundNumber!),
      ]);
      if (impostors.error) throw impostors.error;
      if (votes.error) throw votes.error;
      return {
        impostorIds: impostors.data.map((row) => row.player_id as string),
        votes: votes.data as RoundResult["votes"],
      };
    },
    enabled: revealed && !!roomId && !!roundNumber,
  });
