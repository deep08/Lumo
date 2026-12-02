import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import BrandBackdrop from "./components/BrandBackdrop";
import { ChatLimitError, ERROR_TEXT, requestReply } from "./conversation/api";
import ConversationScreen from "./screens/ConversationScreen";
import FirstWelcomeScreen from "./screens/FirstWelcomeScreen";
import SplashScreen from "./screens/SplashScreen";
import WelcomeScreen from "./screens/WelcomeScreen";
import { colors, fonts, radius } from "./theme";
import { ChatMessage, ConversationState, EntryMode, MAX_CHAT_IMAGES } from "./types";
import { clearWelcomeComplete, readWelcomeComplete, writeWelcomeComplete } from "./welcomeCompletion";

const SPLASH_MS = 1600;

type AppView = "splash" | "firstWelcome" | "welcome" | "conversation";

function screenAfterSplash(welcomeComplete: boolean): AppView {
  return welcomeComplete ? "welcome" : "firstWelcome";
}

let sequence = 0;

function nextId() {
  sequence += 1;
  const randomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  if (randomUUID) return randomUUID();
  return `m${Date.now().toString(36)}-${sequence}`;
}

function assertUniqueMessageIds(messages: ChatMessage[]) {
  if (!__DEV__) return;
  const seen = new Set<string>();
  for (const message of messages) {
    if (seen.has(message.id)) {
      console.warn(`Duplicate chat message id: ${message.id}`);
      return;
    }
    seen.add(message.id);
  }
}

function userMessage(text: string, images?: string[] | string | null): ChatMessage {
  const message: ChatMessage = { id: nextId(), role: "user", text };
  const uris = (Array.isArray(images) ? images : images ? [images] : [])
    .filter(Boolean)
    .slice(0, MAX_CHAT_IMAGES);
  if (uris.length) {
    message.images = uris;
    message.image = uris[0];
  }
  return message;
}

function assistantMessage(text: string, chips: string[] = [], meal?: ChatMessage["meal"]): ChatMessage {
  const message: ChatMessage = { id: nextId(), role: "assistant", text };
  if (chips.length) message.chips = chips;
  if (meal) message.meal = meal;
  return message;
}

function statusMessage(): ChatMessage {
  return { id: nextId(), role: "status", text: "" };
}

function spokenMessages(messages: ChatMessage[]) {
  return messages.filter((message) => message.role === "user" || message.role === "assistant");
}

function toggleRecipe(state: ConversationState, messageId: string): ConversationState {
  return {
    ...state,
    messages: state.messages.map((message) =>
      message.id === messageId ? { ...message, recipeOpen: !message.recipeOpen } : message,
    ),
  };
}

