import type { DateFieldProps } from "./ClassicDate";

export function DateField({ label, kind, value, onChange, testID }: DateFieldProps) {
  return (
    <label
      style={{
        display: "grid",
        gap: 6,
        flex: "1 1 142px",
        minWidth: 0,
        color: "var(--ink)",
        fontWeight: 600,
        fontSize: 16,
      }}
    >
      {label}
      <input
        data-testid={testID}
        type={kind}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        style={{
          fontSize: 16,
          background: "var(--surface)",
          color: "var(--ink)",
          border: "1px solid var(--muted)",
          minHeight: 48,
          borderRadius: 15,
          padding: "9px 12px",
          width: "100%",
          minWidth: 0,
          boxSizing: "border-box",
        }}
      />
    </label>
  );
}
