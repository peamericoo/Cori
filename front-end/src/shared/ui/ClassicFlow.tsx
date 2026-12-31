import { Icon } from "./Icon";
import { NavigationContext } from "@react-navigation/native";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import type { PatientListItem } from "../../features/patients/api/types";
import { Info } from "./ClassicHelp";
import { ScreenFadeIn } from "./ScreenFadeIn";

const color = (name: string, fallback: string) =>
  Platform?.OS === "web" ? "var(--" + name + ", " + fallback + ")" : fallback;
const ink = color("ink", "#102f2a");
const surface = color("surface", "#ffffff");
const green = color("green", "#105d50");
const muted = color("muted", "#45605b");
const mint = color("mint", "#dcefe6");
const paper = color("paper", "#f8f7f1");
const edge = color("stroke", "#cddbd3");

export const ui = StyleSheet.create({
  page: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 140,
    backgroundColor: paper,
    flexGrow: 1,
    alignItems: "center",
  },
  column: { width: "100%", maxWidth: 640, gap: 16, minWidth: 0 },
  card: {
    backgroundColor: surface,
    borderColor: edge,
    borderWidth: 1,
    borderRadius: 22,
    padding: 16,
    gap: 14,
    minWidth: 0,
  },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 },
  group: { gap: 9, minWidth: 0 },
  title: { fontWeight: "700", fontSize: 21, lineHeight: 27, color: ink, flexShrink: 1 },
  heading: { fontSize: 17, lineHeight: 23, fontWeight: "700", color: ink },
  text: { fontSize: 16, lineHeight: 23, color: ink },
  meta: { fontSize: 15, lineHeight: 21, color: muted },
  positive: { color: green, fontSize: 16, fontWeight: "600", lineHeight: 22 },
  alert: {
    backgroundColor: "#ffebe5",
    color: "#832a18",
    borderRadius: 14,
    padding: 12,
    fontSize: 16,
    lineHeight: 22,
  },
  field: {
    backgroundColor: surface,
    minHeight: 50,
    borderRadius: 12,
    borderColor: muted,
    borderWidth: 1,
    padding: 13,
    fontSize: 16,
    lineHeight: 22,
    color: ink,
    minWidth: 0,
  },
  textarea: { minHeight: 112, textAlignVertical: "top" },
  button: {
    borderColor: edge,
    borderWidth: 1,
    backgroundColor: surface,
    minHeight: 48,
    borderRadius: 12,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 17,
    paddingVertical: 11,
    alignItems: "center",
    justifyContent: "center",
    maxWidth: "100%",
    minWidth: 46,
  },
  buttonText: {
    color: green,
    fontWeight: "700",
    fontSize: 16,
    lineHeight: 22,
    textAlign: "center",
    flexShrink: 1,
  },
  selected: { borderColor: green, backgroundColor: mint },
  primary: { backgroundColor: green, borderColor: green },
  primaryText: { color: surface },
  rowItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    justifyContent: "space-between",
    minWidth: 0,
  },
  mutedBox: { gap: 7, borderRadius: 16, backgroundColor: mint, padding: 14, minWidth: 0 },
  line: { paddingVertical: 9, borderTopWidth: 1, borderTopColor: edge, gap: 5 },
  progress: { backgroundColor: mint, borderRadius: 6, height: 6, overflow: "hidden" },
  progressValue: { backgroundColor: green, height: 6, borderRadius: 6 },
});

export function Page({ children, step }: { children: ReactNode; step?: string | number }) {
  const ref = useRef<ScrollView>(null);
  useEffect(() => {
    ref.current?.scrollTo?.({ y: 0, animated: false });
  }, [step]);
  return (
    <ScreenFadeIn>
      <ScrollView ref={ref} keyboardShouldPersistTaps="handled" contentContainerStyle={ui.page}>
        <View style={ui.column}>{children}</View>
      </ScrollView>
    </ScreenFadeIn>
  );
}

export function Section({ title, help }: { title: string; help?: string }) {
  return (
    <View style={ui.rowItem}>
      <Text style={ui.title} accessibilityLiveRegion="polite">
        {title}
      </Text>
      {help ? <Info label={title}>{help}</Info> : null}
    </View>
  );
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  testID?: string;
  disabled?: boolean;
  selected?: boolean;
  primary?: boolean;
  accessibleName?: string;
}
export function Button({
  label,
  onPress,
  testID,
  disabled,
  selected,
  primary,
  accessibleName,
}: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibleName ?? label}
      accessibilityState={{ disabled: !!disabled, selected }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        ui.button,
        selected && ui.selected,
        primary && ui.primary,
        { opacity: disabled ? 0.5 : pressed ? 0.75 : 1 },
      ]}
    >
      {selected && <Icon name="checkmark" size={18} active color={primary ? surface : green} />}
      <Text style={[ui.buttonText, primary && ui.primaryText]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={ui.group}>
      <Text style={ui.heading}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={muted}
        {...props}
        style={[ui.field, props.multiline && ui.textarea]}
      />
    </View>
  );
}

export function Message({ error, info }: { error?: string | null; info?: string | null }) {
  return (
    <>
      {error ? (
        <Text accessibilityRole="alert" style={ui.alert}>
          {error}
        </Text>
      ) : null}
      {info ? (
        <Text accessibilityLiveRegion="polite" style={ui.positive}>
          {info}
        </Text>
      ) : null}
    </>
  );
}

