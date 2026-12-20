import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {lowerCssForSmartTv} from './vite-smarttv-css';

const smartTvPostcssPlugin = {
  postcssPlugin: 'smart-tv-css-compat',
  OnceExit(
    root: {toString: () => string; source?: {input?: {file?: string}}},
    helpers: {
      postcss: {parse: (css: string, opts?: {from?: string}) => unknown};
      result: {root: unknown};
    },
  ) {
    const file = root.source?.input?.file ?? 'style.css';
    if (file.includes('/.vite/')) return;
    const lowered = lowerCssForSmartTv(root.toString(), file, false);
    helpers.result.root = helpers.postcss.parse(lowered, {from: file});
  },
};

export default defineConfig(() => {
  return {
    css: {
      postcss: {
        plugins: [smartTvPostcssPlugin as never],
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'smart-tv-css-compat-build',
        apply: 'build',
        generateBundle(_options, bundle) {
          for (const [fileName, asset] of Object.entries(bundle)) {
            if (fileName.endsWith('.css') && asset.type === 'asset') {
              const raw =
                typeof asset.source === 'string'
                  ? asset.source
                  : Buffer.from(asset.source).toString('utf8');
              asset.source = lowerCssForSmartTv(raw, fileName, true);
            }
          }
        },
      },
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
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const wasmSrc = path.resolve(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
          const wasmDist = path.resolve(distDir, 'mediapipe-wasm');
          if (fs.existsSync(distDir) && fs.existsSync(wasmSrc)) {
            fs.cpSync(wasmSrc, wasmDist, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'three',
        'three/addons/environments/RoomEnvironment.js',
        'three/addons/loaders/FBXLoader.js',
        'three/addons/loaders/GLTFLoader.js',
        'three/addons/loaders/OBJLoader.js',
        'three/addons/loaders/TDSLoader.js',
        'three/addons/postprocessing/EffectComposer.js',
        'three/addons/postprocessing/RenderPass.js',
        'three/addons/postprocessing/UnrealBloomPass.js',
        'three/addons/postprocessing/OutputPass.js',
        'three/addons/utils/BufferGeometryUtils.js',
        'three/addons/utils/SkeletonUtils.js',
        'lottie-web/build/player/lottie_light_canvas',
        '@mediapipe/tasks-vision',
        'peerjs',
        'qrcode',
        'motion/react',
      ],
    },
    build: {
      target: ['es2019', 'chrome68', 'safari12'],
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/three/')) {
              return 'three-vendor';
            }
          },
        },
      },
    },
    server: {
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
