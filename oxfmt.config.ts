import { defineConfig } from '@jlg/oxfmt';

export default defineConfig({
  ignorePatterns: ['**/docs/**', 'AGENTS.md', 'plugins/*/.claude-plugin/types/**'],
  quoteProps: 'consistent',
});
