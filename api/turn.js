import { takeTurn } from '../server/play.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Send a turn with POST.' });
  if (Number(req.headers['content-length'] ?? 0) > 16384) return res.status(413).json({ error: 'That turn is too large.' });
  let input;
  try { input = req.body; } catch { return res.status(400).json({ error: 'That turn could not be read.' }); }
  const { status, body, headers } = await takeTurn(input);
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  return res.status(status).json(body);
}
