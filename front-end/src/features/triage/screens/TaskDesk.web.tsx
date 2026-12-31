import { ScreenAction } from "../../office/ActionDock.web";
import { Landscape } from "../../office/Landscape.web";
import { useEffect, type ReactNode } from "react";
import { Info } from "../../office/Flow.web";
import { Icon, type IconName } from "../../office/ui.web";
import "./taskDesk.css";

export const dateText = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const text = (values: FormData, key: string) => String(values.get(key) ?? "").trim();
export const matches = (value: string, query: string) => {
  const plain = (input: string) =>
    input
      .toLocaleLowerCase("pt-BR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  return plain(value).includes(plain(query.trim()));
};

export function Desk({
  title,
  help,
  action,
  refresh,
  children,
}: {
  title: string;
  help: string;
  action?: ReactNode;
  refresh?: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    document.getElementById("office")?.scrollTo(0, 0);
  }, [title]);
  return (
    <section className="crdesk">
      <div className={refresh ? "crdesk-top crdesk-cover co-vista" : "crdesk-top"}>
        {refresh && <Landscape scene="triage" />}
        <h1>{title}</h1>
        {!refresh && <Info label={title}>{help}</Info>}
      </div>
      <ScreenAction>
        {refresh && (
          <button className="co-quiet" aria-label="Atualizar lista" onClick={refresh}>
            <Icon name="refresh-outline" />
          </button>
        )}
        {action}
      </ScreenAction>
      {children}
    </section>
  );
}

export function Search({
  query,
  change,
  label,
}: {
  query: string;
  change: (value: string) => void;
  label: string;
}) {
  return (
    <div className="crdesk-search">
      <Icon name="search-outline" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(e) => change(e.target.value)}
      />
    </div>
  );
}

export function Entry({
  icon,
  title,
  subtitle,
  state,
  attention,
  onOpen,
  id,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  state?: string;
  attention?: boolean;
  onOpen: () => void;
  id?: string;
}) {
  return (
    <button data-testid={id} className="crdesk-entry" onClick={onOpen}>
      <span className="crdesk-symbol">
        <Icon name={icon} size={21} />
      </span>
      <span className="crdesk-entry-text">
        <strong>{title}</strong>
        <span>{subtitle}</span>
        {state && (
          <span className="crdesk-state" data-alert={!!attention}>
            {state}
          </span>
        )}
      </span>
      <Icon name="chevron-forward-outline" size={18} />
    </button>
  );
}

export function Empty({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon: IconName;
  action?: ReactNode;
}) {
  return (
    <div className="crdesk-empty">
      <span className="crdesk-symbol">
        <Icon name={icon} size={28} />
      </span>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function Choice({
  name,
  label,
  value,
  checked,
  onChange,
  icon,
  testId,
}: {
  name: string;
  label: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  icon?: IconName;
  testId?: string;
}) {
  return (
    <label className="crdesk-choice" data-testid={testId}>
      {icon && <Icon name={icon} size={23} />}
      <span>{label}</span>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} />
    </label>
  );
}
