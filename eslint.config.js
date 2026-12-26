import js from "@eslint/js";
import globals from "globals";
import hooks from "eslint-plugin-react-hooks";
import ts from "typescript-eslint";

export default ts.config(
  { ignores: ["dist", "public"] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { files: ["src/**/*.{ts,tsx}"], plugins: { "react-hooks": hooks }, rules: hooks.configs.recommended.rules, languageOptions: { globals: globals.browser } },
  { files: ["**/*.mjs", "training/**"], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
);
