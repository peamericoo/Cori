import { ThemeChoices } from "../office/ThemeChoices.web";
import { SoundSettings } from "../sounds/SoundSettings.web";
import { useCallback, useEffect, useRef, useState } from "react";
import { officeApi, paymentTotals, type Availability, type Payment } from "./admin";
import { authStore } from "../auth/store/authStore";
import { PushSettings } from "../portal/PushSettings.web";
import { InstallApp } from "./InstallApp.web";
import { Go, ThemeSwitch, Dialog, Icon, Failure, useSubmit, useResource, useToken } from "./ui.web";
import { localTime, toInstant } from "./dates";

export function Hours() {
  const token = useToken();
  const { data, error, retry } = useResource(
    useCallback(() => officeApi(token).availability(), [token]),
    false,
  );
  if (error) return <Failure message={error} again={retry} />;
  if (!data) return <p role="status">Carregando horários…</p>;
  return <HoursEditor initial={data} token={token} />;
}

function HoursEditor({ initial, token }: { initial: Availability; token: string }) {
  const [blocks, setBlocks] = useState(initial.blocks);
  const [tz, setTz] = useState(initial.timezone);
  const [issue, warn] = useState("");
  const { run, notice, busy, reset } = useSubmit();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const days = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const zones = [
    ...new Set([
      initial.timezone,
      "America/Sao_Paulo",
      "America/Fortaleza",
      "America/Recife",
      "America/Bahia",
      "America/Manaus",
      "America/Cuiaba",
      "America/Rio_Branco",
      "America/Noronha",
      "UTC",
      ...Intl.supportedValuesOf("timeZone"),
    ]),
  ];
  return (
    <section>
      <header>
        <div>
          <small>Agenda</small>
          <h1>Disponibilidade</h1>
          <p>Estes horários valem para novas reservas e reagendamentos.</p>
        </div>
      </header>
      <form
        className="co-sheet co-form"
        onChange={() => {
          warn("");
          reset();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          const rules = {
            timezone: tz,
            weekdays: fields.getAll("days").map(Number),
            start: String(fields.get("from")),
            end: String(fields.get("to")),
            slot_minutes: Number(fields.get("duration")),
            break_minutes: Number(fields.get("break")),
            notice_hours: Number(fields.get("notice")),
            enabled: fields.has("enable"),
            blocks,
          };
          if (from || to) {
            warn("Adicione o bloqueio ou limpe as duas datas antes de salvar.");
            return;
          }
          if (!rules.weekdays.length || rules.start >= rules.end) {
            warn("Escolha pelo menos um dia e um período válido.");
            return;
          }
          void run(async () => {
            await officeApi(token).updateHours(rules);
          });
        }}
      >
        <h2>Horários de trabalho</h2>
        <label>
          Fuso horário
          <select value={tz} onChange={(e) => setTz(e.target.value)}>
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <div className="co-actions">
          {days.map((day, index) => (
            <label key={day}>
              <input
                type="checkbox"
                name="days"
                value={index + 1}
                defaultChecked={initial.weekdays.includes(index + 1)}
              />
              {day}
            </label>
          ))}
        </div>
        <div className="co-fields">
          <label>
            Início
            <input required type="time" name="from" defaultValue={initial.start} />
          </label>
          <label>
            Fim
            <input required type="time" name="to" defaultValue={initial.end} />
          </label>
          <label>
            Consulta em minutos
            <input
              required
              type="number"
              name="duration"
              min={10}
              max={240}
              defaultValue={initial.slot_minutes}
            />
          </label>
          <label>
            Intervalo em minutos
            <input
              required
              type="number"
              name="break"
              min={0}
              max={120}
              defaultValue={initial.break_minutes}
            />
          </label>
        </div>
        <h2>Reservas pelo paciente</h2>
        <label>
          <input type="checkbox" name="enable" defaultChecked={initial.enabled} />
          Permitir reservas de horários disponíveis
        </label>
        <label>
          Antecedência mínima para cancelamento ou troca, em horas
          <input
            required
            type="number"
            name="notice"
            min={0}
            max={720}
            defaultValue={initial.notice_hours}
          />
        </label>
        <h2>Bloqueios de agenda</h2>
        {blocks.map((b, i) => (
          <div key={i} className="co-row">
            <span>
              {localTime(b.start_at, tz).replace("T", " ")} —{" "}
              {localTime(b.end_at, tz).replace("T", " ")}
            </span>
            <button
              type="button"
              onClick={() => {
                setBlocks(blocks.filter((_, idx) => i !== idx));
                reset();
              }}
            >
              <Icon name="trash-outline" />
              Remover
            </button>
          </div>
        ))}
        <div className="co-fields">
          <label>
            Bloquear a partir de
            <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            Bloquear até
            <input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <button
          type="button"
          onClick={() => {
            try {
              if (!from || !to || from >= to) throw new Error();
              setBlocks([...blocks, { start_at: toInstant(from, tz), end_at: toInstant(to, tz) }]);
              setFrom("");
              setTo("");
              warn("");
              reset();
            } catch {
              warn("Confira o início e o fim do bloqueio.");
            }
          }}
        >
          <Icon name="add-circle-outline" />
          Adicionar bloqueio
        </button>
        <p>Os bloqueios entram em vigor ao salvar. Consultas existentes permanecem na agenda.</p>
        {issue && <Failure message={issue} />}
        {notice}
        <footer>
          <button disabled={busy} className="co-primary">
            <Icon name="checkmark-outline" />
            Salvar horários
          </button>
        </footer>
      </form>
    </section>
  );
}

