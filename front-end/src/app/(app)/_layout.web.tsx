import { SignInChoice } from "../../features/auth/screens/SignInChoice.web";
import { useCascade } from "../../features/office/Cascade.web";
import { ActionDock } from "../../features/office/ActionDock.web";
import { OfficeGuide } from "../../features/office/OfficeGuide.web";
import { Landscape } from "../../features/office/Landscape.web";
import { Redirect, useRouter, Slot, usePathname, useGlobalSearchParams } from "expo-router";
import { useState, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useAuthStore } from "../../features/auth/hooks/useAuthStore";
import { authStore } from "../../features/auth/store/authStore";
import { AppBar, BottomBar } from "../../features/office/Navigation.web";
import { Mark, Go, Icon, ThemeSwitch, type IconName } from "../../features/office/ui.web";

import { Presence } from "../../features/office/Motion.web";

const narrow = typeof matchMedia === "function" ? matchMedia("(max-width: 850px)") : null;
function listenWidth(update: () => void) {
  narrow?.addEventListener("change", update);
  return () => narrow?.removeEventListener("change", update);
}
const isNarrow = () => !!narrow?.matches;

const routes: [string, string, IconName][] = [
  ["sessao", "Visão geral", "grid-outline"],
  ["agenda", "Agenda", "calendar-outline"],
  ["pacientes", "Pacientes", "people-outline"],
  ["sessao?aba=financeiro", "Financeiro", "wallet-outline"],
  ["sessao?aba=horarios", "Disponibilidade", "time-outline"],
  ["timeline", "Notificações", "notifications-outline"],
  ["triagens", "Triagens", "file-tray-outline"],
  ["configuracoes", "Consultório", "settings-outline"],
  ["sessao?aba=acessos", "Acessos", "shield-checkmark-outline"],
];

const tabs: [string, string, IconName][] = [
  ["sessao", "Início", "home-outline"],
  ["agenda", "Agenda", "calendar-outline"],
  ["pacientes", "Pacientes", "people-outline"],
  ["sessao?aba=financeiro", "Financeiro", "wallet-outline"],
  ["sessao?aba=acessos", "Conta", "person-circle-outline"],
];

export default function SessionLayout() {
  const choose = useAuthStore((state) => state.chooseSignIn);
  return choose ? <SignInChoice /> : <Workspace />;
}

