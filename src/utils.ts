/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
export function shortPath(path: string | null): string {
  if (!path) return "";
  const parts = path.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 3) return path;
  return `.../${parts.slice(-3).join("/")}`;
}