import { StyleSheet, useWindowDimensions, View, type ViewProps } from "react-native";
import { brandBackdrop } from "../theme";

type BrandBackdropProps = ViewProps & {
  pinned?: boolean;
};

export default function BrandBackdrop({ style, children, pinned = false, ...rest }: BrandBackdropProps) {
  const { width, height } = useWindowDimensions();

  return (
    <View {...rest} style={[styles.screen, pinned && styles.pinned, style]}>
      <View
        collapsable={false}
        pointerEvents="none"
        style={pinned ? [styles.pinnedGradient, { width, height }] : styles.gradient}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: brandBackdrop.stops[0].color,
  },
  pinned: {
    backgroundColor: "transparent",
  },
  gradient: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundImage: brandBackdrop.image,
    opacity: brandBackdrop.opacity,
  },
  pinnedGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    backgroundImage: brandBackdrop.image,
    opacity: brandBackdrop.opacity,
  },
});
