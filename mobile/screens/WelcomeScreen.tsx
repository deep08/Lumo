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
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import BrandBackdrop from "../components/BrandBackdrop";
import Composer from "../components/Composer";
import { colors, fonts, radius } from "../theme";

const mascot = require("../assets/mascot-splash.png");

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
  onSend: (value: string, imageUris?: string[]) => void;
};

function overlapFromEvent(windowHeight: number, event: KeyboardEvent) {
  return Math.max(0, windowHeight - event.endCoordinates.screenY);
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

  if (!fontsLoaded && !fontError) {
    return <BrandBackdrop pinned />;
  }

  return (
    <BrandBackdrop pinned>
      <View style={[styles.keyboardShift, { paddingBottom: keyboardInset > 0 ? keyboardInset : insets.bottom }]}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          alwaysBounceVertical
          bounces
          overScrollMode="always"
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustKeyboardInsets={false}
        >
          <SafeAreaView collapsable={false} style={styles.safe} edges={["top"]}>
            <View style={styles.hero}>
              <Image
                source={mascot}
                style={styles.mascot}
                resizeMode="contain"
                accessibilityLabel="Lumo"
                accessibilityIgnoresInvertColors
              />
              <View style={styles.copy}>
                <Text style={styles.title}>Hi there! I’m Lumo</Text>
                <Text style={styles.support}>What would you like help with?</Text>
              </View>
            </View>
            <View style={styles.suggestions}>
              {suggestions.map((suggestion) => (
                <Pressable
                  key={suggestion.id}
                  accessibilityRole="button"
                  accessibilityLabel={suggestion.label}
                  onPress={() => onSend(suggestion.label)}
                  style={({ pressed }) => [styles.suggestion, pressed && styles.suggestionPressed]}
                >
                  <View style={styles.iconWrap}>
                    <Image
                      source={suggestion.icon}
                      style={styles.icon}
                      resizeMode="contain"
                      accessibilityIgnoresInvertColors
                    />
                  </View>
                  <Text style={styles.suggestionLabel}>{suggestion.label}</Text>
                </Pressable>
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
    paddingVertical: 12,
    gap: 4,
  },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    height: 40,
    borderRadius: radius.sm,
  },
  suggestionPressed: {
    opacity: 0.7,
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
    color: colors.contentPrimary,
    fontFamily: fonts.nunito,
    fontSize: 16,
    lineHeight: 20,
    letterSpacing: -0.24,
  },
});
