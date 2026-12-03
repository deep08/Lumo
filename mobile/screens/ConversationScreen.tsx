import { useEffect, useRef, useState, type ElementRef, type ReactNode } from "react";
import {
  Image,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Composer from "../components/Composer";
import { BackIcon, NewChatIcon } from "../components/Icons";
import ImageViewer from "../components/ImageViewer";
import Loader from "../components/Loader";
import NewChatDrawer from "../components/NewChatDrawer";
import RecommendationCard from "../components/RecommendationCard";
import { colors, radius, space } from "../theme";
import { webContentColumn } from "../webContent";
import { bindWebGlass, webGlassColors, webGlassStyle } from "../webGlass";
import { ChatMessage, ConversationPhase, messageImageUris } from "../types";

const HEADER_BLUR_INTENSITY = 20;
const HEADER_ROW_HEIGHT = 52;
const HEADER_BUTTON_HIT_SLOP = 4;

const CHANGE_MEAL_CHIP = /^change meal$/i;
const COMPLETE_MEAL_CHIP = /^make it a complete meal$/i;

function HeaderGlass() {
  return (
    <>
      {Platform.OS === "ios" ? (
        <BlurView
          pointerEvents="none"
          tint="light"
          intensity={HEADER_BLUR_INTENSITY}
          style={styles.headerGlassBlur}
        />
      ) : null}
      <View
        pointerEvents="none"
        ref={(node) => bindWebGlass(node, HEADER_BLUR_INTENSITY)}
        style={[styles.headerGlassFill, webGlassStyle(HEADER_BLUR_INTENSITY, webGlassColors.header)]}
      />
    </>
  );
}

function focusFromKeyboard(target: unknown) {
  if (Platform.OS !== "web" || target == null || typeof target !== "object") return false;
  const node = target as { matches?: (selector: string) => boolean };
  return Boolean(node.matches?.(":focus-visible"));
}

function HeaderIconButton({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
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

function visibleChips(message: ChatMessage) {
  return (message.chips ?? []).filter((label) => {
    const value = label.trim();
    if (!value) return false;
    if (message.meal && CHANGE_MEAL_CHIP.test(value)) return false;
    if (COMPLETE_MEAL_CHIP.test(value) && message.meal?.type === "complete_meal") return false;
    return true;
  });
}

function latestUnansweredChipId(messages: ChatMessage[]) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role === "status") continue;
    if (message.role === "user") return undefined;
    if (message.role !== "assistant") continue;
    if (message.chipSelected) return undefined;
    if (visibleChips(message).length) return message.id;
    return undefined;
  }
  return undefined;
}

type ConversationScreenProps = {
  messages: ChatMessage[];
  phase: ConversationPhase;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (value: string, imageUris?: string[]) => boolean | void;
  onChip: (label: string) => void;
  onChangeMeal: () => void;
  onShareMeal: (messageId: string) => void;
  onToggleRecipe: (messageId: string) => void;
  onBack: () => void;
  onNewChat: () => void;
};

