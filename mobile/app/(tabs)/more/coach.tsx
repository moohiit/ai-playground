import { useCallback, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import type { ScrollViewInstance } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useReducedMotion } from "react-native-reanimated";
import { AppBackground, BRAND_GRADIENT, Input } from "../../../components/ui";
import { tabBarClearance } from "../../../components/AddFab";
import { haptic } from "../../../lib/haptics";
import { useTheme } from "../../../lib/theme";
import {
  ArrowUp,
  ChevronRight,
  HandCoins,
  History,
  Repeat,
  Sparkles,
  Square,
  SquarePen,
  Target,
  UtensilsCrossed,
  type LucideIcon,
} from "../../../lib/icons";
import { COACH_MAX_MESSAGE } from "../../../lib/coachStream";
import { Glass } from "../../../components/glass";
import { EmptyState } from "../../../components/EmptyState";
import { Skeleton } from "../../../components/Skeleton";
import { ScreenHeader } from "../../../components/screens/ScreenHeader";
import { Tap } from "../../../components/Tap";
import { CoachMessage } from "../../../components/coach/CoachMessage";
import { HistorySheet } from "../../../components/coach/HistorySheet";
import { useCoachChat } from "../../../components/coach/useCoachChat";

const STARTERS: { icon: LucideIcon; text: string }[] = [
  { icon: UtensilsCrossed, text: "How much did I spend on food last month?" },
  { icon: HandCoins, text: "Who owes me the most?" },
  { icon: Target, text: "Set a ₹5,000 food budget" },
  { icon: Repeat, text: "Which subscriptions should I review?" },
];

