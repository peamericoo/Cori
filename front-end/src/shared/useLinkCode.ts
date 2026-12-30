import { useEffect, useState } from "react";

declare global {
  interface Window {
    coriReadLink?: (path: string) => string | undefined;
  }
}

export function useLinkCode(path: string, query: string | string[] | undefined) {
  const [code] = useState(() => {
    if (typeof window !== "undefined" && window.coriReadLink) return window.coriReadLink(path);
    return Array.isArray(query) ? query[0] : query;
  });
  useEffect(() => {
    if (typeof window !== "undefined" && window.coriReadLink?.(path)) delete window.coriReadLink;
  }, [path]);
  return code;
}
