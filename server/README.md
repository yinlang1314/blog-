# 留言 + 阅读数 · 后端

博客是纯静态的，这两个功能要有个地方存东西。仓库里带了两套实现，**接口完全一样**，前端不关心用哪套：

| | 文件 | 用在哪 |
| --- | --- | --- |
| **A. Cloudflare Pages Function**（推荐） | `functions/api/[[path]].ts` | 跟博客同一个仓库、同一次 git push 上线，地址 `/api/*`（同域，不用管 CORS） |
| **B. Node 服务** | `server/index.mjs` | 本地开发、或者你想把它部署到自己的服务器 |

数据都只有两样：某页的阅读数、某页的留言。

---

## A. 跟博客一起部署（就跟你现在一样）

**一次性的准备**：建一个 KV 命名空间。

1. Cloudflare 控制台 → **Storage & Databases → KV** → Create instance，名字随便（比如 `blog-kv`）
2. 回到 **Workers & Pages → 你的 Pages 项目 → Settings → Bindings**（新版叫 **Functions → KV namespace bindings** / **+ Add → KV namespace**）
3. Variable name 填 **`BLOG_KV`**，选刚建的命名空间，保存
4. 同一个 Settings 页面 → **Environment variables** → 加 `ADMIN_TOKEN`，值是一串长随机（删留言用），**类型选 Secret**
5. 重新部署一次（Deployments → 最新那条 → Retry deployment，或者随便 push 一下）

之后就跟以前完全一样：**你 push，它自动部署，前后端一起上**。不用另开服务器、不用配域名、不用配 CORS。

绑定没加之前访问 `/api/health` 会返回 503 `backend not bound: add BLOG_KV`，页面上留言块不出现（不会报错也不会挂个空框）。

---

## B. 本地开发 / 自己服务器

```powershell
cd blog
$env:ADMIN_TOKEN = "换成一串长随机"
$env:ALLOW_ORIGINS = "http://localhost:4321,http://127.0.0.1:4321"
npm run server
```

然后让构建指向它：

```powershell
$env:PUBLIC_API_BASE = "http://127.0.0.1:8787"
npm run build
npm run preview
```

不设 `PUBLIC_API_BASE` 时前端请求同域的 `/api`（也就是 A 方案）。数据存在 `server/data/db.json`，可用 `DATA_DIR` 改。

变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8787` | 端口 |
| `HOST` | `127.0.0.1` | 监听地址，放反代后面再改 `0.0.0.0` |
| `DATA_DIR` | `server/data` | 数据目录 |
| `ALLOW_ORIGINS` | 空 | 逗号分隔的允许来源，**不设浏览器跨域会被挡** |
| `ADMIN_TOKEN` | 空 | 不设则管理接口关闭（503） |

---

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/views?path=/posts/hello/` | 某页阅读数 |
| POST | `/api/views` `{path}` | 加一次（同 IP 6 小时内去重） |
| GET | `/api/comments?path=...` | 某页留言 |
| POST | `/api/comments` `{path,name,content,website}` | 发留言；`website` 是蜜罐，填了就假装成功不落库 |
| GET | `/api/admin/comments` | 全部留言（需 `Authorization: Bearer $ADMIN_TOKEN`） |
| DELETE | `/api/admin/comments/:id` | 删一条（同上） |

删留言：

```powershell
$h = @{ Authorization = "Bearer $env:ADMIN_TOKEN" }
(Invoke-RestMethod http://127.0.0.1:8787/api/admin/comments -Headers $h).comments
Invoke-RestMethod http://127.0.0.1:8787/api/admin/comments/<id> -Method Delete -Headers $h
```

云端也可以用：把域名换成你的站点。

## 自检

```
npm run check:api
```

用假 KV 把 Pages Function 跑一遍：发留言、读留言、阅读数去重、长度校验、蜜罐、限流、管理接口鉴权、删除、CORS。23 项。

## 安全与上限

- 昵称 30 字、内容 1000 字，超了直接 400，不偷偷截断
- 内容按纯文本存，前端用 `textContent` 渲染，不解析 HTML
- 同 IP 十分钟最多 5 条；总留言上限 5000
- 没有注册、没有上传，管理接口只认 `ADMIN_TOKEN`

ponytail: 单 JSON 文件 / 单个 KV，够一个人用。量大了 A 方案换 D1、B 方案换 `node:sqlite`，路由和前端都不用动。
