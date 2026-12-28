// Project: MONEYPENNY | Version: 0.5.10 | Change ID: CHG-MNP-20261228-WO18 | Date: 2026-12-28 | Purpose: serve the Moneypenny Chat files to the product sites.
// The four files are public and hold no data, so a browser may load them without signed headers. Only these exact paths are open; every other route stays signed.
import { CHAT_FILES } from './chat.gen.js';

/** The response for a chat file, or null when the request is not one (the caller then carries on as before). */
export function chatResponse(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const path = new URL(request.url).pathname;
  if (!Object.hasOwn(CHAT_FILES, path)) return null;
  const [type, text] = CHAT_FILES[path];
  return new Response(request.method === 'HEAD' ? null : text, {
    status: 200,
    headers: {
      'content-type': type,
      'cache-control': 'public, max-age=300', // short, so a corrected answer reaches the sites quickly
      'access-control-allow-origin': '*', // the sites on other hosts fetch kb.json
      'cross-origin-resource-policy': 'cross-origin',
      'x-content-type-options': 'nosniff',
    },
  });
}
