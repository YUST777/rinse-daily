import { defineConfig } from 'vite';
import { devvit } from '@devvit/start/vite';

export default defineConfig({
  // No client sourcemaps: they would ship ~4 MB to Reddit's CDN that players never need.
  plugins: [devvit({ client: { build: { sourcemap: false } } })],
});
