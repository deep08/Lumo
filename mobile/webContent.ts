import { Platform, type ViewStyle } from "react-native";

export const WEB_CONTENT_MAX_WIDTH = 720;

/** Fluid on narrow web viewports. Native layouts do not use it. */
export const webContentColumn: ViewStyle | null =
  Platform.OS === "web"
    ? {
        width: "100%",
        maxWidth: WEB_CONTENT_MAX_WIDTH,
        alignSelf: "center",
      }
    : null;
