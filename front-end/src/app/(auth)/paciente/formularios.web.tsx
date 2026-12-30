import { Redirect, usePathname } from "expo-router";

export default function RetiredForm() {
  const path = usePathname();
  return path === "/paciente/formularios" ? <Redirect href="/entrar" /> : null;
}
