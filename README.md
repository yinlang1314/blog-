# 纸船与雨

Astro 静态博客，推到 GitHub 后 Cloudflare Pages 自动构建。

## 加文章

在 `src/content/posts/` 新建一个 `.md`，文件名就是网址：

```md
---
title: 标题
date: 2026-01-01
desc: 一句话摘要
---

正文写这里。
```

保存后 `/posts/文件名/` 就是这篇文章，首页列表也会自己长出来。

## 放照片

图片直接丢进 `public/photos/`（jpg / png / webp / avif / gif），
照片页会按文件名排序自动列出来，不用改代码。

文件名建议用 `2026-01-01-海边.jpg` 这种，排序好看。
图片说明就是你图上的 `alt`、图下的文字，取文件名（去掉后缀）。

## 加作品

打开 `src/data/projects.ts`，往数组里加一条：

```ts
export const PROJECTS: Project[] = [
  {
    title: '项目名',
    desc: '一句话说清它干什么',
    href: 'https://github.com/你/仓库',
    tags: ['TypeScript', 'Rust'],
  },
];
```

`href` 和 `tags` 可以不填。

## 本地预览

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # 产物在 dist/
```
