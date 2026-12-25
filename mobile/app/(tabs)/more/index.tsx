import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuth } from "../../../lib/auth";
import { AppBackground } from "../../../components/ui";

import { Glass } from "../../../components/glass";
import { Avatar } from "../../../components/Avatar";
import { IconTile } from "../../../components/screens/IconTile";
import { ScreenHeader, SectionLabel } from "../../../components/screens/ScreenHeader";
import { haptic } from "../../../lib/haptics";
import { theme, useTheme } from "../../../lib/theme";
import { Tap } from "../../../components/Tap";
import {
  ChartColumn,
  ChevronRight,
  NotebookPen,
  Repeat,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Wallet,
  type LucideIcon,
} from "../../../lib/icons";

// ── Menu items ─────────────────────────────────────────────────────────────

type Item = {
  icon: LucideIcon;
  tone: string;
  label: string;
  sub: string;
  route: string;
};

// Grouped the way people think about them: money tools, helpers, the app.
const SECTIONS: { title: string; items: Item[] }[] = [
  {
    title: "Money",
    items: [
      { icon: Target, tone: "#5ee7ff", label: "Goals", sub: "Savings targets and how close you are", route: "/more/goals" },
      { icon: Wallet, tone: "#5cf2b5", label: "Accounts", sub: "Wallets, balances and transfers", route: "/more/accounts" },
      { icon: Repeat, tone: "#ffc46b", label: "Recurring", sub: "Rent, subscriptions and bills", route: "/more/recurring" },
      { icon: ChartColumn, tone: "#60a5fa", label: "Reports", sub: "Charts, trends and PDF export", route: "/more/reports" },
    ],
  },
  {
    title: "Helpers",
    items: [
      { icon: Sparkles, tone: "#8b7cff", label: "Coach", sub: "Ask anything about your spending", route: "/more/coach" },
      { icon: NotebookPen, tone: "#ff6bd6", label: "Notes & To-dos", sub: "Money lent, promises and chores", route: "/more/notes" },
      { icon: ShieldCheck, tone: "#94a3b8", label: "Warranties", sub: "Return windows and warranty expiry", route: "/more/warranty" },
    ],
  },
  {
    title: "App",
    items: [
      { icon: Settings, tone: "#b4b8cc", label: "Settings", sub: "Currency, UPI ID, App lock and account", route: "/more/settings" },
    ],
  },
];

// ── Screen ─────────────────────────────────────────────────────────────────

export default function MoreScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const go = (route: string) => {
    haptic.select();
    router.push(route as never);
  };

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader title="More" subtitle="Tools, reports and settings" />

      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 132, gap: 10 }}>
        {user ? (
          <Tap
            accessibilityRole="button"
            accessibilityLabel={`Signed in as ${user.name}, ${user.email}`}
            accessibilityHint="Opens settings"
            onPress={() => go("/more/settings")}
            style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.98 : 1 }] })}
          >
            <Glass radius={theme.radius.lg} tint="rgba(139,124,255,0.10)" style={{ padding: 16, flexDirection: "row", alignItems: "center", gap: 14 }}>
              <Avatar name={user.name} seed={user.userId} size="lg" decorative />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 17, fontWeight: "700" }}>
                  {user.name}
                </Text>
                <Text numberOfLines={1} style={{ color: theme.ink.secondary, fontSize: 13, marginTop: 2 }}>
                  {user.email}
                </Text>
              </View>
              <ChevronRight size={20} color={theme.ink.muted} strokeWidth={2} />
            </Glass>
          </Tap>
        ) : null}

        {SECTIONS.map((section) => (
          <View key={section.title} style={{ gap: 6, marginTop: 8 }}>
            <SectionLabel>{section.title}</SectionLabel>
            <Glass radius={theme.radius.lg}>
              {section.items.map((it, i) => (
                <Tap
                  key={it.route}
                  accessibilityRole="button"
                  accessibilityLabel={`${it.label}. ${it.sub}`}
                  onPress={() => go(it.route)}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    minHeight: 68,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    backgroundColor: pressed ? "rgba(255,255,255,0.06)" : "transparent",
                    borderTopWidth: i > 0 ? StyleSheet.hairlineWidth : 0,
                    borderTopColor: theme.glass.stroke,
                  })}
                >
                  <IconTile color={it.tone} icon={it.icon} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: theme.ink.primary, fontSize: 16, fontWeight: "600" }}>{it.label}</Text>
                    <Text numberOfLines={1} style={{ color: theme.ink.secondary, fontSize: 12, marginTop: 1 }}>
                      {it.sub}
                    </Text>
                  </View>
                  <ChevronRight size={20} color={theme.ink.muted} strokeWidth={2} />
                </Tap>
              ))}
            </Glass>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
