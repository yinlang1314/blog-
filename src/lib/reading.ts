/** 数一下正文大概多少字：中文按字，西文按词，代码块和图片不算。 */
export function countText(body: string) {
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*-]+/g, ' ');
  const cjk = (text.match(/[\u4e00-\u9fa5\u3040-\u30ff]/g) ?? []).length;
  const words = (text.match(/[A-Za-z0-9]+/g) ?? []).length;
  return { chars: cjk + words, weighted: cjk + words * 2 };
}

/** 阅读时长：中文一分钟约 300 字，至少 1 分钟。 */
export function readingMeta(body: string) {
  const { chars, weighted } = countText(body ?? '');
  return { chars, minutes: Math.max(1, Math.round(weighted / 300)) };
}
