import { GoogleGenAI, Type } from '@google/genai';
import {
  SUPPORTED_ACTIONS,
  type AnalyzeYouTubeResponse,
  type MotionAction,
  type VideoCue,
} from '../src/types/game.js';

interface TranscriptSegment {
  startMs: number;
  durationMs: number;
  text: string;
}

const VALID_ACTIONS_SET = new Set<string>(SUPPORTED_ACTIONS);

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchYouTubeMetadataAndTranscript(videoId: string): Promise<{
  title: string;
  author: string;
  durationMs: number;
  segments: TranscriptSegment[];
}> {
  let title = `Vídeo Brain Break (${videoId})`;
  let author = 'YouTube';
  let durationMs = 180_000;
  let segments: TranscriptSegment[] = [];

  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (oembedRes.ok) {
      const oembed = (await oembedRes.json()) as { title?: string; author_name?: string };
      if (oembed.title) title = oembed.title;
      if (oembed.author_name) author = oembed.author_name;
    }
  } catch {
    // Fallback gracefully
  }

  try {
    const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es,en;q=0.9',
      },
      signal: AbortSignal.timeout(7000),
    });

    if (watchRes.ok) {
      const html = await watchRes.text();
      const lengthMatch = html.match(/"lengthSeconds":"(\d+)"/);
      if (lengthMatch) {
        const secs = Number(lengthMatch[1]);
        if (Number.isFinite(secs) && secs > 10) {
          durationMs = secs * 1000;
        }
      }

      const captionMatch = html.match(/"captionTracks":(\[.*?\])/);
      if (captionMatch) {
        const tracks = JSON.parse(captionMatch[1]) as Array<{
          baseUrl?: string;
          languageCode?: string;
          kind?: string;
        }>;
        const preferred =
          tracks.find((t) => t.languageCode?.startsWith('es')) ??
          tracks.find((t) => t.languageCode?.startsWith('en')) ??
          tracks[0];

        if (preferred?.baseUrl) {
          const trackUrl = preferred.baseUrl.includes('fmt=')
            ? preferred.baseUrl
            : `${preferred.baseUrl}&fmt=json3`;
          const capRes = await fetch(trackUrl, { signal: AbortSignal.timeout(5000) });
          if (capRes.ok) {
            const rawText = await capRes.text();
            if (rawText.trim().startsWith('{')) {
              const json3 = JSON.parse(rawText) as {
                events?: Array<{
                  tStartMs?: number;
                  dDurationMs?: number;
                  segs?: Array<{ utf8?: string }>;
                }>;
              };
              for (const ev of json3.events ?? []) {
                const text = (ev.segs ?? [])
                  .map((s) => s.utf8 ?? '')
                  .join('')
                  .replace(/\s+/g, ' ')
                  .trim();
                if (text && typeof ev.tStartMs === 'number') {
                  segments.push({
                    startMs: ev.tStartMs,
                    durationMs: ev.dDurationMs ?? 2000,
                    text,
                  });
                }
              }
            } else {
              // XML fallback
              const matches = rawText.matchAll(
                /<text start="([\d.]+)"(?: dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g,
              );
              for (const m of matches) {
                const startMs = Math.round(parseFloat(m[1]) * 1000);
                const durMs = m[2] ? Math.round(parseFloat(m[2]) * 1000) : 2000;
                const text = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ' '));
                if (text) {
                  segments.push({ startMs, durationMs: durMs, text });
                }
              }
            }
          }
        }
      }
    }
  } catch {
    // Ignore watch page errors; fallback to preset
  }

  return { title, author, durationMs, segments };
}

