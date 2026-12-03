import { useEffect, useState } from "react";
import { useFonts } from "expo-font";
import {
  Image,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type KeyboardEvent,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import BrandBackdrop from "../components/BrandBackdrop";
import Composer from "../components/Composer";
import { track } from "../conversation/analytics";
import { colors, fonts, radius } from "../theme";
import { webContentColumn } from "../webContent";

const mascot = require("../assets/mascot-splash.png");

// Mascot 82 + hero gap 24 + title 30 + copy gap 4 + support 24.
const HERO_BLOCK_HEIGHT = 164;
const WELCOME_HERO_STYLE_ID = "lumo-welcome-hero";

const suggestions = [
  {
    id: "decide",
    label: "Help me decide what to eat.",
    icon: require("../assets/icon-eat-meal.png"),
  },
  {
    id: "healthier",
    label: "Make my meals healthier",
    icon: require("../assets/icon-meal.png"),
  },
  {
    id: "ingredients",
    label: "Use ingredients I have",
    icon: require("../assets/icon-carrot.png"),
  },
] as const;

type WelcomeScreenProps = {
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (value: string, imageUris?: string[], source?: "text" | "shortcut") => boolean | void;
};

function overlapFromEvent(windowHeight: number, event: KeyboardEvent) {
  return Math.max(0, windowHeight - event.endCoordinates.screenY);
}

const webFrameStyle = {
  position: "fixed",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  overflow: "hidden",
} as unknown as ViewStyle;

function SuggestionButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: (typeof suggestions)[number]["icon"];
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const contentColor = colors.contentSecondary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.suggestion,
        Platform.OS === "web" ? styles.webSuggestion : null,
        pressed || (Platform.OS === "web" && hovered) ? styles.suggestionActive : null,
      ]}
    >
      <View style={styles.iconWrap}>
        <Image
          source={icon}
          style={styles.icon}
          resizeMode="contain"
          tintColor={contentColor}
          accessibilityIgnoresInvertColors
        />
      </View>
      <Text style={[styles.suggestionLabel, { color: contentColor }]}>{label}</Text>
    </Pressable>
  );
}

function markWelcomeHero(role: "slot" | "content") {
  return (node: unknown) => {
    if (Platform.OS !== "web" || node == null || typeof node !== "object") return;
    const element = node as { dataset?: { lumoWelcomeHero?: string } };
    if (element.dataset) element.dataset.lumoWelcomeHero = role;
  };
}

