"use client";

import { Component, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { projects } from "@/lib/projects";
import { toolTone, type ToolIcon } from "@/components/shared/toolIcons";
import type { SceneTool } from "./HeroScene";

/**
 * Loads the 3D scene only in the browser, only when the browser can draw it,
 * and stops it animating while it is scrolled out of view. Everything else
 * (no WebGL, the scene failing, the code still downloading) shows the flat
 * picture below instead.
 */

const HeroScene = dynamic(() => import("./HeroScene"), {
  ssr: false,
  loading: () => <HeroStill />,
});

const TOOLS: SceneTool[] = projects
  .filter((p): p is typeof p & { icon: ToolIcon } => p.status === "live" && !!p.icon)
  .map((p) => ({ title: p.title, href: p.href, icon: p.icon }));

let webglSupport: boolean | null = null;
function detectWebGL(): boolean {
  if (webglSupport !== null) return webglSupport;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    webglSupport = !!gl;
    // Hand the test context back straight away; browsers cap how many exist.
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}
const noSubscription = () => () => {};

/** The same picture, drawn flat: the core and a ring of tool tiles. */
function HeroStill() {
  const n = TOOLS.length;
  return (
    <div className="absolute inset-0 grid place-items-center" aria-hidden>
      <svg viewBox="0 0 400 400" className="h-[90%] w-[90%]" fill="none">
        <defs>
          <radialGradient id="ai-core" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#818cf8" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#818cf8" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="200" cy="205" rx="168" ry="58" stroke="#a78bfa" strokeOpacity="0.22" />
        <circle cx="200" cy="200" r="78" fill="url(#ai-core)" opacity="0.55" />
        <polygon
          points="200,140 252,170 252,230 200,260 148,230 148,170"
          stroke="#a78bfa"
          strokeOpacity="0.65"
          strokeWidth="1.2"
          fill="#1e1b4b"
          fillOpacity="0.5"
        />
        <polygon points="200,140 252,230 148,230" stroke="#a78bfa" strokeOpacity="0.3" />
        <polygon points="200,260 252,170 148,170" stroke="#a78bfa" strokeOpacity="0.3" />
        <circle cx="200" cy="200" r="11" fill="#e0e7ff" />
        {TOOLS.map((tool, i) => {
          const a = (i / n) * Math.PI * 2 + 0.3;
          const x = 200 + Math.cos(a) * 168;
          const y = 205 + Math.sin(a) * 58;
          const s = 22 + ((Math.sin(a) + 1) / 2) * 10;
          return (
            <rect
              key={tool.href}
              x={x - s / 2}
              y={y - s / 2}
              width={s}
              height={s}
              rx={s * 0.22}
              fill="#18182a"
              stroke={toolTone(tool.icon)}
              strokeOpacity={0.4 + ((Math.sin(a) + 1) / 2) * 0.5}
            />
          );
        })}
      </svg>
    </div>
  );
}

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <HeroStill /> : this.props.children;
  }
}

export default function Hero3D({ className = "" }: { className?: string }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);
  const [hovered, setHovered] = useState<number | null>(null);
  const reducedMotion = useReducedMotion();
  // null on the server and for the first paint, then the real answer.
  const webgl = useSyncExternalStore(noSubscription, detectWebGL, () => null);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      rootMargin: "80px",
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const open = useCallback((href: string) => router.push(href), [router]);
  const tool = hovered === null ? null : TOOLS[hovered];

  return (
    <div ref={box} className={`relative ${className}`}>
      {/* A soft pool of light behind the scene, so it sits on the page. */}
      <div className="pointer-events-none absolute inset-[14%] rounded-full bg-brand-500/15 blur-3xl" />
      {/* The scene is decoration (and a shortcut for pointer users): the
          project cards below are the way in for everyone else. */}
      <div className="absolute inset-0" aria-hidden>
        {webgl ? (
          <SceneBoundary>
            <HeroScene
              tools={TOOLS}
              animate={inView && !reducedMotion}
              hovered={hovered ?? -1}
              onHover={setHovered}
              onOpen={open}
            />
          </SceneBoundary>
        ) : (
          <HeroStill />
        )}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center" aria-hidden>
        <AnimatePresence>
          {tool && (
            <m.span
              key={tool.href}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.18 }}
              className="rounded-full border border-zinc-700/80 bg-zinc-900/80 px-3 py-1 text-xs text-zinc-200 backdrop-blur"
            >
              <span style={{ color: toolTone(tool.icon) }}>●</span> {tool.title}
              <span className="text-zinc-500"> · click to open</span>
            </m.span>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
