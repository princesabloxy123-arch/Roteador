import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.resolve(DATA_DIR, 'gateway-state.json');

interface ClientDeviceRecord {
  id: string;
  label: string;
  allowedIp: string;
  tunnelIp: string;
  clientToken: string;
  quotaMb: number;
  usedBytes: number;
  status: 'liberado' | 'bloqueado';
  createdAt: string;
}

interface HostNodeRecord {
  id: string;
  name: string;
  nodeToken: string;
  observedIpv4: string;
  lastSeenAt: string | null;
}

interface StoredState {
  adminPasscodeHash: { salt: string; hash: string } | null;
  hostNode: HostNodeRecord;
  clients: ClientDeviceRecord[];
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('hex');
}

function createInitialState(): StoredState {
  return {
    adminPasscodeHash: null,
    hostNode: {
      id: 'node-principal',
      name: 'Meu Celular / PC Provedor',
      nodeToken: randomToken(24),
      observedIpv4: '',
      lastSeenAt: null,
    },
    clients: [
      {
        id: 'cli-1',
        label: 'Celular Cliente 01',
        allowedIp: 'Qualquer IP (via Token)',
        tunnelIp: '10.66.0.2',
        clientToken: randomToken(18),
        quotaMb: 2048,
        usedBytes: 0,
        status: 'liberado',
        createdAt: new Date().toISOString().slice(0, 10),
      },
    ],
  };
}

function loadState(): StoredState {
  ensureDataDir();
  if (!fs.existsSync(STATE_FILE)) {
    const initial = createInitialState();
    fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    return JSON.parse(raw) as StoredState;
  } catch {
    const fallback = createInitialState();
    fs.writeFileSync(STATE_FILE, JSON.stringify(fallback, null, 2), 'utf8');
    return fallback;
  }
}

let state: StoredState = loadState();

function persistState(): void {
  ensureDataDir();
  if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid state path');
  }
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

function hashPasscode(passcode: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function verifySecretEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Sessões Bearer mantidas em memória no servidor
const sessions = new Map<string, number>();
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;

function createSession(): string {
  const token = randomToken(32);
  sessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function isValidSession(authHeader?: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const expiresAt = sessions.get(token);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function isConfiguredEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function extractClientIp(req: http.IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) {
    return xff.split(',')[0].trim();
  }
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function getBaseOrigin(req: express.Request): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = typeof protoHeader === 'string' ? protoHeader.split(',')[0].trim() : req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  const cleanHost = Array.isArray(host) ? host[0] : host;
  return `${proto}://${cleanHost}`;
}

function sanitizeFilenameSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 32) || 'dispositivo';
}

interface TcpConnectionSnapshot {
  streamId: string;
  clientId: string;
  deviceLabel: string;
  sourceIp: string;
  tunnelIp: string;
  targetHost: string;
  targetPort: number;
  protocol: string;
  state: 'SYN_SENT' | 'ESTABLISHED' | 'CLOSING';
  bytesUp: number;
  bytesDown: number;
  downMbps: number;
  upMbps: number;
  totalMbps: number;
  startedAt: string;
}

interface TcpProtocolLogEntry {
  id: string;
  timestamp: string;
  protocol: string;
  tcpState: 'SYN' | 'ESTABLISHED' | 'DATA' | 'FIN' | 'RST' | 'WS_HOST' | 'PING';
  sourceIp: string;
  tunnelIp: string;
  target: string;
  deviceLabel: string;
  mbps: number;
  bytesTransferred: number;
  message: string;
}

interface TrafficTerminalEntry {
  id: string;
  timestamp: string;
  kind: 'host' | 'stream' | 'quota' | 'control';
  deviceLabel: string;
  target: string;
  mbps: number;
  bytesTransferred: number;
  message: string;
}

interface StreamTelemetryMeta {
  streamId: string;
  clientId: string;
  deviceLabel: string;
  sourceIp: string;
  tunnelIp: string;
  targetHost: string;
  targetPort: number;
  protocol: string;
  state: 'SYN_SENT' | 'ESTABLISHED' | 'CLOSING';
  bytesUp: number;
  bytesDown: number;
  windowDownBytes: number;
  windowUpBytes: number;
  lastDownMbps: number;
  lastUpMbps: number;
  lastTotalMbps: number;
  startedAtMs: number;
  startedAt: string;
}

const MAX_QUOTA_MB = 10485760; // 10 TB em MB
const MAX_TERMINAL_ENTRIES = 80;

function sanitizeTargetText(text: string, maxLen = 64): string {
  return text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen) || 'destino';
}

function detectTcpProtocol(port: number): string {
  switch (port) {
    case 443:
      return 'HTTPS/TLS (TCP:443)';
    case 80:
      return 'HTTP (TCP:80)';
    case 8080:
      return 'HTTP-ALT (TCP:8080)';
    case 8443:
      return 'HTTPS-ALT (TCP:8443)';
    case 53:
      return 'DNS (TCP:53)';
    case 22:
      return 'SSH (TCP:22)';
    case 21:
      return 'FTP (TCP:21)';
    case 25:
    case 465:
    case 587:
      return `SMTP (TCP:${port})`;
    case 143:
    case 993:
      return `IMAP (TCP:${port})`;
    case 5222:
    case 5228:
      return `PUSH/XMPP (TCP:${port})`;
    case 3478:
    case 5349:
      return `STUN/TURN (TCP:${port})`;
    default:
      return `TCP/IPv4 (:${port})`;
  }
}

function bytesToMbps(bytes: number, windowSeconds = 1): number {
  if (bytes <= 0 || windowSeconds <= 0) return 0;
  return Number(((bytes * 8) / (windowSeconds * 1_000_000)).toFixed(3));
}

function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// Conexões WebSocket ativas no Relay
let activeHostWs: WebSocket | null = null;
const activeClientSockets = new Map<string, Set<WebSocket>>();
const socketClientIp = new WeakMap<WebSocket, string>();
const streamOwner = new Map<string, { clientId: string; clientWs: WebSocket }>();
const activeStreamsMeta = new Map<string, StreamTelemetryMeta>();

let hostWindowDownBytes = 0;
let hostWindowUpBytes = 0;
let lastHostRates = { downMbps: 0, upMbps: 0, totalMbps: 0 };
const clientWindowBytes = new Map<string, { down: number; up: number }>();
const lastClientRates = new Map<string, { downMbps: number; upMbps: number; totalMbps: number }>();

let tcpTerminal: TcpProtocolLogEntry[] = [];
let trafficTerminal: TrafficTerminalEntry[] = [];
let samplerTickCount = 0;

