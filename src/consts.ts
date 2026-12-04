export const SITE = {
  title: '纸船与雨',
  description: '一个人的笔记本。写点技术，写点生活。',
  author: '你的名字',
  lang: 'zh-CN',
};

export const NAV = [
  { href: '/', label: '首页' },
  { href: '/archive/', label: '归档' },
  { href: '/tags/', label: '标签' },
  { href: '/photos/', label: '照片' },
  { href: '/projects/', label: '作品' },
  { href: '/about/', label: '关于' },
];

// 评论：去 https://giscus.app 按提示填仓库，把生成的三项抄到这里。
// repoId 和 categoryId 留空时评论区不会渲染。
export const GISCUS = {
  repo: '',
  repoId: '',
  category: '',
  categoryId: '',
  mapping: 'pathname',
};
