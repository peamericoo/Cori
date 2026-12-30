import { useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { PsychologistPatientsScreen } from "../../../features/patients/screens/PsychologistPatientsScreen";
import { createPatientsApiClient } from "../../../features/patients/api/patientsApiClient";
import type {
  PatientContactChannel,
  PatientUpdatePayload,
} from "../../../features/patients/api/types";
import {
  Dialog,
  Icon,
  Failure,
  Go,
  useResource,
  useToken,
  useSubmit,
} from "../../../features/office/ui.web";

const api = createPatientsApiClient();
const channels = { email: "E-mail", phone: "Telefone", whatsapp: "WhatsApp" };
function Contact({ id, close, done }: { id: string; close: () => void; done: () => void }) {
  const token = useToken();
  const { data, error, retry } = useResource(
    useCallback(() => (id === "new" ? Promise.resolve(null) : api.get(token, id)), [id, token]),
    false,
  );
  const { busy, run, notice } = useSubmit();
  return (
    <Dialog title={id === "new" ? "Novo paciente" : "Editar contato"} close={close} busy={busy}>
      {error && <Failure message={error} again={retry} />}
      {data !== undefined && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const values = new FormData(e.currentTarget);
            const text = (name: string) => values.get(name)?.toString().trim() || undefined;
            const payload: PatientUpdatePayload = {
              fullName: text("name") ?? "",
              preferredName: text("preferred"),
              phone: text("phone"),
              email: text("email"),
              preferredContactChannel: text("channel") as PatientContactChannel,
              birthDate: data?.birthDate ?? undefined,
              pronouns: data?.pronouns ?? undefined,
              emergencyContactName: data?.emergencyContactName ?? undefined,
              emergencyContactPhone: data?.emergencyContactPhone ?? undefined,
              communicationNotes: data?.communicationNotes ?? undefined,
            };
            void run(async () => {
              if (data) await api.update(token, id, payload);
              else await api.create(token, payload);
              done();
            });
          }}
        >
          <label>
            Nome completo
            <input
              name="name"
              required
              minLength={3}
              maxLength={180}
              defaultValue={data?.fullName}
            />
          </label>
          <label>
            Nome de preferência
            <input name="preferred" maxLength={120} defaultValue={data?.preferredName ?? ""} />
          </label>
          <label>
            E-mail
            <input name="email" type="email" maxLength={255} defaultValue={data?.email ?? ""} />
          </label>
          <label>
            Telefone
            <input name="phone" type="tel" maxLength={40} defaultValue={data?.phone ?? ""} />
          </label>
          <label>
            Canal preferido
            <select name="channel" defaultValue={data?.preferredContactChannel ?? "phone"}>
              {Object.entries(channels).map(([v, k]) => (
                <option value={v} key={v}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <p>Salvar o contato não envia convites.</p>
          {notice}
          <footer>
            {data && (
              <button
                className="danger"
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Arquivar este contato? O histórico será preservado."))
                    void run(async () => {
                      await api.archive(token, id);
                      done();
                    });
                }}
              >
                <Icon name="archive-outline" />
                Arquivar
              </button>
            )}
            <button className="co-primary" disabled={busy}>
              Salvar contato
            </button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

export default function Patients() {
  const { modo } = useLocalSearchParams();
  return modo === "original" ? <PsychologistPatientsScreen /> : <Directory />;
}
function Directory() {
  const token = useToken();
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState<PatientContactChannel | undefined>();
  const [id, edit] = useState("");
  const [saved, setSaved] = useState(false);
  const { data, error, retry } = useResource(
    useCallback(
      () => api.list(token, { search, preferredContactChannel: channel }),
      [token, search, channel],
    ),
  );
  return (
    <section>
      <header>
        <div>
          <small>Consultório</small>
          <h1>Pacientes</h1>
        </div>
        <button
          className="co-primary"
          onClick={() => {
            edit("new");
            setSaved(false);
          }}
        >
          <Icon name="person-add-outline" />
          Novo paciente
        </button>
      </header>
      {error && <Failure message={error} again={retry} />}
      {saved && (
        <p className="co-success" role="status">
          Contatos atualizados.
        </p>
      )}
      <div className="co-sheet">
        <div className="co-actions">
          <input
            type="search"
            aria-label="Buscar contatos"
            placeholder="Buscar contatos"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            aria-label="Filtrar canal"
            value={channel ?? ""}
            onChange={(e) =>
              setChannel((e.target.value || undefined) as PatientContactChannel | undefined)
            }
          >
            <option value="">Todos os canais</option>
            {Object.entries(channels).map(([v, k]) => (
              <option value={v} key={v}>
                {k}
              </option>
            ))}
          </select>
        </div>
        {data?.length === 0 && <p className="co-empty">Nenhum contato encontrado.</p>}
        {data?.map((person) => (
          <div className="co-row" key={person.id}>
            <div>
              <strong>{person.fullName}</strong>
              <p>{person.preferredName}</p>
            </div>
            <p>
              {channels[person.preferredContactChannel]} ·{" "}
              {person.preferredContactChannel === "email"
                ? (person.email ?? "Sem e-mail")
                : (person.phone ?? "Sem telefone")}
            </p>
            <button
              onClick={() => {
                edit(person.id);
                setSaved(false);
              }}
              aria-label={"Editar contato de " + person.fullName}
            >
              <Icon name="pencil-outline" />
              Editar
            </button>
          </div>
        ))}
        <footer>
          <Go path="/psicologo/pacientes?modo=original">
            Histórico e detalhes dos pacientes
            <Icon name="arrow-forward" />
          </Go>
        </footer>
      </div>
      {id && (
        <Contact
          id={id}
          close={() => edit("")}
          done={() => {
            setSaved(true);
            edit("");
            retry();
          }}
        />
      )}
    </section>
  );
}
