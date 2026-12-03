# 个人博客

Astro 静态博客。文章是 Markdown，构建出来是纯静态文件，托管在 Cloudflare Pages 上，不需要服务器和数据库。

## 本地看

```bash
npm install     # 第一次
npm run dev     # 打开 http://localhost:4321
```

改文章、改样式时它会热更新。

## 写文章

在 `src/content/posts/` 里新建 `随便什么名字.md`：

```markdown
---
title: 文章标题
description: 一句话摘要，会显示在列表和搜索结果里
date: 2026-12-03
tags: [随笔]
draft: false
---

正文从这里开始。
```

`draft: true` 的文章不会出现在列表里，也不会被构建。

文件名就是网址：`hello.md` → `/posts/hello/`。

## 改站名和作者

`src/consts.ts`：站名、描述、作者名、导航。

`astro.config.mjs` 里的 `site`：改成站点真正的地址（sitemap 和 RSS 里的绝对链接都用它）。**上线前一定要改。** 没有域名也没关系，填 Cloudflare 给的那个 `https://<项目名>.pages.dev` 就行。

## 上线（GitHub + Cloudflare Pages）

1. 在 GitHub 建一个空仓库（**不要**勾选 README、.gitignore、license，本地都已经有了）。

   `blog/` 已经是 git 仓库、第一次提交也做好了，只差连远程：

   ```bash
   cd blog
   git remote add origin https://github.com/yinlang1314/blog-.git   # 已经设好了
   git push -u origin main
   ```

   以后改完文章就是：`git add . && git commit -m "新文章" && git push`，Cloudflare 会自己重新构建。

2. 打开 Cloudflare 控制台 → Workers & Pages → Create → Pages → 连接 Git，选这个仓库。框架预设选 Astro，构建命令 `npm run build`，输出目录 `dist`。保存。

   之后每次 `git push`，它会自动重新构建发布。

3. 拿地址。做完第 2 步它就会给你一个免费子域名 `https://<项目名>.pages.dev`，直接能用，不用买域名、不用备案。把这个地址填回 `astro.config.mjs` 的 `site`，再 push 一次。

   以后想换自己的域名：在 Custom domains 里绑上，然后把 `site` 改成新域名。站不用动，链接会自己跟着变。

## 开评论（Giscus）

1. 这个仓库要在 GitHub 上 **public**，并且打开 Discussions（Settings → Features → Discussions）。
2. 装 [giscus app](https://github.com/apps/giscus) 到仓库。
3. 去 https://giscus.app，填仓库名，选 `Announcements` 之类的分类，它会在页面底部给你一段配置。
4. 把那段里的 `data-repo`、`data-repo-id`、`data-category`、`data-category-id` 抄到 `src/consts.ts` 的 `GISCUS` 里。

填好之前评论区不会渲染，页面不会多出奇怪的空块。

## 结构

```
src/
  consts.ts              站名、作者、评论配置
  content.config.ts      文章的字段校验
  content/posts/         文章（Markdown）
  layouts/Base.astro     页面外壳：页头、页脚、meta
  components/Giscus.astro 评论
  pages/
    index.astro          首页
    posts/[...slug].astro 文章页
    about.astro          关于页
    rss.xml.js           RSS
  styles/global.css      全部样式
```

sitemap 由 `@astrojs/sitemap` 自动生成，地址是 `/sitemap-index.xml`。

## 想改样式

全在 `src/styles/global.css`。最上面的 `:root` 是调色板和字号，改那里就用到处生效。
