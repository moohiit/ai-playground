// Shared Splitzy web building blocks. Styles live in the
// "Splitzy delight: foundations" block of app/globals.css.
export { categoryColor, categoryIcon, activityIcon } from "../colors";
export { CategoryBadge, withAlpha, type CategoryBadgeSize } from "./CategoryBadge";
export {
  Avatar,
  AvatarStack,
  avatarGradient,
  initials,
  type AvatarPerson,
  type AvatarSize,
} from "./Avatar";
export { Skeleton, SkeletonCard, SkeletonList } from "./Skeleton";
export { EmptyState, type EmptyStateAction } from "./EmptyState";
export { celebrate, CelebrateHost, type CelebrateKind } from "./celebrate";
export {
  headlineMoney,
  dayKey,
  dayLabel,
  groupByDay,
  type DateInput,
  type DayGroup,
} from "./format";
export { DayHeader } from "./DayHeader";
export { RowMenu, type RowMenuItem } from "./RowMenu";
export { Ring, type RingSize } from "./Ring";
export { Carousel } from "./Carousel";
export { useReducedMotion, prefersReducedMotion, withViewTransition } from "./motion";
