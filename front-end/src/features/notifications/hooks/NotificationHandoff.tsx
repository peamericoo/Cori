import { createContext, useContext, useState, type ReactNode } from "react";

// Legacy links can still arrive with a code. Once in the tab layout, hand the code
// to the other screen in memory instead of exposing it in the next URL or href.
interface Handoff {
  target: "inbox" | "preferences";
  token: string;
}
const Context = createContext<{
  transfer: Handoff | null;
  send: (intent: Handoff) => void;
} | null>(null);

export function NotificationHandoff({ children }: { children: ReactNode }) {
  const [transfer, send] = useState<Handoff | null>(null);
  return <Context.Provider value={{ transfer, send }}>{children}</Context.Provider>;
}

export function useNotificationHandoff() {
  return useContext(Context);
}
