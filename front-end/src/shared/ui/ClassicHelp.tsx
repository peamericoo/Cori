import { Icon } from "./Icon";
import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

export function Info({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ alignItems: "flex-end", flexShrink: 1 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Ajuda da Cori sobre " + label}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ minWidth: 46, minHeight: 46, justifyContent: "center", alignItems: "center" }}
      >
        <Icon name="help" active={open} size={24} color="#105d50" />
      </Pressable>
      {open ? (
        <View style={{ backgroundColor: "#dcefe6", padding: 14, borderRadius: 16, maxWidth: 250 }}>
          <Text accessibilityLiveRegion="polite" style={{ color: "#102f2a", fontSize: 16 }}>
            {children}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
