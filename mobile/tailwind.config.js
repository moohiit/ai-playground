const colors = require("tailwindcss/colors");

/**
 * Light / dark palette (Dec 2026).
 *
 * The app follows the phone's appearance. Screens keep writing the classes
 * they always have (text-zinc-100, bg-zinc-950/60, border-white/10…); the
 * colours behind those names are CSS variables whose values flip with the
 * scheme. NativeWind 4 reads `:root` for light and
 * `@media (prefers-color-scheme: dark) { :root }` for dark — the neutral
 * values are hand-tuned in global.css, the accent text values are generated
 * by the plugin at the bottom of this file. Dark values are Tailwind's own,
 * so dark mode renders as before (bar a few greys lifted for contrast).
 *
 * What flips, and what does not:
 * - text-zinc-50…700 is "ink on the page": near-white in dark, near-black in
 *   light. text-zinc-800…950 stays dark in both, so dark text on a bright
 *   pill (bg-amber-400 text-zinc-950) still reads.
 * - bg/border zinc-700…950 are "dark surfaces": cards, inputs, tracks. In
 *   light they become white frost and pale greys. zinc-50…600 surfaces stay.
 * - Translucent white (bg-white/[0.04], border-white/10, h-px bg-white/5) is
 *   a lift on dark; in light it becomes a cool-grey tint / dark hairline.
 *   Solid bg-white and border-white stay white.
 * - text-white stays white: it sits on brand and accent fills. On a
 *   translucent wash use text-zinc-50, which flips.
 * - Accent text (text-emerald-300, text-red-400, text-brand-400…, shades
 *   50–500) darkens in light so it passes 4.5:1. Accent fills and borders
 *   (bg-red-500/10, border-brand-500/40) are the same in both.
 */

const rgbVar = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** Ink flips for 50–700; 800–950 is dark text in both schemes. */
const textZinc = {
  50: rgbVar("tz-50"),
  100: rgbVar("tz-100"),
  200: rgbVar("tz-200"),
  300: rgbVar("tz-300"),
  400: rgbVar("tz-400"),
  500: rgbVar("tz-500"),
  600: rgbVar("tz-600"),
  700: rgbVar("tz-700"),
  800: colors.zinc[800],
  900: colors.zinc[900],
  950: colors.zinc[950],
};

/** Dark surfaces flip; light ones (50–600) are the same in both schemes. */
const surfaceZinc = {
  ...colors.zinc,
  700: rgbVar("sz-700"),
  800: rgbVar("sz-800"),
  900: rgbVar("sz-900"),
  950: rgbVar("sz-950"),
};

/**
 * Solid white stays white; translucent white (an opacity modifier) uses the
 * scheme's tint. Tailwind passes `var(--tw-…-opacity, 1)` for the solid
 * class and the bare number for `/10`, `/[0.04]`.
 */
const translucentWhite =
  (name) =>
  ({ opacityValue }) =>
    opacityValue === undefined || String(opacityValue).startsWith("var(")
      ? `rgb(255 255 255 / ${opacityValue ?? 1})`
      : `rgb(var(--${name}) / ${opacityValue})`;

const brand = {
  50: "#eef2ff",
  100: "#e0e7ff",
  200: "#c7d2fe",
  300: "#a5b4fc",
  400: "#818cf8",
  500: "#6366f1",
  600: "#4f46e5",
  700: "#4338ca",
};

/**
 * Accent families whose pale shades are used as text on dark glass, and the
 * one shade each darkens to in light mode (all ≥ 4.5:1 on the light aurora,
 * frosted cards and accent washes — see the contrast notes in global.css).
 */
const ACCENT_TEXT_LIGHT = {
  red: "#b91c1c",
  rose: "#b0103a",
  pink: "#9d174d",
  fuchsia: "#86198f",
  purple: "#6b21a8",
  violet: "#6d28d9",
  indigo: "#4338ca",
  brand: "#4338ca",
  blue: "#1d4ed8",
  sky: "#075985",
  cyan: "#155e75",
  teal: "#115e59",
  emerald: "#065f46",
  green: "#166534",
  lime: "#3f6212",
  yellow: "#854d0e",
  amber: "#92400e",
  orange: "#9a3412",
};
const ACCENT_TEXT_SHADES = [50, 100, 200, 300, 400, 500];
const palette = (family) => (family === "brand" ? brand : colors[family]);
const channels = (hex) => {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(" ");
};

const textAccents = Object.fromEntries(
  Object.keys(ACCENT_TEXT_LIGHT).map((family) => [
    family,
    {
      ...palette(family),
      ...Object.fromEntries(
        ACCENT_TEXT_SHADES.map((s) => [s, rgbVar(`ta-${family}-${s}`)])
      ),
    },
  ])
);

/** Declares the accent text variables: light in :root, Tailwind's own in dark. */
function accentTextVariables({ addBase }) {
  const light = {};
  const dark = {};
  for (const [family, lightHex] of Object.entries(ACCENT_TEXT_LIGHT)) {
    for (const s of ACCENT_TEXT_SHADES) {
      light[`--ta-${family}-${s}`] = channels(lightHex);
      dark[`--ta-${family}-${s}`] = channels(palette(family)[s]);
    }
  }
  addBase({
    ":root": light,
    "@media (prefers-color-scheme: dark)": { ":root": dark },
  });
}

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx,ts,tsx}", "./components/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  // "media" (the default): NativeWind follows the system appearance.
  darkMode: "media",
  theme: {
    extend: {
      colors: {
        brand,
        zinc: surfaceZinc,
      },
      textColor: {
        ...textAccents,
        zinc: textZinc,
      },
      backgroundColor: {
        white: translucentWhite("frost"),
      },
      borderColor: {
        white: translucentWhite("line"),
      },
      // All named text sizes scaled +20% ([fontSize, lineHeight]).
      fontSize: {
        xs: ["0.9rem", "1.2rem"],
        sm: ["1.05rem", "1.5rem"],
        base: ["1.2rem", "1.8rem"],
        lg: ["1.35rem", "2.1rem"],
        xl: ["1.5rem", "2.1rem"],
        "2xl": ["1.8rem", "2.4rem"],
        "3xl": ["2.25rem", "2.7rem"],
        "4xl": ["2.7rem", "3rem"],
        "5xl": ["3.6rem", "3.9rem"],
        "6xl": ["4.5rem", "4.8rem"],
        "7xl": ["5.4rem", "5.7rem"],
        "8xl": ["7.2rem", "7.5rem"],
        "9xl": ["9.6rem", "9.9rem"],
      },
    },
  },
  plugins: [accentTextVariables],
};
