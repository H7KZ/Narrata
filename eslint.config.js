// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

/** Engine purity: SPEC §2 rule 2 (deterministic, no I/O). */
const enginePurity = {
  "no-restricted-syntax": [
    "error",
    {
      selector: "MemberExpression[object.name='Math'][property.name='random']",
      message: "Engine is deterministic: use streams from src/engine/rng.ts.",
    },
    {
      selector: "MemberExpression[object.name='Date'][property.name='now']",
      message: "Engine is deterministic: no wall clock. Work with day indices.",
    },
    {
      selector: "NewExpression[callee.name='Date'][arguments.length=0]",
      message: "Engine is deterministic: new Date() needs an explicit argument.",
    },
    {
      selector: "CallExpression[callee.name='Date']",
      message: "Engine is deterministic: Date() without new returns the wall clock.",
    },
    {
      selector: "MemberExpression[object.name='crypto']",
      message: "Engine is deterministic: derive ids/randomness from the RNG stream.",
    },
    {
      selector: "MemberExpression[object.name='performance'][property.name='now']",
      message: "Engine is deterministic: no wall clock.",
    },
    {
      selector: "MemberExpression[object.name='process'][property.name='env']",
      message: "Engine is pure: pass configuration in via the scenario / RunOptions.",
    },
  ],
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        {
          regex: "^(node:)?(fs|fs/promises|path|os|child_process|http|https|net|crypto)$",
          message: "Engine is pure: no I/O or Node APIs.",
        },
        { regex: "^@narrata/(llm|analytics|agents|api)", message: "Engine may import only @narrata/schema." },
        { regex: "^(ai|@ai-sdk/.*|@duckdb/.*)$", message: "Engine is pure: no LLM or DB." },
      ],
      paths: [
        {
          name: "@faker-js/faker",
          importNames: ["faker", "fakerCS_CZ"],
          message:
            "Global faker instances share RNG state. Use new Faker({ locale }) seeded from the process stream.",
        },
      ],
    },
  ],
};

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
      "**/next-env.d.ts",
      "**/playwright-report/**",
      "**/test-results/**",
      ".turbo/**",
      "out/**",
      "runs/**",
      ".cache/**",
      // built into the hackathon version's tree (its own toolchain), see deployment/hackathon/Dockerfile
      "deployment/hackathon/overlay/**",
      ".playwright-mcp/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: {
          allowDefaultProject: ["*.ts"],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },
  {
    files: ["**/*.js", "**/*.cjs", "**/*.mjs"],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // CLI and servers may log.
    files: [
      "apps/api/src/cli/**",
      "apps/api/src/server.ts",
      "apps/api/src/worker.ts",
      "packages/agents/tests/evals/**",
    ],
    rules: { "no-console": "off" },
  },
  {
    files: ["packages/engine/src/engine/**/*.ts"],
    rules: enginePurity,
  },
  {
    // SPEC §2 rule 7+8: evidence & detective read only DuckDB, never the scenario.
    files: ["packages/analytics/src/evidence/**/*.ts", "packages/analytics/src/detective/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^@narrata/(schema$|schema/scenario|schema/artifacts|engine|agents)",
              message:
                "Evidence/detective must not see the scenario. Import @narrata/schema/evidence|detective|run only.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^@narrata/(api|engine|analytics|agents|llm)",
              allowTypeImports: true,
              message: "Frontend talks to the backend only over REST (type imports allowed).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/tests/**/*.{ts,tsx}", "**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
    },
  },
);
