# 纸船与雨 · 轻后端

零依赖 Node 服务（只用 `node:http` / `node:crypto` / `node:fs`），给博客提供两件事：

- **留言 / 评论**：文章页和 `/messages` 留言板共用
- **阅读数**：每篇文章被看一次加一（同一 IP 六小时内只算一次）

数据存在 `server/data/db.json`（可用 `DATA_DIR` 改），写入走「写临时文件 + 改名」，不会写一半坏掉。

## 跑起来

```powershell
cd blog
$env:ADMIN_TOKEN = "换成一串长随机"
$env:ALLOW_ORIGINS = "http://localhost:4321,https://blog-ead.pages.dev"
node server/index.mjs
```

默认监听 `127.0.0.1:8787`。冒烟：

```powershell
curl.exe http://127.0.0.1:8787/api/health
```

### 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8787` | 端口 |
| `HOST` | `127.0.0.1` | 监听地址，放在反代后面再改成 `0.0.0.0` |
| `DATA_DIR` | `server/data` | 数据目录 |
| `ALLOW_ORIGINS` | 空 | 逗号分隔的允许来源；**不设浏览器跨域会被挡**，用 `*` 是全放行 |
| `ADMIN_TOKEN` | 空 | 不设则管理接口关闭（503），不会裸奔 |

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/views?path=/posts/hello/` | 某页阅读数 |
| POST | `/api/views` `{path}` | 加一次（同 IP 6 小时内去重） |
| GET | `/api/comments?path=...&limit=100` | 某页留言 |
| POST | `/api/comments` `{path,name,content,website}` | 发留言，`website` 是蜜罐，填了就假装成功不落库 |
| GET | `/api/admin/comments` | 全部留言（需 Bearer） |
| DELETE | `/api/admin/comments/:id` | 删一条（需 Bearer） |

### 删留言

```powershell
$h = @{ Authorization = "Bearer $env:ADMIN_TOKEN" }
(Invoke-RestMethod http://127.0.0.1:8787/api/admin/comments -Headers $h).comments
Invoke-RestMethod http://127.0.0.1:8787/api/admin/comments/<id> -Method Delete -Headers $h
```

## 让博客接上它

博客是纯静态的，构建时把后端地址塞进 `PUBLIC_API_BASE` 才会渲染留言和阅读数；不设就整块不出现，页面跟以前一样。

```powershell
$env:PUBLIC_API_BASE = "https://api.你的域名.com"
npm run build
```

Cloudflare Pages 上就在 **Settings → Environment variables** 加一条 `PUBLIC_API_BASE`，然后重新部署。

如果后端和站点同域（比如 `/api` 反代到本服务），把 `PUBLIC_API_BASE` 设成空字符串的写法不适用 —— 直接填站点自己的域名即可。

## 安全与上限

- 留言字段有长度上限（昵称 30、内容 1000），超了直接 400，不偷偷截断
- 所有内容按纯文本存和显示，前端用 `textContent` 渲染，不解析 HTML
- 同 IP 十分钟最多 5 条；总留言上限 5000
- 没有开放注册、没有上传，管理接口只认 `ADMIN_TOKEN`

ponytail: JSON 单文件 + 内存限流，适合一个人的博客；量大了换 SQLite（`node:sqlite`）或 Cloudflare D1，路由和前端不用动。