export default function ConversationScreen({
  messages,
  phase,
  draft,
  onDraftChange,
  onSend,
  onChip,
  onChangeMeal,
  onShareMeal,
  onToggleRecipe,
  onBack,
  onNewChat,
}: ConversationScreenProps) {
  const insets = useSafeAreaInsets();
  const threadRef = useRef<ElementRef<typeof ScrollView>>(null);
  const [viewerUri, setViewerUri] = useState<string | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [composerHeight, setComposerHeight] = useState(0);
  const unansweredChipId = latestUnansweredChipId(messages);
  const threadTopPad = headerHeight > 0 ? headerHeight : insets.top + HEADER_ROW_HEIGHT;

  useEffect(() => {
    threadRef.current?.scrollToEnd({ animated: true });
  }, [messages, phase]);

  function keepLatestMessageVisible() {
    threadRef.current?.scrollToEnd({ animated: true });
  }

  function handleHeaderLayout(event: LayoutChangeEvent) {
    const height = event.nativeEvent.layout.height;
    setHeaderHeight((current) => (Math.abs(current - height) > 0.5 ? height : current));
  }

  function handleComposerLayout(event: LayoutChangeEvent) {
    const height = event.nativeEvent.layout.height;
    setComposerHeight((current) => (Math.abs(current - height) > 0.5 ? height : current));
    keepLatestMessageVisible();
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        ref={threadRef}
        style={styles.thread}
        contentContainerStyle={[
          styles.threadContent,
          webContentColumn,
          { paddingTop: threadTopPad },
          composerHeight > 0 ? { paddingBottom: composerHeight + space[12] } : null,
        ]}
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        keyboardShouldPersistTaps="handled"
        alwaysBounceVertical
        bounces
        overScrollMode="always"
      >
        <View collapsable={false} style={styles.threadFill}>
        {messages.map((message) => {
          if (message.role === "user") {
            return (
              <View key={message.id} style={styles.turnUser}>
                {messageImageUris(message).length ? (
                  <View style={styles.userImages}>
                    {messageImageUris(message).map((uri, index) => (
                      <Pressable
                        key={`${uri}-${index}`}
                        accessibilityLabel="View photo"
                        onPress={() => setViewerUri(uri)}
                        style={styles.userImageHit}
                      >
                        <Image
                          source={{ uri }}
                          style={styles.userImage}
                          resizeMode="cover"
                          accessibilityIgnoresInvertColors
                        />
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {message.text ? (
                  <View style={styles.userBubble}>
                    <Text style={styles.userBubbleText}>{message.text}</Text>
                  </View>
                ) : null}
              </View>
            );
          }
          if (message.role === "status") {
            return (
              <View key={message.id} style={styles.status} accessibilityLiveRegion="polite">
                <Loader />
              </View>
            );
          }
          const chips = message.id === unansweredChipId ? visibleChips(message) : [];
          return (
            <View key={message.id} style={styles.aiTurn}>
              <Text style={styles.aiText}>{message.text}</Text>
              {message.meal ? (
                <RecommendationCard
                  meal={message.meal}
                  recipeOpen={Boolean(message.recipeOpen)}
                  onToggleRecipe={() => onToggleRecipe(message.id)}
                  onChangeMeal={onChangeMeal}
                  onShare={() => onShareMeal(message.id)}
                />
              ) : null}
              {chips.length ? (
                <View style={styles.chips}>
                  {chips.map((label) => (
                    <Pressable
                      key={label}
                      disabled={phase === "loading"}
                      onPress={() => onChip(label)}
                      style={styles.chip}
                    >
                      <Text style={styles.chipLabel}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
        </View>
      </ScrollView>
      <View
        pointerEvents="box-none"
        onLayout={handleHeaderLayout}
        style={styles.headerDock}
      >
        <View style={[styles.dockFrame, webContentColumn]}>
        <HeaderGlass />
        <View pointerEvents="box-none" style={{ paddingTop: insets.top }}>
          <View style={styles.header}>
            <HeaderIconButton label="Back" onPress={onBack}>
              <BackIcon />
            </HeaderIconButton>
            <HeaderIconButton
              label="New chat"
              onPress={() => {
                Keyboard.dismiss();
                setNewChatOpen(true);
              }}
            >
              <NewChatIcon />
            </HeaderIconButton>
          </View>
        </View>
        </View>
      </View>
      <View
        pointerEvents={Platform.OS === "web" ? "auto" : "box-none"}
        style={styles.composerDock}
      >
        <Composer
          tray
          value={draft}
          onChange={onDraftChange}
          onSubmit={onSend}
          onLayout={handleComposerLayout}
          placeholder="Ask Lumo"
        />
      </View>
      <ImageViewer uri={viewerUri} onClose={() => setViewerUri(null)} />
      <NewChatDrawer
        visible={newChatOpen}
        onCancel={() => setNewChatOpen(false)}
        onConfirm={onNewChat}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.surfaceBase,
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
    justifyContent: "space-between",
    height: HEADER_ROW_HEIGHT,
    padding: space[8],
  },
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
  thread: {
    flex: 1,
  },
  composerDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 2,
  },
  threadContent: {
    flexGrow: 1,
    paddingHorizontal: space[16],
    paddingVertical: space[12],
  },
  threadFill: {
    flexGrow: 1,
    justifyContent: "flex-end",
    gap: space[20],
  },
  turnUser: {
    width: "100%",
    alignItems: "flex-end",
    gap: space[8],
  },
  userImages: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: space[8],
    maxWidth: "80%",
  },
  userImageHit: {
    width: 64,
    height: 64,
  },
  userImage: {
    width: 64,
    height: 64,
    borderRadius: radius.xs,
    overflow: "hidden",
  },
  userBubble: {
    maxWidth: "80%",
    paddingVertical: space[8],
    paddingHorizontal: space[12],
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    borderBottomLeftRadius: radius.md,
    borderBottomRightRadius: radius.tail,
    backgroundColor: colors.userBubble,
  },
  userBubbleText: {
    color: colors.contentPrimary,
    fontSize: 16,
    lineHeight: 24,
  },
  aiTurn: {
    alignItems: "flex-start",
    gap: space[8],
    width: "100%",
  },
  aiText: {
    alignSelf: "stretch",
    color: colors.contentPrimary,
    fontSize: 16,
    lineHeight: 24,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space[8],
  },
  chip: {
    paddingVertical: 4,
    paddingHorizontal: space[8],
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.1)",
    borderRadius: radius.md,
    backgroundColor: "transparent",
  },
  chipSelected: {
    backgroundColor: colors.userBubble,
  },
  chipLabel: {
    color: colors.contentPrimary,
    fontSize: 14,
    lineHeight: 20,
  },
  status: {
    alignItems: "flex-start",
  },
});