export function AccessList() {
  const token = useToken();
  const { data, error, retry } = useResource(
    useCallback(() => officeApi(token).sessions(), [token]),
  );
  const { busy, run, notice } = useSubmit();
  return (
    <section>
      <header>
        <div>
          <h1>Minha conta</h1>
        </div>
        <ThemeSwitch />
      </header>
      <div className="co-sheet co-settings">
        <Go path="/psicologo/configuracoes">
          <Icon name="settings-outline" />
          Consultório e lembretes
        </Go>
        <Go path="/psicologo/sessao?aba=horarios">
          <Icon name="time-outline" />
          Disponibilidade e bloqueios
        </Go>
        <InstallApp />
        <PushSettings token={token} />
        <ThemeChoices />
        <SoundSettings />
      </div>
      <div className="co-sheet">
        <h2>Acessos</h2>
        <p>Encerre acessos que não reconhecer.</p>
        {error && <Failure message={error} again={retry} />}
        {notice}
        {data?.map((access) => (
          <div className="co-row" key={access.id}>
            <div>
              <strong>{access.current ? "Esta sessão" : "Outra sessão"}</strong>
              <p>Expira em {new Date(access.expires_at).toLocaleString("pt-BR")}</p>
            </div>
            {!access.current && (
              <button
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Encerrar esta sessão?"))
                    void run(async () => {
                      await officeApi(token).revoke(access.id);
                      retry();
                    }, "Sessão encerrada.");
                }}
              >
                <Icon name="log-out-outline" />
                Encerrar
              </button>
            )}
          </div>
        ))}
        <button type="button" className="danger" onClick={() => void authStore.actions.logout()}>
          <Icon name="log-out-outline" />
          Sair deste aparelho
        </button>
      </div>
    </section>
  );
}

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (cents: number) => currency.format(cents / 100);
export function Finance() {
  const token = useToken();
  const exporting = useRef<AbortController | null>(null);
  useEffect(() => () => exporting.current?.abort(), [token]);
  const { data, error, retry } = useResource(
    useCallback(async () => {
      const api = officeApi(token);
      const [items, rules] = await Promise.all([api.finance(), api.availability()]);
      return { items, tz: rules.timezone };
    }, [token]),
  );
  const [selected, select] = useState<Payment | null>(null);
  const [search, setSearch] = useState("");
  const [filter, changeFilter] = useState("all");
  const [month, setMonth] = useState("");
  const { busy, run, notice, reset } = useSubmit();
  const visible =
    data?.items.filter(
      (entry) =>
        entry.patient_name
          .toLocaleLowerCase("pt-BR")
          .includes(search.trim().toLocaleLowerCase("pt-BR")) &&
        (!month || localTime(entry.scheduled_start_at, data.tz).startsWith(month)) &&
        (filter === "all" || (filter === "paid") === entry.paid),
    ) ?? [];
  const totals = paymentTotals(visible);
  return (
    <section>
      <header>
        <div>
          <small>Administração</small>
          <h1>Financeiro</h1>
          <p>
            Cada consulta fica em R$ 0,00 até você lançar o valor. A tarifa do consultório não é
            aplicada automaticamente.
          </p>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            if (
              !window.confirm(
                "Exportar todas as consultas, incluindo nomes e valores, sem aplicar os filtros? Guarde o arquivo em local seguro.",
              )
            )
              return;
            void run(async () => {
              const controller = new AbortController();
              exporting.current = controller;
              const file = await officeApi(token).csv(controller.signal);
              if (controller.signal.aborted || token !== authStore.getState().tokens?.accessToken) {
                throw new Error("Exportação interrompida.");
              }
              exporting.current = null;
              const link = document.createElement("a");
              link.href = URL.createObjectURL(file);
              link.download = "cori-financeiro.csv";
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 2000);
            }, "Relatório gerado.");
          }}
        >
          <Icon name="download-outline" />
          Exportar CSV completo
        </button>
      </header>
      {error && <Failure message={error} again={retry} />}
      {!selected && notice}
      {data && (
        <div className="co-sheet">
          <h2>Pagamentos</h2>
          <div className="co-actions">
            <input
              type="search"
              aria-label="Nome do paciente"
              placeholder="Buscar nome"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <input
              type="month"
              aria-label="Mês"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
            <select
              aria-label="Situação"
              value={filter}
              onChange={(e) => changeFilter(e.target.value)}
            >
              <option value="all">Todas as consultas</option>
              <option value="paid">Pagas</option>
              <option value="pending">Sem pagamento</option>
            </select>
          </div>
          <div className="co-row">
            <strong>Recebido · {money(totals.received)}</strong>
            <span>Em aberto · {money(totals.outstanding)}</span>
          </div>
          <p>
            Os totais seguem os filtros. Em aberto inclui consultas futuras e exclui cancelamentos.
          </p>
          {!visible.length && <p className="co-empty">Nenhuma consulta encontrada.</p>}
          {visible.map((entry) => (
            <div className="co-row" key={entry.session_id}>
              <div>
                <strong>{entry.patient_name}</strong>
                <p>
                  {new Date(entry.scheduled_start_at).toLocaleString("pt-BR", {
                    timeZone: data.tz,
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                  {entry.status === "canceled" ? " · Cancelada" : ""}
                </p>
              </div>
              <span>
                {money(entry.amount_cents)} · {entry.paid ? "Pago" : "Sem pagamento"}
              </span>
              <button
                onClick={() => {
                  select(entry);
                  reset();
                }}
                aria-label={"Editar pagamento de " + entry.patient_name}
              >
                <Icon name="pencil-outline" />
                Editar
              </button>
            </div>
          ))}
        </div>
      )}
      {selected && (
        <Dialog
          title={selected.patient_name}
          close={() => {
            select(null);
            reset();
          }}
          busy={busy}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              void run(async () => {
                await officeApi(token).payment(
                  selected.session_id,
                  Math.round(Number(fields.get("amount")) * 100),
                  fields.has("paid"),
                );
                select(null);
                retry();
              }, "Pagamento atualizado.");
            }}
          >
            <label>
              Valor em reais
              <input
                type="number"
                required
                name="amount"
                step="0.01"
                min="0"
                max="1000000"
                defaultValue={(selected.amount_cents / 100).toFixed(2)}
              />
            </label>
            <label>
              <input type="checkbox" name="paid" defaultChecked={selected.paid} />
              Pagamento recebido
            </label>
            {notice}
            <button className="co-primary" disabled={busy}>
              Salvar pagamento
            </button>
          </form>
        </Dialog>
      )}
    </section>
  );
}
