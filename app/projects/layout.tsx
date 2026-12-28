import { Suspense, type ReactNode } from "react";
import { AuthGate } from "@/components/shared/AuthGate";
import { DemoBanner } from "@/components/shared/DemoBanner";

export default function ProjectsLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <AuthGate>
        <DemoBanner />
        {children}
      </AuthGate>
    </Suspense>
  );
}
