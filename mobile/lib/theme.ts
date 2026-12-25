import { useColorScheme } from "react-native";
import type { BlurTint } from "expo-blur";

/**
 * Liquid Glass design tokens (redesign, Dec 2026).
 *
 * One place for the colours, radii and motion the glass components share, so
 * screens stop hand-picking near-identical rgba values. The web client mirrors
 * these in tailwind.config.ts (`glass`, `aurora`) — keep the two in step.
 *
 * The app follows the phone's light / dark setting. `theme` is the dark set
 * (what the app has always been) and stays a plain constant so module-level
 * uses keep working; anything that draws text or surfaces should read
 * `useTheme()`, which returns the same shape for the current scheme.
 * NativeWind classes (text-zinc-100, bg-zinc-950/60…) flip on their own —
 * see tailwind.config.js and global.css.
 */

export type ColorScheme = "light" | "dark";

type AuroraGlow = { readonly color: string; readonly opacity: number };

export type Theme = {
  readonly scheme: ColorScheme;
  /** The page colour the aurora glows over. */
  readonly bg: string;
  readonly ink: {
    readonly primary: string;
    readonly secondary: string;
    /** Small labels and hints; ≥ 3:1 on glass over the aurora. */
    readonly muted: string;
    /** Text on brand gradients and solid accent fills: white in both schemes. */
    readonly onAccent: string;
    /** Input hints. */
    readonly placeholder: string;
  };
  /** Fills and edges for glass where the native effect is not available. */
  readonly glass: {
    readonly fill: string;
    readonly fillStrong: string;
    readonly stroke: string;
    /** The bright rim along the top edge of a pane. */
    readonly rim: string;
    /** Light catching the top of a pane, fading down: three gradient stops. */
    readonly sheen: readonly [string, string, string];
    /** The lit segment / selected chip inside a glass control. */
    readonly selected: string;
    readonly selectedRim: string;
    /** expo-blur material for panes drawn with a blur (iOS before 26). */
    readonly blurTint: BlurTint;
    /** A near-opaque pane for dialogs where there is no real glass. */
    readonly sheet: string;
  };
  /** Aurora + accent palette, built around the brand indigo. */
  readonly accent: {
    readonly indigo: string;
    readonly violet: string;
    readonly cyan: string;
    readonly pink: string;
    readonly mint: string;
    readonly amber: string;
    readonly rose: string;
  };
  /** Money semantics. */
  readonly money: {
    readonly owed: string;
    readonly owe: string;
  };
  /** Primary-action gradient; white text on it is ≥ 4.5:1. */
  readonly brandGradient: readonly [string, string, string];
  /** The drifting glows behind every screen (components/ui.tsx AppBackground). */
  readonly aurora: {
    readonly indigo: AuroraGlow;
    readonly cyan: AuroraGlow;
    readonly pink: AuroraGlow;
    readonly violet: AuroraGlow;
    /** The lower half settles toward the page colour so long lists stay legible. */
    readonly settle: readonly [string, string];
  };
  /** Dims the screen behind dialogs and sheets. */
  readonly scrim: string;
  /** expo-status-bar `style`: the colour of the status bar's own text. */
  readonly statusBar: "light" | "dark";
  readonly radius: {
    readonly sm: number;
    readonly md: number;
    readonly lg: number;
    readonly xl: number;
    readonly pill: number;
  };
  /** Spring used for press feedback across the app. */
  readonly spring: { readonly damping: number; readonly stiffness: number; readonly mass: number };
};

const radius = { sm: 12, md: 18, lg: 24, xl: 30, pill: 999 } as const;
const spring = { damping: 18, stiffness: 320, mass: 0.6 } as const;

