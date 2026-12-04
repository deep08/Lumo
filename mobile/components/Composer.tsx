import { useEffect, useRef, useState, type ElementRef } from "react";
import {
  Alert,
  Image,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
  type TextInputContentSizeChangeEvent,
  type ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import * as ImagePicker from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fonts, radius, space } from "../theme";
import { webContentColumn } from "../webContent";
import { bindWebGlass, supportsBackdropBlur, webGlassColors, webGlassStyle } from "../webGlass";
import { track } from "../conversation/analytics";
import { prepareWebImageFile } from "../conversation/api";
import { MAX_CHAT_IMAGES } from "../types";
import { AddIcon, CameraIcon, GalleryIcon, SendIcon } from "./Icons";

const LINE_HEIGHT = 24;
const MAX_CONTENT_HEIGHT = 144;
const CONTENT_PAD_Y = space[4];
const MAX_TEXT_HEIGHT = MAX_CONTENT_HEIGHT - CONTENT_PAD_Y * 2;
const GLASS_BLUR_INTENSITY = 24;
const MENU_GLASS_BLUR_INTENSITY = 20;
const BAR_BLUR_INTENSITY = 10;
const DISCLAIMER = "Lumo can make mistakes. Double-check important advice.";
const PICKER_DELAY = 300;
const IMAGE_LIMIT_MESSAGE = "You can attach up to 5 photos.";
const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  allowsEditing: false,
  quality: 0.7,
  preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

type ComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string, imageUris?: string[]) => boolean | void;
  placeholder?: string;
  tray?: boolean;
  reserveBottomSafeArea?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
};

function clampedTextHeight(height: number) {
  return Math.min(Math.max(Math.ceil(height), LINE_HEIGHT), MAX_TEXT_HEIGHT);
}

function bindBarBackdrop(node: unknown) {
  if (Platform.OS !== "web" || !node || !supportsBackdropBlur()) return;
  const filter = `blur(${BAR_BLUR_INTENSITY}px)`;
  const element = node as HTMLElement;
  element.style.backdropFilter = filter;
  element.style.setProperty("-webkit-backdrop-filter", filter);
}

function bindComposerGlass(node: unknown) {
  bindWebGlass(node, GLASS_BLUR_INTENSITY);
}

function bindMenuGlass(node: unknown) {
  bindWebGlass(node, MENU_GLASS_BLUR_INTENSITY);
}

function BarGlass() {
  // Shared glass adds saturate(180%), which turns the welcome peach into a hard-edged band.
  // Web keeps the 10px blur and drops only that extra saturation.
  const barFilter = Platform.OS === "web" ? `blur(${BAR_BLUR_INTENSITY}px)` : null;

  return (
    <>
      {Platform.OS === "ios" ? (
        <BlurView
          pointerEvents="none"
          tint="light"
          intensity={BAR_BLUR_INTENSITY}
          style={styles.barGlass}
        />
      ) : null}
      {barFilter && supportsBackdropBlur() ? (
        <View
          pointerEvents="none"
          ref={bindBarBackdrop}
          style={[
            styles.barGlass,
            { backgroundColor: "rgba(255,255,255,0)", backdropFilter: barFilter } as ViewStyle,
          ]}
        />
      ) : null}
      <View pointerEvents="none" style={[styles.barGlass, styles.barGradient]} />
    </>
  );
}

function ComposerGlass() {
  const clip =
    Platform.OS === "web"
      ? ({ clipPath: `inset(0 round ${radius.md}px)` } as ViewStyle)
      : null;
  return (
    <>
      {Platform.OS === "ios" ? (
        <BlurView
          pointerEvents="none"
          tint="light"
          intensity={GLASS_BLUR_INTENSITY}
          style={styles.glassBlur}
        />
      ) : null}
      <View
        pointerEvents="none"
        ref={bindComposerGlass}
        style={[styles.glassFill, clip, webGlassStyle(GLASS_BLUR_INTENSITY, webGlassColors.composer)]}
      />
    </>
  );
}

