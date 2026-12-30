import {
  CirclePlay,
  Database,
  FileSearch,
  FileUser,
  FlaskConical,
  GitFork,
  Globe,
  Mic,
  PenLine,
  ReceiptText,
  type LucideIcon,
} from "lucide-react";

/** The icon for each tool, by Lucide name. lib/projects.ts picks one per card. */
export const TOOL_ICONS = {
  "file-user": FileUser,
  database: Database,
  "receipt-text": ReceiptText,
  "pen-line": PenLine,
  "file-search": FileSearch,
  "circle-play": CirclePlay,
  "git-fork": GitFork,
  globe: Globe,
  mic: Mic,
  "flask-conical": FlaskConical,
} satisfies Record<string, LucideIcon>;

export type ToolIcon = keyof typeof TOOL_ICONS;

/** A shape of a 24×24 icon outline, drawn with a 2px round stroke. */
export type GlyphShape =
  | { path: string }
  | { circle: [cx: number, cy: number, r: number] }
  | { ellipse: [cx: number, cy: number, rx: number, ry: number] }
  | { rect: [x: number, y: number, w: number, h: number, r: number] };

/**
 * The same ten icons as outlines, so the home page's 3D scene can paint them
 * onto its tiles without rendering React into a canvas. Copied from Lucide
 * (lucide.dev, ISC licence); keep in step with TOOL_ICONS.
 */
export const TOOL_GLYPHS: Record<ToolIcon, GlyphShape[]> = {
  "file-user": [
    { path: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" },
    { path: "M14 2v5a1 1 0 0 0 1 1h5" },
    { path: "M16 22a4 4 0 0 0-8 0" },
    { circle: [12, 15, 3] },
  ],
  database: [
    { ellipse: [12, 5, 9, 3] },
    { path: "M3 5v14a9 3 0 0 0 18 0V5" },
    { path: "M3 12a9 3 0 0 0 18 0" },
  ],
  "receipt-text": [
    { path: "M13 16H8" },
    { path: "M14 8H8" },
    { path: "M16 12H8" },
    { path: "M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z" },
  ],
  "pen-line": [
    { path: "M13 21h8" },
    { path: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" },
  ],
  "file-search": [
    { path: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" },
    { path: "M14 2v5a1 1 0 0 0 1 1h5" },
    { circle: [11.5, 14.5, 2.5] },
    { path: "M13.3 16.3 15 18" },
  ],
  "circle-play": [
    { path: "M9 9.003a1 1 0 0 1 1.517-.859l4.997 2.997a1 1 0 0 1 0 1.718l-4.997 2.997A1 1 0 0 1 9 14.996z" },
    { circle: [12, 12, 10] },
  ],
  "git-fork": [
    { circle: [12, 18, 3] },
    { circle: [6, 6, 3] },
    { circle: [18, 6, 3] },
    { path: "M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9" },
    { path: "M12 12v3" },
  ],
  globe: [
    { circle: [12, 12, 10] },
    { path: "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" },
    { path: "M2 12h20" },
  ],
  mic: [
    { path: "M12 19v3" },
    { path: "M19 10v2a7 7 0 0 1-14 0v-2" },
    { rect: [9, 2, 6, 13, 3] },
  ],
  "flask-conical": [
    { path: "M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2" },
    { path: "M6.453 15h11.094" },
    { path: "M8.5 2h7" },
  ],
};

/** The four accent colours the tools take in turn, from the site's brand gradient. */
export const TOOL_TONES = ["#818cf8", "#c084fc", "#f472b6", "#22d3ee"] as const;

/** A tool's accent: the tones taken in turn, in TOOL_ICONS order, as on the 3D tiles. */
export function toolTone(icon: ToolIcon): string {
  const i = (Object.keys(TOOL_ICONS) as ToolIcon[]).indexOf(icon);
  return TOOL_TONES[Math.max(0, i) % TOOL_TONES.length];
}
