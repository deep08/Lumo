import { Platform, type ViewStyle } from "react-native";

/** Opaque enough to keep labels readable when CSS backdrop blur is missing. */
export const WEB_GLASS_FALLBACK = "rgba(255, 255, 255, 0.96)";

/** Milky fills used with a real CSS blur. Native keeps the lighter theme tokens. */
export const webGlassColors = {
  composer: "rgba(255, 255, 255, 0.9)",
  header: "rgba(255, 255, 255, 0.86)",
  menu: "rgba(255, 255, 255, 0.78)",
  headerButton: "rgba(255, 255, 255, 0.78)",
} as const;

let blurSupported: boolean | null = null;

export function supportsBackdropBlur() {
  if (Platform.OS !== "web" || typeof CSS === "undefined" || typeof CSS.supports !== "function") {
    return false;
  }
  if (blurSupported === null) {
    blurSupported =
      CSS.supports("backdrop-filter", "blur(1px)") ||
      CSS.supports("-webkit-backdrop-filter", "blur(1px)");
  }
  return blurSupported;
}

export function webGlassStyle(intensity: number, fill: string): ViewStyle | null {
  if (Platform.OS !== "web") return null;
  if (!supportsBackdropBlur()) return { backgroundColor: WEB_GLASS_FALLBACK };
  return {
    backgroundColor: fill,
    backdropFilter: `saturate(180%) blur(${intensity}px)`,
  } as ViewStyle;
}

/** Sets the prefixed filter directly. RN web can emit an invalid webkit property name. */
export function bindWebGlass(node: unknown, intensity: number) {
  if (Platform.OS !== "web" || !node || !supportsBackdropBlur()) return;
  const element = node as HTMLElement;
  const filter = `saturate(180%) blur(${intensity}px)`;
  element.style.backdropFilter = filter;
  element.style.setProperty("-webkit-backdrop-filter", filter);
}
