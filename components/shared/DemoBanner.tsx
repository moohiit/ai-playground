"use client";

import Link from "next/link";
import { ArrowRight, FlaskConical } from "lucide-react";
import { useAuth } from "@/lib/authContext";

/**
 * Shown while signed in to a "Try the demo" account, so nobody mistakes the
 * sample data for their own or is surprised when it goes. The link leaves the
 * demo: the login page signs a demo account out when it arrives with
 * ?mode=register, and opens on the register form.
 */
export function DemoBanner() {
  const { user } = useAuth();
  if (!user?.isDemo) return null;

  return (
    <div
      role="status"
      className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-brand-500/30 bg-brand-500/10 px-4 py-2.5 text-xs text-zinc-300"
    >
      <span className="inline-flex items-center gap-2">
        <FlaskConical aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand-400" />
        Demo account: sample data, deleted after 24 hours.
      </span>
      <Link
        href="/login?mode=register"
        className="group inline-flex items-center gap-1 font-semibold text-brand-300 transition-colors hover:text-brand-400"
      >
        Create your own account
        <ArrowRight
          aria-hidden="true"
          className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
        />
      </Link>
    </div>
  );
}
