/** Path with the home folder shortened to "~". */
export const tildePath = (path: string) => path.replace(/^\/Users\/[^/]+/, '~');

/** Last part of a path. */
export const baseName = (path: string) => path.split('/').filter(Boolean).pop() ?? path;

/** Keeps a name or path left to right inside Arabic text, so ".dart_tool" keeps its dot in front. */
export const ltr = (text: string) => `\u2066${text}\u2069`;

/** Folder a path is in. An address such as "docker://build-cache" is kept whole. */
export const parentPath = (path: string) =>
  path.includes('://') ? path : tildePath(path.split('/').slice(0, -1).join('/') || '/');

/** Items removed by their own tool have an address such as "brew://old-versions", not a path. */
export const isToolItem = (item: Pick<CleanupItem, 'path'>) => item.path.includes('://');

/** Bytes of Safe items that are inside `path`, are `path`, or contain it. */
export function safeBytesIn(path: string, size: number, items: CleanupItem[]): number {
  let bytes = 0;
  for (const item of items) {
    if (item.status !== 'SAFE' || isToolItem(item)) continue;
    if (item.path === path || path.startsWith(`${item.path}/`)) return size;
    if (item.path.startsWith(`${path}/`)) bytes += item.size_bytes;
  }
  return Math.min(bytes, size);
}
