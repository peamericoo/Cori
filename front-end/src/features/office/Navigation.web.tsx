import { type ReactNode } from "react";
import { Go, Icon, Mark, type IconName } from "./ui.web";
import { OwlButton } from "./Flow.web";
import "./navigation.css";

export function AppBar({ children }: { children: ReactNode }) {
  return (
    <header className="co-top co-app-bar">
      <Mark />
      <div className="co-shortcuts">{children}</div>
    </header>
  );
}

export type Tab = {
  title: string;
  icon: IconName;
  current?: boolean;
  spotlight?: boolean;
  unread?: number;
} & ({ path: string } | { select: () => void; disabled?: boolean });

export function BottomBar({
  label,
  tabs,
  covered = false,
  help,
  helpLabel = "Guia da Cori",
}: {
  label: string;
  tabs: Tab[];
  covered?: boolean;
  help?: () => void;
  helpLabel?: string;
}) {
  return (
    <nav className="co-tabs" aria-label={label} inert={covered} aria-hidden={covered}>
      {tabs.map((tab) => {
        const content = (
          <>
            <Icon name={tab.icon} size={22} active={!!tab.current} />
            {tab.title}
            {!!tab.unread && (
              <span
                className="co-unread"
                aria-label={tab.unread === 1 ? "1 aviso por ler" : tab.unread + " avisos por ler"}
              />
            )}
          </>
        );
        return "path" in tab ? (
          <Go key={tab.title} path={tab.path} current={tab.current}>
            {content}
          </Go>
        ) : (
          <button
            type="button"
            key={tab.title}
            className={tab.spotlight ? "co-spot" : undefined}
            aria-current={tab.current ? "page" : undefined}
            onClick={tab.select}
            disabled={tab.disabled}
          >
            {content}
          </button>
        );
      })}
      {help && <OwlButton label={helpLabel} onClick={help} />}
    </nav>
  );
}