function sanitizeCues(rawCues: unknown, durationMs: number): VideoCue[] {
  if (!Array.isArray(rawCues)) return [];
  const cleaned: VideoCue[] = [];
  for (let i = 0; i < rawCues.length; i++) {
    const item = rawCues[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const action = String(item.action ?? '').toUpperCase();
    const triggerMs = Number(item.triggerMs);
    const title = String(item.title ?? '').trim() || action;
    if (!VALID_ACTIONS_SET.has(action)) continue;
    if (!Number.isFinite(triggerMs) || triggerMs < 1500 || triggerMs > durationMs) continue;
    cleaned.push({
      id: typeof item.id === 'string' && item.id ? item.id : `cue-${i + 1}`,
      triggerMs: Math.round(triggerMs),
      action: action as MotionAction,
      title: title.slice(0, 48),
    });
  }
  cleaned.sort((a, b) => a.triggerMs - b.triggerMs);

  // Deduplicate cues closer than 2200ms
  const spaced: VideoCue[] = [];
  for (const cue of cleaned) {
    const prev = spaced[spaced.length - 1];
    if (!prev || cue.triggerMs - prev.triggerMs >= 2200) {
      spaced.push(cue);
    }
  }
  return spaced;
}

async function analyzeTranscriptWithAnthropic(
  title: string,
  durationMs: number,
  segments: TranscriptSegment[],
): Promise<VideoCue[] | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return null;

  const compactTranscript = segments
    .slice(0, 180)
    .map((s) => `[${s.startMs}] ${s.text}`)
    .join('\n');

  const prompt = `Eres un analizador de vídeos Brain Break para niños.
Título del vídeo: "${title}"
Duración: ${durationMs} ms.
Analiza la siguiente transcripción con marcas de tiempo en milisegundos [ms] y extrae una lista JSON de retos de movimiento para el niño.
Cada objeto DEBE tener:
- "id": string único ("cue-1", "cue-2"...)
- "triggerMs": número en milisegundos exacto donde ocurre el reto (mínimo 2500ms entre retos)
- "action": SOLO uno de estos valores exactos: ${SUPPORTED_ACTIONS.join(', ')}
- "title": título corto en español para niños (ej. "¡Salta el barril!", "¡Agáchate rápido!", "¡Estatua!")

Devuelve ÚNICAMENTE un array JSON válido, sin markdown ni texto extra.

Transcripción:
${compactTranscript}`;

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-3-5-haiku-latest',
        max_tokens: 1800,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) return null;
    const json = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const text = json.content?.find((c) => c.type === 'text')?.text ?? '';
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    const cues = sanitizeCues(parsed, durationMs);
    return cues.length >= 2 ? cues : null;
  } catch {
    return null;
  }
}

