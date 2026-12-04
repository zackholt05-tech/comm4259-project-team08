/**
 * Lint rules for the KARG Alpha frontend: ESLint recommended, the
 * typescript-eslint recommended set, and the React hooks rules. The staged
 * data files are fetched at runtime and checked in the browser; importing
 * them would bundle them unchecked (and launch.json's holdout figures with
 * them), so app code may not import them.
 */
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores(["dist", "node_modules", "public/data", "test-results", "playwright-report"]),
  {
    files: ["**/*.{ts,tsx,js}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended, reactHooks.configs.flat.recommended],
    languageOptions: { ecmaVersion: 2023, globals: { ...globals.browser, ...globals.node } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: ["**/launch.json", "**/desk.json", "**/public/data/**"], message: "Staged data is fetched at runtime (data/launch.ts, data/load.ts), never imported." }],
      }],
    },
  },
]);
