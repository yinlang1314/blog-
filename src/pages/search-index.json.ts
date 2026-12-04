import type { APIRoute } from 'astro';
import { getPosts, postPath } from '../lib/posts';
import { formatDate } from '../lib/format';

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const items = posts.map((post) => ({
    title: post.data.title,
    description: post.data.description,
    tags: post.data.tags,
    date: formatDate(post.data.date),
    url: postPath(post.id),
  }));

  return new Response(JSON.stringify(items), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
