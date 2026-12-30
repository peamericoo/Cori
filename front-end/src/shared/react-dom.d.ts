// Narrow declaration for Expo's existing web runtime.
declare module "react-dom" {
  export function createPortal(
    child: import("react").ReactNode,
    target: Element,
  ): import("react").ReactPortal;
}
