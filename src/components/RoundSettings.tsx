import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

interface RoundSettingsProps {
  numImpostors: number;
  maxImpostors: number;
  isAnonymous: boolean;
  disabled?: boolean;
  onNumImpostorsChange: (value: number) => void;
  onAnonymousChange: (value: boolean) => void;
}

/** Controles do host: usados na sala de espera e durante a partida */
export function RoundSettings({
  numImpostors,
  maxImpostors,
  isAnonymous,
  disabled,
  onNumImpostorsChange,
  onAnonymousChange,
}: RoundSettingsProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
            Impostores
          </span>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={() => onNumImpostorsChange(numImpostors - 1)}
              disabled={disabled || numImpostors <= 1}
              aria-label="Menos impostores"
            >
              <Minus />
            </Button>
            <span
              className="w-6 text-center text-xl font-bold font-mono"
              aria-live="polite"
              data-testid="num-impostors"
            >
              {numImpostors}
            </span>
            <Button
              variant="outline"
              size="icon"
              onClick={() => onNumImpostorsChange(numImpostors + 1)}
              disabled={disabled || numImpostors >= maxImpostors}
              aria-label="Mais impostores"
            >
              <Plus />
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Máximo de {maxImpostors} com os jogadores atuais
        </p>
      </div>

      <div className="flex items-center justify-between pt-4 border-t border-border">
        <div className="flex flex-col gap-1">
          <label
            htmlFor="game-mode"
            className="text-sm font-medium text-muted-foreground uppercase tracking-wider"
          >
            Modo Anônimo
          </label>
          <p className="text-xs text-muted-foreground">
            O impostor não sabe que é o impostor
          </p>
        </div>
        <Switch
          id="game-mode"
          checked={isAnonymous}
          onCheckedChange={onAnonymousChange}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
