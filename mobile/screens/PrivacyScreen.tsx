import { useState } from "react";
import { Platform, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import HeaderIconButton from "../components/HeaderIconButton";
import { BackIcon } from "../components/Icons";
import { colors, fonts, space } from "../theme";
import { webContentColumn } from "../webContent";
import { bindWebGlass, webGlassColors, webGlassStyle } from "../webGlass";

const HEADER_BLUR_INTENSITY = 20;
const HEADER_ROW_HEIGHT = 52;

const sections: { heading: string; paragraphs: string[]; bullets?: string[] }[] = [
  {
    heading: "This notice",
    paragraphs: [
      "This notice describes how the LumoStep app and website handle information. It follows the current product. It does not describe retention periods that the product does not set.",
    ],
  },
  {
    heading: "Information on your device",
    paragraphs: [
      "LumoStep does not ask for your name, email address, or phone number, and it does not create an account.",
      "The app creates a random identifier on your device. On a phone it is kept in the device’s secure storage. On the web it is kept in the browser’s local storage. The server stores a SHA-256 hash of that identifier. It does not store the identifier itself.",
      "A note that you have finished the welcome screen stays on your device. It is not sent to the server.",
      "The conversation you are having stays in the app while it is open. Starting a new chat clears that conversation from the device. Reloading the page, or closing the app, also clears it. A new chat does not delete food preferences or usage events already stored for the device.",
    ],
  },
  {
    heading: "Messages and photos",
    paragraphs: [
      "When you send a message, the text is sent to the LumoStep server and then to Anthropic’s Claude so Claude can write the reply. Claude receives the recent conversation, up to the last 12 turns, plus up to four earlier snippets from the same chat. Each text turn sent to the server is limited to 2,000 characters. Claude also receives food preferences already saved for this device, and the latest message so it can decide whether those preferences should change.",
      "Photos are sent only with your latest message, and only if you attached them. Up to five photos can be included. The server converts them to JPEG and limits the longest side to 1,568 pixels before sending them to Claude. Older photos are not sent again with later messages.",
      "The app and website do not store chat messages or photos in a database. Photos are not kept as a photo library.",
    ],
  },
  {
    heading: "Food preferences",
    paragraphs: [
      "Claude may save lasting food facts for this device in Supabase. The stored fields are usual breakfast, usual lunch, usual dinner, likes, dislikes, dietary restrictions, and recurring constraints. Recurring constraints are for a usual snack, fruit, beverage, or nuts and seeds when you state that habit explicitly.",
      "The instructions to Claude say not to save one-time meals, cravings, fridge contents, photos, or facts inferred from a recommendation. The database does not itself enforce that instruction.",
      "Saved preferences remain until they are deleted. The product does not set an automatic expiry date.",
    ],
  },
  {
    heading: "Usage events",
    paragraphs: [
      "LumoStep stores anonymous product events in Supabase. The events are session started, shortcut selected, message sent, photo attached, meal recommendation displayed, change meal clicked, recipe opened, share clicked, new chat started, AI response received, and AI response failed.",
      "Each event can include the device hash, a random session identifier, the platform (iOS, Android, or web), the time, and a small set of codes. Those codes include things such as whether a photo was attached, how many photos, a text-length bucket, a known shortcut or meal-type name, and a failure reason. Events do not include your message text, photos, meal titles, or food preferences.",
      "Usage events remain until they are deleted. The product does not set an automatic expiry date. If an event cannot be stored, the chat continues.",
    ],
  },
  {
    heading: "Other services",
    paragraphs: [
      "The same server also has an older WhatsApp path. If that path is used, it can log a phone number and the full incoming message, and it can store a meal name, a preference, or fridge notes under that phone number. The LumoStep app and website do not use that path. Whether it still receives messages in production is not set by the app.",
    ],
    bullets: [
      "Anthropic receives the conversation content and photos needed to write a reply.",
      "Supabase stores food preferences and usage events, under the hashed device identifier.",
      "The server uses your IP address only to apply temporary usage limits. It does not store your IP address in the database. Those limits are forgotten when the time window passes or the server process restarts.",
      "If you tap Share, your device’s share sheet or clipboard receives the sentence “Please make [meal name].” LumoStep does not store that sentence.",
    ],
  },
  {
    heading: "Logs",
    paragraphs: [
      "The web chat does not write your message text or photo bytes into its own logs. It records whether a photo arrived and the photo’s media type. If the AI request fails, the log can include the error type and up to 200 characters of the error after the API key is removed.",
      "How long the hosting provider keeps its own system logs is not set by the app.",
    ],
  },
  {
    heading: "Deletion",
    paragraphs: [
      "Starting a new chat removes the current conversation from your device. It does not delete saved food preferences or usage events.",
      "The app does not include a control to delete saved food preferences or usage events, and it does not include a way to download a copy of them. Those records can be removed by the operator using the hashed device identifier. The app does not delete usage events, or the older WhatsApp meal, preference, and fridge records, on its own.",
    ],
  },
];

function HeaderGlass() {
  return (
    <>
      {Platform.OS === "ios" ? (
        <BlurView pointerEvents="none" tint="light" intensity={HEADER_BLUR_INTENSITY} style={styles.headerGlassBlur} />
      ) : null}
      <View
        pointerEvents="none"
        ref={(node) => bindWebGlass(node, HEADER_BLUR_INTENSITY)}
        style={[styles.headerGlassFill, webGlassStyle(HEADER_BLUR_INTENSITY, webGlassColors.header)]}
      />
    </>
  );
}

type PrivacyScreenProps = {
  onBack: () => void;
};

export default function PrivacyScreen({ onBack }: PrivacyScreenProps) {
  const insets = useSafeAreaInsets();
  const [headerHeight, setHeaderHeight] = useState(0);
  const contentTop = headerHeight > 0 ? headerHeight : insets.top + HEADER_ROW_HEIGHT;

  function handleHeaderLayout(event: LayoutChangeEvent) {
    const height = event.nativeEvent.layout.height;
    setHeaderHeight((current) => (Math.abs(current - height) > 0.5 ? height : current));
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          webContentColumn,
          { paddingTop: contentTop + space[16], paddingBottom: insets.bottom + 48 },
        ]}
      >
        <Text style={styles.mark}>LumoStep</Text>
        <Text style={styles.title}>Privacy notice</Text>
        <Text style={styles.updated}>3 December 2026</Text>
        {sections.map((section, index) => (
          <View key={section.heading}>
            <Text style={[styles.heading, index === 0 && styles.firstHeading]}>{section.heading}</Text>
            {section.bullets ? (
              <View style={styles.list}>
                {section.bullets.map((item) => (
                  <Text key={item} style={styles.body}>
                    {"•  "}
                    {item}
                  </Text>
                ))}
              </View>
            ) : null}
            {section.paragraphs.map((paragraph) => (
              <Text key={paragraph} style={styles.body}>
                {paragraph}
              </Text>
            ))}
          </View>
        ))}
      </ScrollView>
      <View pointerEvents="box-none" onLayout={handleHeaderLayout} style={styles.headerDock}>
        <View style={[styles.dockFrame, webContentColumn]}>
          <HeaderGlass />
          <View pointerEvents="box-none" style={{ paddingTop: insets.top }}>
            <View style={styles.header}>
              <HeaderIconButton label="Back" onPress={onBack}>
                <BackIcon />
              </HeaderIconButton>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.surfaceBase,
  },
  scroll: {
    flex: 1,
  },
  content: {
    width: "100%",
    paddingHorizontal: space[16],
  },
  mark: {
    color: colors.contentPrimary,
    fontFamily: fonts.wordmark,
    fontSize: 28,
    lineHeight: 36,
    letterSpacing: -0.48,
  },
  title: {
    marginTop: space[8],
    color: colors.contentPrimary,
    fontFamily: fonts.nunitoMedium,
    fontSize: 24,
    lineHeight: 32,
  },
  updated: {
    marginTop: space[8],
    color: colors.contentTertiary,
    fontFamily: fonts.nunito,
    fontSize: 14,
    lineHeight: 20,
  },
  heading: {
    marginTop: space[20],
    marginBottom: space[8],
    color: colors.contentPrimary,
    fontFamily: fonts.nunitoMedium,
    fontSize: 18,
    lineHeight: 24,
  },
  firstHeading: {
    marginTop: space[12] + space[12],
  },
  body: {
    marginBottom: space[12],
    color: colors.contentSecondary,
    fontFamily: fonts.nunito,
    fontSize: 16,
    lineHeight: 24,
  },
  list: {
    marginBottom: space[4],
  },
  headerDock: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2,
  },
  dockFrame: {
    width: "100%",
  },
  headerGlassBlur: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  headerGlassFill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.headerGlass,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    height: HEADER_ROW_HEIGHT,
    padding: space[8],
  },
});