function withChipSelected(messages: ChatMessage[], label: string) {
  let marked = false;
  return [...messages]
    .reverse()
    .map((message) => {
      if (!marked && message.chips && !message.chipSelected) {
        marked = true;
        return { ...message, chipSelected: label };
      }
      return message;
    })
    .reverse();
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.wordmark]: require("./assets/fonts/Lora-Bold.ttf"),
  });
  useFonts({
    [fonts.loraSemiBold]: require("./assets/fonts/Lora-SemiBold.ttf"),
    [fonts.nunito]: require("./assets/fonts/NunitoSans-Regular.ttf"),
    [fonts.nunitoMedium]: require("./assets/fonts/NunitoSans-Medium.ttf"),
  });
  const [view, setView] = useState<AppView>("splash");
  const [welcomeComplete, setWelcomeComplete] = useState<boolean | null>(null);
  const finishingWelcome = useRef(false);
  const [conversation, setConversation] = useState<ConversationState>({
    phase: "ready",
    entry: null,
    messages: [],
  });
  const [draft, setDraft] = useState("");
  const conversationRef = useRef(conversation);
  const requestRef = useRef(0);
  const submittingRef = useRef(false);
  conversationRef.current = conversation;

  function beginSubmit() {
    if (submittingRef.current || conversationRef.current.phase === "loading") return false;
    submittingRef.current = true;
    return true;
  }

  function finishSubmit(requestId: number) {
    if (requestRef.current !== requestId) return;
    submittingRef.current = false;
  }

  function commitConversation(next: ConversationState) {
    assertUniqueMessageIds(next.messages);
    conversationRef.current = next;
    setConversation(next);
  }

  useEffect(() => {
    let active = true;
    readWelcomeComplete().then((complete) => {
      if (active) setWelcomeComplete(complete);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (welcomeComplete === null) return undefined;
    const destination = screenAfterSplash(welcomeComplete);
    const fallback = setTimeout(() => {
      setView((current) => (current === "splash" ? destination : current));
    }, 4000);
    return () => clearTimeout(fallback);
  }, [welcomeComplete]);

  useEffect(() => {
    if (welcomeComplete === null) return undefined;
    if (!fontsLoaded && !fontError) return undefined;
    const destination = screenAfterSplash(welcomeComplete);
    const timer = setTimeout(() => {
      setView((current) => (current === "splash" ? destination : current));
    }, SPLASH_MS);
    return () => clearTimeout(timer);
  }, [fontsLoaded, fontError, welcomeComplete]);

  function finishFirstWelcome() {
    if (finishingWelcome.current) return;
    finishingWelcome.current = true;
    writeWelcomeComplete()
      .then(() => setWelcomeComplete(true))
      .catch(() => undefined)
      .finally(() => {
        finishingWelcome.current = false;
        setView((current) => (current === "firstWelcome" ? "welcome" : current));
      });
  }

  function previewFirstWelcome() {
    if (!__DEV__) return;
    clearWelcomeComplete()
      .catch(() => undefined)
      .finally(() => {
        setWelcomeComplete(false);
        setView("firstWelcome");
      });
  }

  function ask(entry: EntryMode, messages: ChatMessage[]) {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    submittingRef.current = true;
    const loading: ConversationState = {
      phase: "loading",
      entry,
      messages: [...messages, statusMessage()],
    };
    commitConversation(loading);
    requestReply({ entry, messages })
      .then((reply) => {
        if (requestRef.current !== requestId) return;
        commitConversation({
          phase: "ready",
          entry,
          messages: [...messages, assistantMessage(reply.text, reply.chips, reply.meal ?? undefined)],
        });
      })
      .catch((error: unknown) => {
        if (requestRef.current !== requestId) return;
        const text = error instanceof ChatLimitError ? error.message : ERROR_TEXT;
        commitConversation({
          phase: "ready",
          entry,
          messages: [...messages, assistantMessage(text)],
        });
      })
      .finally(() => {
        finishSubmit(requestId);
      });
  }

  function sendMessage(text: string, imageUris: string[] = []) {
    const trimmed = text.trim();
    const images = imageUris.filter(Boolean).slice(0, MAX_CHAT_IMAGES);
    const current = conversationRef.current;
    if (!trimmed && !images.length) return;
    if (!beginSubmit()) return;
    setDraft("");
    setView("conversation");
    const nextUser = userMessage(trimmed, images);
    const history =
      view === "welcome" ? [nextUser] : [...spokenMessages(current.messages), nextUser];
    ask(view === "welcome" ? null : current.entry, history);
  }

  function chooseChip(label: string) {
    const current = conversationRef.current;
    if (!label.trim()) return;
    if (!beginSubmit()) return;
    const messages = withChipSelected(spokenMessages(current.messages), label);
    ask(current.entry, [...messages, userMessage(label)]);
  }

  function changeMeal() {
    const current = conversationRef.current;
    const messages = spokenMessages(current.messages);
    if (!messages.some((message) => message.meal)) return;
    if (!beginSubmit()) return;
    ask(current.entry, [...messages, userMessage("Change meal")]);
  }

  function toggleMessageRecipe(messageId: string) {
    commitConversation(toggleRecipe(conversationRef.current, messageId));
  }

  return (
    <SafeAreaProvider>
      <View style={[styles.screen, view === "welcome" && styles.welcomeRoot]}>
        {view === "welcome" ? (
          <View pointerEvents="none" style={styles.welcomeBackdrop}>
            <BrandBackdrop pinned />
          </View>
        ) : null}
        <StatusBar style="dark" hidden={false} verticalBarBehaviorIOS="disabled" />
        <KeyboardAvoidingView
          style={[styles.screen, view === "welcome" && styles.welcomeKeyboard]}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          enabled={view !== "welcome"}
        >
          {view === "splash" ? (
            fontsLoaded || fontError ? <SplashScreen /> : <View style={styles.screen} />
          ) : view === "firstWelcome" ? (
            <FirstWelcomeScreen onGetStarted={finishFirstWelcome} />
          ) : view === "welcome" ? (
            <WelcomeScreen
              draft={draft}
              onDraftChange={setDraft}
              onSend={sendMessage}
            />
          ) : (
            <ConversationScreen
              messages={conversation.messages}
              phase={conversation.phase}
              draft={draft}
              onDraftChange={setDraft}
              onSend={sendMessage}
              onChip={chooseChip}
              onChangeMeal={changeMeal}
              onToggleRecipe={toggleMessageRecipe}
              onBack={() => setView("welcome")}
            />
          )}
        </KeyboardAvoidingView>
        {__DEV__ && (view === "welcome" || view === "conversation") ? (
          <DevWelcomePreview onPress={previewFirstWelcome} />
        ) : null}
      </View>
    </SafeAreaProvider>
  );
}

function DevWelcomePreview({ onPress }: { onPress: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Show Get started"
      onPress={onPress}
      style={[styles.devPreview, { top: insets.top + 8 }]}
    >
      <Text style={styles.devPreviewLabel}>Show Get started</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.surfaceBase,
  },
  welcomeRoot: {
    backgroundColor: "transparent",
  },
  welcomeBackdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  welcomeKeyboard: {
    backgroundColor: "transparent",
  },
  devPreview: {
    position: "absolute",
    right: 12,
    zIndex: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.buttonPrimary,
  },
  devPreviewLabel: {
    color: colors.buttonText,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 16,
  },
});