function MenuGlass() {
  const clip =
    Platform.OS === "web"
      ? ({ clipPath: `inset(0 round ${radius.sm}px)` } as ViewStyle)
      : null;
  return (
    <>
      {Platform.OS === "ios" ? (
        <BlurView
          pointerEvents="none"
          tint="light"
          intensity={MENU_GLASS_BLUR_INTENSITY}
          style={styles.menuGlassBlur}
        />
      ) : null}
      <View
        pointerEvents="none"
        ref={bindMenuGlass}
        style={[styles.menuGlassFill, clip, webGlassStyle(MENU_GLASS_BLUR_INTENSITY, webGlassColors.menu)]}
      />
    </>
  );
}

export default function Composer({
  value,
  onChange,
  onSubmit,
  placeholder = "Ask Lumo",
  tray = false,
  reserveBottomSafeArea = true,
  onLayout,
}: ComposerProps) {
  const insets = useSafeAreaInsets();
  const inputFocusAt = useRef(0);
  const pendingMenuOpen = useRef(false);
  const contentScrollRef = useRef<ElementRef<typeof ScrollView>>(null);
  const inputRef = useRef<ElementRef<typeof TextInput>>(null);
  const composerRef = useRef<ElementRef<typeof View>>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(Keyboard.isVisible());
  const [menuOpen, setMenuOpen] = useState(false);
  const [imageUris, setImageUris] = useState<string[]>([]);
  const imageCountRef = useRef(0);
  imageCountRef.current = imageUris.length;
  const [expanded, setExpanded] = useState(false);
  const [measureWidth, setMeasureWidth] = useState(0);
  const [expandedTextWidth, setExpandedTextWidth] = useState(0);
  const [inputHeight, setInputHeight] = useState(LINE_HEIGHT);
  const [scrollable, setScrollable] = useState(false);
  const hasImages = imageUris.length > 0;
  const canSend = value.trim().length > 0 || hasImages;
  const stacked = expanded || hasImages;
  const contentPad = stacked && !hasImages;
  const bottomInset = reserveBottomSafeArea && !keyboardVisible ? insets.bottom : 0;

  useEffect(() => {
    mountedRef.current = true;
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => {
        setKeyboardVisible(true);
        if (!pendingMenuOpen.current) setMenuOpen(false);
      },
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => {
        setKeyboardVisible(false);
        if (!pendingMenuOpen.current) return;
        pendingMenuOpen.current = false;
        setMenuOpen(true);
      },
    );
    const viewport = Platform.OS === "web" ? window.visualViewport : null;
    function syncWebKeyboard() {
      if (!viewport) return;
      setKeyboardVisible(window.innerHeight - viewport.height > 80);
    }
    viewport?.addEventListener("resize", syncWebKeyboard);
    return () => {
      mountedRef.current = false;
      show.remove();
      hide.remove();
      viewport?.removeEventListener("resize", syncWebKeyboard);
      webFileInputRef.current?.remove();
    };
  }, []);

  useEffect(() => {
    if (value !== "") return;
    setExpanded(false);
    setInputHeight(LINE_HEIGHT);
    setScrollable(false);
  }, [value]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const composer = composerRef.current as unknown as HTMLElement | null;
    if (!composer) return;
    function syncChrome(event: FocusEvent) {
      const input = inputRef.current as unknown as HTMLTextAreaElement | null;
      if (input) input.style.outline = "none";
      const next = event.type === "focusout" ? event.relatedTarget : event.target;
      composer!.style.borderColor = next === input ? colors.borderSubtle : "";
    }
    composer.addEventListener("focusin", syncChrome);
    composer.addEventListener("focusout", syncChrome);
    return () => {
      composer.removeEventListener("focusin", syncChrome);
      composer.removeEventListener("focusout", syncChrome);
    };
  }, []);

  function webInputNode() {
    return inputRef.current as unknown as HTMLTextAreaElement | null;
  }

  function handleWebComposerMouseDown(event: { target?: unknown }) {
    const target = event.target as {
      closest?: (selector: string) => unknown;
      tagName?: string;
    } | null;
    if (!target || target.tagName === "TEXTAREA") return;
    if (
      typeof target.closest === "function" &&
      target.closest(
        "[aria-label='Add'], [aria-label='Send message'], [aria-label='Remove photo'], [aria-label='Take a photo'], [aria-label='Choose from gallery'], [aria-label='Dismiss menu']",
      )
    ) {
      return;
    }
    inputRef.current?.focus();
  }

  function handleSubmit() {
    if (!canSend) return;
    const accepted = onSubmit(value, imageUris);
    if (accepted === false) return;
    setImageUris([]);
  }

  function closeMenu() {
    pendingMenuOpen.current = false;
    setMenuOpen(false);
  }

  function handleAddPress() {
    if (Date.now() - inputFocusAt.current < 500) return;
    if (menuOpen || pendingMenuOpen.current) {
      closeMenu();
      return;
    }
    if (Keyboard.isVisible()) {
      pendingMenuOpen.current = true;
      Keyboard.dismiss();
      return;
    }
    setMenuOpen(true);
  }

  function handleInputFocus() {
    inputFocusAt.current = Date.now();
    if (Platform.OS === "web") {
      const node = webInputNode();
      if (node) node.style.outline = "none";
    }
    closeMenu();
  }

  function handleFieldLayout(event: LayoutChangeEvent) {
    if (Platform.OS === "web" && stacked && !hasImages) {
      const width = event.nativeEvent.layout.width - space[8] * 2;
      if (width > 0 && Math.abs(width - expandedTextWidth) > 0.5) setExpandedTextWidth(width);
    }
    if (stacked) return;
    const width = event.nativeEvent.layout.width;
    if (width <= 0) return;
    if (Math.abs(width - measureWidth) > 0.5) setMeasureWidth(width);
  }

  function handleMeasureLayout(event: LayoutChangeEvent) {
    const height = event.nativeEvent.layout.height;
    if (value === "") {
      setExpanded(false);
      setInputHeight(LINE_HEIGHT);
      setScrollable(false);
      return;
    }
    const needsRoom = value.includes("\n") || height > LINE_HEIGHT + 1;
    setExpanded(needsRoom);
    if (!needsRoom) {
      setInputHeight(LINE_HEIGHT);
      setScrollable(false);
      return;
    }
    if (Platform.OS === "web" && !hasImages) return;
    if (hasImages) {
      setInputHeight(Math.max(Math.ceil(height), LINE_HEIGHT));
      setScrollable(false);
      return;
    }
    setInputHeight(clampedTextHeight(height));
    setScrollable(height > MAX_TEXT_HEIGHT + 0.5);
  }

  function handleExpandedMeasureLayout(event: LayoutChangeEvent) {
    const height = event.nativeEvent.layout.height;
    setInputHeight(clampedTextHeight(height));
    setScrollable(height > MAX_TEXT_HEIGHT + 0.5);
  }

  function handleContentSizeChange(event: TextInputContentSizeChangeEvent) {
    if (!expanded || (Platform.OS === "web" && !hasImages)) return;
    const height = event.nativeEvent.contentSize.height;
    if (hasImages) {
      setInputHeight(Math.max(Math.ceil(height), LINE_HEIGHT));
      setScrollable(false);
      return;
    }
    setInputHeight(clampedTextHeight(height));
    setScrollable(height > MAX_TEXT_HEIGHT + 0.5);
  }

  function dismissMenuAndKeyboard() {
    closeMenu();
    Keyboard.dismiss();
  }

  const webFileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  function pickAfterClose(picker: () => Promise<void>) {
    closeMenu();
    setTimeout(() => {
      void picker();
    }, PICKER_DELAY);
  }

  function showImageLimit() {
    Alert.alert(IMAGE_LIMIT_MESSAGE);
  }

  function attachPickedUris(picked: string[], source: "camera" | "library") {
    if (!picked.length) return;
    const room = MAX_CHAT_IMAGES - imageCountRef.current;
    if (room <= 0) {
      showImageLimit();
      return;
    }
    const accepted = picked.slice(0, room);
    if (picked.length > room) showImageLimit();
    setImageUris((current) => {
      const space = MAX_CHAT_IMAGES - current.length;
      if (space <= 0) return current;
      return [...current, ...accepted.slice(0, space)];
    });
    track("photo_attached", { source, accepted_count: accepted.length });
  }

  async function applyPickerResult(
    result: ImagePicker.ImagePickerResult,
    source: "camera" | "library",
  ) {
    if (result.canceled) return;
    const picked = (result.assets ?? []).map((asset) => asset.uri).filter(Boolean);
    attachPickedUris(picked, source);
  }

  function openWebPicker(source: "camera" | "library") {
    if (imageCountRef.current >= MAX_CHAT_IMAGES) {
      closeMenu();
      showImageLimit();
      return;
    }
    if (typeof document === "undefined") {
      closeMenu();
      return;
    }
    webFileInputRef.current?.remove();
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (source === "camera") {
      input.setAttribute("capture", "environment");
    } else if (MAX_CHAT_IMAGES - imageCountRef.current > 1) {
      input.multiple = true;
    }
    input.style.position = "fixed";
    input.style.top = "-9999px";
    input.style.left = "-9999px";
    input.style.opacity = "0";
    const cleanup = () => {
      input.remove();
      if (webFileInputRef.current === input) webFileInputRef.current = null;
    };
    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []);
      cleanup();
      void (async () => {
        if (!files.length) return;
        const room = MAX_CHAT_IMAGES - imageCountRef.current;
        if (room <= 0) {
          showImageLimit();
          return;
        }
        const selected = files.slice(0, room);
        const overflow = files.length > room;
        const prepared: string[] = [];
        for (const file of selected) {
          const uri = await prepareWebImageFile(file);
          if (uri) prepared.push(uri);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        if (!mountedRef.current) {
          for (const uri of prepared) {
            if (uri.startsWith("blob:")) URL.revokeObjectURL(uri);
          }
          return;
        }
        if (overflow) showImageLimit();
        if (prepared.length) attachPickedUris(prepared, source);
      })();
    });
    input.addEventListener("cancel", cleanup);
    document.body.appendChild(input);
    webFileInputRef.current = input;
    input.click();
    closeMenu();
  }

  function handleMenuPick(source: "camera" | "library") {
    if (Platform.OS === "web") {
      openWebPicker(source);
      return;
    }
    pickAfterClose(source === "camera" ? openCamera : openLibrary);
  }

  async function openCamera() {
    if (imageUris.length >= MAX_CHAT_IMAGES) {
      showImageLimit();
      return;
    }
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return;
      const result = await ImagePicker.launchCameraAsync({
        ...PICKER_OPTIONS,
        allowsMultipleSelection: false,
      });
      await applyPickerResult(result, "camera");
    } catch {
      return;
    }
  }

  async function openLibrary() {
    if (imageUris.length >= MAX_CHAT_IMAGES) {
      showImageLimit();
      return;
    }
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) return;
      const remaining = MAX_CHAT_IMAGES - imageUris.length;
      const result = await ImagePicker.launchImageLibraryAsync({
        ...PICKER_OPTIONS,
        allowsMultipleSelection: true,
        selectionLimit: remaining,
      });
      await applyPickerResult(result, "library");
    } catch {
      return;
    }
  }

  const webStableLayout = Platform.OS === "web" && !hasImages;

  const addButton = (
    <Pressable
      accessibilityLabel="Add"
      onPress={handleAddPress}
      style={({ pressed }) => [
        styles.add,
        stacked && styles.addExpanded,
        webStableLayout && (stacked ? styles.webAddStacked : styles.webAddSingle),
        pressed && styles.addPressed,
      ]}
    >
      <AddIcon />
    </Pressable>
  );

  const imagePreview = hasImages ? (
    <View style={styles.preview}>
      <ScrollView
        horizontal
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        style={styles.thumbRow}
        contentContainerStyle={styles.thumbRowContent}
      >
        {imageUris.map((uri, index) => (
          <View key={`${uri}-${index}`} style={styles.thumbWrap}>
            <Image source={{ uri }} style={styles.thumb} />
            <Pressable
              accessibilityLabel="Remove photo"
              hitSlop={8}
              onPress={() => {
                if (Platform.OS === "web" && uri.startsWith("blob:")) {
                  URL.revokeObjectURL(uri);
                }
                setImageUris((current) => current.filter((_, item) => item !== index));
              }}
              style={styles.remove}
            >
              <Text style={styles.removeMark}>×</Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </View>
  ) : null;

  const sendButton = (
    <Pressable
      accessibilityLabel="Send message"
      disabled={!canSend}
      onPress={handleSubmit}
      style={[
        styles.send,
        stacked && styles.sendExpanded,
        webStableLayout && (stacked ? styles.webSendStacked : styles.webSendSingle),
        !canSend && styles.sendDisabled,
      ]}
    >
      <SendIcon disabled={!canSend} />
    </Pressable>
  );

  const fieldHeight = expanded ? inputHeight : LINE_HEIGHT;
  const field = (
    <View
      key="composer-field"
      onLayout={handleFieldLayout}
      style={[
        styles.field,
        stacked && styles.fieldExpanded,
        webStableLayout && (stacked ? styles.webFieldStacked : styles.webFieldSingle),
        contentPad && styles.contentPad,
        contentPad ? { maxHeight: MAX_CONTENT_HEIGHT } : null,
        { height: contentPad ? fieldHeight + CONTENT_PAD_Y * 2 : fieldHeight },
      ]}
    >
      <TextInput
        ref={inputRef}
        multiline
        scrollEnabled={scrollable}
        value={value}
        onChangeText={onChange}
        onFocus={handleInputFocus}
        onSubmitEditing={handleSubmit}
        onContentSizeChange={webStableLayout ? undefined : handleContentSizeChange}
        placeholder={placeholder}
        placeholderTextColor={colors.contentTertiary}
        accessibilityLabel={placeholder}
        selectionColor={colors.contentOnBrand}
        returnKeyType="send"
        submitBehavior="blurAndSubmit"
        underlineColorAndroid="transparent"
        {...(Platform.OS === "web" ? { pointerEvents: "auto" as const } : null)}
        style={[
          styles.input,
          { height: fieldHeight },
          Platform.OS === "web" && !scrollable ? styles.webInputClip : null,
        ]}
      />
    </View>
  );

  return (
    <View
      onLayout={onLayout}
      style={[
        styles.bar,
        tray && styles.barTray,
        { paddingBottom: space[12] + bottomInset },
        Platform.OS === "web" ? styles.webHitTarget : null,
      ]}
    >
      <BarGlass />
      {menuOpen ? (
        <Pressable
          accessibilityLabel="Dismiss menu"
          onPress={dismissMenuAndKeyboard}
          style={[styles.screenDismiss, Platform.OS === "web" ? styles.webDismiss : null]}
        />
      ) : null}
      <View style={[styles.barContent, webContentColumn]}>
      <View style={[styles.composerWrap, Platform.OS === "web" ? styles.webHitTarget : null]}>
        {menuOpen ? (
          <View style={[styles.menu, Platform.OS === "web" ? styles.webMenu : null]}>
            <View style={styles.menuSurface}>
              <MenuGlass />
              <Pressable
                accessibilityLabel="Take a photo"
                onPress={() => handleMenuPick("camera")}
                style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
              >
                <CameraIcon />
                <Text style={styles.menuLabel}>Take a photo</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Choose from gallery"
                onPress={() => handleMenuPick("library")}
                style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
              >
                <GalleryIcon />
                <Text style={styles.menuLabel}>Choose from gallery</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {measureWidth > 0 ? (
          <Text
            pointerEvents="none"
            onLayout={handleMeasureLayout}
            {...(Platform.OS === "web"
              ? { accessible: false as const, accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" as const }
              : null)}
            style={[styles.measure, { width: measureWidth }]}
          >
            {value === "" ? " " : value}
          </Text>
        ) : null}
        {Platform.OS === "web" && expanded && !hasImages && expandedTextWidth > 0 ? (
          <Text
            pointerEvents="none"
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onLayout={handleExpandedMeasureLayout}
            style={[styles.measure, { width: expandedTextWidth }]}
          >
            {value === "" ? " " : value}
          </Text>
        ) : null}
        <View style={styles.composerShadow}>
          <View
            ref={composerRef}
            style={[
              styles.composer,
              webStableLayout ? styles.webComposerStable : stacked && styles.composerExpanded,
              hasImages && styles.composerWithImage,
            ]}
            {...(Platform.OS === "web" ? { onMouseDown: handleWebComposerMouseDown } : null)}
          >
            <ComposerGlass />
            {webStableLayout ? (
              <>
                {field}
                {addButton}
                {sendButton}
              </>
            ) : (
              <>
                {stacked ? null : addButton}
                {hasImages ? (
                  <View style={styles.contentFrame}>
                    <ScrollView
                      ref={contentScrollRef}
                      style={styles.combinedScroll}
                      keyboardShouldPersistTaps="handled"
                      nestedScrollEnabled
                      showsVerticalScrollIndicator={false}
                      onContentSizeChange={() => {
                        contentScrollRef.current?.scrollToEnd({ animated: false });
                      }}
                    >
                      {imagePreview}
                      {field}
                    </ScrollView>
                  </View>
                ) : (
                  field
                )}
                {stacked ? (
                  <View style={styles.actionRow}>
                    {addButton}
                    {sendButton}
                  </View>
                ) : (
                  sendButton
                )}
              </>
            )}
          </View>
        </View>
      </View>
      {keyboardVisible ? null : (
        <Text style={styles.disclaimer}>{DISCLAIMER}</Text>
      )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingTop: space[12],
    overflow: "visible",
    zIndex: 2,
    pointerEvents: "box-none",
  },
  barContent: {
    width: "100%",
    paddingHorizontal: space[16],
    zIndex: 2,
    pointerEvents: "box-none",
  },
  barGlass: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  barGradient: {
    backgroundImage: "linear-gradient(to bottom, rgba(255,255,255,0), rgba(255,255,255,0.06))",
  },
  disclaimer: {
    marginTop: space[8],
    paddingHorizontal: space[8],
    textAlign: "center",
    color: colors.contentTertiary,
    fontFamily: fonts.nunito,
    fontSize: 12,
    lineHeight: 16,
  },
  screenDismiss: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: "100%",
    height: 8000,
    zIndex: 1,
  },
  composerWrap: {
    position: "relative",
    zIndex: 2,
    overflow: "visible",
    pointerEvents: "box-none",
  },
  barTray: {
    backgroundColor: "transparent",
  },
  preview: {
    alignItems: "flex-start",
    alignSelf: "stretch",
    paddingBottom: space[8],
  },
  thumbRow: {
    flexGrow: 0,
  },
  thumbRowContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[8],
  },
  thumbWrap: {
    width: 75,
    height: 73,
    overflow: "visible",
  },
  thumb: {
    position: "absolute",
    left: 0,
    top: 4,
    width: 69,
    height: 69,
    borderRadius: radius.xs,
    overflow: "hidden",
  },
  remove: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceDefault,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.contentSecondary,
    borderRadius: radius.pill,
  },
  removeMark: {
    color: colors.contentSecondary,
    fontSize: 13,
    lineHeight: 14,
    fontWeight: "600",
    marginTop: -1,
  },
  composerShadow: {
    borderRadius: radius.md,
    shadowColor: "#000",
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
  },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: space[4],
    paddingHorizontal: space[8],
    overflow: "hidden",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.borderDefault,
    borderRadius: radius.md,
    shadowColor: "#000",
    shadowOffset: { width: -4, height: -4 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 2,
  },
  glassBlur: {
    position: "absolute",
    top: -1,
    right: -1,
    bottom: -1,
    left: -1,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  glassFill: {
    position: "absolute",
    top: -1,
    right: -1,
    bottom: -1,
    left: -1,
    backgroundColor: colors.composerGlass,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  composerExpanded: {
    flexDirection: "column",
    alignItems: "stretch",
  },
  webComposerStable: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
  },
  webFieldSingle: {
    order: 2,
  } as ViewStyle,
  webFieldStacked: {
    order: 1,
    flexBasis: "100%",
  } as ViewStyle,
  webAddSingle: {
    order: 1,
  } as ViewStyle,
  webAddStacked: {
    order: 2,
    marginRight: "auto",
    marginVertical: 2,
  } as ViewStyle,
  webSendSingle: {
    order: 3,
  } as ViewStyle,
  webSendStacked: {
    order: 3,
    marginVertical: 2,
  } as ViewStyle,
  composerWithImage: {
    overflow: "visible",
  },
  contentFrame: {
    maxHeight: MAX_CONTENT_HEIGHT,
    paddingVertical: space[4],
    paddingHorizontal: space[8],
    alignSelf: "stretch",
    width: "100%",
    flexGrow: 0,
    overflow: "hidden",
  },
  contentPad: {
    paddingVertical: space[4],
    paddingHorizontal: space[8],
  },
  combinedScroll: {
    maxHeight: MAX_TEXT_HEIGHT,
    alignSelf: "stretch",
    width: "100%",
    flexGrow: 0,
  },
  field: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    justifyContent: "center",
  },
  fieldExpanded: {
    flex: 0,
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: "auto",
    width: "100%",
    alignSelf: "stretch",
  },
  measure: {
    position: "absolute",
    left: -4096,
    top: 0,
    color: colors.contentPrimary,
    fontSize: 16,
    fontWeight: "400",
    lineHeight: LINE_HEIGHT,
    includeFontPadding: false,
  },
  webHitTarget: {
    pointerEvents: "auto",
  },
  webInputClip: {
    overflow: "hidden",
  },
  webDismiss: {
    pointerEvents: "auto",
    backgroundColor: "rgba(0, 0, 0, 0.001)",
  },
  webMenu: {
    zIndex: 4,
  },
  input: {
    width: "100%",
    margin: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    backgroundColor: "transparent",
    color: colors.contentPrimary,
    fontSize: 16,
    fontWeight: "400",
    lineHeight: LINE_HEIGHT,
    textAlignVertical: "top",
    includeFontPadding: false,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    alignSelf: "stretch",
    height: 44,
  },
  add: {
    flexShrink: 0,
    padding: space[8],
    marginRight: space[4],
    borderRadius: radius.sm,
  },
  addExpanded: {
    marginRight: 0,
  },
  addPressed: {
    backgroundColor: colors.surfaceBase,
  },
  send: {
    flexShrink: 0,
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.buttonPrimary,
    borderRadius: radius.pill,
    marginLeft: space[12],
  },
  sendExpanded: {
    marginLeft: 0,
  },
  sendDisabled: {
    backgroundColor: colors.buttonDisabled,
  },
  menu: {
    position: "absolute",
    left: -4,
    bottom: "100%",
    zIndex: 3,
    width: 176,
    marginBottom: 6,
    borderRadius: radius.sm,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 3,
  },
  menuSurface: {
    width: 176,
    padding: space[8],
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    overflow: "hidden",
  },
  menuGlassBlur: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radius.sm,
  },
  menuGlassFill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.glassFill,
    borderRadius: radius.sm,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[8],
    alignSelf: "stretch",
    height: 40,
    padding: space[8],
    borderRadius: radius.md,
  },
  menuItemPressed: {
    backgroundColor: colors.surfaceElevated,
  },
  menuLabel: {
    color: colors.contentSecondary,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 16,
  },
});
