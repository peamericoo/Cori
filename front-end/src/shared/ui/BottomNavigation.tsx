import { Icon, type IconName } from "./Icon";
import { Platform, Pressable, StyleSheet, Text, type PressableProps, View } from "react-native";

import { appColors, bottomTabContract } from "./navigationTheme";
import { typographyContract } from "./typography";

export interface BottomTabIconNamePair {
  outline: IconName;
  filled: IconName;
}

interface BottomTabIconProps {
  focused: boolean;
  icons: BottomTabIconNamePair;
  badgeCount?: number;
}

export function BottomTabButton(props: PressableProps) {
  const providedStyle = props.style;

  return (
    <Pressable
      {...props}
      // Regra 9: ripple nativo no Android + resposta visual imediata no iOS/Android.
      android_ripple={
        Platform?.OS === "android"
          ? { color: `${appColors.primary}1F`, borderless: false }
          : undefined
      }
      style={(state) => [
        typeof providedStyle === "function" ? providedStyle(state) : providedStyle,
        state.pressed ? styles.buttonPressed : undefined,
      ]}
    />
  );
}

export function BottomTabIcon({ focused, icons, badgeCount }: BottomTabIconProps) {
  const showBadge = Number.isFinite(badgeCount) && (badgeCount ?? 0) > 0;
  const badgeText = (badgeCount ?? 0) > 99 ? "99+" : `${badgeCount ?? 0}`;

  return (
    <View style={styles.iconContainer}>
      <Icon
        name={focused ? icons.filled : icons.outline}
        active={focused}
        size={bottomTabContract.iconSize}
        color={focused ? appColors.primary : appColors.text}
      />

      {showBadge ? (
        // Regra 7: badge pequeno no canto superior direito com contorno sutil.
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badgeText}</Text>
        </View>
      ) : null}
    </View>
  );
}

interface BottomTabLabelProps {
  focused: boolean;
  label: string;
}

export function BottomTabLabel({ focused, label }: BottomTabLabelProps) {
  return (
    <Text
      // Regra 6: label curta e sempre em uma linha.
      numberOfLines={1}
      ellipsizeMode="clip"
      style={[styles.labelBase, focused ? styles.labelActive : styles.labelInactive]}
    >
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  iconContainer: {
    width: bottomTabContract.iconSize,
    height: bottomTabContract.iconSize,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonPressed: {
    opacity: 0.72,
  },
  labelBase: {
    fontSize: bottomTabContract.labelFontSize,
    lineHeight: 13,
    fontFamily: typographyContract.fontFamily,
    letterSpacing: 0.1,
    includeFontPadding: false,
  },
  // Regra 4: estado ativo com cor de destaque + semibold.
  labelActive: {
    color: appColors.primary,
    fontWeight: "600",
    opacity: 1,
  },
  // Regra 4: estado inativo com menor opacidade, mantendo contraste de leitura.
  labelInactive: {
    color: appColors.text,
    fontWeight: typographyContract.fontWeight,
    opacity: 0.72,
  },
  badge: {
    position: "absolute",
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: "#DC2626",
    borderWidth: 1,
    borderColor: appColors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: appColors.surface,
    fontSize: 9,
    lineHeight: 11,
    fontWeight: "700",
    includeFontPadding: false,
  },
});
