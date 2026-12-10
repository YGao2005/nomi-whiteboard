import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist",
      "public/pack-sw.js",
      "vendor",
      "node_modules",
      "test-results",
      "playwright-report",
      "packages/*/pkg",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: { "no-warning-comments": "error" },
  },
  { files: ["eslint.config.js"], ...tseslint.configs.disableTypeChecked },
);
