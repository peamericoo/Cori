import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const ActionDock = createContext<HTMLElement | null>(null);

// Keep each action's state and permissions in its own screen. The shared slot
// anchors the floating controls to the top of the navigation, outside the scroll pane.
export function ScreenAction({ children }: { children: ReactNode }) {
  const dock = useContext(ActionDock);
  return dock && createPortal(children, dock);
}
