import Link from "next/link";
import { ArrowRight, CodeXml } from "lucide-react";
import { ProjectCard } from "@/components/shared/ProjectCard";
import Hero3D from "@/components/home/Hero3D";
import { HomeMotion, Reveal } from "@/components/home/Reveal";
import { projects } from "@/lib/projects";

export default function HomePage() {
  const liveCount = projects.filter((p) => p.status === "live").length;
  const soonCount = projects.filter((p) => p.status === "coming-soon").length;

  return (
    <HomeMotion>
      <div className="flex flex-col gap-16 sm:gap-20">
        <section className="relative isolate overflow-hidden pt-6 sm:pt-12">
          {/* The grid and glows fade out well inside the section, which clips
              them: anything reaching its edge would show as a straight line. */}
          <div className="pointer-events-none absolute inset-0 -z-10 bg-grid [-webkit-mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_62%)] [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_62%)]" />
          <div className="pointer-events-none absolute inset-x-0 top-24 -z-10 mx-auto h-[240px] w-[240px] rounded-full bg-brand-500/20 blur-3xl animate-blob sm:h-[360px] sm:w-[360px] lg:left-[12%] lg:right-auto lg:mx-0" />
          <div className="pointer-events-none absolute bottom-24 left-24 -z-10 h-[200px] w-[200px] rounded-full bg-fuchsia-500/15 blur-3xl animate-blob [animation-delay:-4s] sm:h-[280px] sm:w-[280px]" />

          <div className="grid items-center gap-6 lg:grid-cols-[1.05fr_1fr] lg:gap-4">
            <div className="text-center animate-fade-up lg:text-left">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/60 px-3 py-1 text-xs text-zinc-400 backdrop-blur">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-brand-500 animate-pulse-ring" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-500" />
                </span>
                Powered by Gemini · Free‑tier friendly
              </div>

              <h1 className="text-balance text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl xl:text-7xl">
                A playground for{" "}
                <span className="text-gradient-brand">Generative AI</span>
              </h1>

              <p className="mx-auto mt-6 max-w-2xl text-pretty text-base leading-relaxed text-zinc-400 sm:text-lg lg:mx-0">
                A growing collection of small, focused AI tools — built end‑to‑end
                to demonstrate practical GenAI engineering: prompt design,
                structured output, evals, rate limiting, and clean APIs.
              </p>

              <div className="mt-9 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
                <Link
                  href="#projects"
                  className="group relative inline-flex items-center gap-2 overflow-hidden rounded-lg bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-brand-500/30 transition-transform hover:scale-[1.03]"
                >
                  <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                  Explore Projects
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
                </Link>
                <a
                  href="https://github.com/moohiit/ai-playground"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/50 px-5 py-2.5 text-sm font-medium text-zinc-300 backdrop-blur transition-colors hover:border-zinc-600 hover:text-white"
                >
                  <CodeXml className="h-4 w-4" aria-hidden />
                  View Source
                </a>
              </div>

              <div className="mx-auto mt-12 grid max-w-xl grid-cols-3 gap-4 lg:mx-0">
                {[
                  { label: "Live Projects", value: liveCount },
                  // Nothing is waiting to ship right now, so show the Android app
                  // (Splitzy on Google Play) in that slot instead of a zero.
                  soonCount > 0
                    ? { label: "In the Works", value: soonCount }
                    : { label: "Android App", value: 1 },
                  { label: "Open Source", value: "100%" },
                ].map((stat, i) => (
                  <div
                    key={stat.label}
                    className="animate-float-slow rounded-xl border border-zinc-800/70 bg-zinc-900/40 p-4 backdrop-blur"
                    style={{ animationDelay: `${i * 0.6}s` }}
                  >
                    <div className="text-2xl font-bold text-gradient-brand">{stat.value}</div>
                    <div className="mt-1 text-[11px] uppercase tracking-wider text-zinc-500">
                      {stat.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <Hero3D className="order-first mx-auto aspect-[3/2] w-full max-w-md sm:max-w-lg lg:order-none lg:aspect-[6/5] lg:max-w-none" />
          </div>
        </section>

        <section id="projects" className="scroll-mt-24">
          <div className="mb-8 flex items-end justify-between">
            <div>
              <div className="mb-1 text-xs uppercase tracking-[0.2em] text-brand-500/90">
                The Lab
              </div>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Projects</h2>
            </div>
            <span className="hidden rounded-full border border-zinc-800 bg-zinc-900/50 px-3 py-1 text-xs text-zinc-400 backdrop-blur sm:inline-flex">
              {liveCount} live
              {soonCount > 0 ? ` · ${soonCount} coming soon` : ""}
            </span>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project, i) => (
              <Reveal key={project.href} delay={(i % 3) * 0.07} className="h-full">
                <ProjectCard {...project} />
              </Reveal>
            ))}
          </div>
        </section>
      </div>
    </HomeMotion>
  );
}
