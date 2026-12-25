import { cn } from "../../../../lib/utils";

export type AvatarSize = "xs" | "sm" | "md" | "lg";

const SIZE: Record<AvatarSize, string> = {
  xs: "h-5 w-5 text-[9px]",
  sm: "h-7 w-7 text-[11px]",
  md: "h-9 w-9 text-[13px]",
  lg: "h-12 w-12 text-[17px]",
};

// Overlap per size for AvatarStack.
const OVERLAP: Record<AvatarSize, string> = {
  xs: "-ml-1.5",
  sm: "-ml-2",
  md: "-ml-2.5",
  lg: "-ml-3.5",
};

// Bright enough for white initials to stay readable on every pair.
const GRADIENTS: [string, string][] = [
  ["#6366f1", "#a855f7"],
  ["#8b5cf6", "#ec4899"],
  ["#ec4899", "#f97316"],
  ["#0ea5e9", "#6366f1"],
  ["#14b8a6", "#0ea5e9"],
  ["#10b981", "#0d9488"],
  ["#f59e0b", "#ef4444"],
  ["#e11d48", "#9333ea"],
  ["#06b6d4", "#3b82f6"],
  ["#d946ef", "#7c3aed"],
  ["#22c55e", "#0891b2"],
  ["#f43f5e", "#f59e0b"],
];

function hash(seed: string): number {
  // FNV-1a: spreads similar names ("Amit", "Anil") across the palette.
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The two-stop gradient a name or id always gets. */
export function avatarGradient(seed: string): [string, string] {
  return GRADIENTS[hash(seed || "?") % GRADIENTS.length];
}

/** "Mohit Patel" → "MP", "shreenath" → "S", "riya@x.in" → "R". */
export function initials(name: string): string {
  const local = name.includes("@") ? name.split("@")[0] : name;
  const words = local
    .replace(/[._\-+]+/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (words.length === 0) return "?";
  const first = Array.from(words[0])[0] ?? "";
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? "" : "";
  return (first + last).toUpperCase();
}

export type AvatarPerson = {
  name: string;
  /** Preferred colour seed: stays the same if the person is renamed. */
  id?: string;
  guest?: boolean;
};

/**
 * Coloured initials in a gradient circle. Guests (no account) get a dashed
 * ring and a fainter fill. Announced as the name unless `decorative`.
 */
export function Avatar({
  name,
  id,
  guest = false,
  size = "md",
  decorative = false,
  className,
}: AvatarPerson & {
  size?: AvatarSize;
  /** Hide from screen readers when the name is printed next to it. */
  decorative?: boolean;
  className?: string;
}) {
  const [from, to] = avatarGradient(id || name);
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold leading-none tracking-tight text-white",
        guest && "border border-dashed",
        SIZE[size],
        className
      )}
      // Border colours go inline: the unlayered `.dark *` rule in globals.css
      // outranks Tailwind's border-colour utilities.
      style={{
        borderColor: guest ? "rgba(255, 255, 255, 0.6)" : undefined,
        backgroundImage: guest
          ? `linear-gradient(135deg, ${from}59, ${to}40)`
          : `linear-gradient(135deg, ${from}, ${to})`,
        boxShadow: guest
          ? undefined
          : "inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 4px 12px -6px rgba(0, 0, 0, 0.6)",
        textShadow: "0 1px 1px rgba(0, 0, 0, 0.25)",
      }}
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": guest ? `${name} (guest)` : name })}
      title={decorative ? undefined : name}
    >
      {initials(name)}
    </span>
  );
}

/**
 * Overlapping avatars: the first `max`, then a "+k" bubble. Each avatar gets
 * a dark ring so the overlap reads on glass.
 */
export function AvatarStack({
  people,
  max = 4,
  size = "sm",
  className,
}: {
  people: AvatarPerson[];
  max?: number;
  size?: AvatarSize;
  className?: string;
}) {
  const shown = people.slice(0, Math.max(0, max));
  const extra = people.length - shown.length;
  const names = people.map((p) => p.name);
  const summary =
    extra > 0 ? `${shown.map((p) => p.name).join(", ")} and ${extra} more` : names.join(", ");
  return (
    <span
      role="img"
      aria-label={summary}
      title={names.join(", ")}
      className={cn("inline-flex items-center", className)}
    >
      {shown.map((p, i) => (
        <Avatar
          key={p.id ?? `${p.name}-${i}`}
          {...p}
          size={size}
          decorative
          className={cn("ring-2 ring-[#0b0c18]", i > 0 && OVERLAP[size])}
        />
      ))}
      {extra > 0 && (
        <span
          aria-hidden="true"
          className={cn(
            "relative inline-flex shrink-0 items-center justify-center rounded-full border bg-white/10 font-semibold leading-none text-zinc-200 ring-2 ring-[#0b0c18] backdrop-blur",
            SIZE[size],
            shown.length > 0 && OVERLAP[size]
          )}
          style={{ borderColor: "rgba(255, 255, 255, 0.15)" }}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}
