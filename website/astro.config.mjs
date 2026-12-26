import { defineConfig } from 'astro/config';
const base = (process.env.BASE_PATH ?? '').replace(/\/$/, '') + '/';
export default defineConfig({ base, devToolbar: { enabled: false } });
