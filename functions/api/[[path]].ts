// 纸船与雨 · Cloudflare Pages Function
// 跟博客同一个仓库、同一次 git push 上线，地址就是 /api/*（同域，不用配 CORS）。
// 存储用一个 KV 命名空间，绑到环境变量 BLOG_KV。

interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: {
    prefix?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
}

interface Env {
  BLOG_KV: KV;
  ADMIN_TOKEN?: string;
}

const NAME_MAX = 30;
const CONTENT_MAX = 1000;
const MAX_COMMENTS = 5000;
const COMMENT_WINDOW = 600;
const COMMENT_LIMIT = 5;
const VIEW_TTL = 21600;

const PATH_RE = /^\/[A-Za-z0-9\-_/.]{0,190}$/;

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function json(status: number, payload: unknown, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function validPath(value: unknown): value is string {
  return typeof value === 'string' && PATH_RE.test(value) && !value.includes('..');
}

function clean(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

const enc = (path: string) => encodeURIComponent(path);
const pad = (n: number) => String(n).padStart(13, '0');
const commentKey = (path: string, at: number, id: string) => 'comment:' + enc(path) + ':' + pad(at) + ':' + id;
const viewsKey = (path: string) => 'views:' + enc(path);

async function readViews(env: Env, path: string): Promise<number> {
  const raw = await env.BLOG_KV.get(viewsKey(path));
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function cors(origin: string | null) {
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function listComments(env: Env, path: string | null) {
  const prefix = path ? 'comment:' + enc(path) + ':' : 'comment:';
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.BLOG_KV.list({ prefix, limit: 1000, cursor });
    keys.push(...page.keys.map((key) => key.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  const limited = keys.slice(-200);
  const values = await Promise.all(limited.map((key) => env.BLOG_KV.get(key)));
  return {
    total: keys.length,
    comments: values
      .filter((value): value is string => Boolean(value))
      .map((value) => JSON.parse(value) as { id: string; name: string; content: string; path: string; createdAt: string })
      .reverse(),
  };
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (!env.BLOG_KV) {
    return json(503, { error: 'backend not bound: add BLOG_KV' });
  }

  const origin = request.headers.get('origin');
  const headers = cors(origin);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  const url = new URL(request.url);
  const route = url.pathname.replace(/^\/api/, '') || '/';
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const withCors = (response: Response) => {
    for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
    return response;
  };

  try {
    if (route === '/health') {
      const all = await env.BLOG_KV.list({ prefix: 'comment:', limit: 1000 });
      return withCors(json(200, { ok: true, comments: all.keys.length }));
    }

    if (route === '/views' && request.method === 'GET') {
      const path = url.searchParams.get('path') || '';
      if (!validPath(path)) return withCors(json(400, { error: 'bad path' }));
      return withCors(json(200, { path, views: await readViews(env, path) }));
    }

    if (route === '/views' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { path?: string };
      if (!validPath(body.path)) return withCors(json(400, { error: 'bad path' }));
      const path = body.path;
      const seenKey = 'seen:' + ip + ':' + enc(path);
      const seen = await env.BLOG_KV.get(seenKey);
      if (!seen) {
        const next = (await readViews(env, path)) + 1;
        await env.BLOG_KV.put(viewsKey(path), String(next), { expirationTtl: 60 * 60 * 24 * 365 });
        await env.BLOG_KV.put(seenKey, '1', { expirationTtl: VIEW_TTL });
        return withCors(json(200, { path, views: next }));
      }
      return withCors(json(200, { path, views: await readViews(env, path) }));
    }

    if (route === '/comments' && request.method === 'GET') {
      const path = url.searchParams.get('path') || '';
      if (!validPath(path)) return withCors(json(400, { error: 'bad path' }));
      const data = await listComments(env, path);
      return withCors(
        json(200, {
          total: data.total,
          comments: data.comments.map(({ id, name, content, createdAt }) => ({ id, name, content, createdAt })),
        }),
      );
    }

    if (route === '/comments' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as
        | { path?: string; name?: string; content?: string; website?: string }
        | null;
      if (!body) return withCors(json(400, { error: 'body must be JSON' }));

      // 蜜罐
      if (clean(body.website)) return withCors(json(201, { ok: true }));

      const path = body.path;
      const name = clean(body.name);
      const content = clean(body.content);

      if (!validPath(path)) return withCors(json(400, { error: 'bad path' }));
      if (!name) return withCors(json(400, { error: 'name required' }));
      if (name.length > NAME_MAX) return withCors(json(400, { error: 'name too long' }));
      if (!content) return withCors(json(400, { error: 'content required' }));
      if (content.length > CONTENT_MAX) return withCors(json(400, { error: 'content too long' }));

      const rateKey = 'rate:' + ip;
      const hits = Number(await env.BLOG_KV.get(rateKey)) || 0;
      if (hits >= COMMENT_LIMIT) return withCors(json(429, { error: '歇一会儿再发' }));
      await env.BLOG_KV.put(rateKey, String(hits + 1), { expirationTtl: COMMENT_WINDOW });

      const all = await env.BLOG_KV.list({ prefix: 'comment:', limit: 1000 });
      if (all.keys.length >= MAX_COMMENTS) return withCors(json(503, { error: '留言太多了，等主人清理' }));

      const at = Date.now();
      const id = crypto.randomUUID();
      const record = { id, name, content, path, createdAt: new Date(at).toISOString() };
      await env.BLOG_KV.put(commentKey(path, at, id), JSON.stringify(record));
      await env.BLOG_KV.put('cid:' + id, commentKey(path, at, id));
      return withCors(json(201, { comment: { id, name, content, createdAt: record.createdAt } }));
    }

    if (route.startsWith('/admin/comments')) {
      const token = env.ADMIN_TOKEN;
      if (!token) return withCors(json(503, { error: 'admin disabled: set ADMIN_TOKEN' }));
      const header = request.headers.get('authorization') || '';
      const given = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!safeEqual(given, token)) return withCors(json(401, { error: 'unauthorized' }));

      if (request.method === 'GET') {
        const path = url.searchParams.get('path');
        if (path !== null && !validPath(path)) return withCors(json(400, { error: 'bad path' }));
        const data = await listComments(env, path);
        return withCors(json(200, { total: data.total, comments: data.comments }));
      }

      if (request.method === 'DELETE') {
        const id = route.slice('/admin/comments/'.length);
        if (!id) return withCors(json(400, { error: 'id required' }));
        const key = await env.BLOG_KV.get('cid:' + id);
        if (!key) return withCors(json(404, { error: 'not found' }));
        await env.BLOG_KV.delete(key);
        await env.BLOG_KV.delete('cid:' + id);
        return withCors(json(200, { ok: true }));
      }
    }

    return withCors(json(404, { error: 'not found' }));
  } catch (error) {
    console.error('[api]', error);
    return withCors(json(500, { error: 'server error' }));
  }
};
