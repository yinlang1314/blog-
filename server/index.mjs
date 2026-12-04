// 纸船与雨的轻后端：留言 + 阅读数。零依赖，Node 原生 http。
//
// 跑起来：node server/index.mjs
// 环境变量：PORT / HOST / DATA_DIR / ALLOW_ORIGINS / ADMIN_TOKEN
//
// ponytail: 数据存单个 JSON 文件、限流与去重放内存，够一个人用；
// 上量了换 SQLite（node:sqlite）或 D1，路由和前端都不用改。

import { createServer } from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = resolve(process.env.DATA_DIR || 'data');
const DB_FILE = join(DATA_DIR, 'db.json');
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const ALLOW_ORIGINS = (process.env.ALLOW_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const MAX_BODY = 8 * 1024;
const MAX_COMMENTS = 5000;
const NAME_MAX = 30;
const CONTENT_MAX = 1000;
const COMMENT_WINDOW_MS = 10 * 60 * 1000;
const COMMENT_LIMIT = 5;
const VIEW_DEDUPE_MS = 6 * 60 * 60 * 1000;

/** @type {{ views: Record<string, number>, comments: Array<{id:string,name:string,content:string,path:string,createdAt:string}> }} */
let db = { views: {}, comments: [] };

const commentHits = new Map();
const viewHits = new Map();

const PATH_RE = /^\/[A-Za-z0-9\-_/.]{0,190}$/;

function validPath(value) {
  return typeof value === 'string' && PATH_RE.test(value) && !value.includes('..');
}

function clean(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) return forwarded.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

async function load() {
  await mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    db = {
      views: parsed.views && typeof parsed.views === 'object' ? parsed.views : {},
      comments: Array.isArray(parsed.comments) ? parsed.comments : [],
    };
  } catch (error) {
    if (error.code !== 'ENOENT') {
      // 文件坏了就停在这里：宁可起不来，也不能悄悄把旧留言清空。
      throw new Error('读不了 ' + DB_FILE + '：' + error.message);
    }
  }
}

