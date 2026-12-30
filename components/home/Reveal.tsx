"use client";

import type { ReactNode } from "react";
import { LazyMotion, MotionConfig, m } from "motion/react";

const loadFeatures = () => import("./motionFeatures").then((mod) => mod.default);

/**
 * Makes every animation inside follow the system's reduced-motion setting.
 * The animation code itself is fetched after the page has rendered, so it
 * adds nothing to the first load (use `m.*` inside, not `motion.*`).
 */
export function HomeMotion({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

/** Fades its children up into place the first time they scroll into view. */
export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </m.div>
  );
}
