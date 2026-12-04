import { getCollection } from 'astro:content';

/** 所有已发布文章，新的在前。首页、文章页、归档、标签都用它。 */
export async function getPosts() {
  const posts = await getCollection('posts', ({ data }) => !data.draft);
  return posts.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export function postPath(id: string) {
  return '/posts/' + id + '/';
}

export function tagPath(tag: string) {
  return '/tags/' + tag + '/';
}
