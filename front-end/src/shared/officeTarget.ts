const routes = {
  activity: "/psicologo/atividades",
  form: "/psicologo/formularios",
  intake: "/psicologo/triagens",
  session: "/psicologo/agenda",
} as const;
export type OfficeKind = keyof typeof routes;
let pending: { owner: string; kind: OfficeKind; id: string; expires: number } | null = null;

export function rememberOfficeTarget(userId: string, kind: OfficeKind, id: string) {
  pending = null;
  if (
    !userId ||
    !Object.hasOwn(routes, kind) ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
  )
    return null;
  pending = { owner: userId, kind, id, expires: Date.now() + 60000 };
  return routes[kind];
}

// Navigation hint only. Every destination must still fetch through its authenticated API.
export function takeOfficeTarget(userId: string, kind: OfficeKind) {
  const entry = pending;
  pending = null;
  if (!entry || entry.owner !== userId || entry.expires <= Date.now() || entry.kind !== kind)
    return null;
  return entry.id;
}
