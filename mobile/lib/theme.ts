/**
 * Liquid Glass design tokens (redesign, Dec 2026).
 *
 * One place for the colours, radii and motion the glass components share, so
 * screens stop hand-picking near-identical rgba values. The web client mirrors
 * these in tailwind.config.ts (`glass`, `aurora`) — keep the two in step.
 */
export const theme = {
  /** Deep near-black the aurora glows over. */
  bg: "#04050b",
  ink: {
    primary: "#f5f6fb",
    secondary: "#b4b8cc",
    muted: "#737891",
  },
  /** Fills and edges for glass where the native effect is not available. */
  glass: {
    fill: "rgba(255,255,255,0.06)",
    fillStrong: "rgba(255,255,255,0.10)",
    stroke: "rgba(255,255,255,0.13)",
    /** The bright rim along the top edge of a pane. */
    rim: "rgba(255,255,255,0.28)",
  },
  /** Aurora + accent palette, built around the brand indigo. */
  accent: {
    indigo: "#6366f1",
    violet: "#8b7cff",
    cyan: "#5ee7ff",
    pink: "#ff6bd6",
    mint: "#5cf2b5",
    amber: "#ffc46b",
    rose: "#ff6b8a",
  },
  /** Money semantics. */
  money: {
    owed: "#5cf2b5",
    owe: "#ff6b8a",
  },
  radius: { sm: 12, md: 18, lg: 24, xl: 30, pill: 999 },
  /** Spring used for press feedback across the app. */
  spring: { damping: 18, stiffness: 320, mass: 0.6 },
} as const;
