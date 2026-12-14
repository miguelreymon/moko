import type { IncomingMessage, ServerResponse } from 'http';

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (data: unknown) => void;
}

export default function handler(req: IncomingMessage, res: VercelResponse) {
  const host = req.headers.host || '';
  const proto = String(req.headers['x-forwarded-proto'] || 'https');
  res.status(200).json({
    port: 443,
    lanIps: [],
    origin: host ? `${proto}://${host}` : '',
    wsAvailable: false,
  });
}
