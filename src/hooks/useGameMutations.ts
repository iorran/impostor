import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { WordCategory } from "@/hooks/useGame";
import { addToWordHistory, pickWordPair } from "@/lib/wordHistory";

// Sorteia o par de palavras da rodada, evitando as que já saíram na sala e neste aparelho
const selectWordPair = async (roomId: string, category: WordCategory) => {
  const { data: allWordPairs, error: wordPairsError } = await supabase
    .from('word_pairs')
    .select('id, crewmate_word, impostor_word, category');

  if (wordPairsError || !allWordPairs || allWordPairs.length === 0) {
    throw new Error("Erro ao buscar palavras do banco de dados");
  }

  const { data: wordHistory } = await supabase
    .from('room_word_history')
    .select('word_pair_id')
    .eq('room_id', roomId)
    .order('round_number', { ascending: true });

  return pickWordPair(
    allWordPairs,
    category,
    wordHistory?.map(h => h.word_pair_id) || []
  );
};

const shuffleArray = <T,>(array: T[]): T[] => {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

export const useGameMutations = () => {
  const queryClient = useQueryClient();

  const startGame = useMutation({
    mutationFn: async ({
      roomId,
      hostPlayerId,
      numImpostors,
    }: {
      roomId: string;
      hostPlayerId: string;
      numImpostors: number;
    }) => {
      // Get room
      const { data: roomData, error: roomError } = await supabase
        .from("rooms")
        .select("*")
        .eq("id", roomId)
        .single();

      if (roomError) throw roomError;
      if (!roomData) throw new Error("Room not found");

      // Verify host
      if (roomData.host_player_id !== hostPlayerId) {
        throw new Error("Only host can start the game");
      }

      // Get all players
      const { data: playersData, error: playersError } = await supabase
        .from("players")
        .select("*")
        .eq("room_id", roomId);

      if (playersError) throw playersError;
      if (!playersData || playersData.length < 3) {
        throw new Error("Not enough players. Need at least 3 players");
      }

      // Validate number of impostors
      if (numImpostors < 1) {
        throw new Error("Number of impostors must be at least 1");
      }
      if (numImpostors >= playersData.length) {
        throw new Error(
          "Number of impostors must be less than number of players"
        );
      }

      const category = (roomData.word_category as WordCategory) || 'all';
      const selectedWordPair = await selectWordPair(roomId, category);
      
      const crewmateWord = selectedWordPair.crewmate_word;
      const impostorWord = selectedWordPair.impostor_word;
      const wordPairId = selectedWordPair.id;

      // Shuffle players and select impostors
      const shuffledPlayers = shuffleArray(playersData);
      const impostorIndices = new Set<number>();
      
      const indices = Array.from({ length: shuffledPlayers.length }, (_, i) => i);
      const shuffledIndices = shuffleArray(indices);
      
      for (let i = 0; i < numImpostors && i < shuffledIndices.length; i++) {
        impostorIndices.add(shuffledIndices[i]);
      }

      const newRoundNumber = roomData.round_number + 1;
      const startingPlayerIndex = Math.floor(Math.random() * shuffledPlayers.length);
      const startingPlayer = shuffledPlayers[startingPlayerIndex];

      // Clear ALL old words for this room
      await supabase
        .from("player_words")
        .delete()
        .eq("room_id", roomId);

      // Assign words to ALL current players
      const playerWords = shuffledPlayers.map((player, index) => ({
        room_id: roomId,
        round_number: newRoundNumber,
        player_id: player.id,
        word: impostorIndices.has(index) ? impostorWord : crewmateWord,
        is_impostor: impostorIndices.has(index),
      }));

      // Verify no duplicates
      const playerIds = new Set(playerWords.map(pw => pw.player_id));
      if (playerIds.size !== playerWords.length) {
        throw new Error("Duplicate players detected in word assignment");
      }

      // Check for existing words
      const { data: existingWords } = await supabase
        .from("player_words")
        .select("player_id")
        .eq("room_id", roomId)
        .eq("round_number", newRoundNumber);

      if (existingWords && existingWords.length > 0) {
        await supabase
          .from("player_words")
          .delete()
          .eq("room_id", roomId)
          .eq("round_number", newRoundNumber);
      }

      const { error: wordsError } = await supabase
        .from("player_words")
        .insert(playerWords);

      if (wordsError) {
        console.error("Error inserting player words:", wordsError);
        throw wordsError;
      }

      // Update room AFTER words are inserted
      const { error: updateError } = await supabase
        .from("rooms")
        .update({
          status: "in_progress",
          round_number: newRoundNumber,
          word: crewmateWord,
          impostor_word: impostorWord,
          num_impostors: numImpostors,
          starting_player_id: startingPlayer.id,
          current_player_id: startingPlayer.id,
        })
        .eq("id", roomId);

      if (updateError) throw updateError;

      // Record word pair usage in history
      await supabase
        .from('room_word_history')
        .insert({
          room_id: roomId,
          round_number: newRoundNumber,
          word_pair_id: wordPairId,
        });

      addToWordHistory(selectedWordPair);

      return { success: true, roundNumber: newRoundNumber };
    },
    onSuccess: (_, variables) => {
      // Invalidate queries to refetch fresh data
      queryClient.invalidateQueries({ queryKey: ["room"] });
      queryClient.invalidateQueries({ queryKey: ["players", variables.roomId] });
      queryClient.invalidateQueries({ queryKey: ["playerWord"] });
      toast.success("Partida iniciada!");
    },
    onError: (error: any) => {
      console.error("Error starting game:", error);
      toast.error(error.message || "Erro ao iniciar partida");
    },
  });

  const resetGame = useMutation({
    mutationFn: async ({
      roomId,
      hostPlayerId,
      numImpostors: requestedImpostors,
      gameMode,
    }: {
      roomId: string;
      hostPlayerId: string;
      numImpostors: number;
      gameMode: "normal" | "anonymous";
    }) => {
      // Get room
      const { data: roomData, error: roomError } = await supabase
        .from("rooms")
        .select("*")
        .eq("id", roomId)
        .single();

      if (roomError) throw roomError;
      if (!roomData) throw new Error("Room not found");

      // Verify host
      if (roomData.host_player_id !== hostPlayerId) {
        throw new Error("Only host can reset the game");
      }

      // Get all players
      const { data: playersData, error: playersError } = await supabase
        .from("players")
        .select("*")
        .eq("room_id", roomId);

      if (playersError) throw playersError;
      if (!playersData || playersData.length < 3) {
        throw new Error("Not enough players. Need at least 3 players");
      }

      let numImpostors = requestedImpostors;
      if (numImpostors < 1) numImpostors = 1;
      if (numImpostors >= playersData.length) {
        numImpostors = playersData.length - 1;
      }

      const category = (roomData.word_category as WordCategory) || 'all';
      const selectedWordPair = await selectWordPair(roomId, category);
      
      const crewmateWord = selectedWordPair.crewmate_word;
      const impostorWord = selectedWordPair.impostor_word;
      const wordPairId = selectedWordPair.id;

      // Shuffle players and select impostors
      const shuffledPlayers = shuffleArray(playersData);
      const impostorIndices = new Set<number>();
      
      const indices = Array.from({ length: shuffledPlayers.length }, (_, i) => i);
      const shuffledIndices = shuffleArray(indices);
      
      for (let i = 0; i < numImpostors && i < shuffledIndices.length; i++) {
        impostorIndices.add(shuffledIndices[i]);
      }

      const newRoundNumber = roomData.round_number + 1;
      const startingPlayerIndex = Math.floor(Math.random() * shuffledPlayers.length);
      const startingPlayer = shuffledPlayers[startingPlayerIndex];

      // Clear ALL old words for this room
      const { error: deleteError } = await supabase
        .from("player_words")
        .delete()
        .eq("room_id", roomId);

      if (deleteError) {
        console.error("Error deleting old words:", deleteError);
        throw deleteError;
      }

      // Assign new words to ALL current players
      const playerWords = shuffledPlayers.map((player, index) => ({
        room_id: roomId,
        round_number: newRoundNumber,
        player_id: player.id,
        word: impostorIndices.has(index) ? impostorWord : crewmateWord,
        is_impostor: impostorIndices.has(index),
      }));

      // Verify no duplicates
      const playerIds = new Set(playerWords.map(pw => pw.player_id));
      if (playerIds.size !== playerWords.length) {
        throw new Error("Duplicate players detected in word assignment");
      }

      // Check for existing words
      const { data: existingWords } = await supabase
        .from("player_words")
        .select("player_id")
        .eq("room_id", roomId)
        .eq("round_number", newRoundNumber);

      if (existingWords && existingWords.length > 0) {
        await supabase
          .from("player_words")
          .delete()
          .eq("room_id", roomId)
          .eq("round_number", newRoundNumber);
      }

      const { error: wordsError } = await supabase
        .from("player_words")
        .insert(playerWords);

      if (wordsError) {
        console.error("Error inserting player words:", wordsError);
        throw wordsError;
      }

      // Update room with new round number, words, and starting player
      const { error: updateError } = await supabase
        .from("rooms")
        .update({
          round_number: newRoundNumber,
          word: crewmateWord,
          impostor_word: impostorWord,
          num_impostors: numImpostors,
          game_mode: gameMode,
          starting_player_id: startingPlayer.id,
          current_player_id: startingPlayer.id,
        })
        .eq("id", roomId);

      if (updateError) throw updateError;

      // Record word pair usage in history
      await supabase
        .from('room_word_history')
        .insert({
          room_id: roomId,
          round_number: newRoundNumber,
          word_pair_id: wordPairId,
        });

      addToWordHistory(selectedWordPair);

      return { success: true, roundNumber: newRoundNumber };
    },
    onSuccess: (_, variables) => {
      // Invalidate queries to refetch fresh data
      queryClient.invalidateQueries({ queryKey: ["room"] });
      queryClient.invalidateQueries({ queryKey: ["players", variables.roomId] });
      queryClient.invalidateQueries({ queryKey: ["playerWord"] });
      toast.success("Nova rodada iniciada!");
    },
    onError: (error: any) => {
      console.error("Error restarting:", error);
      toast.error(error.message || "Erro ao reiniciar");
    },
  });

  const nextPlayer = useMutation({
    mutationFn: async ({
      roomId,
    }: {
      roomId: string;
    }) => {
      // Get room
      const { data: roomData, error: roomError } = await supabase
        .from("rooms")
        .select("*")
        .eq("id", roomId)
        .single();

      if (roomError) throw roomError;
      if (!roomData) throw new Error("Room not found");

      if (!roomData.current_player_id || !roomData.starting_player_id) {
        throw new Error("Game not started or no starting player");
      }

      // Get all players
      const { data: playersData, error: playersError } = await supabase
        .from("players")
        .select("*")
        .eq("room_id", roomId)
        .order("joined_at", { ascending: true });

      if (playersError) throw playersError;
      if (!playersData || playersData.length === 0) {
        throw new Error("No players found");
      }

      // Find current player index
      const currentPlayerIndex = playersData.findIndex(
        (p) => p.id === roomData.current_player_id
      );

      if (currentPlayerIndex === -1) {
        throw new Error("Current player not found");
      }

      // Get next player index (loop back to start if at end)
      const nextPlayerIndex =
        (currentPlayerIndex + 1) % playersData.length;
      const nextPlayer = playersData[nextPlayerIndex];

      // Update room with next player
      const { error: updateError } = await supabase
        .from("rooms")
        .update({
          current_player_id: nextPlayer.id,
        })
        .eq("id", roomId);

      if (updateError) throw updateError;

      return { success: true, nextPlayerId: nextPlayer.id };
    },
    onSuccess: (_, variables) => {
      // Invalidate queries to refetch fresh data
      queryClient.invalidateQueries({ queryKey: ["room"] });
      queryClient.invalidateQueries({ queryKey: ["players", variables.roomId] });
    },
    onError: (error: any) => {
      console.error("Error moving to next player:", error);
      toast.error(error.message || "Erro ao avançar jogador");
    },
  });

  return {
    startGame,
    resetGame,
    nextPlayer,
  };
};