function pushTcpEvent(entry: Omit<TcpProtocolLogEntry, 'id' | 'timestamp'>): void {
  const item: TcpProtocolLogEntry = {
    id: `tcp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  tcpTerminal = [item, ...tcpTerminal].slice(0, MAX_TERMINAL_ENTRIES);
}

function pushTrafficEvent(entry: Omit<TrafficTerminalEntry, 'id' | 'timestamp'>): void {
  const item: TrafficTerminalEntry = {
    id: `trf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  trafficTerminal = [item, ...trafficTerminal].slice(0, MAX_TERMINAL_ENTRIES);
}

function getActiveTcpConnectionsSnapshot(): TcpConnectionSnapshot[] {
  return Array.from(activeStreamsMeta.values())
    .sort((a, b) => b.startedAtMs - a.startedAtMs)
    .slice(0, 60)
    .map((m) => ({
      streamId: m.streamId,
      clientId: m.clientId,
      deviceLabel: m.deviceLabel,
      sourceIp: m.sourceIp,
      tunnelIp: m.tunnelIp,
      targetHost: m.targetHost,
      targetPort: m.targetPort,
      protocol: m.protocol,
      state: m.state,
      bytesUp: m.bytesUp,
      bytesDown: m.bytesDown,
      downMbps: m.lastDownMbps,
      upMbps: m.lastUpMbps,
      totalMbps: m.lastTotalMbps,
      startedAt: m.startedAt,
    }));
}

function getClientActiveStreamsCount(clientId: string): number {
  let count = 0;
  for (const meta of activeStreamsMeta.values()) {
    if (meta.clientId === clientId) count += 1;
  }
  return count;
}

const pendingHostTests = new Map<
  string,
  {
    startedAt: number;
    resolve: (result: {
      ok: boolean;
      hostOnline: boolean;
      latencyMs: number;
      internetReachable: boolean;
      platform: string;
      nodeVersion: string;
      message: string;
    }) => void;
  }
>();

function disconnectBlockedClient(clientId: string): void {
  const sockets = activeClientSockets.get(clientId);
  if (sockets) {
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'error', message: 'Acesso pausado pelo administrador.' }));
        ws.close(4003, 'Blocked by admin');
      }
    }
    activeClientSockets.delete(clientId);
  }
  for (const [sid, meta] of activeStreamsMeta.entries()) {
    if (meta.clientId === clientId) {
      activeStreamsMeta.delete(sid);
      streamOwner.delete(sid);
    }
  }
}

function buildHostAgentScript(wsUrl: string, nodeToken: string): string {
  return `// ============================================================================
// AGENTE PROVEDOR (Rode no seu celular via Termux ou no seu PC com Node.js 18+)
// Como instalar no Android (Termux):
//   pkg update && pkg install -y nodejs
//   node host-provedor.mjs
// ============================================================================
import dns from 'node:dns/promises';
import net from 'node:net';

const RELAY_WS_URL = ${JSON.stringify(`${wsUrl}?role=host&token=${nodeToken}`)};
const streams = new Map();

function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === '::1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return false;
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

async function connectPublicTarget(host, port) {
  const resolved = await dns.lookup(host, { family: 4 });
  if (isPrivateIp(resolved.address)) {
    throw new Error('Endereco privado bloqueado por seguranca');
  }
  return net.connect({ host: resolved.address, port: Number(port) });
}

if (typeof WebSocket === 'undefined') {
  console.error('Este script precisa de Node.js 21+ (no Termux rode: pkg upgrade nodejs -y)');
  process.exit(1);
}

function testInternetReachability() {
  return new Promise((resolve) => {
    const sock = net.connect({ host: '1.1.1.1', port: 443 });
    const timer = setTimeout(() => {
      sock.destroy();
      resolve(false);
    }, 2500);
    sock.on('connect', () => {
      clearTimeout(timer);
      sock.destroy();
      resolve(true);
    });
    sock.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

function startHost() {
  console.log('Conectando este dispositivo como nuvem provedora...');
  const ws = new WebSocket(RELAY_WS_URL);

  ws.addEventListener('open', () => {
    console.log('CONECTADO! Seu aparelho agora esta liberando internet via plataforma.');
  });

  ws.addEventListener('message', async (event) => {
    let msg;
    try { msg = JSON.parse(String(event.data)); } catch { return; }

    if (msg.type === 'ping') {
      const internetReachable = await testInternetReachability();
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({
          type: 'pong',
          testId: msg.testId,
          internetReachable,
          platform: process.platform + ' (' + process.arch + ')',
          nodeVersion: process.version,
        }));
      }
      return;
    }

    if (msg.type === 'open') {
      try {
        const socket = await connectPublicTarget(msg.host, msg.port);
        streams.set(msg.streamId, socket);
        socket.on('connect', () => {
          ws.send(JSON.stringify({ type: 'opened', streamId: msg.streamId }));
        });
        socket.on('data', (chunk) => {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'data', streamId: msg.streamId, b64: chunk.toString('base64') }));
          }
        });
        socket.on('close', () => {
          streams.delete(msg.streamId);
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'close', streamId: msg.streamId }));
        });
        socket.on('error', () => {
          streams.delete(msg.streamId);
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'close', streamId: msg.streamId }));
        });
      } catch (err) {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'error', streamId: msg.streamId, message: err.message }));
        }
      }
    } else if (msg.type === 'data') {
      const sock = streams.get(msg.streamId);
      if (sock && !sock.destroyed) {
        sock.write(Buffer.from(msg.b64, 'base64'));
      }
    } else if (msg.type === 'close') {
      const sock = streams.get(msg.streamId);
      if (sock) { sock.destroy(); streams.delete(msg.streamId); }
    }
  });

  ws.addEventListener('error', () => {
    console.error('Erro de conexao WebSocket. Se o link comeca com ais-dev-, publique o app antes de conectar pelo Termux.');
  });

  ws.addEventListener('close', (ev) => {
    for (const sock of streams.values()) sock.destroy();
    streams.clear();
    if (ev.code === 4000 || ev.code === 4001 || ev.code === 4002) {
      console.log('Desconectado da plataforma (codigo ' + ev.code + ').');
      process.exit(0);
    }
    console.log('Conexao encerrada (codigo ' + ev.code + '). Reconectando em 3s...');
    setTimeout(startHost, 3000);
  });
}

startHost();
`;
}

