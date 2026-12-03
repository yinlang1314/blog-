import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// 站点地址：sitemap 和 RSS 里的绝对链接都用它。
// 没有域名就用 Cloudflare 给的免费子域名，比如 https://my-blog.pages.dev。
export default defineConfig({
  site: 'https://blog-ead.pages.dev',
  integrations: [sitemap()],
  // 代码块不上彩色高亮：整站只有一套暖灰 + 一个墨蓝，多了就花了。
  markdown: { syntaxHighlight: false },
});
