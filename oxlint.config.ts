import { defineConfig } from '@jlg/oxlint';

/**
the modules show's daemon may import: the base's ten and hud's wire
*/
const daemonImports = 11;
/**
Claude Code's hook payload fields, a snake_case wire format the mod matches on
*/
const wireFields = '^(file_path|tool_use_id)$';
/**
the fields /ab, /gigawalk and /line-walk read of a `claude -p` JSON result, and /ab of a transcript's content parts
*/
const claudeFields =
  '^(cache_creation_input_tokens|cache_read_input_tokens|duration_ms|input_tokens|is_error|num_turns|output_tokens|structured_output|total_cost_usd)$';
/**
the fields /line-walk writes to its own oMLX: the warm's chat request and oMLX's settings.json
*/
const omlxFields = '^(cors_origins|idle_timeout|idle_timeout_seconds|max_tokens)$';

/**
the engine writes the mod's types where a session loaded it; a checkout without them (CI) cannot type the hooks or
their tests, so it leaves them unlinted as `scripts/test.ts` leaves their tsc unrun
*/
const engineTyped = process
  .getBuiltinModule('node:fs')
  .existsSync(`${import.meta.dirname}/plugins/subether/.claude-plugin/types/tsconfig.json`);

export default defineConfig({
  ignorePatterns: [
    '**/*.d.ts',
    '**/docs/**',
    'node_modules',
    'plugins/*/.claude-plugin/types/**',
    ...(engineTyped ? [] : ['plugins/subether/hooks/**', 'plugins/subether/tests/**']),
    // workflow scripts run in Claude Code's workflow runtime (injected globals, top-level return), not as modules
    'workflows/**',
  ],
  // no rule warns: a warning fails the gate as an error does, so none piles up unseen. (2026-12-23)
  options: { denyWarnings: true },
  overrides: [
    {
      // /ab parses `claude -p --output-format json` and its transcripts, /line-walk the former, snake_case wire formats
      // they read, and /line-walk writes oMLX's; options replace the base's, so the global allow list is restated.
      // (2026-12-14)
      files: ['skills/ab/**'],
      rules: { 'names/case': ['error', { allow: ['[A-Z][A-Z0-9]*(_[A-Z0-9]+)+', claudeFields] }] },
    },
    {
      files: ['skills/line-walk/**'],
      rules: {
        'names/case': [
          'error',
          { allow: ['[A-Z][A-Z0-9]*(_[A-Z0-9]+)+', claudeFields, omlxFields] },
        ],
      },
    },
    {
      // /gigawalk parses `claude -p --output-format json` too. (2026-12-26)
      files: ['skills/gigawalk/**'],
      rules: { 'names/case': ['error', { allow: ['[A-Z][A-Z0-9]*(_[A-Z0-9]+)+', claudeFields] }] },
    },
    {
      // pi loads an extension by its default export. (2026-12-23)
      files: ['skills/line-walk/confine.ts'],
      rules: { 'import/no-default-export': 'off' },
    },
    {
      files: ['plugins/**/*.{ts,tsx}'],
      rules: {
        // the React preset (react is a dependency, for skills/show) makes every .tsx function a declaration; the mod's
        // hooks are expressions, the base's default. (2026-11-23)
        'func-style': ['error', 'expression'],
        // a hook is `($, e, next) =>` and JSX compiles against the global `h`; options replace the base's, so its checkGeneric is restated. (2026-11-05)
        'id-length': ['error', { checkGeneric: false, exceptions: ['$', 'e', 'h'] }],
        // a hook's `.catch` handler is `($, e, next) =>`, not a promise rejection handler: its first parameter is the context. (2026-11-05)
        'unicorn/catch-error-name': ['error', { ignore: [String.raw`^\$$`] }],
        // `$.clock.every(ms, fn)` is the mods API timer, not an array method taking thisArg. (2026-11-05)
        'unicorn/no-array-method-this-argument': 'off',
        // `e` is the mods API's event parameter, not an abbreviation of error. (2026-11-05)
        'unicorn-js/name-replacements': ['error', { ignore: ['^e$'] }],
        // `on(…).catch(handler)` registers a hook's error handler, a mods API call with no awaitable form. (2026-11-05)
        'unicorn-js/prefer-await': 'off',
      },
    },
    {
      // the mod's tests run in the engine's test kit, which loads no packages: a JSON fixture keeps the wire's notation
      // and is typed by assertion, as nothing there can validate it; a `turn.step` stand-in is an async generator by the
      // hook's type, awaiting nothing. (2026-11-28)
      files: ['plugins/subether/tests/**'],
      rules: {
        'typescript/no-unnecessary-type-parameters': 'off',
        'typescript/no-unsafe-return': 'off',
        'typescript/no-unsafe-type-assertion': 'off',
        'typescript/require-await': 'off',
      },
    },
    {
      // the runner other hook files call with `$`: past an import the engine follows `$` only
      // into a function declaration (`claude plugin validate`: "$ is passed to \"run\", a name bound to a function
      // expression, outside the hook's own file"), so every function there is one. (2026-11-06)
      files: ['plugins/*/hooks/sandman.ts'],
      rules: { 'func-style': ['error', 'declaration'] },
    },
    {
      // the launchd plist's DOCTYPE names Apple's DTD by its fixed HTTP URL, and the daemon speaks plain HTTP over its Unix socket. (2026-11-23)
      files: ['skills/show/**/*.{ts,tsx}'],
      rules: {
        'unicorn-js/prefer-https': 'off',
      },
    },
    {
      files: ['skills/show/**/*.tsx'],
      plugins: ['jsx-a11y'],
      rules: {
        // a chart's d3 scale is `x`, as d3 names it; options replace the base's, so its checkGeneric is restated. (2026-12-09)
        'id-length': ['error', { checkGeneric: false, exceptions: ['x', 'y'] }],
        // react-dom's entry points are subpaths (`react-dom/client`, `react-dom/server`) with no root export for them. (2026-11-23)
        'import-js/no-internal-modules': 'off',
        // a chart is inline SVG with role="img"; the `img` tag cannot hold drawn marks. (2026-11-23)
        'jsx-a11y/prefer-tag-over-role': 'off',
        // status lines, thread messages and chart rows are positional snapshots with no id; a list is replaced whole, never reordered. (2026-11-23)
        'react/no-array-index-key': 'off',
        // a figure is SVG the local agent authored for the plan; React has no other way to take markup as a string. (2026-11-24)
        'react/no-danger': 'off',
        // the page's four components are one tree that hydrates as a unit, each a few lines; a file apiece would only scatter it. (2026-11-23)
        'react/no-multi-comp': 'off',
        // fast refresh is a dev-server feature; show serves a built bundle and has none, and the daemon imports the page's `publish` and `selectorOf`. (2026-11-23)
        'react/only-export-components': 'off',
      },
    },
    {
      // the page, its hydration and the test that drives both run against a DOM. (2026-12-23)
      env: { browser: true },
      files: ['skills/show/{client,client.test,page}.tsx'],
    },
    {
      // a verax schema is its call tree (tuple of literal and object of refine of record…), nested by construction. (2026-11-25)
      files: ['skills/show/catalog.tsx'],
      rules: { 'unicorn/max-nested-calls': 'off' },
    },
    {
      // the page hydrates in the owner's browser, where Temporal is not in every engine: Date stays. (2026-11-23)
      files: ['skills/show/page.tsx'],
      rules: { 'unicorn-js/prefer-temporal': 'off' },
    },
    {
      // the daemon is where show's parts meet, and hud's wire (`@jlg/hud/protocol`) is one more of them. (2026-12-04)
      files: ['skills/show/server.tsx'],
      rules: { 'import/max-dependencies': ['error', { max: daemonImports }] },
    },
    {
      // the gate script prints each step's result; console is its output. (2026-11-05)
      files: ['scripts/**/*.ts'],
      rules: {
        'no-console': 'off',
      },
    },
  ],
  rules: {
    // process.env names (SHOW_HUD, XDG_STATE_HOME…) are SCREAMING_SNAKE object keys, React's `dangerouslySetInnerHTML` takes `{ __html }`, and the mods API matches hooks on Claude Code's snake_case payload fields. (2026-11-28)
    'names/case': ['error', { allow: ['[A-Z][A-Z0-9]*(_[A-Z0-9]+)+', '__html', wireFields] }],
    // the owner's call: a parameter is typed as its caller holds it, not wrapped readonly at every function. (2026-12-23)
    'typescript/prefer-readonly-parameter-types': 'off',
  },
});
