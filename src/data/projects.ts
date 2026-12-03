export type Project = {
  /** 名字 */
  title: string;
  /** 一句话说明 */
  desc: string;
  /** 链接：仓库、demo、文章都行；不填就只是纯文字 */
  href?: string;
  /** 技术栈标签，随便写 */
  tags?: string[];
};

// 加作品就在这个数组里加一条，保存后自动出现在 /projects/ 页面。
export const PROJECTS: Project[] = [];
