import { Text, TextInput, View } from "react-native";

export interface DateFieldProps {
  label: string;
  kind: "date" | "time";
  value: string;
  onChange: (value: string) => void;
  testID?: string;
}

export function DateField({ label, kind, value, onChange, testID }: DateFieldProps) {
  return (
    <View style={{ gap: 6, flexGrow: 1 }}>
      <Text style={{ color: "#102f2a", fontWeight: "600", fontSize: 16 }}>{label}</Text>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={kind === "date" ? "AAAA-MM-DD" : "HH:MM"}
        maxLength={kind === "date" ? 10 : 5}
        style={{
          minHeight: 48,
          borderColor: "#45605b",
          borderWidth: 1,
          borderRadius: 15,
          padding: 12,
          fontSize: 16,
        }}
      />
    </View>
  );
}
