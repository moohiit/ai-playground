import type { Href } from "expo-router";
import {
  CalendarCheck,
  ChartColumn,
  ReceiptText,
  WandSparkles,
  Zap,
  type LucideIcon,
} from "./icons";

/**
 * The "What's new" sheet's notes (components/WhatsNew.tsx shows them once
 * per person after an update). For the next release, change `release` and
 * the items here; nothing else needs to move. The web client keeps its own
 * copy in app/projects/expense-tracker/components/shell/releaseNotes.ts.
 */
export type WhatsNewItem = { icon: LucideIcon; title: string; text: string };

export type WhatsNewNotes = {
  /** Anyone who has seen this id is not shown the sheet again. */
  release: string;
  /** Four to six, most useful first. */
  items: readonly WhatsNewItem[];
  /** The main button: closes the sheet and opens this screen. */
  action: { label: string; href: Href };
};

export const WHATS_NEW: WhatsNewNotes = {
  release: "1.18",
  items: [
    {
      icon: ChartColumn,
      title: "Coach knows your numbers",
      text: "Ask about any shop, month, person or group.",
    },
    {
      icon: WandSparkles,
      title: "Coach can set things up",
      text: "Budgets, goals and bills, saved when you confirm.",
    },
    {
      icon: Zap,
      title: "Quick add understands more",
      text: "Groups and splits, several expenses at once, pasted bank messages, and your voice.",
    },
    {
      icon: ReceiptText,
      title: "Split a bill by item",
      text: "Scan it and tap who had what.",
    },
    {
      icon: CalendarCheck,
      title: "Weekly check-in",
      text: "A short note on Home about last week.",
    },
  ],
  action: { label: "Try the coach", href: "/more/coach" },
};
