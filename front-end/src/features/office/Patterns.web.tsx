import { useSyncExternalStore } from "react";
import { Icon } from "./ui.web";
import { choices, choose, listen, read } from "./patternStore.web";

export function Patterns() {
  const pattern = useSyncExternalStore(listen, read, read);
  return (
    <div className="co-patterns" role="group" aria-label="Papel de parede">
      <div>
        <strong>Papel de parede</strong>
        <span>{choices.find(([id]) => id === pattern)?.[1]}</span>
      </div>
      <div>
        {choices.map(([id, label]) => (
          <button
            type="button"
            key={id}
            title={label}
            aria-label={label}
            aria-pressed={id === pattern}
            data-pattern={id}
            onClick={() => choose(id)}
          >
            {pattern === id && <Icon name="checkmark-circle" size={18} />}
          </button>
        ))}
      </div>
    </div>
  );
}
