import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, {
  Circle,
  Line,
  Path,
  Polyline,
  Rect,
} from "react-native-svg";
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
// ── SVG icons ──────────────────────────────────────────────────────────────

function CoachIcon({ c }: { c: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
        stroke={c}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function GoalsIcon({ c }: { c: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={c} strokeWidth={1.8} />
      <Circle cx="12" cy="12" r="6" stroke={c} strokeWidth={1.8} />
      <Circle cx="12" cy="12" r="2" fill={c} />
    </Svg>
  );
}

function AccountsIcon({ c }: { c: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="5" width="20" height="14" rx="2" stroke={c} strokeWidth={1.8} />
      <Path d="M2 10h20" stroke={c} strokeWidth={1.8} strokeLinecap="round" />
      <Path d="M6 15h4" stroke={c} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

function RecurringIcon({ c }: { c: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path d="M17 2.1 21 6l-4 3.9" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M3 11V9a4 4 0 0 1 4-4h14" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M7 21.9 3 18l4-3.9" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M21 13v2a4 4 0 0 1-4 4H3" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ReportsIcon({ c }: { c: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Polyline points="14 2 14 8 20 8" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="8" y1="17" x2="8" y2="13" stroke={c} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1="12" y1="17" x2="12" y2="11" stroke={c} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1="16" y1="17" x2="16" y2="15" stroke={c} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

function WarrantyIcon({ c }: { c: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"
        stroke={c}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function NotesIcon({ c }: { c: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"
        stroke={c}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"
        stroke={c}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SettingsIcon({ c }: { c: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="3" stroke={c} strokeWidth={1.8} />
      <Path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
        stroke={c}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ── Menu items ─────────────────────────────────────────────────────────────

type Item = {
  Icon: (p: { c: string }) => React.ReactNode;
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
      { Icon: GoalsIcon, tone: "#5ee7ff", label: "Goals", sub: "Savings targets and how close you are", route: "/more/goals" },
      { Icon: AccountsIcon, tone: "#5cf2b5", label: "Accounts", sub: "Wallets, balances and transfers", route: "/more/accounts" },
      { Icon: RecurringIcon, tone: "#ffc46b", label: "Recurring", sub: "Rent, subscriptions and bills", route: "/more/recurring" },
      { Icon: ReportsIcon, tone: "#60a5fa", label: "Reports", sub: "Charts, trends and PDF export", route: "/more/reports" },
    ],
  },
  {
    title: "Helpers",
    items: [
      { Icon: CoachIcon, tone: "#8b7cff", label: "Coach", sub: "Ask anything about your spending", route: "/more/coach" },
      { Icon: NotesIcon, tone: "#ff6bd6", label: "Notes & To-dos", sub: "Money lent, promises and chores", route: "/more/notes" },
      { Icon: WarrantyIcon, tone: "#94a3b8", label: "Warranties", sub: "Return windows and warranty expiry", route: "/more/warranty" },
    ],
  },
  {
    title: "App",
    items: [
      { Icon: SettingsIcon, tone: "#b4b8cc", label: "Settings", sub: "Currency, UPI ID, App lock and account", route: "/more/settings" },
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

      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 40, gap: 10 }}>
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
              <Text style={{ color: theme.ink.muted, fontSize: 20 }}>›</Text>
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
                  <IconTile color={it.tone}>
                    <it.Icon c={it.tone} />
                  </IconTile>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: theme.ink.primary, fontSize: 16, fontWeight: "600" }}>{it.label}</Text>
                    <Text numberOfLines={1} style={{ color: theme.ink.secondary, fontSize: 12, marginTop: 1 }}>
                      {it.sub}
                    </Text>
                  </View>
                  <Text style={{ color: theme.ink.muted, fontSize: 20 }}>›</Text>
                </Tap>
              ))}
            </Glass>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
