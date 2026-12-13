// ETC-client smoke test: run `node tests/smoke.mjs` from the repo root (Node >= 18, no deps, no browser; exit 0 = all pass, 1 = any fail).
// Covers static refs, syntax, branding leftovers, ws-config contract, theme files, a mock-WebSocket protocol-shape check, and dead-code removal.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passCount = 0;
let failCount = 0;

function check(name, ok, detail = '') {
  if (ok) {
    passCount += 1;
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failCount += 1;
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function readText(rel) {
  try {
    return fs.readFileSync(path.join(root, rel), 'utf8');
  } catch {
    return null;
  }
}

function isFile(abs) {
  try {
    return fs.statSync(abs).isFile();
  } catch {
    return false;
  }
}

// ---------- 1. Static reference integrity ----------
function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function checkStaticRefs(indexHtml) {
  if (indexHtml === null) {
    check('static-refs: index.html readable', false, 'index.html missing/unreadable');
    return;
  }
  const refs = [];
  const seen = new Set();
  const re = /\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  let m;
  while ((m = re.exec(indexHtml)) !== null) {
    const raw = decodeEntities((m[1] ?? m[2] ?? m[3] ?? '').trim());
    if (!raw || raw.startsWith('#') || raw.startsWith('//')) continue;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) continue; // http:, https:, mailto:, data:, ...
    const noQuery = raw.split(/[?#]/)[0];
    if (!noQuery) continue;
    if (seen.has(noQuery)) continue;
    seen.add(noQuery);
    refs.push(noQuery);
  }
  check('static-refs: found local references', refs.length > 0, `${refs.length} unique local ref(s)`);
  for (const ref of refs) {
    let decoded;
    try {
      decoded = decodeURIComponent(ref);
    } catch {
      check(`static-refs: ${ref}`, false, 'invalid URL encoding');
      continue;
    }
    const rel = decoded.replace(/^\/+/, '');
    const abs = path.resolve(root, rel);
    const inside = abs === root || abs.startsWith(root + path.sep);
    check(`static-refs: ${ref}`, inside && isFile(abs), inside ? rel : 'escapes repo root');
  }
}

// ---------- 2. Syntax check (compile only, never execute) ----------
function checkSyntax() {
  for (const rel of ['client.js', 'ws-config.js', 'icon.js']) {
    const code = readText(rel);
    if (code === null) {
      check(`syntax: ${rel}`, false, 'file missing/unreadable');
      continue;
    }
    try {
      new vm.Script(code, { filename: rel });
      check(`syntax: ${rel}`, true, 'compiles');
    } catch (err) {
      check(`syntax: ${rel}`, false, String(err && err.message ? err.message : err));
    }
  }
}

// ---------- 3. Branding / hard-coded leftovers ----------
// Note: an attribution link to CrosSt-Chat in README/index is allowed; only the
// specific upstream-service leftovers below are forbidden.
function checkBranding(clientJs, indexHtml) {
  const combined = `${clientJs ?? ''}\n${indexHtml ?? ''}`;
  const readable = clientJs !== null && indexHtml !== null;
  for (const term of ['mintaka', 'staff@crosst', 'buzzheavier', 'CloudCone']) {
    check(
      `branding: no "${term}" in client.js+index.html`,
      readable && !combined.toLowerCase().includes(term.toLowerCase()),
      readable ? '' : 'client.js or index.html missing/unreadable',
    );
  }
  const m = clientJs === null
    ? null
    : clientJs.match(/clientName\s*=\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/);
  if (!m) {
    check('branding: clientName found and free of 十字街', false, 'clientName assignment not found in client.js');
  } else {
    check(
      'branding: clientName found and free of 十字街',
      m[2].length > 0 && !m[2].includes('十字街'),
      `clientName=${JSON.stringify(m[2])}`,
    );
  }
}

// ---------- 4. ws-config contract ----------
// Contract: UMD module exporting resolveWsAddress({search, stored, protocol, host, hostname})
// -> {address, source, channel}. `search`/`protocol`/`host`/`hostname` mirror
// location.search / location.protocol / location.host / location.hostname;
// `stored` is the previously saved address string, or null.
function checkWsConfig() {
  let resolveWsAddress = null;
  try {
    const require = createRequire(import.meta.url);
    const mod = require(path.join(root, 'ws-config.js'));
    resolveWsAddress =
      (mod && typeof mod.resolveWsAddress === 'function' && mod.resolveWsAddress) ||
      (mod && mod.default && typeof mod.default.resolveWsAddress === 'function' && mod.default.resolveWsAddress) ||
      (typeof mod === 'function' && mod) ||
      null;
    if (!resolveWsAddress) throw new Error('module loaded but exports no resolveWsAddress function');
    check('ws-config: loads via require and exports resolveWsAddress', true);
  } catch (err) {
    check('ws-config: loads via require and exports resolveWsAddress', false,
      `load failed (file missing or not UMD?): ${err && err.message ? err.message : err}`);
    return;
  }

  const base = { search: '', stored: null, protocol: 'https:', host: 'example.com', hostname: 'example.com' };
  const cases = [
    {
      name: 'ws-config: ?公共聊天室 -> channel 公共聊天室',
      input: { ...base, search: '?公共聊天室' },
      ok: (r) => r.channel === '公共聊天室',
      want: 'channel=公共聊天室',
    },
    {
      name: 'ws-config: ?频道&ws=<encoded> -> address/source=url/channel',
      input: { ...base, search: '?频道&ws=wss%3A%2F%2Fexample.com%2Fchat-ws' },
      ok: (r) => r.address === 'wss://example.com/chat-ws' && r.source === 'url' && r.channel === '频道',
      want: 'address=wss://example.com/chat-ws source=url channel=频道',
    },
    {
      name: 'ws-config: stored wins over same-origin',
      input: { ...base, search: '?公共聊天室', stored: 'wss://stored.example.com/chat-ws' },
      ok: (r) => r.address === 'wss://stored.example.com/chat-ws'
        && r.channel === '公共聊天室'
        && typeof r.source === 'string'
        && !['url', 'same-origin', 'same_origin', 'origin', 'default'].includes(r.source),
      want: 'address=wss://stored.example.com/chat-ws (source=stored-ish) channel=公共聊天室',
    },
    {
      name: 'ws-config: https example.com -> wss://example.com/chat-ws',
      input: { ...base },
      ok: (r) => r.address === 'wss://example.com/chat-ws',
      want: 'address=wss://example.com/chat-ws',
    },
    {
      name: 'ws-config: http 127.0.0.1:8000 -> ws://127.0.0.1:52764',
      input: { search: '', stored: null, protocol: 'http:', host: '127.0.0.1:8000', hostname: '127.0.0.1' },
      ok: (r) => r.address === 'ws://127.0.0.1:52764',
      want: 'address=ws://127.0.0.1:52764',
    },
    {
      name: 'ws-config: file: -> ws://127.0.0.1:52764',
      input: { search: '?公共聊天室', stored: null, protocol: 'file:', host: '', hostname: '' },
      ok: (r) => r.address === 'ws://127.0.0.1:52764' && r.channel === '公共聊天室',
      want: 'address=ws://127.0.0.1:52764 channel=公共聊天室',
    },
    {
      name: 'ws-config: ws=javascript:... ignored, falls back',
      input: { ...base, search: '?频道&ws=javascript%3Aalert(1)' },
      ok: (r) => r.address === 'wss://example.com/chat-ws' && r.source !== 'url' && r.channel === '频道',
      want: 'address=wss://example.com/chat-ws source!=url channel=频道',
    },
    {
      name: 'ws-config: ws with userinfo ignored, falls back',
      input: { ...base, search: '?频道&ws=wss%3A%2F%2Fuser%3Apass%40example.com%2Fchat-ws' },
      ok: (r) => r.address === 'wss://example.com/chat-ws' && r.source !== 'url' && r.channel === '频道',
      want: 'address=wss://example.com/chat-ws source!=url channel=频道',
    },
  ];

  for (const c of cases) {
    let result;
    try {
      result = resolveWsAddress({ ...c.input });
    } catch (err) {
      check(c.name, false, `threw: ${err && err.message ? err.message : err}; want ${c.want}`);
      continue;
    }
    const got = result && typeof result === 'object'
      ? `address=${result.address} source=${result.source} channel=${result.channel}`
      : `returned ${JSON.stringify(result)}`;
    let ok = false;
    try { ok = !!(result && c.ok(result)); } catch { ok = false; }
    check(c.name, ok, ok ? got : `got ${got}; want ${c.want}`);
  }
}

// ---------- 5. Theme completeness ----------
function extractStringArray(code, varName) {
  if (code === null) return null;
  const m = code.match(new RegExp(`\\b${varName}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
  if (!m) return null;
  const out = [];
  const re = /'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"|`([^`\\]*(?:\\.[^`\\]*)*)`/g;
  let s;
  while ((s = re.exec(m[1])) !== null) {
    const raw = s[1] ?? s[2] ?? s[3] ?? '';
    out.push(raw.replace(/\\(.)/g, '$1'));
  }
  return out;
}

function checkThemes(clientJs) {
  const schemes = extractStringArray(clientJs, 'schemes');
  if (!schemes || schemes.length === 0) {
    check('themes: schemes array extracted from client.js', false, 'not found or empty');
  } else {
    check('themes: schemes array extracted from client.js', true, `${schemes.length} scheme(s)`);
    for (const name of schemes) {
      const rel = path.join('schemes', `${name}.css`);
      check(`themes: schemes/${name}.css exists`, isFile(path.join(root, rel)));
    }
  }
  const highlights = extractStringArray(clientJs, 'highlights');
  if (!highlights || highlights.length === 0) {
    check('themes: highlights array extracted from client.js', false, 'not found or empty');
  } else {
    check('themes: highlights array extracted from client.js', true, `${highlights.length} highlight(s)`);
    for (const name of highlights) {
      const rel = path.join('vendor', 'hljs', 'styles', `${name}.min.css`);
      check(`themes: vendor/hljs/styles/${name}.min.css exists`, isFile(path.join(root, rel)));
    }
  }
}

// ---------- 6. Mock WebSocket protocol smoke ----------
// Minimal RFC 6455 server (node:http upgrade + node:crypto accept hash) and a
// hand-rolled masked-frame client (node:net). This only verifies the JSON
// protocol shape against a mock — it is NOT a browser test and does not load
// or execute client.js.
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsAccept(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

function encodeFrame(payload, { opcode = 0x1, mask = false } = {}) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  let header;
  if (data.length < 126) {
    header = Buffer.alloc(2);
    header[1] = data.length;
  } else if (data.length <= 0xffff) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  header[0] = 0x80 | opcode;
  if (!mask) return Buffer.concat([header, data]);
  header[1] |= 0x80;
  const maskKey = crypto.randomBytes(4);
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 1) masked[i] = data[i] ^ maskKey[i % 4];
  return Buffer.concat([header, maskKey, masked]);
}

class FrameParser {
  constructor() { this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    const frames = [];
    for (;;) {
      if (this.buf.length < 2) break;
      const opcode = this.buf[0] & 0x0f;
      const masked = (this.buf[1] & 0x80) !== 0;
      let len = this.buf[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buf.length < offset + 2) break;
        len = this.buf.readUInt16BE(offset);
        offset += 2;
      } else if (len === 127) {
        if (this.buf.length < offset + 8) break;
        const big = this.buf.readBigUInt64BE(offset);
        if (big > 1048576n) throw new Error('frame too large');
        len = Number(big);
        offset += 8;
      }
      let maskKey = null;
      if (masked) {
        if (this.buf.length < offset + 4) break;
        maskKey = this.buf.subarray(offset, offset + 4);
        offset += 4;
      }
      if (this.buf.length < offset + len) break;
      let payload = Buffer.from(this.buf.subarray(offset, offset + len));
      if (maskKey) {
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= maskKey[i % 4];
      }
      this.buf = this.buf.subarray(offset + len);
      frames.push({ opcode, payload });
    }
    return frames;
  }
}

async function checkMockWs() {
  console.log('NOTE mock-ws: protocol-shape check against a local mock only; not a browser test, client.js is not executed.');
  const serverReceived = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${wsAccept(key)}\r\n\r\n`,
    );
    const parser = new FrameParser();
    socket.on('data', (chunk) => {
      let frames;
      try { frames = parser.push(chunk); } catch { socket.destroy(); return; }
      for (const frame of frames) {
        if (frame.opcode === 0x8) { // close
          socket.write(encodeFrame(Buffer.alloc(0), { opcode: 0x8 }));
          socket.end();
          continue;
        }
        if (frame.opcode === 0x9) { // ws ping -> ws pong
          socket.write(encodeFrame(frame.payload, { opcode: 0xa }));
          continue;
        }
        if (frame.opcode !== 0x1) continue;
        let msg;
        try { msg = JSON.parse(frame.payload.toString('utf8')); } catch { continue; }
        serverReceived.push(msg);
        let reply = null;
        if (msg.cmd === 'join') reply = { cmd: 'onlineSet', nicks: [], ver: 'mock' };
        else if (msg.cmd === 'chat') reply = { cmd: 'chat', nick: 'smoke', text: msg.text };
        else if (msg.cmd === 'ping') reply = { cmd: 'pong' };
        if (reply) socket.write(encodeFrame(JSON.stringify(reply)));
      }
    });
  });

  let client = null;
  const run = async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address();
    const clientKey = crypto.randomBytes(16).toString('base64');
    const received = [];
    const waiters = [];
    const deliver = (msg) => {
      const waiter = waiters.shift();
      if (waiter) waiter(msg);
      else received.push(msg);
    };
    const nextMessage = () => (received.length
      ? Promise.resolve(received.shift())
      : new Promise((resolve) => waiters.push(resolve)));

    let handshakeOk = false;
    await new Promise((resolve, reject) => {
      client = net.connect(port, '127.0.0.1', () => {
        client.write(
          'GET /chat-ws HTTP/1.1\r\n'
          + `Host: 127.0.0.1:${port}\r\n`
          + 'Upgrade: websocket\r\n'
          + 'Connection: Upgrade\r\n'
          + `Sec-WebSocket-Key: ${clientKey}\r\n`
          + 'Sec-WebSocket-Version: 13\r\n\r\n',
        );
      });
      sockets.add(client);
      client.on('error', reject);
      let head = Buffer.alloc(0);
      const parser = new FrameParser();
      client.on('data', (chunk) => {
        let rest = chunk;
        if (!handshakeOk) {
          head = Buffer.concat([head, chunk]);
          const idx = head.indexOf('\r\n\r\n');
          if (idx === -1) return;
          const headText = head.subarray(0, idx).toString('latin1');
          rest = head.subarray(idx + 4);
          const acceptMatch = headText.match(/sec-websocket-accept:\s*(\S+)/i);
          if (!/^HTTP\/1\.1 101/.test(headText) || !acceptMatch || acceptMatch[1] !== wsAccept(clientKey)) {
            reject(new Error(`bad handshake response: ${headText.split('\r\n')[0]}`));
            return;
          }
          handshakeOk = true;
          resolve();
          if (rest.length === 0) return;
        }
        let frames;
        try { frames = parser.push(rest); } catch (err) { reject(err); return; }
        for (const frame of frames) {
          if (frame.opcode === 0x1) {
            try { deliver(JSON.parse(frame.payload.toString('utf8'))); } catch { /* ignore */ }
          }
        }
      });
    });
    check('mock-ws: handshake 101 + Sec-WebSocket-Accept verified', handshakeOk);

    const sendJson = (obj) => client.write(encodeFrame(JSON.stringify(obj), { mask: true }));
    const replies = [];
    sendJson({ cmd: 'join', channel: 'test', nick: 'smoke', clientName: '[ETO-Chat 网页版]' });
    replies.push(await nextMessage());
    sendJson({ cmd: 'chat', text: 'hello' });
    replies.push(await nextMessage());
    sendJson({ cmd: 'ping' });
    replies.push(await nextMessage());

    const cmds = replies.map((r) => r && r.cmd);
    check(
      'mock-ws: reply cmd sequence onlineSet -> chat -> pong',
      JSON.stringify(cmds) === JSON.stringify(['onlineSet', 'chat', 'pong']),
      `got ${JSON.stringify(cmds)}`,
    );
    check(
      'mock-ws: onlineSet payload {nicks:[], ver:"mock"}',
      Array.isArray(replies[0]?.nicks) && replies[0].nicks.length === 0 && replies[0].ver === 'mock',
      JSON.stringify(replies[0]),
    );
    check(
      'mock-ws: chat echo {nick:"smoke", text:"hello"}',
      replies[1]?.nick === 'smoke' && replies[1]?.text === 'hello',
      JSON.stringify(replies[1]),
    );
    check('mock-ws: pong reply', replies[2]?.cmd === 'pong', JSON.stringify(replies[2]));
    const join = serverReceived.find((m) => m.cmd === 'join');
    check(
      'mock-ws: server received join {channel:"test", nick:"smoke", clientName:"[ETO-Chat 网页版]"}',
      !!join && join.channel === 'test' && join.nick === 'smoke' && join.clientName === '[ETO-Chat 网页版]',
      JSON.stringify(join ?? null),
    );
    check(
      'mock-ws: server received chat/ping in order',
      JSON.stringify(serverReceived.map((m) => m.cmd)) === JSON.stringify(['join', 'chat', 'ping'])
        && serverReceived[1]?.text === 'hello',
      JSON.stringify(serverReceived.map((m) => m.cmd)),
    );
  };

  let timer = null;
  try {
    const guarded = run();
    guarded.catch(() => {}); // timeout path may leave it rejecting later
    await Promise.race([
      guarded,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timed out after 5s')), 5000);
      }),
    ]);
  } catch (err) {
    check('mock-ws: sequence completes within 5s', false, String(err && err.message ? err.message : err));
  } finally {
    if (timer) clearTimeout(timer);
    for (const s of sockets) s.destroy();
    if (client) client.destroy();
    await new Promise((resolve) => server.close(() => resolve()));
  }
}

