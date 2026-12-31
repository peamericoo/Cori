import { ScreenAction } from "./ActionDock.web";
import { Landscape } from "./Landscape.web";
import { useCallback, useMemo, useState } from "react";
import { authStore } from "../auth/store/authStore";
import { amountCents, officeApi, paymentTotals, type Payment } from "./admin";
import { dateLabel, localTime } from "./dates";
import { ChangingValue } from "./ChangingValue.web";
import { Info } from "./Flow.web";
import { Presence } from "./Motion.web";
import { brl, when, zoneName } from "./OfficeFields.web";
import { Dialog, Failure, Icon, useResource, useSubmit, useToken } from "./ui.web";
import "./finance.css";

const money = (cents: number) => brl.format(cents / 100);
const normalize = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim();
const period = (month: string) => dateLabel(month + "-01", { month: "long", year: "numeric" });
const size = 40;

function PaymentFields({
  entry,
  tz,
  busy,
  save,
}: {
  entry: Payment;
  tz: string;
  busy: boolean;
  save: (amount: number, paid: boolean) => void;
}) {
  const [value, change] = useState((entry.amount_cents / 100).toFixed(2).replace(".", ","));
  const [paid, receive] = useState(entry.paid);
  const [checked, check] = useState(false);
  const amount = amountCents(value);
  return (
    <form
      className="fin-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (amount === null) return check(true);
        save(amount, paid);
      }}
    >
      <div>
        <strong>{entry.patient_name}</strong>
        <p>
          {when(localTime(entry.scheduled_start_at, tz))} · {zoneName(tz)}
        </p>
        {entry.status === "canceled" && <p className="co-warning">Esta consulta foi cancelada.</p>}
      </div>
      <label>
        Valor em reais
        <input
          name="amount"
          inputMode="decimal"
          required
          maxLength={10}
          value={value}
          onChange={(e) => change(e.target.value)}
          aria-invalid={checked && amount === null}
        />
      </label>
      {checked && amount === null && (
        <Failure message="Informe um valor entre R$ 0,00 e R$ 1.000.000,00, com até duas casas decimais." />
      )}
      <label>
        <input
          type="checkbox"
          name="paid"
          checked={paid}
          onChange={(e) => receive(e.target.checked)}
        />
        Pagamento recebido
      </label>
      <div className="fin-preview">
        <strong>
          {paid ? "Pago" : "Sem pagamento"} · {amount === null ? "—" : money(amount)}
        </strong>
        <p>Este registro não realiza cobranças nem envia recibos.</p>
      </div>
      <button type="submit" className="co-primary" disabled={busy} aria-busy={busy}>
        <Icon name="checkmark-outline" /> Salvar pagamento
      </button>
    </form>
  );
}

