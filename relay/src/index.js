// Cairnfolk relay: passes sealed packets between the two phones in one room. It cannot read them, and it keeps nothing.
import { DurableObject } from 'cloudflare:workers';

const PAGES = ['https://graemekeenan85.github.io']; // only the game's own page may connect
const LOCAL = /^http:\/\/localhost(:\d+)?$/;
const MOST = 64 * 1024, SEATS = 4; // the largest packet, and the most connections in one room

export default {
  async fetch(request, env) {
    const url = new URL(request.url), m = /^\/room\/([\w-]{16})\/([ab])$/.exec(url.pathname);
    if (url.pathname === '/') return new Response('Cairnfolk relay is running.');
    if (!m) return new Response('Not found', { status: 404 });
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const from = request.headers.get('Origin') || '';
    if (!PAGES.includes(from) && !(env.LOCAL && LOCAL.test(from))) return new Response('Not allowed', { status: 403 });
    return env.ROOM.get(env.ROOM.idFromName(m[1])).fetch(request);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking the room
  }
  async fetch(request) {
    const side = new URL(request.url).pathname.slice(-1);
    if (this.ctx.getWebSockets().length >= SEATS) { // a phone that changed network may leave an old connection behind
      const old = this.ctx.getWebSockets(side)[0];
      if (!old) return new Response('Room is full', { status: 429 });
      try { old.close(1000, 'replaced'); } catch { }
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [side]);
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, data) {
    if (typeof data === 'string') return;
    if (data.byteLength > MOST) return ws.close(1009, 'too large');
    const other = this.ctx.getTags(ws)[0] === 'a' ? 'b' : 'a';
    for (const o of this.ctx.getWebSockets(other)) { try { o.send(data); } catch { } }
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { } }
  webSocketError(ws) { try { ws.close(1011); } catch { } }
}
