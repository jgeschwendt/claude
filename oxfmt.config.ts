import { defineConfig } from '@jlg/oxfmt';

export default defineConfig({
  ignorePatterns: ['**/docs/**', '.stele/**', 'AGENTS.md', 'plugins/*/.claude-plugin/types/**'],
  quoteProps: 'consistent',
});