function buildClientReceiverScript(
  wsUrl: string,
  clientToken: string,
  label: string,
  lanMode = false
): string {
  const bindHost = lanMode ? '0.0.0.0' : '127.0.0.1';
  const modeTitle = lanMode
    ? 'MODO ROTEADOR / REDE LOCAL (0.0.0.0:8080) — Distribui para celulares no Wi-Fi sem Termux'
    : 'SETUP DE RECEBIMENTO — Modo Aparelho Local (127.0.0.1:8080)';
  const runExample = lanMode ? 'node roteador-setup.mjs' : 'node setup-cliente.mjs';

  return `// ============================================================================
// ${modeTitle}
// Dispositivo / Ponto: ${label}
// Como rodar no Roteador Linux/OpenWrt, PC ou Android (Termux com Node.js 21+):
//   ${runExample}
// ${
    lanMode
      ? 'Nos celulares conectados ao Wi-Fi, configure o Proxy para: IP do Roteador/Aparelho | Porta 8080'
      : 'Depois configure o Proxy do Wi-Fi/rede para: Servidor 127.0.0.1 | Porta 8080'
  }
// ============================================================================
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';

const RELAY_WS_URL = ${JSON.stringify(`${wsUrl}?role=client&token=${clientToken}`)};
const LOCAL_PORT = 8080;
const BIND_HOST = ${JSON.stringify(bindHost)};
const IS_LAN_MODE = ${lanMode ? 'true' : 'false'};

if (typeof WebSocket === 'undefined') {
  console.error('Este script precisa de Node.js 21+ (no Termux: pkg upgrade nodejs -y | no OpenWrt: opkg install node)');
  process.exit(1);
}

let ws = null;
const pending = new Map();

function ensureRelay() {
  if (ws && ws.readyState === 1) return Promise.resolve(ws);
  return new Promise((resolve, reject) => {
    const conn = new WebSocket(RELAY_WS_URL);
    conn.addEventListener('open', () => { ws = conn; resolve(conn); });
    conn.addEventListener('message', (event) => {
      let msg;
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      const entry = pending.get(msg.streamId);
      if (!entry) return;
      if (msg.type === 'opened') entry.onOpen();
      else if (msg.type === 'data') entry.onData(Buffer.from(msg.b64, 'base64'));
      else if (msg.type === 'close' || msg.type === 'error') {
        entry.onClose(msg.message);
        pending.delete(msg.streamId);
      }
    });
    conn.addEventListener('close', () => {
      ws = null;
      for (const [, entry] of pending) entry.onClose('Desconectado da plataforma');
      pending.clear();
    });
    conn.addEventListener('error', (err) => reject(err));
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const targetUrl = new URL(req.url || '');
    const port = Number(targetUrl.port) || 80;
    const relay = await ensureRelay();
    const streamId = crypto.randomUUID();
    pending.set(streamId, {
      onOpen: () => {
        const rawHead = \`\${req.method} \${targetUrl.pathname}\${targetUrl.search} HTTP/1.1\\r\\nHost: \${targetUrl.host}\\r\\nConnection: close\\r\\n\\r\\n\`;
        relay.send(JSON.stringify({ type: 'data', streamId, b64: Buffer.from(rawHead).toString('base64') }));
        req.on('data', (chunk) => {
          relay.send(JSON.stringify({ type: 'data', streamId, b64: chunk.toString('base64') }));
        });
      },
      onData: (buf) => res.socket?.write(buf),
      onClose: () => { if (!res.writableEnded) res.end(); },
    });
    relay.send(JSON.stringify({ type: 'open', streamId, host: targetUrl.hostname, port }));
  } catch {
    res.writeHead(502);
    res.end('Falha ao conectar via plataforma');
  }
});

server.on('connect', async (req, clientSocket) => {
  const [host, portStr] = (req.url || '').split(':');
  const port = Number(portStr) || 443;
  try {
    const relay = await ensureRelay();
    const streamId = crypto.randomUUID();
    pending.set(streamId, {
      onOpen: () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\\r\\n\\r\\n');
        clientSocket.on('data', (chunk) => {
          if (relay.readyState === 1) {
            relay.send(JSON.stringify({ type: 'data', streamId, b64: chunk.toString('base64') }));
          }
        });
      },
      onData: (buf) => { if (!clientSocket.destroyed) clientSocket.write(buf); },
      onClose: () => clientSocket.destroy(),
    });
    clientSocket.on('close', () => {
      pending.delete(streamId);
      if (relay.readyState === 1) relay.send(JSON.stringify({ type: 'close', streamId }));
    });
    relay.send(JSON.stringify({ type: 'open', streamId, host, port }));
  } catch {
    clientSocket.write('HTTP/1.1 502 Bad Gateway\\r\\n\\r\\n');
    clientSocket.destroy();
  }
});

function getLocalLanIps() {
  const ips = [];
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const item of list) {
      if (item.family === 'IPv4' && !item.internal) {
        ips.push(item.address);
      }
    }
  }
  return ips;
}

server.listen(LOCAL_PORT, BIND_HOST, () => {
  if (IS_LAN_MODE) {
    const ips = getLocalLanIps();
    console.log(\`MODO ROTEADOR / REDE LOCAL ATIVO em 0.0.0.0:\${LOCAL_PORT}\`);
    if (ips.length > 0) {
      for (const ip of ips) {
        console.log(\`  -> Nos celulares do Wi-Fi, configure Proxy Manual: Servidor \${ip} | Porta \${LOCAL_PORT}\`);
      }
    } else {
      console.log(\`  -> Configure o Proxy nos celulares para o IP local deste aparelho na porta \${LOCAL_PORT}\`);
    }
  } else {
    console.log(\`Setup receptor ativo! Aponte o Proxy HTTP do dispositivo para 127.0.0.1:\${LOCAL_PORT}\`);
  }
});
`;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));

  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'nuvem-ipv4-relay', time: new Date().toISOString() });
  });

  // --- Rotas de Autenticação do Administrador ---
  app.get('/api/auth/status', (req, res) => {
    const envPass = isConfiguredEnvPasscode();
    const configured = Boolean(envPass) || Boolean(state.adminPasscodeHash);
    const authenticated = isValidSession(req.headers.authorization);
    res.json({
      configured,
      viaEnv: Boolean(envPass),
      authenticated,
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const envPass = isConfiguredEnvPasscode();
    if (envPass || state.adminPasscodeHash) {
      res.status(409).json({ error: 'Senha de administrador já configurada.' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 128) {
      res.status(400).json({ error: 'Defina uma senha com pelo menos 4 caracteres.' });
      return;
    }
    state.adminPasscodeHash = hashPasscode(passcode);
    persistState();
    const token = createSession();
    res.json({ token });
  });

  app.post('/api/auth/login', (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode) {
      res.status(400).json({ error: 'Informe a senha de administrador.' });
      return;
    }

    const envPass = isConfiguredEnvPasscode();
    let valid = false;

    if (envPass) {
      valid = verifySecretEqual(passcode, envPass);
    } else if (state.adminPasscodeHash) {
      const attempt = hashPasscode(passcode, state.adminPasscodeHash.salt);
      valid = verifySecretEqual(attempt.hash, state.adminPasscodeHash.hash);
    } else {
      res.status(409).json({ error: 'Configure a senha inicial primeiro.' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'Senha incorreta.' });
      return;
    }

    const token = createSession();
    res.json({ token });
  });

  app.post('/api/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      sessions.delete(authHeader.slice(7).trim());
    }
    res.json({ ok: true });
  });

  // Middleware para rotas administrativas
  const requireAdmin: express.RequestHandler = (req, res, next) => {
    if (!isValidSession(req.headers.authorization)) {
      res.status(401).json({ error: 'Autenticação necessária.' });
      return;
    }
    next();
  };

  app.post('/api/auth/change-password', requireAdmin, (req, res) => {
    if (isConfiguredEnvPasscode()) {
      res.status(409).json({
        error: 'A senha está definida via variável de ambiente (ADMIN_PASSCODE). Altere nas configurações de Secrets.',
      });
      return;
    }

    const currentPasscode =
      typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode.trim() : '';
    const newPasscode =
      typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';

    if (!currentPasscode) {
      res.status(400).json({ error: 'Informe a senha atual.' });
      return;
    }
    if (newPasscode.length < 4 || newPasscode.length > 128) {
      res.status(400).json({ error: 'A nova senha deve ter entre 4 e 128 caracteres.' });
      return;
    }

    if (state.adminPasscodeHash) {
      const attempt = hashPasscode(currentPasscode, state.adminPasscodeHash.salt);
      if (!verifySecretEqual(attempt.hash, state.adminPasscodeHash.hash)) {
        res.status(401).json({ error: 'Senha atual incorreta.' });
        return;
      }
    }

    state.adminPasscodeHash = hashPasscode(newPasscode);
    persistState();
    sessions.clear();
    const token = createSession();
    res.json({ token });
  });

  // --- Rotas Administrativas da Plataforma ---
  app.get('/api/admin/state', requireAdmin, (req, res) => {
    const origin = getBaseOrigin(req);
    const wsBase = origin.replace(/^http/, 'ws') + '/ws-relay';
    const totalUsedBytes = state.clients.reduce((sum, item) => sum + (item.usedBytes || 0), 0);
    res.json({
      origin,
      wsBase,
      hostNode: {
        ...state.hostNode,
        online: activeHostWs !== null && activeHostWs.readyState === WebSocket.OPEN,
        downMbps: lastHostRates.downMbps,
        upMbps: lastHostRates.upMbps,
        totalMbps: lastHostRates.totalMbps,
        totalUsedBytes,
        activeStreams: activeStreamsMeta.size,
      },
      clients: state.clients.map((c) => {
        const rates = lastClientRates.get(c.id) || { downMbps: 0, upMbps: 0, totalMbps: 0 };
        return {
          ...c,
          connectedSockets: activeClientSockets.get(c.id)?.size || 0,
          downMbps: rates.downMbps,
          upMbps: rates.upMbps,
          totalMbps: rates.totalMbps,
          activeStreams: getClientActiveStreamsCount(c.id),
        };
      }),
      activeTcpConnections: getActiveTcpConnectionsSnapshot(),
      tcpTerminal,
      trafficTerminal,
    });
  });

  app.post('/api/admin/terminal/clear', requireAdmin, (req, res) => {
    const target = req.body?.target;
    if (target === 'tcp') {
      tcpTerminal = [];
    } else if (target === 'traffic') {
      trafficTerminal = [];
    } else {
      tcpTerminal = [];
      trafficTerminal = [];
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/host/rotate', requireAdmin, (req, res) => {
    if (activeHostWs && activeHostWs.readyState === WebSocket.OPEN) {
      activeHostWs.close(4000, 'Token rotated');
      activeHostWs = null;
    }
    activeStreamsMeta.clear();
    streamOwner.clear();
    const newName =
      typeof req.body?.name === 'string' && req.body.name.trim()
        ? req.body.name.trim().slice(0, 60)
        : state.hostNode.name;
    state.hostNode = {
      ...state.hostNode,
      name: newName,
      nodeToken: randomToken(24),
    };
    persistState();
    pushTrafficEvent({
      kind: 'control',
      deviceLabel: state.hostNode.name,
      target: 'node-token',
      mbps: 0,
      bytesTransferred: 0,
      message: `Chave do aparelho provedor rotacionada (${state.hostNode.name}).`,
    });
    res.json({ hostNode: state.hostNode });
  });

  app.post('/api/admin/host/disconnect', requireAdmin, (_req, res) => {
    if (activeHostWs && activeHostWs.readyState === WebSocket.OPEN) {
      activeHostWs.close(4002, 'Disconnected by admin');
      activeHostWs = null;
    }
    activeStreamsMeta.clear();
    streamOwner.clear();
    pushTcpEvent({
      protocol: 'WS-RELAY',
      tcpState: 'FIN',
      sourceIp: state.hostNode.observedIpv4 || 'local',
      tunnelIp: 'relay-core',
      target: 'host-agent',
      deviceLabel: state.hostNode.name,
      mbps: 0,
      bytesTransferred: 0,
      message: 'Administrador encerrou o túnel TCP/WS do aparelho provedor.',
    });
    pushTrafficEvent({
      kind: 'control',
      deviceLabel: state.hostNode.name,
      target: 'host-agent',
      mbps: 0,
      bytesTransferred: 0,
      message: 'Aparelho provedor desconectado pelo administrador.',
    });
    res.json({ ok: true, online: false });
  });

  app.post('/api/admin/host/test', requireAdmin, async (_req, res) => {
    if (!activeHostWs || activeHostWs.readyState !== WebSocket.OPEN) {
      res.json({
        ok: false,
        hostOnline: false,
        latencyMs: 0,
        internetReachable: false,
        observedIpv4: state.hostNode.observedIpv4,
        platform: '',
        nodeVersion: '',
        message:
          'Aparelho desconectado. Copie o comando do Passo 01, rode no Termux (ou PC) e clique novamente em Testar Conexão.',
      });
      return;
    }

    const testId = randomToken(8);
    const result = await new Promise<{
      ok: boolean;
      hostOnline: boolean;
      latencyMs: number;
      internetReachable: boolean;
      platform: string;
      nodeVersion: string;
      message: string;
    }>((resolve) => {
      const timer = setTimeout(() => {
        pendingHostTests.delete(testId);
        resolve({
          ok: false,
          hostOnline: true,
          latencyMs: 4500,
          internetReachable: false,
          platform: '',
          nodeVersion: '',
          message: 'O aparelho está ligado, mas não respondeu ao ping dentro de 4,5s.',
        });
      }, 4500);

      pendingHostTests.set(testId, {
        startedAt: Date.now(),
        resolve: (payload) => {
          clearTimeout(timer);
          resolve(payload);
        },
      });

      activeHostWs?.send(JSON.stringify({ type: 'ping', testId }));
    });

    pushTcpEvent({
      protocol: 'TCP:443 (PROBE)',
      tcpState: 'PING',
      sourceIp: state.hostNode.observedIpv4 || 'host',
      tunnelIp: '1.1.1.1:443',
      target: '1.1.1.1:443',
      deviceLabel: state.hostNode.name,
      mbps: 0,
      bytesTransferred: 0,
      message: result.message,
    });

    res.json({
      ...result,
      observedIpv4: state.hostNode.observedIpv4,
      testedAt: new Date().toISOString(),
    });
  });

  app.post('/api/admin/clients', requireAdmin, (req, res) => {
    const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 60) : '';
    const allowedIp =
      typeof req.body?.allowedIp === 'string' && req.body.allowedIp.trim()
        ? req.body.allowedIp.trim().slice(0, 64)
        : 'Qualquer IP (via Token)';
    const rawQuota = Number(req.body?.quotaMb);
    const quotaMb = Number.isFinite(rawQuota)
      ? Math.max(1, Math.min(MAX_QUOTA_MB, Math.round(rawQuota)))
      : 2048;

    if (!label) {
      res.status(400).json({ error: 'Informe um nome para o dispositivo.' });
      return;
    }

    const nextOctet = Math.min(250, state.clients.length + 2);
    const created: ClientDeviceRecord = {
      id: `cli-${Date.now()}`,
      label,
      allowedIp,
      tunnelIp: `10.66.0.${nextOctet}`,
      clientToken: randomToken(18),
      quotaMb,
      usedBytes: 0,
      status: 'liberado',
      createdAt: new Date().toISOString().slice(0, 10),
    };

    state.clients.unshift(created);
    persistState();
    pushTrafficEvent({
      kind: 'quota',
      deviceLabel: created.label,
      target: created.tunnelIp,
      mbps: 0,
      bytesTransferred: 0,
      message: `Dispositivo cadastrado com limite de ${created.quotaMb} MB (${(created.quotaMb / 1024).toFixed(2)} GB).`,
    });
    res.status(201).json({ client: created });
  });

  app.patch('/api/admin/clients/:id', requireAdmin, (req, res) => {
    const client = state.clients.find((c) => c.id === req.params.id);
    if (!client) {
      res.status(404).json({ error: 'Dispositivo não encontrado.' });
      return;
    }

    if (req.body?.status === 'liberado' || req.body?.status === 'bloqueado') {
      client.status = req.body.status;
      if (client.status === 'bloqueado') {
        disconnectBlockedClient(client.id);
      }
      pushTrafficEvent({
        kind: 'control',
        deviceLabel: client.label,
        target: client.tunnelIp,
        mbps: 0,
        bytesTransferred: client.usedBytes,
        message: `Status alterado para ${client.status.toUpperCase()}.`,
      });
    }
    if (req.body?.resetUsage === true) {
      client.usedBytes = 0;
      pushTrafficEvent({
        kind: 'quota',
        deviceLabel: client.label,
        target: client.tunnelIp,
        mbps: 0,
        bytesTransferred: 0,
        message: `Consumo zerado para ${client.label} (0 MB / ${client.quotaMb} MB).`,
      });
    }
    if (typeof req.body?.allowedIp === 'string' && req.body.allowedIp.trim()) {
      client.allowedIp = req.body.allowedIp.trim().slice(0, 64);
    }
    if (req.body?.quotaMb !== undefined) {
      const q = Number(req.body.quotaMb);
      if (Number.isFinite(q) && q >= 1) {
        client.quotaMb = Math.min(MAX_QUOTA_MB, Math.round(q));
        pushTrafficEvent({
          kind: 'quota',
          deviceLabel: client.label,
          target: client.tunnelIp,
          mbps: 0,
          bytesTransferred: client.usedBytes,
          message: `Franquia atualizada para ${client.quotaMb} MB (${(client.quotaMb / 1024).toFixed(2)} GB).`,
        });
      }
    }

    persistState();
    res.json({ client });
  });

  app.delete('/api/admin/clients/:id', requireAdmin, (req, res) => {
    const targetClient = state.clients.find((c) => c.id === req.params.id);
    if (!targetClient) {
      res.status(404).json({ error: 'Dispositivo não encontrado.' });
      return;
    }
    disconnectBlockedClient(req.params.id);
    state.clients = state.clients.filter((c) => c.id !== req.params.id);
    persistState();
    pushTrafficEvent({
      kind: 'control',
      deviceLabel: targetClient.label,
      target: targetClient.tunnelIp,
      mbps: 0,
      bytesTransferred: targetClient.usedBytes,
      message: `Dispositivo removido da plataforma.`,
    });
    res.json({ ok: true });
  });

  // --- Rotas de Download dos Setups (Agente Provedor e Setup Receptor) ---
  app.get('/api/agent/host.mjs', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const authOk =
      isValidSession(req.headers.authorization) ||
      (token.length > 0 && verifySecretEqual(token, state.hostNode.nodeToken));
    if (!authOk) {
      res.status(401).type('text/plain').send('Token invalido');
      return;
    }
    const wsUrl = getBaseOrigin(req).replace(/^http/, 'ws') + '/ws-relay';
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="host-provedor.mjs"');
    res.send(buildHostAgentScript(wsUrl, state.hostNode.nodeToken));
  });

  app.get('/api/setup/:clientToken/info', (req, res) => {
    const client = state.clients.find((c) =>
      verifySecretEqual(c.clientToken, req.params.clientToken || '')
    );
    if (!client) {
      res.status(404).json({ error: 'Link de setup inválido ou revogado.' });
      return;
    }
    res.json({
      label: client.label,
      allowedIp: client.allowedIp,
      tunnelIp: client.tunnelIp,
      status: client.status,
      quotaMb: client.quotaMb,
      usedMb: Number((client.usedBytes / (1024 * 1024)).toFixed(2)),
      hostOnline: activeHostWs !== null && activeHostWs.readyState === WebSocket.OPEN,
    });
  });

  app.get('/api/setup/:clientToken/cliente.mjs', (req, res) => {
    const client = state.clients.find((c) =>
      verifySecretEqual(c.clientToken, req.params.clientToken || '')
    );
    if (!client) {
      res.status(404).type('text/plain').send('Setup invalido');
      return;
    }
    const lanMode = req.query.modo === 'roteador' || req.query.lan === '1';
    const wsUrl = getBaseOrigin(req).replace(/^http/, 'ws') + '/ws-relay';
    const safeName = sanitizeFilenameSlug(client.label);
    const filename = lanMode ? `roteador-${safeName}.mjs` : `setup-${safeName}.mjs`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buildClientReceiverScript(wsUrl, client.clientToken, client.label, lanMode));
  });

  app.get('/api/setup/:clientToken/proxy.pac', (req, res) => {
    const client = state.clients.find((c) =>
      verifySecretEqual(c.clientToken, req.params.clientToken || '')
    );
    if (!client) {
      res.status(404).type('text/plain').send('PAC invalido');
      return;
    }
    const rawHost = typeof req.query.host === 'string' ? req.query.host.trim() : '';
    const pacHost = /^[a-zA-Z0-9.-]{1,64}$/.test(rawHost) ? rawHost : '127.0.0.1';
    res.setHeader('Content-Type', 'application/x-ns-proxy-autoconfig; charset=utf-8');
    res.send(
      `function FindProxyForURL(url, host) {\n  if (isPlainHostName(host) || shExpMatch(host, "127.0.0.1") || shExpMatch(host, "localhost") || shExpMatch(host, ${JSON.stringify(pacHost)})) {\n    return "DIRECT";\n  }\n  return "PROXY ${pacHost}:8080; DIRECT";\n}\n`
    );
  });

  // --- Vite Middleware (Dev) ou Estático (Prod) ---
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProdHosting =
    process.env.NODE_ENV === 'production' ||
    (fs.existsSync(distDir) &&
      Boolean(
        process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.FLY_APP_NAME
      ));

  if (!isProdHosting) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  // --- Servidor HTTP + WebSocket Relay ---
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws-relay' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://localhost:${PORT}`);
    const role = url.searchParams.get('role');
    const token = url.searchParams.get('token') || '';

    if (role === 'host') {
      if (!verifySecretEqual(token, state.hostNode.nodeToken)) {
        ws.close(4001, 'Unauthorized host token');
        return;
      }
      if (activeHostWs && activeHostWs.readyState === WebSocket.OPEN) {
        activeHostWs.close(4000, 'Replaced by newer host connection');
      }
      activeHostWs = ws;
      const hostIp = extractClientIp(req);
      state.hostNode.observedIpv4 = hostIp;
      state.hostNode.lastSeenAt = new Date().toISOString();
      persistState();

      pushTcpEvent({
        protocol: 'WS-RELAY',
        tcpState: 'WS_HOST',
        sourceIp: hostIp || 'local',
        tunnelIp: 'relay-core',
        target: 'nuvem-ipv4',
        deviceLabel: state.hostNode.name,
        mbps: 0,
        bytesTransferred: 0,
        message: `Agente provedor conectado via TCP/WebSocket (${hostIp || 'IPv4 local'}).`,
      });
      pushTrafficEvent({
        kind: 'host',
        deviceLabel: state.hostNode.name,
        target: hostIp || 'IPv4',
        mbps: 0,
        bytesTransferred: 0,
        message: `Celular provedor conectado e pronto para liberar banda (${hostIp || 'IPv4'}).`,
      });

      ws.on('message', (raw) => {
        let msg: {
          type?: string;
          testId?: string;
          internetReachable?: boolean;
          platform?: string;
          nodeVersion?: string;
          streamId?: string;
          b64?: string;
          message?: string;
        };
        try {
          msg = JSON.parse(raw.toString('utf8'));
        } catch {
          return;
        }

        if (msg.type === 'pong' && msg.testId) {
          const pendingTest = pendingHostTests.get(msg.testId);
          if (pendingTest) {
            pendingHostTests.delete(msg.testId);
            const latencyMs = Math.max(1, Date.now() - pendingTest.startedAt);
            pendingTest.resolve({
              ok: Boolean(msg.internetReachable),
              hostOnline: true,
              latencyMs,
              internetReachable: Boolean(msg.internetReachable),
              platform: msg.platform || 'Node.js',
              nodeVersion: msg.nodeVersion || '',
              message: msg.internetReachable
                ? `Conexão confirmada! Seu aparelho respondeu em ${latencyMs} ms e está pronto para liberar internet.`
                : `Aparelho conectado (${latencyMs} ms), mas sem acesso externo à internet no momento.`,
            });
          }
          return;
        }

        if (!msg.streamId) return;
        const owner = streamOwner.get(msg.streamId);
        if (!owner) return;

        const client = state.clients.find((c) => c.id === owner.clientId);
        if (!client || client.status !== 'liberado') {
          ws.send(JSON.stringify({ type: 'close', streamId: msg.streamId }));
          streamOwner.delete(msg.streamId);
          activeStreamsMeta.delete(msg.streamId);
          return;
        }

        const meta = activeStreamsMeta.get(msg.streamId);

        if (msg.type === 'opened' && meta) {
          meta.state = 'ESTABLISHED';
          pushTcpEvent({
            protocol: meta.protocol,
            tcpState: 'ESTABLISHED',
            sourceIp: meta.sourceIp,
            tunnelIp: meta.tunnelIp,
            target: `${meta.targetHost}:${meta.targetPort}`,
            deviceLabel: meta.deviceLabel,
            mbps: 0,
            bytesTransferred: 0,
            message: `Handshake TCP concluído · ${meta.targetHost}:${meta.targetPort}`,
          });
        }

        if (msg.type === 'data' && typeof msg.b64 === 'string') {
          const byteLen = Math.floor((msg.b64.length * 3) / 4);
          client.usedBytes += byteLen;
          hostWindowDownBytes += byteLen;

          const win = clientWindowBytes.get(client.id) || { down: 0, up: 0 };
          win.down += byteLen;
          clientWindowBytes.set(client.id, win);

          if (meta) {
            meta.bytesDown += byteLen;
            meta.windowDownBytes += byteLen;
          }

          if (client.usedBytes >= client.quotaMb * 1024 * 1024) {
            client.status = 'bloqueado';
            persistState();
            pushTcpEvent({
              protocol: meta?.protocol || 'TCP/IPv4',
              tcpState: 'RST',
              sourceIp: meta?.sourceIp || client.allowedIp,
              tunnelIp: client.tunnelIp,
              target: meta ? `${meta.targetHost}:${meta.targetPort}` : client.tunnelIp,
              deviceLabel: client.label,
              mbps: lastClientRates.get(client.id)?.totalMbps || 0,
              bytesTransferred: client.usedBytes,
              message: `Franquia de ${client.quotaMb} MB atingida · Conexões encerradas.`,
            });
            pushTrafficEvent({
              kind: 'quota',
              deviceLabel: client.label,
              target: client.tunnelIp,
              mbps: lastClientRates.get(client.id)?.totalMbps || 0,
              bytesTransferred: client.usedBytes,
              message: `Limite de ${client.quotaMb} MB (${(client.quotaMb / 1024).toFixed(2)} GB) atingido. Dispositivo bloqueado automaticamente.`,
            });
            disconnectBlockedClient(client.id);
            ws.send(JSON.stringify({ type: 'close', streamId: msg.streamId }));
            streamOwner.delete(msg.streamId);
            activeStreamsMeta.delete(msg.streamId);
            return;
          }
        }

        if (owner.clientWs.readyState === WebSocket.OPEN) {
          owner.clientWs.send(JSON.stringify(msg));
        }

        if (msg.type === 'close' || msg.type === 'error') {
          if (meta) {
            const elapsedSec = Math.max(0.25, (Date.now() - meta.startedAtMs) / 1000);
            const totalBytes = meta.bytesUp + meta.bytesDown;
            const avgMbps = bytesToMbps(totalBytes, elapsedSec);
            const safeErr = msg.message ? sanitizeTargetText(String(msg.message), 60) : '';
            pushTcpEvent({
              protocol: meta.protocol,
              tcpState: msg.type === 'error' ? 'RST' : 'FIN',
              sourceIp: meta.sourceIp,
              tunnelIp: meta.tunnelIp,
              target: `${meta.targetHost}:${meta.targetPort}`,
              deviceLabel: meta.deviceLabel,
              mbps: avgMbps,
              bytesTransferred: totalBytes,
              message:
                msg.type === 'error'
                  ? `Erro TCP (${safeErr || 'falha de saída'}) · ${formatBytesHuman(totalBytes)}`
                  : `Conexão encerrada (FIN) · ${formatBytesHuman(totalBytes)} (${avgMbps.toFixed(2)} Mbps méd.)`,
            });
            if (totalBytes > 0) {
              pushTrafficEvent({
                kind: 'stream',
                deviceLabel: meta.deviceLabel,
                target: `${meta.targetHost}:${meta.targetPort}`,
                mbps: avgMbps,
                bytesTransferred: totalBytes,
                message: `Fluxo encerrado (${meta.protocol}): ↓ ${formatBytesHuman(meta.bytesDown)} / ↑ ${formatBytesHuman(meta.bytesUp)}`,
              });
            }
            activeStreamsMeta.delete(msg.streamId);
          }
          streamOwner.delete(msg.streamId);
        }
      });

      ws.on('close', () => {
        if (activeHostWs === ws) {
          activeHostWs = null;
          activeStreamsMeta.clear();
          streamOwner.clear();
          pushTcpEvent({
            protocol: 'WS-RELAY',
            tcpState: 'FIN',
            sourceIp: state.hostNode.observedIpv4 || 'local',
            tunnelIp: 'relay-core',
            target: 'nuvem-ipv4',
            deviceLabel: state.hostNode.name,
            mbps: 0,
            bytesTransferred: 0,
            message: 'Túnel TCP/WS do aparelho provedor desconectado.',
          });
          pushTrafficEvent({
            kind: 'host',
            deviceLabel: state.hostNode.name,
            target: state.hostNode.observedIpv4 || 'IPv4',
            mbps: 0,
            bytesTransferred: 0,
            message: 'Agente provedor desconectado da plataforma.',
          });
        }
      });
      return;
    }

    if (role === 'client') {
      const client = state.clients.find((c) => verifySecretEqual(c.clientToken, token));
      if (!client || client.status !== 'liberado') {
        ws.close(4003, 'Client unauthorized or blocked');
        return;
      }

      const callerIp = extractClientIp(req);
      const ipRestriction = client.allowedIp.trim();
      const hasIpRestriction =
        ipRestriction &&
        !ipRestriction.toLowerCase().includes('qualquer') &&
        ipRestriction !== '*';
      if (hasIpRestriction && callerIp && callerIp !== ipRestriction) {
        ws.close(4003, 'IP mismatch');
        return;
      }

      let socketSet = activeClientSockets.get(client.id);
      if (!socketSet) {
        socketSet = new Set();
        activeClientSockets.set(client.id, socketSet);
      }
      socketSet.add(ws);
      socketClientIp.set(ws, callerIp || client.tunnelIp);

      pushTcpEvent({
        protocol: 'WS-CLIENT',
        tcpState: 'ESTABLISHED',
        sourceIp: callerIp || 'cliente',
        tunnelIp: client.tunnelIp,
        target: 'relay-core',
        deviceLabel: client.label,
        mbps: 0,
        bytesTransferred: 0,
        message: `Setup receptor conectado (${callerIp || 'IP local'} -> Túnel ${client.tunnelIp}).`,
      });

      ws.on('message', (raw) => {
        if (client.status !== 'liberado' || !activeHostWs || activeHostWs.readyState !== WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'error',
              message:
                client.status !== 'liberado'
                  ? 'Acesso bloqueado na plataforma.'
                  : 'Aparelho provedor offline.',
            })
          );
          return;
        }

        let msg: { type?: string; streamId?: string; host?: string; port?: number; b64?: string };
        try {
          msg = JSON.parse(raw.toString('utf8'));
        } catch {
          return;
        }
        if (!msg.streamId) return;

        if (msg.type === 'open') {
          const targetHost = sanitizeTargetText(String(msg.host || 'desconhecido'), 64);
          const rawPort = Number(msg.port);
          const targetPort = Number.isFinite(rawPort) && rawPort >= 1 && rawPort <= 65535 ? Math.round(rawPort) : 443;
          const protocol = detectTcpProtocol(targetPort);
          const sourceIp = socketClientIp.get(ws) || callerIp || client.tunnelIp;

          streamOwner.set(msg.streamId, { clientId: client.id, clientWs: ws });
          activeStreamsMeta.set(msg.streamId, {
            streamId: msg.streamId,
            clientId: client.id,
            deviceLabel: client.label,
            sourceIp,
            tunnelIp: client.tunnelIp,
            targetHost,
            targetPort,
            protocol,
            state: 'SYN_SENT',
            bytesUp: 0,
            bytesDown: 0,
            windowDownBytes: 0,
            windowUpBytes: 0,
            lastDownMbps: 0,
            lastUpMbps: 0,
            lastTotalMbps: 0,
            startedAtMs: Date.now(),
            startedAt: new Date().toISOString(),
          });

          pushTcpEvent({
            protocol,
            tcpState: 'SYN',
            sourceIp,
            tunnelIp: client.tunnelIp,
            target: `${targetHost}:${targetPort}`,
            deviceLabel: client.label,
            mbps: 0,
            bytesTransferred: 0,
            message: `Solicitando abertura TCP -> ${targetHost}:${targetPort}`,
          });
        } else if (msg.type === 'data' && typeof msg.b64 === 'string') {
          const byteLen = Math.floor((msg.b64.length * 3) / 4);
          client.usedBytes += byteLen;
          hostWindowUpBytes += byteLen;

          const win = clientWindowBytes.get(client.id) || { down: 0, up: 0 };
          win.up += byteLen;
          clientWindowBytes.set(client.id, win);

          const meta = activeStreamsMeta.get(msg.streamId);
          if (meta) {
            meta.bytesUp += byteLen;
            meta.windowUpBytes += byteLen;
          }

          if (client.usedBytes >= client.quotaMb * 1024 * 1024) {
            client.status = 'bloqueado';
            persistState();
            pushTrafficEvent({
              kind: 'quota',
              deviceLabel: client.label,
              target: client.tunnelIp,
              mbps: lastClientRates.get(client.id)?.totalMbps || 0,
              bytesTransferred: client.usedBytes,
              message: `Limite de ${client.quotaMb} MB atingido no upload. Dispositivo bloqueado.`,
            });
            disconnectBlockedClient(client.id);
            return;
          }
        } else if (msg.type === 'close') {
          const meta = activeStreamsMeta.get(msg.streamId);
          if (meta) {
            const totalBytes = meta.bytesUp + meta.bytesDown;
            const elapsedSec = Math.max(0.25, (Date.now() - meta.startedAtMs) / 1000);
            const avgMbps = bytesToMbps(totalBytes, elapsedSec);
            pushTcpEvent({
              protocol: meta.protocol,
              tcpState: 'FIN',
              sourceIp: meta.sourceIp,
              tunnelIp: meta.tunnelIp,
              target: `${meta.targetHost}:${meta.targetPort}`,
              deviceLabel: meta.deviceLabel,
              mbps: avgMbps,
              bytesTransferred: totalBytes,
              message: `Cliente encerrou TCP (FIN) · ${formatBytesHuman(totalBytes)}`,
            });
            activeStreamsMeta.delete(msg.streamId);
          }
          streamOwner.delete(msg.streamId);
        }

        activeHostWs.send(JSON.stringify(msg));
      });

      ws.on('close', () => {
        activeClientSockets.get(client.id)?.delete(ws);
        for (const [sid, owner] of streamOwner.entries()) {
          if (owner.clientWs === ws) {
            streamOwner.delete(sid);
            activeStreamsMeta.delete(sid);
            if (activeHostWs && activeHostWs.readyState === WebSocket.OPEN) {
              activeHostWs.send(JSON.stringify({ type: 'close', streamId: sid }));
            }
          }
        }
      });
      return;
    }

    if (role === 'probe') {
      ws.send(JSON.stringify({ type: 'probe_ok', serverTime: new Date().toISOString() }));
      ws.close(1000, 'Probe ok');
      return;
    }

    ws.close(4000, 'Invalid role');
  });

  // Amostrador real de Mbps por segundo (Host, Clientes e Streams TCP/IP)
  setInterval(() => {
    samplerTickCount += 1;

    const hostDownMbps = bytesToMbps(hostWindowDownBytes, 1);
    const hostUpMbps = bytesToMbps(hostWindowUpBytes, 1);
    const hostTotalMbps = Number((hostDownMbps + hostUpMbps).toFixed(3));
    const tickTotalHostBytes = hostWindowDownBytes + hostWindowUpBytes;

    lastHostRates = {
      downMbps: hostDownMbps,
      upMbps: hostUpMbps,
      totalMbps: hostTotalMbps,
    };
    hostWindowDownBytes = 0;
    hostWindowUpBytes = 0;

    for (const c of state.clients) {
      const win = clientWindowBytes.get(c.id);
      if (win) {
        const downMbps = bytesToMbps(win.down, 1);
        const upMbps = bytesToMbps(win.up, 1);
        const totalMbps = Number((downMbps + upMbps).toFixed(3));
        lastClientRates.set(c.id, { downMbps, upMbps, totalMbps });
        if (samplerTickCount % 3 === 0 && win.down + win.up > 0) {
          const usedMb = (c.usedBytes / (1024 * 1024)).toFixed(2);
          const usedGb = (c.usedBytes / (1024 * 1024 * 1024)).toFixed(3);
          const quotaGb = (c.quotaMb / 1024).toFixed(2);
          pushTrafficEvent({
            kind: 'stream',
            deviceLabel: c.label,
            target: c.tunnelIp,
            mbps: totalMbps,
            bytesTransferred: win.down + win.up,
            message: `Puxando ${totalMbps.toFixed(2)} Mbps (↓ ${downMbps.toFixed(2)} / ↑ ${upMbps.toFixed(2)}) · Consumo: ${usedMb} MB (${usedGb} GB) de ${c.quotaMb} MB (${quotaGb} GB)`,
          });
        }
      } else {
        lastClientRates.set(c.id, { downMbps: 0, upMbps: 0, totalMbps: 0 });
      }
    }
    clientWindowBytes.clear();

    for (const meta of activeStreamsMeta.values()) {
      const sDown = bytesToMbps(meta.windowDownBytes, 1);
      const sUp = bytesToMbps(meta.windowUpBytes, 1);
      meta.lastDownMbps = sDown;
      meta.lastUpMbps = sUp;
      meta.lastTotalMbps = Number((sDown + sUp).toFixed(3));
      meta.windowDownBytes = 0;
      meta.windowUpBytes = 0;
    }

    if (samplerTickCount % 3 === 0 && tickTotalHostBytes > 0) {
      const totalUsedBytes = state.clients.reduce((sum, item) => sum + (item.usedBytes || 0), 0);
      pushTrafficEvent({
        kind: 'host',
        deviceLabel: state.hostNode.name,
        target: `${activeStreamsMeta.size} conexões TCP`,
        mbps: hostTotalMbps,
        bytesTransferred: tickTotalHostBytes,
        message: `Saída total do provedor: ${hostTotalMbps.toFixed(2)} Mbps (↓ ${hostDownMbps.toFixed(2)} / ↑ ${hostUpMbps.toFixed(2)}) · Acumulado: ${formatBytesHuman(totalUsedBytes)}`,
      });
    }
  }, 1000);

  // Persistir consumo acumulado periodicamente
  setInterval(() => {
    try {
      persistState();
    } catch {
      // Ignore background save error
    }
  }, 15000);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Nuvem IPv4 & Relay rodando em http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Erro ao iniciar servidor:', err);
  process.exit(1);
});
