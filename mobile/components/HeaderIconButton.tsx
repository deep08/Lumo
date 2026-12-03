import { useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, type ViewStyle } from "react-native";
import { colors } from "../theme";

const HEADER_BUTTON_HIT_SLOP = 4;

function focusFromKeyboard(target: unknown) {
  if (Platform.OS !== "web" || target == null || typeof target !== "object") return false;
  const node = target as { matches?: (selector: string) => boolean };
  return Boolean(node.matches?.(":focus-visible"));
}

type HeaderIconButtonProps = {
  label: string;
  onPress: () => void;
  children: ReactNode;
};

export default function HeaderIconButton({ label, onPress, children }: HeaderIconButtonProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={HEADER_BUTTON_HIT_SLOP}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={(event) => setFocused(focusFromKeyboard(event.target))}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.headerButton,
        Platform.OS === "web" ? styles.webHeaderButton : null,
        Platform.OS === "web" && hovered && !pressed ? styles.headerHover : null,
        pressed ? styles.headerPressed : null,
        Platform.OS === "web" && focused ? styles.headerFocused : null,
      ]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headerButton: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
    backgroundColor: colors.headerButton,
    overflow: "hidden",
  },
  headerHover: {
    backgroundColor: colors.headerButtonHover,
  },
  headerPressed: {
    backgroundColor: colors.headerButtonPressed,
  },
  webHeaderButton: {
    cursor: "pointer",
  } as ViewStyle,
  headerFocused: {
    outlineStyle: "solid",
    outlineWidth: 2,
    outlineColor: colors.contentPrimary,
    outlineOffset: 2,
  } as ViewStyle,
});
