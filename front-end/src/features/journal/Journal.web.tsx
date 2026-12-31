import { useCascade } from "../office/Cascade.web";
import { AppBar } from "../office/Navigation.web";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cue } from "../sounds/cues";
import { Info } from "../office/Flow.web";
import { Icon, ThemeSwitch, feedback } from "../office/ui.web";
import { Landscape } from "../office/Landscape.web";
import { Faces, Mood } from "./Mood.web";
import {
  type Entry,
  type Page,
  type Box,
  type Vault,
  unlock,
  readEntry,
  loadBoxes,
  seal,
  storeBox,
  headerId,
  moods,
  feelings,
  influences,
} from "./vault";
import { Dictate } from "./Dictate.web";
import "./journal.css";

// The transient preview deliberately skips both vault creation and journal HTTP calls.
const temporary = process.env.EXPO_PUBLIC_JOURNAL_MODE !== "encrypted";
type Mode =
  | "lock"
  | "confirm"
  | "list"
  | "feel"
  | "emotions"
  | "context"
  | "write"
  | "review"
  | "detail"
  | "discard";
type Props = { owner: string; token: string; initialMood?: number; leave: () => void };
const titles: Record<Mode, string> = {
  lock: "Meu diário",
  confirm: "Repita sua frase",
  list: "Meu diário",
  feel: "Como você está se sentindo hoje?",
  emotions: "O que você sente?",
  context: "O que influenciou seu dia?",
  write: "O que quer guardar?",
  review: "Ficou como você queria?",
  detail: "Meu registro",
  discard: "Descartar o rascunho?",
};
const guidance: Record<Mode, string> = {
  lock: "Use uma frase só sua, diferente da senha do Cori. Você vai precisar dela para abrir o diário em qualquer aparelho. Nem sua psicóloga nem o suporte conseguem recuperar a frase.",
  confirm:
    "Repita sua frase exatamente como escreveu. Guarde uma cópia em um local seguro, fora deste aparelho.",
  list: "Só você vê este espaço. Registre seu humor quando quiser ou escreva uma nota livre. Toque em um registro para editar, fixar ou arquivar.",
  feel: "Escolha o rosto que mais se aproxima do que sente agora. Você pode registrar vários momentos no mesmo dia.",
  emotions:
    "Escolha quantas emoções quiser. Se ainda não sabe dar um nome ao que sente, pode pular.",
  context:
    "Pode ter sido uma conversa, uma noite de sono ou algo que não está aqui. Marque o que fizer sentido ou pule.",
  write:
    "Você pode escrever do seu jeito. Suas palavras serão protegidas no aparelho antes de salvar. Só o texto entra no diário.",
  review:
    "Confira seu registro. Volte para mudar algo ou toque em Salvar para guardar só para você.",
  detail:
    "Fixe para manter este registro no início. Arquivar tira o registro da lista principal. Você pode restaurá-lo depois.",
  discard: "O que ainda não foi salvo será perdido. Toque em Continuar escrevendo para voltar.",
};
function blank(mood: number | null): Entry {
  return {
    id: crypto.randomUUID(),
    revision: 0,
    created: new Date().toISOString(),
    mood,
    feelings: [],
    influences: [],
    body: "",
    pinned: false,
    archived: false,
  };
}
const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
function day(d: Date) {
  return [d.getFullYear(), d.getMonth(), d.getDate()].join("-");
}
function stamp(iso: string) {
  const d = new Date(iso);
  return (
    (day(d) === day(new Date())
      ? "Hoje"
      : d.toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" })) +
    " · " +
    d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
  );
}
function tags(page: Page) {
  return [...page.feelings, ...page.influences].join(" · ");
}
function Chips({
  options,
  values,
  update,
}: {
  options: string[];
  values: string[];
  update: (v: string[]) => void;
}) {
  return (
    <div className="jr-chips">
      {options.map((word) => (
        <button
          key={word}
          aria-pressed={values.includes(word)}
          type="button"
          onClick={() =>
            update(values.includes(word) ? values.filter((x) => x !== word) : [...values, word])
          }
        >
          {values.includes(word) && <Icon name="checkmark" size={17} />}
          {word}
        </button>
      ))}
    </div>
  );
}
function Summary({ page }: { page: Entry }) {
  return (
    <article className="jr-paper">
      <div className="jr-meta">
        {page.mood !== null ? (
          <Mood value={page.mood} />
        ) : (
          <Icon name="journal-outline" size={27} />
        )}
        <div>
          <strong>{page.mood !== null ? moods[page.mood] : "Nota livre"}</strong>
          <time>{stamp(page.created)}</time>
        </div>
      </div>
      {tags(page) && <p>{tags(page)}</p>}
      {page.body && <div className="jr-prose">{page.body}</div>}
    </article>
  );
}
function Week({ entries }: { entries: Entry[] }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 6 + i);
    return d;
  });
  return (
    <div className="jr-week" aria-label="Últimos sete dias">
      {days.map((d) => {
        const entry = entries.find(
          (x) => !x.archived && x.mood !== null && day(new Date(x.created)) === day(d),
        );
        return (
          <div
            key={day(d)}
            aria-label={
              d.toLocaleDateString("pt-BR") +
              " " +
              (entry?.mood != null ? moods[entry.mood] : "sem registro")
            }
          >
            <span>{d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")}</span>
            {entry?.mood != null ? <Mood value={entry.mood} /> : <i>{d.getDate()}</i>}
          </div>
        );
      })}
    </div>
  );
}
export function Journal({ owner, token, initialMood, leave }: Props) {
  const [mode, setMode] = useState<Mode>(
    initialMood === undefined ? (temporary ? "list" : "lock") : "feel",
  );
  useCascade(".jr-shell > main", mode);
  const [previous, remember] = useState<Mode>("write");
  const [loading, load] = useState(true);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [vault, setVault] = useState<Vault>();
  const [phrase, input] = useState("");
  const secret = useRef("");
  const [entries, saveEntries] = useState<Entry[]>([]);
  const [current, setCurrent] = useState<Entry | undefined>(() =>
    initialMood === undefined ? undefined : blank(initialMood),
  );
  const [query, search] = useState("");
  const [archive, showArchive] = useState(false);
  const [busy, work] = useState(false);
  const [listening, listen] = useState(false);
  const [notice, tell] = useState("");
  const [problem, warn] = useState("");
  const [reload, refresh] = useState(0);
  const [filter, setFilter] = useState("all");
  const heading = useRef<HTMLHeadingElement>(null);
  const pending = useRef(false);
  const mounted = useRef(false);

  const retry = useRef<{ identity: string; box: Box } | undefined>(undefined);
  const header = boxes.find((x) => x.entry_id === headerId);
  const editing =
    ["feel", "emotions", "context", "write", "review", "discard"].includes(mode) ||
    (!!current && ["lock", "confirm"].includes(mode));
  useEffect(() => {
    if (temporary) return;
    let active = true;
    mounted.current = true;
    load(true);
    loadBoxes(token).then(
      (b) => {
        if (active) {
          setBoxes(b);
          warn("");
          load(false);
        }
      },
      (e) => {
        if (active) warn(feedback(e, token));
      },
    );
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [token, reload]);
  useEffect(() => {
    const el = heading.current;
    el?.closest("main")?.scrollTo(0, 0);
    el?.focus({ preventScroll: true });
  }, [mode]);
  useEffect(() => {
    function guard(e: BeforeUnloadEvent) {
      if (editing || (temporary && entries.length > 0)) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    function conceal() {
      if (document.hidden) leave();
    }
    let timer = listening ? 0 : window.setTimeout(leave, 300000);
    function mark() {
      if (listening) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(leave, 300000);
    }
    window.addEventListener("keydown", mark);
    window.addEventListener("pointerdown", mark);
    window.addEventListener("input", mark);
    window.addEventListener("beforeunload", guard);
    document.addEventListener("visibilitychange", conceal);
    window.addEventListener("pagehide", leave);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", mark);
      window.removeEventListener("pointerdown", mark);
      window.removeEventListener("input", mark);
      window.removeEventListener("beforeunload", guard);
      document.removeEventListener("visibilitychange", conceal);
      window.removeEventListener("pagehide", leave);
    };
  }, [editing, leave, listening, entries.length]);
  function go(next: Mode) {
    warn("");
    tell("");
    setMode(next);
  }
  function change(patch: Partial<Page>) {
    if (current) setCurrent({ ...current, ...patch });
  }
  function start(mood: number | null) {
    setCurrent(blank(mood));
    go(mood === null ? "write" : "feel");
  }
  async function task(fn: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    work(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      warn(
        code === 409
          ? "Há uma versão mais recente. Volte ao início e abra o diário novamente."
          : code === 413
            ? "Este texto ficou grande. Divida em duas notas."
            : e instanceof DOMException && e.name === "OperationError"
              ? "Não consegui abrir. Confira sua frase e a integridade do registro."
              : feedback(e, token),
      );
    } finally {
      pending.current = false;
      work(false);
    }
  }
  function enter() {
    if (!header && mode === "lock") {
      if (phrase.trim().length < 14) {
        warn("Use pelo menos 14 caracteres. Uma frase longa é melhor.");
        return;
      }
      secret.current = phrase;
      input("");
      go("confirm");
      return;
    }
    if (!header && phrase !== secret.current) {
      warn("As frases estão diferentes. Tente novamente.");
      return;
    }
    void task(async () => {
      if (!header && boxes.length) throw Error("Diário indisponível");
      const v = await unlock(owner, phrase, header);
      if (!mounted.current) return;
      if (!header) await storeBox(token, await seal(v));
      const rows: Entry[] = [];
      for (const box of boxes) if (box.entry_id !== headerId) rows.push(await readEntry(v, box));
      if (!mounted.current) return;
      secret.current = "";
      input("");
      setVault(v);
      saveEntries(rows);
      setBoxes([]);
      go(current ? "review" : "list");
    });
  }
  function persist(row: Entry, action: string) {
    if (temporary) {
      updateList(
        { ...row, revision: row.revision + 1 },
        row.revision === 0
          ? "Adicionado à prévia."
          : action === "Guardado no seu diário."
            ? "Prévia atualizada."
            : action,
      );
      return;
    }
    if (!vault) {
      go("lock");
      return;
    }
    void task(async () => {
      const { id, revision, ...page } = row;
      const identity = JSON.stringify(row);
      if (retry.current?.identity !== identity)
        retry.current = { identity, box: await seal(vault, id, revision + 1, page) };
      if (!mounted.current) return;
      const result = await storeBox(token, retry.current.box);
      const updated = await readEntry(vault, result);
      retry.current = undefined;
      if (!mounted.current) return;
      updateList(updated, action);
    });
  }
  function updateList(updated: Entry, action: string) {
    saveEntries((old) => [updated, ...old.filter((x) => x.id !== updated.id)]);
    search("");
    setFilter("all");
    showArchive(false);
    setCurrent(undefined);
    go("list");
    tell(action);
    void cue("saved");
  }
  function back() {
    if (busy || listening) return;
    if (editing && !["discard", "confirm", "lock"].includes(mode)) {
      remember(mode);
      go("discard");
    } else if (mode === "discard") go(previous);
    else if (mode === "confirm") {
      secret.current = "";
      input("");
      go("lock");
    } else if (mode === "lock" && current) {
      input("");
      go("review");
    } else if (mode === "detail") {
      setCurrent(undefined);
      go("list");
    } else leave();
  }
  const rows = [...entries].sort((a, b) => b.created.localeCompare(a.created));
  const filtered = rows
    .filter(
      (x) =>
        x.archived === archive &&
        (filter === "all" || (filter === "mood" ? x.mood !== null : x.mood === null)) &&
        normalize(
          [x.body, tags(x), x.mood !== null ? moods[x.mood] : "Nota livre"].join(" "),
        ).includes(normalize(query.trim())),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const compose = current?.mood !== null;
  const steps: Mode[] = compose
    ? ["feel", "emotions", "context", "write", "review"]
    : ["write", "review"];
  const idx = steps.indexOf(mode);
  const locked = mode === "lock" || mode === "confirm";
  let panel: ReactNode = null;
  if (locked) {
    panel = loading ? (
      <div role="status">
        {problem ? (
          <button onClick={() => refresh((n) => n + 1)}>Tentar de novo</button>
        ) : (
          "Abrindo diário…"
        )}
      </div>
    ) : (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          enter();
        }}
        autoComplete="off"
      >
        <div className="jr-lock">
          <Icon name="lock-closed-outline" size={17} />
          Só você pode ler
        </div>
        <label>
          {mode === "confirm"
            ? "Confirme a frase"
            : header
              ? "Sua frase de acesso"
              : "Crie uma frase de acesso"}
          <input
            key={mode}
            autoComplete="off"
            type="password"
            maxLength={256}
            placeholder={header ? "Frase do diário" : "Pelo menos 14 caracteres"}
            required
            value={phrase}
            onChange={(e) => input(e.target.value)}
          />
        </label>
        {!header && (
          <p>Guarde a frase em segurança. Se perder, ninguém poderá recuperar seu diário.</p>
        )}
        <button type="submit" className="co-primary" disabled={busy}>
          {header ? "Abrir diário" : mode === "confirm" ? "Criar diário" : "Continuar"}
          <Icon name="arrow-forward" />
        </button>
        {!current && mode === "lock" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              input("");
              start(null);
            }}
          >
            <Icon name="create-outline" />
            Escrever antes de abrir
          </button>
        )}
      </form>
    );
  } else if (mode === "list") {
    panel = (
      <>
        <Week entries={rows} />
        <div className="jr-pair co-action-group">
          <button onClick={() => start(2)}>
            <Icon name="sunny-outline" />
            Meu humor
          </button>
          <button className="co-primary" onClick={() => start(null)}>
            <Icon name="create-outline" />
            Escrever
          </button>
        </div>
        <div className="jr-find">
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="Buscar no diário"
            aria-label="Buscar no diário"
          />
          <button
            className="co-quiet"
            aria-label="Arquivo"
            aria-pressed={archive}
            onClick={() => {
              showArchive(!archive);
              search("");
              setFilter("all");
            }}
          >
            <Icon name="archive-outline" />
          </button>
        </div>
        <div className="jr-filters">
          {[
            ["all", "Tudo"],
            ["mood", "Humor"],
            ["note", "Notas"],
          ].map(([id, word]) => (
            <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {word}
            </button>
          ))}
        </div>
        {archive && <strong>Arquivados</strong>}
        {!filtered.length ? (
          <div className="jr-empty">
            <img alt="" src="/guide/cori2.png" />
            <p>
              {archive
                ? "Nenhum registro arquivado."
                : query || filter !== "all"
                  ? "Nada por aqui com esse filtro."
                  : "Seu primeiro registro começa quando você quiser."}
            </p>
          </div>
        ) : (
          filtered.map((x) => (
            <button
              key={x.id}
              className="jr-row"
              onClick={() => {
                setCurrent(x);
                go("detail");
              }}
            >
              {x.mood !== null ? (
                <Mood value={x.mood} />
              ) : (
                <Icon name="journal-outline" size={26} />
              )}
              <span>
                <time>{stamp(x.created)}</time>
                <strong>{x.mood !== null ? moods[x.mood] : x.body.split("\n")[0]}</strong>
                {x.mood !== null && <span>{tags(x) || x.body}</span>}
              </span>
              <Icon name={x.pinned ? "bookmark" : "chevron-forward-outline"} size={18} />
            </button>
          ))
        )}
      </>
    );
  } else if (current) {
    if (mode === "detail")
      panel = (
        <>
          <Summary page={current} />
          {!current.archived && (
            <div className="jr-pair co-action-group">
              <button
                onClick={() =>
                  persist(
                    { ...current, pinned: !current.pinned },
                    current.pinned ? "Registro desafixado." : "Registro fixado.",
                  )
                }
                disabled={busy}
              >
                <Icon name="bookmark-outline" />
                {current.pinned ? "Desafixar" : "Fixar"}
              </button>
              <button disabled={busy} className="co-primary" onClick={() => go(steps[0])}>
                <Icon name="pencil-outline" />
                Editar
              </button>
            </div>
          )}
          <button
            disabled={busy}
            onClick={() =>
              persist(
                { ...current, archived: !current.archived },
                current.archived ? "Registro restaurado." : "Registro arquivado.",
              )
            }
          >
            <Icon name="archive-outline" />
            {current.archived ? "Restaurar" : "Arquivar"}
          </button>
        </>
      );
    if (mode === "discard")
      panel = (
        <>
          <button className="co-primary" onClick={() => go(previous)}>
            Continuar escrevendo
          </button>
          <button
            onClick={() => {
              setCurrent(undefined);
              if (vault || temporary) go("list");
              else leave();
            }}
          >
            Descartar
          </button>
        </>
      );
    if (mode === "feel" && current.mood !== null)
      panel = (
        <div className="jr-pick">
          <Mood value={current.mood} />
          <strong aria-live="polite">{moods[current.mood]}</strong>
          <Faces current={current.mood} onPick={(mood) => change({ mood })} />
        </div>
      );
    if (mode === "emotions")
      panel = (
        <Chips
          options={feelings}
          values={current.feelings}
          update={(items) => change({ feelings: items })}
        />
      );
    if (mode === "context")
      panel = (
        <Chips
          options={influences}
          values={current.influences}
          update={(items) => change({ influences: items })}
        />
      );
    if (mode === "write")
      panel = (
        <>
          <textarea
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            rows={7}
            aria-label="Minha anotação"
            placeholder={compose ? "Se quiser, conte um pouco mais…" : "Comece por onde quiser…"}
            value={current.body}
            onChange={(e) => change({ body: e.target.value })}
          />
          <Dictate
            active={listening}
            listen={listen}
            add={(words) =>
              setCurrent((c) =>
                c ? { ...c, body: (c.body.trimEnd() + " " + words).trimStart() } : undefined,
              )
            }
          />
          <p className="jr-hint">
            {temporary
              ? "Prévia temporária. Fechar o diário ou trocar de app apaga os registros."
              : "Salve antes de sair. Trocar de app ou ficar 5 minutos sem usar fecha o diário."}
          </p>
        </>
      );
    if (mode === "review") panel = <Summary page={current} />;
  }
  const help = mode === "lock" && current ? "Proteja seu registro" : titles[mode];
  return (
    <div className="co jr-shell">
      <AppBar>
        <button
          disabled={busy || listening}
          onClick={back}
          className="co-quiet"
          aria-label={(mode === "lock" && !current) || mode === "list" ? "Fechar diário" : "Voltar"}
        >
          <Icon name="arrow-back-outline" size={24} />
        </button>
        <span>
          {idx >= 0 ? (
            idx + 1 + " de " + steps.length
          ) : (
            <>
              <Icon name="lock-closed-outline" size={14} />
              {temporary ? "Prévia privada" : "Privado"}
            </>
          )}
        </span>
        <ThemeSwitch />
      </AppBar>
      <main>
        <div className="jr-content">
          {idx >= 0 && (
            <div className="jr-path">
              {steps.map((step, i) => (
                <i key={step} data-on={idx >= i} />
              ))}
            </div>
          )}
          <div className="co-vista">
            {(locked || mode === "list" || mode === "feel") && <Landscape scene="diary" />}
            <h1 tabIndex={-1} ref={heading}>
              {help}
            </h1>
          </div>
          {temporary && ["list", "review"].includes(mode) && (
            <p className="jr-hint">Os registros somem ao fechar ou trocar de app.</p>
          )}
          {notice && (
            <p className={temporary ? "jr-feedback" : "co-success"} role="status">
              {notice}
            </p>
          )}
          <div key={mode} className="jr-body">
            {panel}
          </div>
          {problem && (
            <p className="co-error" role="alert">
              {problem}
            </p>
          )}
        </div>
      </main>
      <footer>
        <Info label={help}>
          {temporary && ["list", "review", "write"].includes(mode)
            ? "Esta prévia fica só na memória do aparelho. Fechar o diário, trocar de app ou ficar cinco minutos sem interagir apaga os registros. Use apenas exemplos fictícios."
            : guidance[mode]}
        </Info>
        {idx >= 0 && current ? (
          <>
            {idx > 0 && (
              <button
                aria-label="Etapa anterior"
                disabled={busy || listening}
                onClick={() => go(steps[idx - 1])}
              >
                <Icon name="arrow-back-outline" />
              </button>
            )}
            <button
              className="co-primary"
              disabled={busy || listening || (!compose && !current.body.trim())}
              onClick={() => {
                if (mode === "review")
                  persist({ ...current, body: current.body.trim() }, "Guardado no seu diário.");
                else go(steps[idx + 1]);
              }}
            >
              {busy
                ? "Salvando…"
                : mode === "review"
                  ? temporary
                    ? "Usar na prévia"
                    : vault
                      ? "Salvar"
                      : "Proteger e continuar"
                  : (mode === "emotions" && !current.feelings.length) ||
                      (mode === "context" && !current.influences.length) ||
                      (mode === "write" && !current.body.trim())
                    ? "Pular"
                    : "Continuar"}
              <Icon name={mode === "review" ? "checkmark" : "arrow-forward-outline"} />
            </button>
          </>
        ) : (
          <span>
            <Icon name="shield-checkmark-outline" size={16} />
            {temporary ? "Somente nesta prévia" : "Criptografia de ponta a ponta"}
          </span>
        )}
      </footer>
    </div>
  );
}
