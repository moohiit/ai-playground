import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { showActions } from "../../lib/actions";
import { useAuth } from "../../lib/auth";
import { COACH_CHATS_PATH, toChatSummaries, type CoachChatSummary } from "../../lib/coachStream";
import { relativeTime } from "../../lib/dates";
import { haptic } from "../../lib/haptics";
import { MessagesSquare, SquarePen, Trash2 } from "../../lib/icons";
import { useTheme } from "../../lib/theme";
import { EmptyState } from "../EmptyState";
import { Glass, GlassButton } from "../glass";
import { SheetFrame } from "../screens/SheetFrame";
import { SkeletonList } from "../Skeleton";
import { SwipeRow } from "../SwipeRow";

/**
 * Saved coach chats in a glass sheet. Tap one to open it; swipe or
 * long-press to delete. "New chat" starts fresh.
 */
export function HistorySheet({
  visible,
  currentId,
  onOpen,
  onNew,
  onDeleted,
  onClose,
}: {
  visible: boolean;
  currentId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  /** A chat was deleted, so the screen can let go of it if it is open. */
  onDeleted: (id: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const { authFetch } = useAuth();
  const [chats, setChats] = useState<CoachChatSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await authFetch(COACH_CHATS_PATH);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? "Couldn't load your chats.");
      setChats(toChatSummaries(data?.chats));
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) && !/^fetch failed/i.test(e.message) ? e.message : "Couldn't load your chats. Check your connection.");
      setChats((c) => c ?? []);
    }
  }, [authFetch]);

  // Fresh each time it opens: the open chat may have a new title or reply.
  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  async function remove(chat: CoachChatSummary) {
    const before = chats;
    setChats((list) => (list ?? []).filter((c) => c._id !== chat._id));
    try {
      const res = await authFetch(`${COACH_CHATS_PATH}/${encodeURIComponent(chat._id)}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error ?? "Couldn't delete that chat.");
      }
      haptic.success();
      AccessibilityInfo.announceForAccessibility(`Deleted ${chat.title}`);
      onDeleted(chat._id);
    } catch (e) {
      haptic.warning();
      setChats(before);
      setError(e instanceof Error && !(e instanceof TypeError) && !/^fetch failed/i.test(e.message) ? e.message : "Couldn't delete that chat. Check your connection.");
    }
  }

  // The native action sheet presents over this sheet (an in-app dialog
  // couldn't on iOS), so it doubles as the delete confirmation.
  function confirmRemove(chat: CoachChatSummary) {
    showActions(chat.title, [{ label: "Delete chat", destructive: true, onPress: () => remove(chat) }], "This can't be undone.");
  }

  function open(id: string) {
    haptic.select();
    onOpen(id);
    onClose();
  }

  return (
    <SheetFrame visible={visible} title="Saved chats" onClose={onClose}>
      {/* Swipe gestures need their own root inside a Modal on Android. */}
      <GestureHandlerRootView style={{ gap: 12 }}>
        <GlassButton
          prominent
          size="lg"
          label="New chat"
          icon={<SquarePen size={18} color={theme.ink.onAccent} strokeWidth={2.25} />}
          onPress={() => {
            onNew();
            onClose();
          }}
        />

        {error ? (
          <View
            accessibilityLiveRegion="polite"
            style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 }}
          >
            <Text style={{ flex: 1, color: theme.money.owe, fontSize: 13 }}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                haptic.select();
                load();
              }}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }}
            >
              <Text style={{ color: theme.accent.violet, fontSize: 13, fontWeight: "700" }}>Try again</Text>
            </Pressable>
          </View>
        ) : null}

        {chats === null ? (
          <SkeletonList rows={4} header={false} />
        ) : chats.length === 0 ? (
          error ? null : (
            <EmptyState
              compact
              icon={MessagesSquare}
              title="No saved chats yet"
              text="Your conversations with the coach show up here."
            />
          )
        ) : (
          <View style={{ gap: 8 }}>
            {chats.map((c) => {
              const current = c._id === currentId;
              const when = c.updatedAt ? relativeTime(c.updatedAt) : "";
              return (
                <SwipeRow
                  key={c._id}
                  accessibilityLabel={`${c.title}${current ? ", open now" : ""}${when ? `, ${when}` : ""}${c.preview ? `. ${c.preview}` : ""}`}
                  accessibilityHint="Opens the chat"
                  onPress={() => open(c._id)}
                  rightActions={[{ label: "Delete", icon: Trash2, color: theme.money.owe, onPress: () => confirmRemove(c) }]}
                >
                  <Pressable onPress={() => open(c._id)} onLongPress={() => confirmRemove(c)}>
                    <Glass
                      radius={theme.radius.md}
                      tint={current ? `${theme.accent.violet}1f` : undefined}
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 12,
                        minHeight: 60,
                        justifyContent: "center",
                        borderWidth: current ? 1 : 0,
                        borderColor: current ? `${theme.accent.violet}55` : "transparent",
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                        <Text numberOfLines={1} style={{ flex: 1, color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
                          {c.title}
                        </Text>
                        {when ? <Text style={{ color: theme.ink.muted, fontSize: 11 }}>{when}</Text> : null}
                      </View>
                      {c.preview ? (
                        <Text numberOfLines={1} style={{ color: theme.ink.secondary, fontSize: 13, marginTop: 2 }}>
                          {c.preview}
                        </Text>
                      ) : null}
                    </Glass>
                  </Pressable>
                </SwipeRow>
              );
            })}
            <Text style={{ textAlign: "center", color: theme.ink.muted, fontSize: 11, paddingTop: 2 }}>
              Swipe or long-press a chat to delete it
            </Text>
          </View>
        )}
      </GestureHandlerRootView>
    </SheetFrame>
  );
}