export function Summary({
  label,
  value,
  edit,
}: {
  label: string;
  value?: string | null;
  edit?: () => void;
}) {
  if (!value) return null;
  return (
    <View style={ui.line}>
      <View style={ui.rowItem}>
        <Text style={ui.meta}>{label}</Text>
        {edit ? (
          <Button label="Alterar" accessibleName={"Alterar " + label} onPress={edit} />
        ) : null}
      </View>
      <Text style={ui.heading}>{value}</Text>
    </View>
  );
}

function normalized(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function People({
  patients,
  selected,
  choose,
  prefix,
}: {
  patients: PatientListItem[];
  selected: string;
  choose: (id: string) => void;
  prefix: string;
}) {
  const [search, setSearch] = useState("");
  const visible = patients.filter((patient) =>
    normalized(patient.fullName + " " + (patient.preferredName ?? "")).includes(
      normalized(search.trim()),
    ),
  );
  return (
    <View style={ui.group}>
      {patients.length > 5 ? (
        <Field
          label="Buscar paciente"
          value={search}
          onChangeText={setSearch}
          autoCapitalize="words"
          testID={prefix + "-search"}
        />
      ) : null}
      {visible.map((patient) => (
        <Button
          key={patient.id}
          testID={prefix + "-" + patient.id}
          label={patient.fullName}
          selected={selected === patient.id}
          onPress={() => choose(patient.id)}
        />
      ))}
      {!visible.length ? (
        <Text style={ui.meta}>
          {patients.length ? "Nenhum nome encontrado." : "Nenhum paciente disponível."}
        </Text>
      ) : null}
    </View>
  );
}

export function PrivateLink({ link, label }: { link: string; label: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={ui.mutedBox}>
      <Button
        label={(visible ? "Ocultar " : "Mostrar ") + label}
        onPress={() => setVisible(!visible)}
      />
      {visible ? (
        <Text selectable style={ui.text}>
          {link}
        </Text>
      ) : null}
    </View>
  );
}

interface FlowProps {
  id: string;
  step: number;
  total: number;
  title: string;
  help: string;
  children: ReactNode;
  next?: () => void;
  back?: () => void;
  close: () => void;
  nextLabel?: string;
  nextID?: string;
  error?: string | null;
  busy?: boolean;
  dirty?: boolean;
}

// Keep clinical content in component state. Never write the draft to browser storage.
export function Flow({
  id,
  step,
  total,
  title,
  help,
  children,
  next,
  back,
  close,
  nextLabel,
  nextID,
  error,
  busy,
  dirty = true,
}: FlowProps) {
  const navigation = useContext(NavigationContext);
  const [confirmExit, setConfirmExit] = useState(false);
  const leave = useRef<(() => void) | null>(null);
  const bypass = useRef(false);
  useEffect(() => {
    if (!dirty && !busy) return;
    const onUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    if (typeof window !== "undefined") window.addEventListener("beforeunload", onUnload);
    // In a web Slot, a push can replace the visible route without a beforeRemove event.
    const interceptLink = (event: MouseEvent) => {
      if (
        bypass.current ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.target === "_blank" ||
        link.hasAttribute("download") ||
        link.getAttribute("href")?.startsWith("#")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      leave.current = () => link.click();
      setConfirmExit(true);
    };
    if (typeof document !== "undefined") document.addEventListener("click", interceptLink, true);
    const unsub = navigation?.addListener("beforeRemove", (event) => {
      if (bypass.current) return;
      event.preventDefault();
      if (busy) return;
      leave.current = () => navigation.dispatch(event.data.action);
      setConfirmExit(true);
    });
    return () => {
      if (typeof window !== "undefined") window.removeEventListener("beforeunload", onUnload);
      if (typeof document !== "undefined")
        document.removeEventListener("click", interceptLink, true);
      unsub?.();
    };
  }, [navigation, dirty, busy]);
  const exit = () => {
    if (busy) return;
    if (!dirty) {
      close();
      return;
    }
    leave.current = null;
    setConfirmExit(true);
  };
  const cancelExit = () => {
    leave.current = null;
    setConfirmExit(false);
  };
  const acceptExit = () => {
    const navigate = leave.current;
    if (navigate) bypass.current = true;
    close();
    navigate?.();
  };
  if (confirmExit)
    return (
      <View style={ui.card}>
        <Text accessibilityLiveRegion="assertive" style={ui.title}>
          Descartar as alterações?
        </Text>
        <Text style={ui.text}>Ao sair, você perde o que ainda não salvou.</Text>
        <Button label="Continuar editando" onPress={cancelExit} primary testID={id + "-resume"} />
        <Button label="Descartar e sair" onPress={acceptExit} testID={id + "-discard"} />
      </View>
    );
  return (
    <View style={ui.card}>
      <View style={ui.rowItem}>
        <Text accessibilityLiveRegion="polite" style={ui.positive}>
          Etapa {step} de {total}
        </Text>
        <Button label="Sair" onPress={exit} disabled={busy} testID={id + "-exit"} />
      </View>
      <View style={ui.progress}>
        <View style={[ui.progressValue, { width: ((100 * step) / total + "%") as `${number}%` }]} />
      </View>
      <Section key={title} title={title} help={help} />
      <View style={[ui.group, { pointerEvents: busy ? "none" : "auto" }]}>{children}</View>
      <Message error={error} />
      <View style={ui.row}>
        {back ? (
          <Button label="Voltar" testID={id + "-step-back"} onPress={back} disabled={busy} />
        ) : null}
        {next ? (
          <View style={{ flexGrow: 1, minWidth: 120 }}>
            <Button
              primary
              label={busy ? "Aguarde…" : (nextLabel ?? "Continuar")}
              testID={nextID ?? id + "-step-next"}
              onPress={next}
              disabled={busy}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}