export default function CoachScreen() {
  const theme = useTheme();
  const router = useRouter();
  const reduce = useReducedMotion();
  // Budgets, Goals, Recurring and Expenses reload when they come into focus,
  // so a confirmed action shows up there without anything extra here.
  const coach = useCoachChat();
  const [input, setInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  // The typing row sits at the bottom of the screen. On iOS the native tab bar
  // floats over the content, so the row has to clear it; with the keyboard up
  // the bar is covered and the row rests just above the keys. On Android the
  // screen already ends above the bar.
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const composerBottom = Platform.OS === "ios" && !keyboardOpen ? tabBarClearance(insets) + 8 : 10;
  // RN 0.88: ScrollView is a function component; its ref is the instance type.
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Follow the reply down unless the person has scrolled up to read.
  const stick = useRef(true);

  // "Ask coach" elsewhere opens this screen with ?q=…: a fresh chat with the
  // question in the box, not sent (as on the web).
  const params = useLocalSearchParams<{ q?: string | string[] }>();
  const q = Array.isArray(params.q) ? params.q[0] : params.q;
  // Opened with a question: the box takes focus so it can be checked and sent.
  const [focusOnOpen] = useState(() => typeof q === "string" && q.trim().length > 0);
  const { reset } = coach;
  useEffect(() => {
    if (typeof q !== "string" || !q.trim()) return;
    reset();
    stick.current = true;
    setInput(q.slice(0, COACH_MAX_MESSAGE));
    router.setParams({ q: undefined });
  }, [q, router, reset]);

  const toEnd = useCallback(
    (animated: boolean) => {
      if (stick.current) scrollRef.current?.scrollToEnd({ animated: animated && !reduce });
    },
    [reduce]
  );

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    stick.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 80;
  }

  function submit(text: string) {
    if (!coach.send(text)) return;
    setInput("");
    stick.current = true;
    setTimeout(() => toEnd(true), 50);
  }

  function startNew() {
    coach.reset();
    setInput("");
    stick.current = true;
  }

  const hasChat = coach.messages.length > 0 || !!coach.chatId;
  const canSend = !coach.streaming && !coach.loadingChat && input.trim().length > 0;
  let lastAssistant: string | null = null;
  for (let i = coach.messages.length - 1; i >= 0; i--) {
    if (coach.messages[i].role === "assistant") {
      lastAssistant = coach.messages[i].key;
      break;
    }
  }

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader
        title="Coach"
        icon={Sparkles}
        subtitle={coach.title || "Answers from your own numbers"}
        onBack={() => router.back()}
        right={
          <>
            <RoundButton icon={History} label="Saved chats" onPress={() => setHistoryOpen(true)} />
            {hasChat ? <RoundButton icon={SquarePen} label="New chat" onPress={startNew} /> : null}
          </>
        }
      />

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 80 : 0}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          keyboardShouldPersistTaps="handled"
          onScroll={onScroll}
          scrollEventThrottle={64}
          onContentSizeChange={() => toEnd(!coach.streaming)}
          onLayout={() => toEnd(false)}
        >
          {coach.loadingChat ? (
            <ChatSkeleton />
          ) : coach.messages.length === 0 ? (
            coach.error ? null : (
              <View style={{ gap: 10 }}>
                <EmptyState
                  icon={Sparkles}
                  title="Ask your money coach"
                  text="I can look up your spending, see who owes you, and set budgets or goals when you say so. I only use your own data."
                  tone={theme.accent.violet}
                />
                <Text
                  style={{
                    color: theme.ink.muted,
                    fontSize: 11,
                    fontWeight: "700",
                    letterSpacing: 0.9,
                    textTransform: "uppercase",
                    paddingHorizontal: 4,
                  }}
                >
                  Try one of these
                </Text>
                {STARTERS.map((s) => (
                  <Tap
                    key={s.text}
                    accessibilityRole="button"
                    accessibilityLabel={`Ask: ${s.text}`}
                    onPress={() => {
                      haptic.select();
                      submit(s.text);
                    }}
                    style={({ pressed }) => ({ transform: [{ scale: pressed && !reduce ? 0.98 : 1 }] })}
                  >
                    <Glass
                      radius={theme.radius.md}
                      style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 52 }}
                    >
                      <s.icon size={18} color={theme.accent.violet} strokeWidth={2} />
                      <Text style={{ flex: 1, color: theme.ink.primary, fontSize: 14, paddingVertical: 12 }}>{s.text}</Text>
                      <ChevronRight size={18} color={theme.ink.muted} strokeWidth={2} />
                    </Glass>
                  </Tap>
                ))}
              </View>
            )
          ) : (
            coach.messages.map((m) => (
              <CoachMessage
                key={m.key}
                message={m}
                latest={m.key === lastAssistant}
                busy={coach.streaming}
                actionRuns={coach.actionRuns}
                onConfirm={(a) => coach.confirmAction(m.key, a)}
                onDismiss={(a) => {
                  haptic.select();
                  coach.dismissAction(m.key, a);
                }}
                onOpen={(route) => router.push(route as never)}
                onFollowup={submit}
              />
            ))
          )}

          {coach.error ? (
            <View style={{ alignItems: "center", gap: 4, paddingVertical: 4 }}>
              <Text style={{ color: theme.money.owe, fontSize: 13, textAlign: "center" }}>{coach.error.message}</Text>
              {coach.error.retry ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    haptic.press();
                    stick.current = true;
                    coach.retry();
                  }}
                  style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: "center" }}
                >
                  <Text style={{ color: theme.accent.violet, fontSize: 14, fontWeight: "700" }}>Try again</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </ScrollView>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 12,
            paddingTop: 10,
            paddingBottom: composerBottom,
          }}
        >
          <Glass native radius={theme.radius.pill} style={{ flex: 1, minHeight: 46, paddingHorizontal: 16, justifyContent: "center" }}>
            <Input
              autoFocus={focusOnOpen}
              value={input}
              onChangeText={setInput}
              onSubmitEditing={() => submit(input)}
              submitBehavior="submit"
              placeholder="Ask your coach…"
              accessibilityLabel="Message to coach"
              editable={!coach.loadingChat}
              maxLength={COACH_MAX_MESSAGE}
              returnKeyType="send"
              className="py-2.5 text-[15px] text-zinc-100"
            />
          </Glass>
          {coach.streaming ? (
            <Tap
              accessibilityRole="button"
              accessibilityLabel="Stop reply"
              onPress={() => {
                haptic.press();
                coach.stop();
              }}
              style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
            >
              <Glass
                native
                interactive
                radius={23}
                style={{ width: 46, height: 46, alignItems: "center", justifyContent: "center" }}
              >
                <Square size={16} color={theme.ink.primary} fill={theme.ink.primary} strokeWidth={2} />
              </Glass>
            </Tap>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              accessibilityState={{ disabled: !canSend }}
              onPress={() => {
                haptic.press();
                submit(input);
              }}
              disabled={!canSend}
              style={{ width: 46, height: 46, borderRadius: 23, overflow: "hidden", opacity: canSend ? 1 : 0.45 }}
            >
              <LinearGradient
                colors={BRAND_GRADIENT}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}
              >
                <ArrowUp size={20} color={theme.ink.onAccent} strokeWidth={2.75} />
              </LinearGradient>
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>

      <HistorySheet
        visible={historyOpen}
        currentId={coach.chatId}
        onOpen={(id) => {
          stick.current = true;
          coach.open(id);
        }}
        onNew={startNew}
        onDeleted={(id) => {
          if (id === coach.chatId) coach.reset();
        }}
        onClose={() => setHistoryOpen(false)}
      />
    </SafeAreaView>
  );
}

/** A round glass header button holding one icon, with a full 44pt target. */
function RoundButton({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
    >
      <Glass native interactive radius={22} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
        <Icon size={20} color={theme.ink.primary} strokeWidth={2.25} />
      </Glass>
    </Tap>
  );
}

/** Placeholder bubbles while a saved chat loads. */
function ChatSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading chat" accessibilityState={{ busy: true }} style={{ gap: 12 }}>
      {(
        [
          ["flex-end", "45%"],
          ["flex-start", "75%"],
          ["flex-end", "35%"],
          ["flex-start", "65%"],
        ] as const
      ).map(([side, width], i) => (
        <View key={i} style={{ alignItems: side }}>
          <Skeleton width={width} height={44} radius={20} />
        </View>
      ))}
    </View>
  );
}
