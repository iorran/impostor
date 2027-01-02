import type { Player } from "@/hooks/usePlayersQuery";
import type { RoundResult } from "@/hooks/useRoundQuery";

interface RoundRevealProps {
  result: RoundResult;
  players: Player[];
  currentPlayerId: string | null;
  word: string | null;
  impostorWord: string | null;
}

export function RoundReveal({
  result,
  players,
  currentPlayerId,
  word,
  impostorWord,
}: RoundRevealProps) {
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "Saiu da sala";
  const { impostorIds, votes } = result;
  const received = players
    .map((player) => ({
      player,
      voters: votes.filter((v) => v.voted_id === player.id).map((v) => nameOf(v.voter_id)),
    }))
    .filter(({ voters }) => voters.length > 0)
    .sort((a, b) => b.voters.length - a.voters.length);
  const ranking = [...players].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

  return (
    <div className="space-y-6">
      <div className="p-6 text-center space-y-4 border-2 border-impostor glow-impostor bg-card animate-reveal">
        <div>
          <p className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
            {impostorIds.length > 1 ? "Os impostores eram" : "O impostor era"}
          </p>
          <h2 className="text-3xl font-bold text-impostor break-words">
            {impostorIds.length > 0 ? impostorIds.map(nameOf).join(" e ") : "Saiu da sala"}
          </h2>
          {currentPlayerId && impostorIds.includes(currentPlayerId) && (
            <p className="mt-1 text-sm">Era você!</p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-4 pt-4 border-t border-border">
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wider">Palavra</p>
            <p className="text-lg font-bold font-mono text-crewmate break-words">{word}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wider">Do impostor</p>
            <p className="text-lg font-bold font-mono text-impostor break-words">{impostorWord}</p>
          </div>
        </div>
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Votos</h3>
        {received.length === 0 && <p className="text-sm">Ninguém votou nesta rodada</p>}
        {received.map(({ player, voters }) => (
          <div key={player.id} className="flex items-baseline justify-between gap-3 p-3 bg-secondary">
            <div className="min-w-0">
              <p className={`font-medium break-words ${impostorIds.includes(player.id) ? "text-impostor" : ""}`}>
                {player.name}
              </p>
              <p className="text-xs text-muted-foreground break-words">{voters.join(", ")}</p>
            </div>
            <span className="font-mono font-bold">{voters.length}</span>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Placar</h3>
        {ranking.map((player) => (
          <div key={player.id} className="flex justify-between gap-3 px-3 py-2 border-b border-border">
            <span className="min-w-0 break-words">{player.name}</span>
            <span className="font-mono font-bold">{player.score ?? 0}</span>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          1 ponto por impostor acertado, 2 para o impostor que escapa
        </p>
      </section>
    </div>
  );
}