async function analyzeTranscriptWithGemini(
  title: string,
  durationMs: number,
  segments: TranscriptSegment[],
): Promise<VideoCue[] | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

  const compactTranscript = segments
    .slice(0, 180)
    .map((s) => `[${s.startMs}] ${s.text}`)
    .join('\n');

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `Analiza esta transcripción de un vídeo infantil Brain Break ("${title}", duración ${durationMs}ms) y extrae momentos de acción corporal separados por al menos 2500ms.\n\n${compactTranscript}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              triggerMs: { type: Type.NUMBER },
              action: { type: Type.STRING, enum: SUPPORTED_ACTIONS },
              title: { type: Type.STRING },
            },
            required: ['id', 'triggerMs', 'action', 'title'],
          },
        },
      },
    });
    const text = response.text ?? '';
    const parsed = JSON.parse(text);
    const cues = sanitizeCues(parsed, durationMs);
    return cues.length >= 2 ? cues : null;
  } catch {
    return null;
  }
}

function extractCuesFromTranscript(
  segments: TranscriptSegment[],
  durationMs: number,
): VideoCue[] {
  const rules: Array<{ pattern: RegExp; action: MotionAction; title: string }> = [
    { pattern: /\b(jump|hop|leap|salta|saltar|brinca)\b/i, action: 'JUMP', title: '¡Salta!' },
    { pattern: /\b(duck|squat|crouch|slide|agacha|agáchate|abajo)\b/i, action: 'DUCK', title: '¡Agáchate!' },
    { pattern: /\b(left|izquierda|izq)\b/i, action: 'MOVE_LEFT', title: '¡A la izquierda!' },
    { pattern: /\b(right|derecha|der)\b/i, action: 'MOVE_RIGHT', title: '¡A la derecha!' },
    { pattern: /\b(punch|hit|smash|chop|puño|puñetazo|golpea)\b/i, action: 'PUNCH', title: '¡Puñetazo!' },
    { pattern: /\b(hands up|arms up|reach|manos arriba|brazos arriba)\b/i, action: 'HANDS_UP', title: '¡Manos arriba!' },
    { pattern: /\b(freeze|stop|statue|don't move|estatua|quieto|congelado)\b/i, action: 'FREEZE', title: '¡Estatua!' },
    { pattern: /\b(run|sprint|dash|jog|corre|correr|rápido)\b/i, action: 'RUN_IN_PLACE', title: '¡Corre en el sitio!' },
  ];

  const found: VideoCue[] = [];
  for (const seg of segments) {
    for (const rule of rules) {
      if (rule.pattern.test(seg.text)) {
        found.push({
          id: `tr-${found.length + 1}`,
          triggerMs: Math.max(2500, seg.startMs + 400),
          action: rule.action,
          title: rule.title,
        });
        break;
      }
    }
  }
  return sanitizeCues(found, durationMs);
}

export function buildAutoPresetCues(durationMs: number): VideoCue[] {
  const safeDuration = Math.max(45_000, Math.min(durationMs || 180_000, 360_000));
  const pattern: Array<{ action: MotionAction; title: string }> = [
    { action: 'RUN_IN_PLACE', title: '¡Calentamiento: corre!' },
    { action: 'JUMP', title: '¡Salta el obstáculo!' },
    { action: 'MOVE_LEFT', title: '¡Esquiva a la izquierda!' },
    { action: 'DUCK', title: '¡Agáchate rápido!' },
    { action: 'MOVE_RIGHT', title: '¡Esquiva a la derecha!' },
    { action: 'PUNCH', title: '¡Puñetazo turbo!' },
    { action: 'HANDS_UP', title: '¡Manos arriba!' },
    { action: 'FREEZE', title: '¡Estatua! No te muevas' },
  ];

  const cues: VideoCue[] = [];
  let t = 6000;
  let idx = 0;
  const stepMs = 7000;
  while (t < safeDuration - 5000 && cues.length < 28) {
    const item = pattern[idx % pattern.length];
    cues.push({
      id: `auto-${idx + 1}`,
      triggerMs: t,
      action: item.action,
      title: item.title,
    });
    t += stepMs;
    idx++;
  }
  return cues;
}

export async function analyzeYouTubeVideo(input: string): Promise<AnalyzeYouTubeResponse> {
  const videoId = extractYouTubeVideoId(input);
  if (!videoId) {
    throw new Error('URL o ID de YouTube no válido.');
  }

  const meta = await fetchYouTubeMetadataAndTranscript(videoId);
  const hasTranscript = meta.segments.length > 0;

  if (hasTranscript) {
    const claudeCues = await analyzeTranscriptWithAnthropic(
      meta.title,
      meta.durationMs,
      meta.segments,
    );
    if (claudeCues) {
      return {
        videoId,
        title: meta.title,
        author: meta.author,
        durationMs: meta.durationMs,
        hasTranscript: true,
        source: 'anthropic',
        cues: claudeCues,
      };
    }

    const geminiCues = await analyzeTranscriptWithGemini(
      meta.title,
      meta.durationMs,
      meta.segments,
    );
    if (geminiCues) {
      return {
        videoId,
        title: meta.title,
        author: meta.author,
        durationMs: meta.durationMs,
        hasTranscript: true,
        source: 'gemini',
        cues: geminiCues,
      };
    }

    const keywordCues = extractCuesFromTranscript(meta.segments, meta.durationMs);
    if (keywordCues.length >= 3) {
      return {
        videoId,
        title: meta.title,
        author: meta.author,
        durationMs: meta.durationMs,
        hasTranscript: true,
        source: 'transcript-parser',
        cues: keywordCues,
      };
    }
  }

  return {
    videoId,
    title: meta.title,
    author: meta.author,
    durationMs: meta.durationMs,
    hasTranscript,
    source: 'preset',
    cues: buildAutoPresetCues(meta.durationMs),
  };
}