export function Finance() {
  const token = useToken();
  const { data, error, retry, update } = useResource(
    useCallback(async () => {
      const api = officeApi(token);
      const [items, rules] = await Promise.all([api.finance(), api.availability()]);
      return { items, tz: rules.timezone };
    }, [token]),
    true,
    "finance",
  );
  const [selected, select] = useState<Payment | null>(null);
  const [search, setSearch] = useState("");
  const [filter, changeFilter] = useState("all");
  const [month, setMonth] = useState("");
  const [limit, setLimit] = useState(size);
  const [hidden, hide] = useState(false);
  const { busy, run, notice, reset } = useSubmit();
  const rows = useMemo(
    () =>
      data?.items.map((item) => ({
        item,
        wall: localTime(item.scheduled_start_at, data.tz),
        name: normalize(item.patient_name),
      })) ?? [],
    [data],
  );
  const months = useMemo(() => [...new Set(rows.map((r) => r.wall.slice(0, 7)))], [rows]);
  const query = normalize(search);
  const visible = rows.filter(
    ({ item, wall, name }) =>
      name.includes(query) &&
      wall.startsWith(month) &&
      (filter === "all" || (filter === "paid") === item.paid),
  );
  const totals = paymentTotals(visible.map(({ item }) => item));
  const format = (value: number) => (hidden ? "R$ ••••" : money(value));
  const filtered = Boolean(month || query || filter !== "all");
  function save(amount: number, paid: boolean) {
    if (!selected) return;
    void run(async () => {
      const updated = await officeApi(token).payment(selected.session_id, amount, paid);
      if (authStore.getState().tokens?.accessToken !== token) return;
      update(
        (current) =>
          current && {
            ...current,
            items: current.items.map((row) =>
              row.session_id === updated.session_id ? updated : row,
            ),
          },
      );
      select(null);
      retry();
    }, "Pagamento atualizado.");
  }
  return (
    <section className="fin">
      <header className="co-vista">
        <Landscape scene="ledger" />
        <div className="co-info-line">
          <h1>Financeiro</h1>
          <Info label="Financeiro">
            Cada consulta começa em R$ 0,00. A tarifa do consultório não é lançada automaticamente.
            Os totais acompanham os filtros. Em aberto inclui consultas futuras e exclui
            cancelamentos.
          </Info>
        </div>
      </header>
      <ScreenAction>
        <button
          className="co-secondary"
          aria-label={hidden ? "Mostrar valores" : "Ocultar valores"}
          onClick={() => hide(!hidden)}
        >
          <Icon name={hidden ? "eye-off-outline" : "eye-outline"} />
          {hidden ? "Mostrar valores" : "Ocultar valores"}
        </button>
      </ScreenAction>
      {error && <Failure message={error} again={retry} />}
      {!data && !error && <p role="status">Buscando lançamentos…</p>}
      {data && (
        <>
          <div className="fin-book">
            <div className="fin-head">
              <label className="fin-period">
                <Icon name="calendar-outline" size={18} />
                <span>{month ? period(month) : "Todos os meses"}</span>
                <Icon name="chevron-down-outline" size={16} />
                <select
                  aria-label="Mês"
                  value={month}
                  onChange={(e) => {
                    setMonth(e.target.value);
                    setLimit(size);
                  }}
                >
                  <option value="">Todos os meses</option>
                  {month && !months.includes(month) && (
                    <option value={month}>{period(month)}</option>
                  )}
                  {months.map((m) => (
                    <option key={m} value={m}>
                      {period(m)}
                    </option>
                  ))}
                </select>
              </label>
              <span role="status">
                {visible.length === 1 ? "1 consulta" : visible.length + " consultas"}
              </span>
            </div>
            <div
              className="fin-totals"
              aria-live="polite"
              data-wide={Math.max(totals.received, totals.outstanding) >= 1000000}
            >
              <div>
                <span>
                  <Icon name="checkmark-circle-outline" size={17} />
                  Recebido
                </span>
                <strong>
                  <ChangingValue value={format(totals.received)} />
                </strong>
              </div>
              <div>
                <span>
                  <Icon name="time-outline" size={17} />
                  Em aberto
                </span>
                <strong>
                  <ChangingValue value={format(totals.outstanding)} />
                </strong>
              </div>
            </div>
          </div>
          <div className="fin-ledger">
            <div className="fin-tools">
              <h2>Lançamentos</h2>
              <div>
                <Icon name="search-outline" size={18} />
                <input
                  type="search"
                  aria-label="Nome do paciente"
                  placeholder="Buscar paciente"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setLimit(size);
                  }}
                  autoComplete="off"
                />
              </div>
              <select
                aria-label="Situação"
                value={filter}
                onChange={(e) => {
                  changeFilter(e.target.value);
                  setLimit(size);
                }}
              >
                <option value="all">Todas as consultas</option>
                <option value="paid">Pagas</option>
                <option value="pending">Sem pagamento</option>
              </select>
            </div>
            {!selected && notice}
            {!visible.length && (
              <div className="co-empty">
                <p>{filtered ? "Nenhuma consulta encontrada." : "Nenhuma consulta registrada."}</p>
                {filtered && (
                  <button
                    onClick={() => {
                      setMonth("");
                      setSearch("");
                      changeFilter("all");
                      setLimit(size);
                    }}
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
            )}
            {visible.slice(0, limit).map(({ item, wall }, i) => {
              const group = wall.slice(0, 7);
              const canceled = item.status === "canceled";
              return (
                <div key={item.session_id}>
                  {visible[i - 1]?.wall.slice(0, 7) !== group && <h3>{period(group)}</h3>}
                  <button
                    className="fin-entry"
                    aria-label={"Editar pagamento de " + item.patient_name}
                    aria-haspopup="dialog"
                    aria-describedby={`date-${item.session_id} payment-${item.session_id}`}
                    onClick={() => {
                      reset();
                      select(item);
                    }}
                  >
                    <span className="fin-description">
                      <strong>{item.patient_name}</strong>
                      <span id={"date-" + item.session_id}>
                        {wall.slice(0, 10).split("-").reverse().join("/")} · {wall.slice(11)}
                        {canceled ? " · Cancelada" : ""}
                      </span>
                    </span>
                    <span
                      id={"payment-" + item.session_id}
                      className="fin-money"
                      data-paid={item.paid}
                    >
                      <strong>{format(item.amount_cents)}</strong>
                      <span>{item.paid ? "Pago" : "Sem pagamento"}</span>
                    </span>
                    <Icon name="pencil-outline" size={17} />
                  </button>
                </div>
              );
            })}
            {visible.length > limit && (
              <button className="fin-more" onClick={() => setLimit(limit + size)}>
                Mostrar mais <Icon name="chevron-down-outline" />
              </button>
            )}
          </div>
        </>
      )}
      <Presence show={!!selected && !!data} mode="panel">
        {selected && data ? (
          <Dialog
            title="Editar pagamento"
            busy={busy}
            close={() => {
              select(null);
              reset();
            }}
          >
            <PaymentFields entry={selected} save={save} tz={data.tz} busy={busy} />
            {notice}
          </Dialog>
        ) : null}
      </Presence>
    </section>
  );
}
