import { Patterns } from "./Patterns.web";
import { useSyncExternalStore } from "react";
import { appearance, palettes } from "./appearance";
import { Icon } from "./ui.web";

export function ThemeChoices({ compact = false }: { compact?: boolean } = {}) {
  const { palette, mode } = useSyncExternalStore(
    appearance.listen,
    appearance.read,
    appearance.read,
  );
  return (
    <section className="co-appearance" aria-label="Aparência">
      {!compact && <strong>Aparência</strong>}
      <div className="co-modes" role="group" aria-label="Luminosidade">
        {(
          [
            ["light", "Claro", "sunny-outline"],
            ["dark", "Escuro", "moon-outline"],
            ["auto", "Sistema", "phone-portrait-outline"],
          ] as const
        ).map(([value, label, icon]) => (
          <button
            type="button"
            key={value}
            aria-pressed={value === mode}
            onClick={() => appearance.change(value)}
          >
            <Icon name={icon} size={17} />
            {label}
          </button>
        ))}
      </div>
      <div className="co-palettes" role="group" aria-label="Paleta de cores">
        {palettes.map(([value, label, a, b]) => (
          <button
            type="button"
            key={value}
            aria-pressed={value === palette}
            onClick={() => appearance.change(mode, value)}
          >
            <span
              style={{ background: "linear-gradient(125deg," + a + " 55%," + b + " 55%)" }}
              aria-hidden="true"
            />
            {label}
            {palette === value && <Icon name="checkmark-circle" size={16} />}
          </button>
        ))}
      </div>
      <Patterns />
    </section>
  );
}
