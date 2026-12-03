export const colors = {
  surfaceBase: "#fffffe",
  surfaceDefault: "#ffffff",
  surfaceHover: "#f5eeeb",
  surfaceElevated: "#fbf4f1",
  surfaceChoiceWarm: "#f9ebdd",
  surfaceChoiceFresh: "#e4f4e2",
  surfaceRecipe: "#fff9f5",
  contentPrimary: "#26221f",
  contentSecondary: "#484340",
  contentTertiary: "#67625f",
  contentStatus: "#5e5a45",
  contentDisabled: "#c4beba",
  loaderPeach: "#f2a46a",
  surfaceRecommendation: "#fefbe7",
  contentOnBrand: "#ea6c00",
  buttonPrimary: "#ea6c00",
  buttonPressed: "#d9770c",
  buttonDisabled: "#fbf4f1",
  buttonText: "#ffffff",
  userBubble: "#efeeec",
  composerTray: "#fcfafa",
  composerGlass: "rgba(255, 255, 255, 0.8)",
  glassFill: "rgba(255, 255, 255, 0.6)",
  glassBorder: "rgba(255, 255, 255, 0.4)",
  headerGlass: "rgba(255, 255, 255, 0.6)",
  headerButton: "rgba(242, 241, 241, 0.3)",
  headerButtonHover: "#f2f2f2",
  headerButtonPressed: "#e5e5e5",
  headerIcon: "#3A3A39",
  sendArrow: "#fff9f5",
  borderSubtle: "#e7e1dd",
  borderDefault: "#f5eeeb",
  borderDivider: "#ededed",
  borderButton: "#e9e3d6",
} as const;

export const radius = {
  xs: 12,
  sm: 16,
  md: 24,
  tail: 6,
  pill: 999,
} as const;

export const space = {
  4: 4,
  8: 8,
  12: 12,
  16: 16,
  20: 20,
} as const;

export const fonts = {
  heading: "Georgia",
  wordmark: "Lora-Bold",
  body: "System",
  loraSemiBold: "Lora-SemiBold",
  nunito: "NunitoSans-Regular",
  nunitoMedium: "NunitoSans-Medium",
} as const;

const brandBackdropStops = [
  { color: "#FFFFFF", opacity: 1, position: 0 },
  { color: "#F2EFED", opacity: 1, position: 0.589247465133667 },
  { color: "#F7DECA", opacity: 1, position: 1 },
] as const;

function brandBackdropColor(color: string, opacity: number) {
  if (opacity === 1) return color;
  const value = color.slice(1);
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

/** Shared splash, welcome, and start backdrop. Linear, top to bottom. */
export const brandBackdrop = {
  type: "linear" as const,
  direction: "to bottom" as const,
  opacity: 1,
  stops: brandBackdropStops,
  image: `linear-gradient(to bottom, ${brandBackdropStops
    .map((stop) => `${brandBackdropColor(stop.color, stop.opacity)} ${stop.position * 100}%`)
    .join(", ")})`,
};
