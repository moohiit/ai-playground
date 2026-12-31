import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

// Next 16 removed `next lint`; `npm run lint` runs ESLint directly with the
// Next.js rules. The Expo app in mobile/ is not part of this project's lint.
const eslintConfig = defineConfig([
  ...nextVitals,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "mobile/**", "public/**"]),
]);

export default eslintConfig;
