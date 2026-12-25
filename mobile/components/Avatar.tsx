import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { avatarGradient } from "../lib/colors";
import { theme, useTheme } from "../lib/theme";

const SIZES = { xs: 22, sm: 28, md: 36, lg: 48, xl: 64 } as const;
export type AvatarSize = keyof typeof SIZES | number;

function px(size: AvatarSize): number {
  return typeof size === "number" ? size : SIZES[size];
}

/** "Mohit Patel" → "MP", "mohit" → "M", "mohit@x.in" → "M", "" → "?". */
export function initials(name: string): string {
  const words = name
    .replace(/@.*$/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  // Array.from keeps a leading emoji or accented letter in one piece.
  const first = Array.from(words[0])[0] ?? "";
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? "" : "";
  return (first + last).toUpperCase();
}

/**
 * Coloured initials in a gradient circle. The colour comes from `seed`
 * (pass a user id for an exact match) or else the name, so a person looks
 * the same on every screen. `guest` draws a dashed ring for someone without
 * an account.
 */
export function Avatar({
  name,
  seed,
  size = "md",
  guest,
  ring,
  decorative,
  style,
  accessibilityLabel,
}: {
  name: string;
  seed?: string;
  size?: AvatarSize;
  guest?: boolean;
  /** A solid outline, used by AvatarStack to separate overlapping faces. */
  ring?: string;
  /** Hidden from screen readers, e.g. when the name is printed beside it. */
  decorative?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Defaults to the name ("Asha (guest)" for guests). */
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const box = px(size);
  const [from, to] = avatarGradient(seed || name || "?");
  // A guest's face sits inside a dashed ring with a small gap.
  const inner = guest ? box - 6 : box;
  const ringWidth = ring ? Math.max(1.5, box / 18) : 0;

  const face = (
    <View
      style={{
        width: inner,
        height: inner,
        borderRadius: inner / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        opacity: guest ? 0.75 : 1,
      }}
    >
      <LinearGradient
        colors={[from, to]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* The glass rim: light along the top of the face. */}
      <LinearGradient
        colors={["rgba(255,255,255,0.32)", "rgba(255,255,255,0)"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 0.6 }}
        style={StyleSheet.absoluteFill}
      />
      <Text
        allowFontScaling={false}
        style={{
          color: "#ffffff",
          fontWeight: "800",
          fontSize: Math.round(inner * 0.38),
          letterSpacing: 0.3,
        }}
      >
        {initials(name)}
      </Text>
    </View>
  );

  return (
    <View
      accessible={!decorative}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? "no-hide-descendants" : "auto"}
      accessibilityRole={decorative ? undefined : "image"}
      accessibilityLabel={
        decorative ? undefined : (accessibilityLabel ?? (guest ? `${name} (guest)` : name))
      }
      style={[
        {
          width: box + ringWidth * 2,
          height: box + ringWidth * 2,
          borderRadius: (box + ringWidth * 2) / 2,
          alignItems: "center",
          justifyContent: "center",
        },
        ring ? { borderWidth: ringWidth, borderColor: ring } : null,
        style,
      ]}
    >
      {guest ? (
        <View
          style={{
            width: box,
            height: box,
            borderRadius: box / 2,
            borderWidth: 1.5,
            borderStyle: "dashed",
            borderColor: theme.ink.secondary,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {face}
        </View>
      ) : (
        face
      )}
    </View>
  );
}

export type AvatarPerson = { name: string; seed?: string; guest?: boolean };

/**
 * Overlapping avatars: the first `max` faces, then a "+k" bubble. Read by
 * screen readers as one line ("Asha, Ravi and 3 more").
 */
export function AvatarStack({
  people,
  max = 4,
  size = "sm",
  ring = "#0b0c18",
  style,
}: {
  people: readonly AvatarPerson[];
  max?: number;
  size?: AvatarSize;
  /** Outline colour between faces; match what the stack sits on. */
  ring?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const box = px(size);
  const shown = people.slice(0, Math.max(1, max));
  const extra = people.length - shown.length;
  const overlap = Math.round(box * 0.32);
  const ringWidth = Math.max(1.5, box / 18);
  const names = shown.map((p) => p.name);
  const label =
    extra > 0
      ? `${names.join(", ")} and ${extra} more`
      : names.length > 1
        ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
        : (names[0] ?? "");

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[{ flexDirection: "row", alignItems: "center" }, style]}
    >
      {shown.map((p, i) => (
        <Avatar
          key={`${p.seed ?? p.name}-${i}`}
          name={p.name}
          seed={p.seed}
          guest={p.guest}
          size={box}
          ring={ring}
          decorative
          style={{ marginLeft: i === 0 ? 0 : -overlap, zIndex: shown.length - i }}
        />
      ))}
      {extra > 0 ? (
        <View
          style={{
            marginLeft: -overlap,
            width: box + ringWidth * 2,
            height: box + ringWidth * 2,
            borderRadius: box,
            borderWidth: ringWidth,
            borderColor: ring,
            backgroundColor: "#1c1e2e",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            allowFontScaling={false}
            style={{ color: theme.ink.primary, fontWeight: "700", fontSize: Math.round(box * 0.34) }}
          >
            +{extra}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
