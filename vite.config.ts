import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';

const configDir = path.dirname(fileURLToPath(import.meta.url));
const SAFE_APP_ENVS = new Set(['development', 'staging', 'production']);

function isUnsafePublicKey(value: string): boolean {
  return (
    value.startsWith('sb_secret_') ||
    value.startsWith('postgresql://') ||
    value.startsWith('postgres://')
  );
}

export default defineConfig(() => {
  const localEnvPath = path.resolve(configDir, '.env');
  const localEnv = fs.existsSync(localEnvPath)
    ? dotenv.parse(fs.readFileSync(localEnvPath))
    : {};

  const safeLocalAppEnv = SAFE_APP_ENVS.has(localEnv.VITE_APP_ENV ?? '')
    ? localEnv.VITE_APP_ENV
    : 'development';

  const rawAppEnv = process.env.VITE_APP_ENV ?? '';
  if (rawAppEnv.startsWith('sb_secret_') || (rawAppEnv && !SAFE_APP_ENVS.has(rawAppEnv))) {
    console.warn(
      '[security] VITE_APP_ENV contenait une valeur non autorisée et a été neutralisée avant la compilation client. Vérifiez et effectuez la rotation de toute clé secrète éventuellement exposée.'
    );
    process.env.VITE_APP_ENV = safeLocalAppEnv;
  }

  const rawKey = process.env.VITE_SUPABASE_ANON_KEY ?? '';
  const safeLocalKey =
    localEnv.VITE_SUPABASE_ANON_KEY && !isUnsafePublicKey(localEnv.VITE_SUPABASE_ANON_KEY)
      ? localEnv.VITE_SUPABASE_ANON_KEY
      : '';

  if (isUnsafePublicKey(rawKey)) {
    console.warn(
      '[security] VITE_SUPABASE_ANON_KEY contenait une valeur sensible et a été neutralisée avant la compilation client.'
    );
    process.env.VITE_SUPABASE_ANON_KEY = safeLocalKey;
  } else if (!rawKey && safeLocalKey) {
    process.env.VITE_SUPABASE_ANON_KEY = safeLocalKey;
  }

  const stripQuotes = (v: string) => v.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const rawUrl = stripQuotes(process.env.VITE_SUPABASE_URL ?? '');
  const localUrl = stripQuotes(localEnv.VITE_SUPABASE_URL ?? '');
  const chosenUrl = rawUrl || localUrl;

  if (chosenUrl && !chosenUrl.includes('votre-projet')) {
    const candidate =
      !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(chosenUrl) && /^[a-z0-9-]+\.supabase\.co(\/.*)?$/i.test(chosenUrl)
        ? `https://${chosenUrl}`
        : chosenUrl;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:') {
        process.env.VITE_SUPABASE_URL = parsed.origin;
      }
    } catch {
      console.warn('[config] VITE_SUPABASE_URL présente une syntaxe invalide (attendu : https://<ref>.supabase.co).');
    }
  } else {
    console.warn('[config] VITE_SUPABASE_URL est absente dans l’environnement de build.');
  }

  if (rawKey) {
    const cleanedKey = stripQuotes(rawKey);
    if (!isUnsafePublicKey(cleanedKey)) {
      process.env.VITE_SUPABASE_ANON_KEY = cleanedKey;
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(configDir, 'dist');
          const srcAssets = path.resolve(configDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(configDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
