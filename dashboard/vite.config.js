import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// Content-Security-Policy injected into the PRODUCTION build only. It blocks
// inline/eval'd scripts and foreign script origins, which is the practical
// mitigation for XSS — the main threat to the Gemini key held in localStorage
// (see RedesignApp.jsx). Build-only via `apply: 'build'` because the Vite dev
// server / HMR needs 'unsafe-eval', which we never want shipped. 'unsafe-inline'
// is allowed for styles only (Tailwind v4 / React inline styles), not scripts.
// Remote origins the app genuinely loads: Google Fonts (tokens.css @import →
// stylesheet from fonts.googleapis.com, font files from fonts.gstatic.com)
// and the simpleicons CDN used for the TikTok/Instagram/YouTube marks.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https://cdn.simpleicons.org",
  "media-src 'self' blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ')

// Target for the dev-server proxy. Use the backend's pinned compose
// container name rather than the bare service name: Docker's embedded DNS
// only registers the container name here, so `http://backend:8000` fails with
// EAI_AGAIN and every /api, /videos and /thumbnails request returns a 500.
// Override with CLIPPYME_BACKEND_ORIGIN when running outside compose.
const BACKEND_ORIGIN = process.env.CLIPPYME_BACKEND_ORIGIN || 'http://clippyme-backend:8000'

// Dev-server Host allow-list (DNS-rebinding hardening). Vite rejects any
// request whose Host header is not listed here with "Blocked request. This
// host is not allowed." — so every LAN/Tailscale hostname the dashboard is
// reached by must be present. IP literals are always allowed by Vite, which
// is why http://<tailscale-ip>:5175 works while http://<hostname>:5175 403s.
// Extra names can be added comma-separated via CLIPPYME_ALLOWED_HOSTS.
const ALLOWED_HOSTS = [
  'localhost',
  '127.0.0.1',
  'aspereo-gpu',
  'aspereo-gpu.local',
  'aspereo-gpu.mastodon-moth.ts.net',
  ...(process.env.CLIPPYME_ALLOWED_HOSTS || '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean),
]

const cspPlugin = () => ({
  name: 'clippyme-inject-csp',
  apply: 'build',
  transformIndexHtml() {
    return [{
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
      injectTo: 'head-prepend',
    }]
  },
})

export default defineConfig({
  plugins: [tailwindcss(), react(), cspPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5175,
    strictPort: true,
    hmr: {
      clientPort: 5175,
    },
    // File-watching across the Docker bind mount. On Windows/macOS Docker
    // (WSL2 / gRPC-FUSE) inotify events do NOT propagate from the host into the
    // container, so Vite's default native watcher never sees host edits and HMR
    // silently stops working ("Docker is serving an old version"). Polling is
    // the portable fix. Costs a little CPU; dev-only, never affects `build`.
    watch: {
      usePolling: true,
      interval: 150,
    },
    // Dev-server Host allow-list. Only local names — the unrelated upstream
    // 'openshorts.app' was removed (DNS-rebinding hardening). Add your own
    // hostname via ALLOWED_HOSTS above (or CLIPPYME_ALLOWED_HOSTS) if you
    // proxy the dev server through a custom domain.
    allowedHosts: ALLOWED_HOSTS,
    proxy: {
      '/api': {
        target: BACKEND_ORIGIN,
        changeOrigin: true,
      },
      '/videos': {
        target: BACKEND_ORIGIN,
        changeOrigin: true,
      },
      '/thumbnails': {
        target: BACKEND_ORIGIN,
        changeOrigin: true,
      },
      '/fonts': {
        target: BACKEND_ORIGIN,
        changeOrigin: true,
      }
    }
  }
})