export default function WelcomeScreen({ draft, onDraftChange, onSend }: WelcomeScreenProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [fontsLoaded, fontError] = useFonts({
    [fonts.loraSemiBold]: require("../assets/fonts/Lora-SemiBold.ttf"),
    [fonts.nunito]: require("../assets/fonts/NunitoSans-Regular.ttf"),
  });

  useEffect(() => {
    function applyFrame(event: KeyboardEvent) {
      const next = overlapFromEvent(windowHeight, event);
      setKeyboardInset((current) => (current === next ? current : next));
    }

    const frame = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillChangeFrame" : "keyboardDidChangeFrame",
      applyFrame,
    );
    return () => frame.remove();
  }, [windowHeight]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    if (document.getElementById(WELCOME_HERO_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = WELCOME_HERO_STYLE_ID;
    style.textContent = `
      [data-lumo-welcome-hero="slot"] { container-type: size; }
      @container (max-height: ${HERO_BLOCK_HEIGHT - 1}px) {
        [data-lumo-welcome-hero="content"] { display: none !important; }
      }
    `;
    document.head.appendChild(style);
  }, []);

  const webFrame = Platform.OS === "web" ? webFrameStyle : null;

  if (!fontsLoaded && !fontError) {
    return <BrandBackdrop pinned={Platform.OS !== "web"} style={webFrame} />;
  }

  return (
    <BrandBackdrop pinned={Platform.OS !== "web"} style={webFrame}>
      <View
        style={[
          styles.keyboardShift,
          Platform.OS === "web" && styles.webColumn,
          { paddingBottom: keyboardInset > 0 ? keyboardInset : insets.bottom },
        ]}
      >
        <ScrollView
          style={[styles.scroll, Platform.OS === "web" && styles.webColumn]}
          contentContainerStyle={[
            styles.scrollContent,
            Platform.OS === "web" && styles.webScrollContent,
            webContentColumn,
          ]}
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          alwaysBounceVertical
          bounces
          overScrollMode="always"
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustKeyboardInsets={false}
        >
          <SafeAreaView collapsable={false} style={[styles.safe, Platform.OS === "web" && styles.webFill]} edges={["top"]}>
            <View
              style={[styles.hero, Platform.OS === "web" && styles.webHeroSlot]}
              ref={Platform.OS === "web" ? markWelcomeHero("slot") : undefined}
            >
              {Platform.OS === "web" ? (
                <View ref={markWelcomeHero("content")} style={styles.webHeroContent}>
                  {heroBody}
                </View>
              ) : (
                heroBody
              )}
            </View>
            <View style={[styles.suggestions, Platform.OS === "web" && styles.webSuggestions]}>
              {suggestions.map((suggestion) => (
                <SuggestionButton
                  key={suggestion.id}
                  label={suggestion.label}
                  icon={suggestion.icon}
                  onPress={() => {
                    track("shortcut_selected", { shortcut: suggestion.id });
                    onSend(suggestion.label, undefined, "shortcut");
                  }}
                />
              ))}
            </View>
          </SafeAreaView>
        </ScrollView>
        <Composer
          value={draft}
          onChange={onDraftChange}
          onSubmit={onSend}
          placeholder="Ask Lumo"
          reserveBottomSafeArea={false}
        />
      </View>
    </BrandBackdrop>
  );
}

const styles = StyleSheet.create({
  webColumn: {
    minHeight: 0,
  },
  webScrollContent: {
    flexGrow: 1,
    flexShrink: 1,
  },
  webFill: {
    flex: 1,
    minHeight: 0,
  },
  webHeroSlot: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minHeight: 0,
    overflow: "hidden",
  },
  webSuggestions: {
    flexGrow: 0,
    flexShrink: 0,
  },
  webHeroContent: {
    width: "100%",
    alignItems: "center",
    gap: 24,
  },
  keyboardShift: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  safe: {
    flexGrow: 1,
  },
  hero: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 24,
  },
  mascot: {
    width: 113,
    height: 82,
  },
  copy: {
    width: "100%",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 4,
  },
  title: {
    width: 221,
    maxWidth: "100%",
    color: colors.contentPrimary,
    fontFamily: fonts.loraSemiBold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.48,
    textAlign: "center",
  },
  support: {
    width: "100%",
    color: colors.contentSecondary,
    fontFamily: fonts.nunito,
    fontSize: 16,
    lineHeight: 24,
    letterSpacing: 0,
    textAlign: "center",
  },
  suggestions: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 4,
  },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    height: 40,
    borderRadius: radius.sm,
  },
  webSuggestion: {
    cursor: "pointer",
  } as ViewStyle,
  suggestionActive: {
    backgroundColor: colors.surfaceElevated,
  },
  iconWrap: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  icon: {
    width: 24,
    height: 24,
  },
  suggestionLabel: {
    flex: 1,
    color: colors.contentSecondary,
    fontFamily: fonts.nunito,
    fontSize: 16,
    lineHeight: 20,
    letterSpacing: -0.24,
  },
});

const heroBody = (
  <>
    <Image
      source={mascot}
      style={styles.mascot}
      resizeMode="contain"
      accessibilityLabel="Lumo"
      accessibilityIgnoresInvertColors
    />
    <View style={styles.copy}>
      <Text style={styles.title}>Hi there! I’m Lumo</Text>
      <Text style={styles.support}>Let's make healthy eating a little easier.</Text>
    </View>
  </>
);
