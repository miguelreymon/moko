import type { IncomingMessage, ServerResponse } from 'http';
import { analyzeYouTubeVideo } from '../server/youtubeAnalyzer.js';

interface VercelRequest extends IncomingMessage {
  body?: { url?: unknown; videoId?: unknown } | string;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (data: unknown) => void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let parsedBody: { url?: unknown; videoId?: unknown } = {};
  if (typeof req.body === 'string') {
    try {
      parsedBody = JSON.parse(req.body) as { url?: unknown; videoId?: unknown };
    } catch {
      parsedBody = {};
    }
  } else if (req.body && typeof req.body === 'object') {
    parsedBody = req.body;
  }

  const input = String(parsedBody.url || parsedBody.videoId || '').trim();
  if (!input) {
    res.status(400).json({ error: 'Debes indicar una URL o ID de YouTube.' });
    return;
  }

  try {
    const result = await analyzeYouTubeVideo(input);
    res.status(200).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error analizando el vídeo.';
    res.status(400).json({ error: message });
  }
}