let saving = Promise.resolve();
function save() {
  saving = saving
    .catch(() => undefined)
    .then(async () => {
      const tmp = DB_FILE + '.' + process.pid + '.tmp';
      await writeFile(tmp, JSON.stringify(db, null, 2), 'utf8');
      await rename(tmp, DB_FILE);
    })
    .catch((error) => console.error('[save]', error.message));
  return saving;
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;
  if (ALLOW_ORIGINS.includes('*') || ALLOW_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
}

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolvePromise({});
      try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(Object.assign(new Error('body must be an object'), { status: 400 }));
        }
        resolvePromise(parsed);
      } catch {
        reject(Object.assign(new Error('body must be JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function rateLimited(ip) {
  const now = Date.now();
  const hits = (commentHits.get(ip) || []).filter((at) => now - at < COMMENT_WINDOW_MS);
  if (hits.length >= COMMENT_LIMIT) {
    commentHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  commentHits.set(ip, hits);
  return false;
}

function isAdmin(req) {
  if (!ADMIN_TOKEN) return false;
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(token);
  const b = Buffer.from(ADMIN_TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

function viewsFor(path) {
  return Number.isInteger(db.views[path]) ? db.views[path] : 0;
}

async function bumpViews(path, ip) {
  const key = ip + ' ' + path;
  const now = Date.now();
  const last = viewHits.get(key) || 0;
  if (now - last < VIEW_DEDUPE_MS) return viewsFor(path);
  viewHits.set(key, now);
  db.views[path] = viewsFor(path) + 1;
  await save();
  return db.views[path];
}

const server = createServer(async (req, res) => {
  cors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', 'http://localhost');
  const route = url.pathname;
  const ip = clientIp(req);

  try {
    if (route === '/api/health' && req.method === 'GET') {
      return send(res, 200, { ok: true, comments: db.comments.length, views: Object.keys(db.views).length });
    }

    if (route === '/api/views' && req.method === 'GET') {
      const path = url.searchParams.get('path') || '';
      if (!validPath(path)) return send(res, 400, { error: 'bad path' });
      return send(res, 200, { path, views: viewsFor(path) });
    }

    if (route === '/api/views' && req.method === 'POST') {
      const body = await readBody(req);
      if (!validPath(body.path)) return send(res, 400, { error: 'bad path' });
      return send(res, 200, { path: body.path, views: await bumpViews(body.path, ip) });
    }

    if (route === '/api/comments' && req.method === 'GET') {
      const path = url.searchParams.get('path') || '';
      if (!validPath(path)) return send(res, 400, { error: 'bad path' });
      const limit = Math.min(Number(url.searchParams.get('limit')) || 100, 200);
      const all = db.comments.filter((comment) => comment.path === path);
      return send(res, 200, {
        total: all.length,
        comments: all.slice(-limit).map(({ id, name, content, createdAt }) => ({ id, name, content, createdAt })),
      });
    }

    if (route === '/api/comments' && req.method === 'POST') {
      const body = await readBody(req);

      // 蜜罐：真人不填 website，填了就当成功，不落库。
      if (clean(body.website)) return send(res, 201, { ok: true });

      const path = body.path;
      const name = clean(body.name);
      const content = clean(body.content);

      if (!validPath(path)) return send(res, 400, { error: 'bad path' });
      if (!name) return send(res, 400, { error: 'name required' });
      if (name.length > NAME_MAX) return send(res, 400, { error: 'name too long' });
      if (!content) return send(res, 400, { error: 'content required' });
      if (content.length > CONTENT_MAX) return send(res, 400, { error: 'content too long' });
      if (db.comments.length >= MAX_COMMENTS) return send(res, 503, { error: '留言太多了，等主人清理' });
      if (rateLimited(ip)) return send(res, 429, { error: '歇一会儿再发' });

      const comment = { id: randomUUID(), name, content, path, createdAt: new Date().toISOString() };
      db.comments.push(comment);
      await save();
      return send(res, 201, { comment: { id: comment.id, name, content, createdAt: comment.createdAt } });
    }

    if (route === '/api/admin/comments' && req.method === 'GET') {
      if (!ADMIN_TOKEN) return send(res, 503, { error: 'admin disabled: set ADMIN_TOKEN' });
      if (!isAdmin(req)) return send(res, 401, { error: 'unauthorized' });
      const path = url.searchParams.get('path');
      const list = (path ? db.comments.filter((comment) => comment.path === path) : db.comments).slice(-200);
      return send(res, 200, { total: db.comments.length, comments: list });
    }

    if (route.startsWith('/api/admin/comments/') && req.method === 'DELETE') {
      if (!ADMIN_TOKEN) return send(res, 503, { error: 'admin disabled: set ADMIN_TOKEN' });
      if (!isAdmin(req)) return send(res, 401, { error: 'unauthorized' });
      const id = route.slice('/api/admin/comments/'.length);
      const before = db.comments.length;
      db.comments = db.comments.filter((comment) => comment.id !== id);
      if (db.comments.length === before) return send(res, 404, { error: 'not found' });
      await save();
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: 'not found' });
  } catch (error) {
    const status = error.status || 500;
    if (status === 500) console.error('[api]', error);
    return send(res, status, { error: status === 500 ? 'server error' : error.message });
  }
});

await load();
server.listen(PORT, HOST, () => {
  console.log('bottle up: http://' + HOST + ':' + PORT);
  console.log('data: ' + DB_FILE);
  if (!ADMIN_TOKEN) console.log('warn: ADMIN_TOKEN 没设，管理接口关着');
  if (!ALLOW_ORIGINS.length) console.log('warn: ALLOW_ORIGINS 没设，浏览器跨域会被挡');
});
