import { useFonts } from "expo-font";
import { Image, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import BrandBackdrop from "../components/BrandBackdrop";
import { colors, fonts, radius } from "../theme";

const mascot = require("../assets/mascot-splash.png");

type FirstWelcomeScreenProps = {
  onGetStarted: () => void;
  onOpenPrivacy: () => void;
};

export default function FirstWelcomeScreen({ onGetStarted, onOpenPrivacy }: FirstWelcomeScreenProps) {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.loraSemiBold]: require("../assets/fonts/Lora-SemiBold.ttf"),
    [fonts.nunito]: require("../assets/fonts/NunitoSans-Regular.ttf"),
    [fonts.nunitoMedium]: require("../assets/fonts/NunitoSans-Medium.ttf"),
  });

  if (!fontsLoaded && !fontError) {
    return <BrandBackdrop />;
  }

  return (
    <BrandBackdrop>
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <View style={styles.column}>
          <View style={styles.hero}>
            <Image
              source={mascot}
              style={styles.mascot}
              resizeMode="contain"
              accessibilityLabel="Lumo"
              accessibilityIgnoresInvertColors
            />
            <View style={styles.copy}>
              <Text style={styles.title}>Eat a little healthier, every day</Text>
              <Text style={styles.support}>
                Small changes that fit your tastes, routine and lifestyle.
              </Text>
            </View>
          </View>
          <View style={styles.buttonBar}>
            <Pressable
              accessibilityRole="button"
              onPress={onGetStarted}
              style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
            >
              <Text style={styles.buttonLabel}>Get started</Text>
            </Pressable>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Privacy notice"
              hitSlop={{ top: 8, bottom: 20, left: 16, right: 16 }}
              onPress={onOpenPrivacy}
              style={({ pressed }) => [
                styles.privacyLink,
                Platform.OS === "web" ? styles.privacyWeb : null,
                pressed && styles.privacyPressed,
              ]}
            >
              <Text style={styles.privacyLabel}>Privacy notice</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </BrandBackdrop>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  column: {
    flex: 1,
    paddingTop: 36,
    gap: 36,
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
    maxWidth: 280,
    color: colors.contentSecondary,
    fontFamily: fonts.nunito,
    fontSize: 16,
    lineHeight: 24,
    letterSpacing: 0,
    textAlign: "center",
  },
  buttonBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  button: {
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.buttonPrimary,
    shadowColor: colors.buttonPressed,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 3,
  },
  buttonPressed: {
    backgroundColor: colors.buttonPressed,
  },
  buttonLabel: {
    color: colors.buttonText,
    fontFamily: fonts.nunitoMedium,
    fontSize: 16,
    lineHeight: 24,
    letterSpacing: 0,
  },
  privacyLink: {
    marginTop: 12,
    minHeight: 44,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "flex-start",
  },
  privacyWeb: {
    cursor: "pointer",
  } as ViewStyle,
  privacyPressed: {
    opacity: 0.7,
  },
  privacyLabel: {
    color: colors.contentSecondary,
    fontFamily: fonts.nunito,
    fontSize: 12,
    lineHeight: 16,
    textAlign: "center",
    textDecorationLine: "underline",
  },
});
