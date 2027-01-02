import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Player } from "@/hooks/usePlayersQuery";

interface VotingPanelProps {
  /** Jogadores da rodada, incluindo quem está votando */
  players: Player[];
  currentPlayerId: string | null;
  numVotes: number;
  votedCount: number;
  hasVoted: boolean;
  isSending: boolean;
  onVote: (votedIds: string[]) => void;
}

export function VotingPanel({
  players,
  currentPlayerId,
  numVotes,
  votedCount,
  hasVoted,
  isSending,
  onVote,
}: VotingPanelProps) {
  const [picked, setPicked] = useState<string[]>([]);
  const canVote = players.some((p) => p.id === currentPlayerId);
  // Ignora quem saiu da sala depois de ser escolhido
  const selected = picked.filter((id) => players.some((p) => p.id === id));

  const toggle = (id: string) => {
    if (selected.includes(id)) setPicked(selected.filter((s) => s !== id));
    else setPicked([...selected, id].slice(-numVotes));
  };

  return (
    <div className="space-y-4">
      <div className="text-center">
        <h2 className="text-2xl font-bold">
          {numVotes === 1 ? "Quem é o impostor?" : "Quem são os impostores?"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {votedCount} de {players.length} votaram
        </p>
      </div>

      {!canVote ? (
        <p className="text-center text-muted-foreground">
          Você entra na próxima rodada
        </p>
      ) : hasVoted ? (
        <p className="p-6 text-center border border-border bg-secondary">
          Voto enviado. Aguardando os outros...
        </p>
      ) : (
        <>
          {numVotes > 1 && (
            <p className="text-center text-sm text-muted-foreground">
              Escolha {numVotes} jogadores
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {players
              .filter((p) => p.id !== currentPlayerId)
              .map((player) => {
                const isSelected = selected.includes(player.id);
                return (
                  <button
                    key={player.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggle(player.id)}
                    className={`min-h-14 p-3 border-2 text-sm font-medium break-words transition-colors ${
                      isSelected
                        ? "border-primary bg-primary/20 text-primary"
                        : "border-border bg-secondary"
                    }`}
                  >
                    {player.name}
                  </button>
                );
              })}
          </div>
          <Button
            size="lg"
            className="w-full"
            disabled={selected.length !== numVotes || isSending}
            onClick={() => onVote(selected)}
          >
            {isSending ? <Loader2 className="animate-spin" /> : <Check />}
            Confirmar voto
          </Button>
        </>
      )}
    </div>
  );
}
