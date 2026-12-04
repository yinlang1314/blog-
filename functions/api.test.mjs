
import { onRequest } from './api/[[path]].ts';

class FakeKV {
  constructor() { this.map = new Map(); this.ttl = new Map(); }
  async get(key) { return this.map.has(key) ? this.map.get(key) : null; }
  async put(key, value, options) { this.map.set(key, value); if (options?.expirationTtl) this.ttl.set(key, options.expirationTtl); }
  async delete(key) { this.map.delete(key); }
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const slice = keys.slice(start, start + limit);
    const list_complete = start + limit >= keys.length;
    return { keys: slice.map((name) => ({ name })), list_complete, cursor: list_complete ? undefined : String(start + limit) };
  }
}

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); }
}

function makeEnv() { return { BLOG_KV: new FakeKV(), ADMIN_TOKEN: 'secret-token' }; }

async function call(env, path, { method = 'GET', body, ip = '9.9.9.9', headers = {} } = {}) {
  const request = new Request('http://site.test' + path, {
    method,
    headers: { 'cf-connecting-ip': ip, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await onRequest({ request, env });
  let data = null;
  try { data = await response.json(); } catch { /* 204 无 body */ }
  return { status: response.status, data, headers: response.headers };
}

const env = makeEnv();

console.log('health');
let r = await call(env, '/api/health');
check('health 200', r.status === 200 && r.data.ok === true, r.data);

console.log('comments');
r = await call(env, '/api/comments', { method: 'POST', ip: '1.1.1.1', body: { path: '/posts/hello/', name: '小鱼', content: '中文留言 <b>x</b>' } });
check('create 201', r.status === 201 && r.data.comment.content === '中文留言 <b>x</b>', r.data);
r = await call(env, '/api/comments?path=' + encodeURIComponent('/posts/hello/'));
check('list 1', r.status === 200 && r.data.total === 1 && r.data.comments[0].name === '小鱼', r.data);

console.log('views');
r = await call(env, '/api/views', { method: 'POST', ip: '2.2.2.2', body: { path: '/posts/hello/' } });
check('first view 1', r.data.views === 1, r.data);
r = await call(env, '/api/views', { method: 'POST', ip: '2.2.2.2', body: { path: '/posts/hello/' } });
check('dedupe same ip', r.data.views === 1, r.data);
r = await call(env, '/api/views', { method: 'POST', ip: '3.3.3.3', body: { path: '/posts/hello/' } });
check('other ip bumps 2', r.data.views === 2, r.data);
r = await call(env, '/api/views?path=' + encodeURIComponent('/posts/hello/'));
check('get views 2', r.data.views === 2, r.data);

console.log('validation');
r = await call(env, '/api/comments?path=../etc');
check('bad path 400', r.status === 400, r.data);
r = await call(env, '/api/comments', { method: 'POST', ip: '4.4.4.4', body: { path: '/x/', name: '', content: 'a' } });
check('empty name 400', r.status === 400, r.data);
r = await call(env, '/api/comments', { method: 'POST', ip: '4.4.4.4', body: { path: '/x/', name: 'a'.repeat(31), content: 'a' } });
check('long name 400', r.status === 400 && r.data.error === 'name too long', r.data);
r = await call(env, '/api/comments', { method: 'POST', ip: '4.4.4.4', body: { path: '/x/', name: 'a', content: 'x'.repeat(1001) } });
check('long content 400', r.status === 400 && r.data.error === 'content too long', r.data);
r = await call(env, '/api/comments', { method: 'POST', ip: '4.4.4.4', body: { path: '/x/', name: 'bot', content: 'spam', website: 'http://spam' } });
check('honeypot no store', r.status === 201 && (await call(env, '/api/comments?path=' + encodeURIComponent('/x/'))).data.total === 0, r.data);

console.log('rate limit');
for (let i = 1; i <= 6; i += 1) {
  r = await call(env, '/api/comments', { method: 'POST', ip: '5.5.5.5', body: { path: '/x/', name: 'n' + i, content: 'c' + i } });
  if (i === 5) check('5th ok', r.status === 201, r.data);
  if (i === 6) check('6th 429', r.status === 429, r.data);
}

console.log('admin');
r = await call(env, '/api/admin/comments');
check('no token 401', r.status === 401, r.data);
r = await call(env, '/api/admin/comments', { headers: { authorization: 'Bearer wrong' } });
check('wrong token 401', r.status === 401, r.data);
r = await call(env, '/api/admin/comments', { headers: { authorization: 'Bearer secret-token' } });
check('admin list', r.status === 200 && r.data.total >= 2, r.data.total);
const id = r.data.comments[r.data.comments.length - 1].id;
r = await call(env, '/api/admin/comments/' + id, { method: 'DELETE', headers: { authorization: 'Bearer secret-token' } });
check('delete 200', r.status === 200 && r.data.ok, r.data);
r = await call(env, '/api/admin/comments/' + id, { method: 'DELETE', headers: { authorization: 'Bearer secret-token' } });
check('delete twice 404', r.status === 404, r.data);

console.log('no admin token configured');
const env2 = { BLOG_KV: new FakeKV() };
r = await call(env2, '/api/admin/comments', { headers: { authorization: 'Bearer anything' } });
check('admin disabled 503', r.status === 503, r.data);
r = await call(env2, '/api/comments');
check('no kv -> 503', (await onRequest({ request: new Request('http://x/api/health'), env: {} })).status === 503);

console.log('cors + 404');
r = await call(env, '/api/health', { headers: { origin: 'https://blog-ead.pages.dev' } });
check('cors echo', r.headers.get('access-control-allow-origin') === 'https://blog-ead.pages.dev', r.headers.get('access-control-allow-origin'));
r = await call(env, '/api/nope');
check('404', r.status === 404, r.data);

console.log('');
console.log('pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);