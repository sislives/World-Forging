const { app, BrowserWindow, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const { URL } = require('url');

let PORT = 8771;
const MAX_PROXY_BODY = 2 * 1024 * 1024;
const PROXY_TIMEOUT = 95000;
let server = null;
let mainWindow = null;
const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

function resourceRoot() {
  return app.isPackaged ? path.join(process.resourcesPath, 'www') : path.join(__dirname, 'www');
}

function reply(res, status, body, contentType = 'application/json; charset=utf-8') {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, { 'Content-Type': contentType, 'Content-Length': data.length, 'Cache-Control': 'no-store' });
  res.end(data);
}

function endpointFor(baseUrl) {
  const raw = String(baseUrl || '').trim();
  const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : 'https://' + raw);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid API URL');
  url.hash = '';
  url.search = '';
  let pathname = url.pathname.replace(/\/+$/, '');
  if (!/\/chat\/completions$/i.test(pathname)) {
    if (pathname && !/\/v\d+$/i.test(pathname)) pathname += '/v1';
    pathname += '/chat/completions';
  }
  url.pathname = pathname;
  return url;
}

function proxyRequest(req, res) {
  const host = req.headers.host || '';
  const origin = req.headers.origin || '';
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host) ||
      (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin))) {
    reply(res, 403, JSON.stringify({ error: { message: 'Local proxy is restricted to this device' } }));
    return;
  }
  let raw = '';
  req.on('data', chunk => {
    raw += chunk;
    if (raw.length > MAX_PROXY_BODY) {
      reply(res, 413, JSON.stringify({ error: { message: 'Request exceeds size limit' } }));
      req.destroy();
    }
  });
  req.on('end', () => {
    try {
      const payload = JSON.parse(raw);
      const endpoint = endpointFor(payload.baseUrl);
      if (!payload.apiKey || !payload.model || !Array.isArray(payload.messages)) throw new Error('Missing API fields');
      const transport = endpoint.protocol === 'https:' ? https : http;
      const data = Buffer.from(JSON.stringify({
        model: payload.model,
        messages: payload.messages,
        temperature: Number.isFinite(payload.temperature) ? payload.temperature : 0.2,
        ...(Number.isFinite(payload.max_tokens) ? { max_tokens: payload.max_tokens } : {})
      }));
      const upstream = transport.request(endpoint, {
        method: 'POST',
        timeout: PROXY_TIMEOUT,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': data.length,
          Authorization: 'Bearer ' + payload.apiKey
        }
      }, response => {
        const chunks = [];
        let size = 0;
        response.on('data', chunk => {
          size += chunk.length;
          if (size > MAX_PROXY_BODY) {
            upstream.destroy(new Error('Upstream response too large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => reply(res, response.statusCode || 502,
          Buffer.concat(chunks), response.headers['content-type'] || 'application/json'));
      });
      upstream.on('timeout', () => upstream.destroy(new Error('timeout')));
      upstream.on('error', error => reply(res, error.message === 'timeout' ? 504 : 502,
        JSON.stringify({ error: { message: error.message === 'timeout'
          ? 'Provider request timed out'
          : 'Local proxy could not connect to provider (DNS/TLS/network error)' } })));
      upstream.end(data);
    } catch (error) {
      reply(res, 400, JSON.stringify({ error: { message: error.message || 'Invalid proxy request' } }));
    }
  });
}

function mimeType(file) {
  return ({
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  })[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function startLocalServer() {
  const root = resourceRoot();
  server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/api/cloud-proxy') {
      proxyRequest(req, res);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      reply(res, 405, 'Method Not Allowed', 'text/plain; charset=utf-8');
      return;
    }
    const pathname = decodeURIComponent(new URL(req.url, `http://127.0.0.1:${PORT}`).pathname);
    const file = path.resolve(root, '.' + pathname);
    if (file !== root && !file.startsWith(root + path.sep)) {
      reply(res, 403, 'Forbidden', 'text/plain; charset=utf-8');
      return;
    }
    fs.stat(file, (error, stat) => {
      if (error || !stat.isFile()) {
        reply(res, 404, 'Not Found', 'text/plain; charset=utf-8');
        return;
      }
      res.writeHead(200, {
        'Content-Type': mimeType(file),
        'Content-Length': stat.size,
        'Cache-Control': /\.(html|js|css)$/i.test(file) ? 'no-store, no-cache, must-revalidate' : 'public, max-age=3600'
      });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(file).pipe(res);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', resolve);
  });
}

/* 窗口刚出现时的标题：按首选语言判断，规则与页面的语言判定一致（首选语言里第一个中文或英文）。
   页面载入后，窗口标题跟随页面自己的 <title>（已按界面语言翻译）。 */
function systemLang() {
  const list = app.getPreferredSystemLanguages();
  for (let i = 0; i < list.length; i++) {
    const base = String(list[i]).toLowerCase().split('-')[0];
    if (base === 'zh' || base === 'en') return base;
  }
  return 'en';
}

async function createWindow() {
  try {
    await startLocalServer();
  } catch (error) {
    if (error && error.code === 'EADDRINUSE') {
      PORT += 1;
      await startLocalServer();
    } else {
      throw error;
    }
  }
  await session.fromPartition('persist:worldforge').clearCache();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 980,
    minHeight: 680,
    title: systemLang() === 'zh' ? '世界锻造' : 'WorldForge',
    icon: path.join(app.isPackaged ? process.resourcesPath : __dirname, 'build-resources',
      process.platform === 'win32' ? 'worldforge.ico' : 'worldforge-1024.png'),
    backgroundColor: '#12131a',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
      partition: 'persist:worldforge'
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(`http://127.0.0.1:${PORT}`)) shell.openExternal(url);
    return { action: 'deny' };
  });
  await mainWindow.loadURL(`http://127.0.0.1:${PORT}/index.html`);
  mainWindow.on('closed', () => { mainWindow = null; });
}

function stopLocalServer() {
  if (server) {
    server.close();
    server = null;
  }
}

if (singleInstance) {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'clipboard-read' || permission === 'clipboard-sanitized-write');
  });
  try {
    await createWindow();
  } catch (error) {
    console.error('WorldForge desktop startup failed:', error.message);
    app.quit();
  }
});

app.on('window-all-closed', () => { stopLocalServer(); app.quit(); });
app.on('before-quit', stopLocalServer);