// ---------- 7. Dead code removed ----------
function checkDeadCode() {
  check('dead-code: js/ absent', !fs.existsSync(path.join(root, 'js')));
  check('dead-code: css/ absent', !fs.existsSync(path.join(root, 'css')));
  const orig = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name === '.git') continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.name.toLowerCase().endsWith('.orig')) orig.push(path.relative(root, abs));
    }
  };
  walk(root);
  check('dead-code: no *.orig files', orig.length === 0, orig.length ? orig.join(', ') : '');
}


// ---------- 8. UX 借鉴批次（首页表单/弹窗/补全/预览/菜单/主题/LICENSE） ----------
function checkUxBatch(clientJs, indexHtml) {
  const html = indexHtml ?? '';
  const js = clientJs ?? '';
  for (const id of [
    'home-panel', 'home-channel', 'home-dice', 'home-nick', 'home-password',
    'home-remember', 'home-color', 'home-notice', 'home-channels',
    'home-prev-channels', 'join-modal', 'join-nick', 'join-password',
    'join-remember', 'join-color', 'join-saved-yes', 'command-popup',
    'preview', 'preview-button', 'user-menu', 'desktop-notify', 'show-help',
  ]) {
    check(`ux: index.html has #${id}`, html.includes(`id="${id}"`));
  }
  check('ux: password fields use type=password',
    (html.match(/type="password"/g) ?? []).length >= 2);
  check('ux: color pickers present',
    (html.match(/type="color"/g) ?? []).length >= 2);
  check('ux: no window.prompt/confirm in client.js',
    !/window\.(prompt|confirm)\s*\(/.test(js));
  check('ux: SLASH_COMMANDS includes /help',
    /SLASH_COMMANDS\s*=\s*\[/.test(js) && js.includes("name: 'help'"));
  check('ux: /help intercepted locally',
    js.includes('showHelpMessage') && js.includes('^\\/help'));
  const emojiBlock = js.match(/EMOJI_SHORTCODES\s*=\s*\{([\s\S]*?)\n\};/);
  const emojiCount = emojiBlock
    ? (emojiBlock[1].match(/':[a-z0-9_+-]+:':/g) ?? []).length : 0;
  check('ux: emoji shortcode map >= 40 entries', emojiCount >= 40,
    `${emojiCount} entries`);
  for (const needle of [
    'prevChannels', 'ignored-users', 'desktop-notify', 'saved-color',
    'eto-pending-join', 'publicchannels', 'MAX_MESSAGES = 3000',
  ]) {
    check(`ux: client.js mentions ${needle}`, js.includes(needle));
  }
  const schemes = extractStringArray(clientJs, 'schemes') ?? [];
  for (const name of ['黑色系 - 纯黑', '黑色系 - 终端', '白色系 - 晨光']) {
    check(`ux: scheme ${name} whitelisted + file exists`,
      schemes.includes(name) && isFile(path.join(root, 'schemes', `${name}.css`)));
  }
  const hanyue = readText(path.join('schemes', '黑色系 - 寒夜.css')) ?? '';
  check('ux: 寒夜 font is Default_sans (no Alibaba PuHuiTi)',
    hanyue.includes('Default_sans') && !hanyue.includes('Alibaba'));
  const license = readText('LICENSE');
  check('ux: LICENSE exists and is GPL-3.0',
    !!license && license.includes('GNU GENERAL PUBLIC LICENSE')
      && license.includes('Version 3'));
}

// ---------- main ----------
const indexHtml = readText('index.html');
const clientJs = readText('client.js');
checkStaticRefs(indexHtml);
checkSyntax();
checkBranding(clientJs, indexHtml);
checkWsConfig();
checkThemes(clientJs);
await checkMockWs();
checkDeadCode();
checkUxBatch(clientJs, indexHtml);

console.log(`\n${passCount} passed, ${failCount} failed`);
process.exitCode = failCount === 0 ? 0 : 1;
