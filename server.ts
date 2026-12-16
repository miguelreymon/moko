import 'dotenv/config';
import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { WebSocketServer } from 'ws';
import { RoomManager } from './server/roomManager.js';
import { analyzeYouTubeVideo } from './server/youtubeAnalyzer.js';

const PORT = Number(process.env.PORT || 3000);
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let cachedPoseModel: Buffer | null = null;
let warmPosePromise: Promise<Buffer | null> | null = null;

async function warmPoseModel(): Promise<Buffer | null> {
  if (cachedPoseModel) return cachedPoseModel;
  if (warmPosePromise) return warmPosePromise;
  warmPosePromise = (async () => {
    try {
      const upstream = await fetch(POSE_MODEL_URL, { signal: AbortSignal.timeout(15000) });
      if (!upstream.ok) return null;
      const arrayBuf = await upstream.arrayBuffer();
      cachedPoseModel = Buffer.from(arrayBuf);
      return cachedPoseModel;
    } catch {
      return null;
    } finally {
      warmPosePromise = null;
    }
  })();
  return warmPosePromise;
}

function getLanIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (
        entry.family === 'IPv4' &&
        !entry.internal &&
        !entry.address.startsWith('169.254.')
      ) {
        ips.push(entry.address);
      }
    }
  }
  return ips.sort((a, b) => {
    const score = (ip: string) =>
      ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2;
    return score(a) - score(b);
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Serve MediaPipe WASM files locally so phones on local Wi-Fi load fast without CDN issues
  const wasmDir = path.resolve('node_modules/@mediapipe/tasks-vision/wasm');
  if (fs.existsSync(wasmDir)) {
    app.use('/mediapipe-wasm', express.static(wasmDir));
  }

  // Proxy and cache pose_landmarker_lite.task in memory
  app.get('/api/mediapipe/pose_landmarker_lite.task', async (_req, res) => {
    try {
      const model = await warmPoseModel();
      if (!model) {
        res.status(502).json({ error: 'No se pudo descargar el modelo de pose.' });
        return;
      }
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(model);
    } catch {
      res.status(502).json({ error: 'Error descargando el modelo MediaPipe Pose.' });
    }
  });

  app.get('/api/network-info', (req, res) => {
    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.get('host') || `localhost:${PORT}`;
    res.json({
      port: PORT,
      lanIps: getLanIpv4Addresses(),
      origin: `${protocol}://${host}`,
      wsAvailable: true,
    });
  });

  app.post('/api/analyze-youtube', async (req, res) => {
    const input = String(req.body?.url || req.body?.videoId || '').trim();
    if (!input) {
      res.status(400).json({ error: 'Debes indicar una URL o ID de YouTube.' });
      return;
    }
    try {
      const result = await analyzeYouTubeVideo(input);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error analizando el vídeo.';
      res.status(400).json({ error: message });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const roomManager = new RoomManager(wss);

  let viteServer: { close: () => Promise<void> } | null = null;
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    const ips = getLanIpv4Addresses();
    console.log(`Moko - Disfruta de moko server listening on http://0.0.0.0:${PORT}`);
    if (ips.length > 0) {
      console.log(`Local Wi-Fi URL for mobile: http://${ips[0]}:${PORT}`);
    }
    void warmPoseModel();
  });

  process.on('SIGTERM', () => {
    roomManager.dispose();
    if (viteServer) {
      void viteServer.close().finally(() => {
        server.close(() => process.exit(0));
      });
    } else {
      server.close(() => process.exit(0));
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