function Workspace() {
  const router = useRouter();
  const role = useAuthStore((s) => s.role);
  const profile = useAuthStore((s) => s.profile);
  const path = usePathname();
  const { aba, modo } = useGlobalSearchParams();
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const mobile = useSyncExternalStore(listenWidth, isNarrow, isNarrow);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobile) setOpen(false);
  }, [mobile]);
  const [online, setOnline] = useState(navigator.onLine);
  const section = path.split("/").pop() + (aba ? "?aba=" + aba : "");
  useEffect(() => {
    if (role !== "psychologist" || !profile?.onboardingCompleted) return;
    const check = () => {
      try {
        if (sessionStorage.getItem("cori.pending")) {
          setOpen(false);
          if (section !== "timeline") router.navigate("/psicologo/timeline");
        }
      } catch {
        /* private browsing */
      }
    };
    check();
    window.addEventListener("cori:pending", check);
    return () => window.removeEventListener("cori:pending", check);
  }, [role, profile?.onboardingCompleted, section, router]);
  const modern =
    ["sessao", "agenda", "pacientes", "onboarding", "configuracoes", "triagens"].some((key) =>
      path.endsWith("/" + key),
    ) && modo !== "original";
  useLayoutEffect(() => {
    setOpen(false);
    const main = document.getElementById("office");
    main?.scrollTo(0, 0);
    main?.focus({ preventScroll: true });
  }, [section, modo]);
  useCascade("#office", section + "/" + modo);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (role === "patient")
    return path === "/paciente/portal" ? <Slot /> : <Redirect href="/paciente/portal" />;
  if (role !== "psychologist" || !profile?.psychologistId) return <Redirect href="/entrar" />;
  if (path.startsWith("/paciente/")) return <Redirect href="/psicologo/sessao" />;
  if (!profile.onboardingCompleted && section !== "onboarding")
    return <Redirect href="/psicologo/onboarding" />;
  if (profile.onboardingCompleted && section === "onboarding")
    return <Redirect href="/psicologo/sessao" />;
  const covered = mobile && open;
  return (
    <div
      className="co co-office"
      onKeyDown={(e) => {
        if (open && e.key === "Escape" && !e.defaultPrevented) {
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }
      }}
    >
      <a className="co-skip" href="#office" inert={covered} aria-hidden={covered}>
        Ir ao conteúdo
      </a>
      <AppBar>
        {profile.onboardingCompleted && (
          <div className="co-bell" inert={covered} aria-hidden={covered}>
            <Go path="/psicologo/timeline" current={section === "timeline"}>
              <Icon name="notifications-outline" size={23} active={section === "timeline"} />
              <span className="co-sr">Notificações</span>
            </Go>
          </div>
        )}
        <button
          className="co-quiet"
          ref={trigger}
          aria-expanded={open}
          aria-controls={open ? "menu" : undefined}
          onClick={() => setOpen(!open)}
          aria-label="Menu"
        >
          <Icon name={open ? "close-outline" : "apps-outline"} size={28} />
        </button>
      </AppBar>
      <Presence show={!mobile || open} mode={mobile ? "panel" : "none"}>
        <aside
          id="menu"
          className={open ? "is-open" : ""}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("a")) setOpen(false);
          }}
        >
          <Mark />
          {open && (
            <div className="co-tools-intro co-vista">
              <h1>Menu</h1>
              <Landscape scene="tools" />
            </div>
          )}
          <nav aria-label="Principal">
            {profile.onboardingCompleted &&
              routes.map(([page, title, icon]) => (
                <Go path={"/psicologo/" + page} key={page} current={section === page}>
                  <span className="co-tile">
                    <Icon name={icon} size={22} active={section === page} />
                  </span>
                  {title}
                </Go>
              ))}
            {open && profile.onboardingCompleted && (
              <button
                type="button"
                className="co-menu-guide"
                onClick={() => window.dispatchEvent(new Event("cori:guide"))}
              >
                <img src="/guide/cori0.png" alt="" width="54" height="54" />
                Guia da Cori
              </button>
            )}
          </nav>
          <div className="co-account">
            <strong>{profile.fullName}</strong>
            <div>
              <ThemeSwitch />
              <button
                type="button"
                className="co-quiet"
                onClick={() => void authStore.actions.logout()}
              >
                <Icon name="log-out-outline" />
                Sair
              </button>
            </div>
          </div>
        </aside>
      </Presence>
      <main
        id="office"
        inert={covered}
        aria-hidden={covered}
        tabIndex={-1}
        className={modern ? "" : "co-legacy"}
      >
        <Presence show={!online} mode="expand">
          <p className="co-error" role="alert">
            Não foi possível atualizar os dados. Confira a agenda antes de repetir uma ação.
          </p>
        </Presence>
        {!modern && (
          <header className="co-vista">
            <Landscape scene="notifications" />
            <h1>{routes.find((r) => r[0] === section)?.[1]}</h1>
            {modo === "original" && <Go path={path}>Voltar à visão geral</Go>}
          </header>
        )}
        <ActionDock.Provider value={dock}>
          <Slot />
        </ActionDock.Provider>
      </main>
      <div className="co-action-dock" ref={setDock} inert={covered} aria-hidden={covered} />
      {profile.onboardingCompleted && (
        <OfficeGuide
          key={profile.userId}
          owner={profile.userId}
          section={section}
          menu={open}
          hideMenu={() => setOpen(false)}
        >
          {(help) =>
            mobile && (
              <BottomBar
                label="Atalhos"
                covered={covered}
                help={help}
                tabs={tabs.map(([page, title, icon]) => ({
                  title,
                  icon,
                  path: "/psicologo/" + page,
                  current: section === page,
                }))}
              />
            )
          }
        </OfficeGuide>
      )}
    </div>
  );
}
