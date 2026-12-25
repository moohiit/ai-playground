import { Skeleton, SkeletonList } from "../../ui";

/** The shape of a group page while it loads: header, position card, list. */
export function GroupDetailSkeleton() {
  return (
    // The list below is the one live region, so "Loading group" is announced once.
    <div aria-busy="true" className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-56 rounded-xl" />
        <div className="flex items-center">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} circle className={i > 0 ? "-ml-2 h-7 w-7" : "h-7 w-7"} />
          ))}
          <Skeleton className="ml-3 h-3 w-20" />
        </div>
      </div>
      <div className="glass rounded-3xl p-5 sm:p-6">
        <Skeleton className="h-3 w-24" />
        <div className="mt-4 flex items-center gap-3">
          <Skeleton circle className="h-12 w-12 shrink-0" />
          <Skeleton className="h-8 w-64 max-w-full rounded-xl" />
        </div>
        <div className="mt-4 flex gap-2">
          <Skeleton className="h-11 w-32 rounded-xl" />
          <Skeleton className="h-11 w-24 rounded-xl" />
        </div>
      </div>
      <Skeleton className="h-12 w-full rounded-2xl" />
      <SkeletonList rows={5} label="Loading group" />
    </div>
  );
}
