import {
  CalendarCheck,
  ChartColumn,
  ReceiptText,
  WandSparkles,
  Zap,
  type LucideIcon,
} from "lucide-react";

/**
 * The "What's new" sheet's notes (WhatsNew.tsx shows them once per person
 * after a release). For the next release, change `release` and the items
 * here; nothing else needs to move. The app keeps its own copy in
 * mobile/lib/whatsNew.ts.
 */
export type WhatsNewItem = { icon: LucideIcon; title: string; text: string };

export type WhatsNewNotes = {
  /** Anyone who has seen this id is not shown the sheet again. */
  release: string;
  /** Four to six, most useful first. */
  items: readonly WhatsNewItem[];
  /** The main button: closes the sheet and opens this tab (a tab id in ExpenseApp.tsx). */
  action: { label: string; tab: string };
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
      // The app's note also mentions voice; the web has no mic button.
      text: "Groups and splits, several expenses at once, and pasted bank messages.",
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
  action: { label: "Try the coach", tab: "Coach" },
};
