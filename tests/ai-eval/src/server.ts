// The mock provider as a web server, for the evaluation stack: the gateway function calls it in place of the real one
// (ANTHROPIC_BASE_URL). GET /leaks tells how many known names were received. Nothing received is stored or printed.
import { createServer } from 'node:http';

import type { ModelRequest } from '../../../supabase/functions/ai-gateway/gateway.ts';

import { leaks, willing } from './mock.ts';

const PORT = 8787;
let requests = 0;
let leaked = 0;

createServer((req, res) => {
  const send = (status: number, value: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(value));
  };
  if (req.method === 'GET') return send(200, { requests, leaked });
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (d: string) => (body += d));
  req.on('end', () => {
    try {
      const request = JSON.parse(body) as ModelRequest;
      requests += 1;
      leaked += leaks(request).length;
      const a = willing(request);
      send(200, {
        id: `msg_mock_${requests}`,
        type: 'message',
        role: 'assistant',
        model: a.model,
        content: [{ type: 'text', text: a.text }],
        stop_reason: a.stopReason,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    } catch {
      send(400, {
        type: 'error',
        error: { type: 'invalid_request_error', message: 'mock: unexpected request' },
      });
    }
  });
}).listen(PORT, '0.0.0.0', () => console.warn(`mock provider on ${PORT}`));