/** Dark: deep near-black under a bright aurora. */
export const theme = {
  scheme: "dark",
  bg: "#04050b",
  ink: {
    primary: "#f5f6fb",
    secondary: "#b4b8cc",
    // Was #737891: 2.3:1 on glass over the aurora's indigo glow.
    muted: "#9499b0",
    onAccent: "#ffffff",
    placeholder: "#e4e4e7",
  },
  glass: {
    fill: "rgba(255,255,255,0.06)",
    fillStrong: "rgba(255,255,255,0.10)",
    stroke: "rgba(255,255,255,0.13)",
    rim: "rgba(255,255,255,0.28)",
    sheen: ["rgba(255,255,255,0.14)", "rgba(255,255,255,0.02)", "rgba(255,255,255,0)"],
    selected: "rgba(255,255,255,0.16)",
    selectedRim: "rgba(255,255,255,0.28)",
    blurTint: "systemUltraThinMaterialDark",
    sheet: "rgba(14,15,28,0.94)",
  },
  accent: {
    indigo: "#6366f1",
    violet: "#8b7cff",
    cyan: "#5ee7ff",
    pink: "#ff6bd6",
    mint: "#5cf2b5",
    amber: "#ffc46b",
    rose: "#ff6b8a",
  },
  money: {
    owed: "#5cf2b5",
    owe: "#ff6b8a",
  },
  brandGradient: ["#6366f1", "#7c3aed", "#db2777"],
  aurora: {
    indigo: { color: "#6366f1", opacity: 0.42 },
    cyan: { color: "#5ee7ff", opacity: 0.18 },
    pink: { color: "#ff6bd6", opacity: 0.2 },
    violet: { color: "#8b7cff", opacity: 0.22 },
    settle: ["rgba(4,5,11,0)", "rgba(4,5,11,0.55)"],
  },
  scrim: "rgba(0,0,0,0.6)",
  statusBar: "light",
  radius,
  spring,
} as const satisfies Theme;

export const darkTheme: Theme = theme;

/**
 * Light: pale Liquid Glass for daytime — white frost over soft pastel washes,
 * near-black ink, and accents darkened until text in them passes 4.5:1 on
 * the page, frosted cards and accent washes.
 */
export const lightTheme: Theme = {
  scheme: "light",
  bg: "#f4f5fb",
  ink: {
    primary: "#12131d",
    secondary: "#3d4156",
    muted: "#555970",
    onAccent: "#ffffff",
    placeholder: "#62667d",
  },
  glass: {
    fill: "rgba(255,255,255,0.55)",
    fillStrong: "rgba(255,255,255,0.72)",
    stroke: "rgba(30,34,70,0.10)",
    rim: "rgba(255,255,255,0.95)",
    sheen: ["rgba(255,255,255,0.6)", "rgba(255,255,255,0.14)", "rgba(255,255,255,0)"],
    selected: "rgba(255,255,255,0.92)",
    selectedRim: "rgba(30,34,70,0.08)",
    blurTint: "systemUltraThinMaterialLight",
    sheet: "rgba(252,252,255,0.96)",
  },
  accent: {
    indigo: "#4f46e5",
    violet: "#6d28d9",
    cyan: "#0e7490",
    pink: "#be185d",
    mint: "#047857",
    amber: "#b45309",
    rose: "#be123c",
  },
  money: {
    owed: "#047857",
    owe: "#be123c",
  },
  brandGradient: ["#4f46e5", "#7c3aed", "#be185d"],
  aurora: {
    indigo: { color: "#818cf8", opacity: 0.22 },
    cyan: { color: "#67e8f9", opacity: 0.2 },
    pink: { color: "#f472b6", opacity: 0.14 },
    violet: { color: "#a78bfa", opacity: 0.18 },
    settle: ["rgba(244,245,251,0)", "rgba(244,245,251,0.6)"],
  },
  scrim: "rgba(18,19,40,0.32)",
  statusBar: "dark",
  radius,
  spring,
};

export function themeFor(scheme: ColorScheme): Theme {
  return scheme === "light" ? lightTheme : darkTheme;
}

/**
 * The scheme the phone is in. Anything but an explicit "dark" counts as
 * light — the same rule NativeWind uses, so `useTheme()` colours and
 * className colours always agree.
 */
export function useScheme(): ColorScheme {
  return useColorScheme() === "dark" ? "dark" : "light";
}

/** Design tokens for the phone's current appearance; re-renders when it changes. */
export function useTheme(): Theme {
  return themeFor(useScheme());
}
