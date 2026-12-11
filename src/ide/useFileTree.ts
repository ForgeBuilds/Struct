/*
 * Workspace file-tree state for the IDE.
 *
 * Lives above the explorer component so other surfaces (the File menu, the
 * keyboard shortcuts, the welcome screen) can start the New File / New Folder
 * flow too, without remounting the tree or losing expanded folders.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "../native";
import { joinPath } from "./fileMeta";

export interface FsEntry {
  name: string;
  is_dir: boolean;
}

export interface CreateState {
  kind: "file" | "folder";
  /** Directory the new entry is created in. */
  dir: string;
  value: string;
}

export function useFileTree(root: string | null) {
  const [entries, setEntries] = useState<Record<string, FsEntry[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState<CreateState | null>(null);
  const loadingRef = useRef<Set<string>>(new Set());

  const loadDir = useCallback(async (dir: string) => {
    if (loadingRef.current.has(dir)) return;
    loadingRef.current.add(dir);
    try {
      const list = await invoke<FsEntry[]>("fs_list_dir", { path: dir });
      setEntries((prev) => ({ ...prev, [dir]: list }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      loadingRef.current.delete(dir);
    }
  }, []);

  // (Re)load the root when the workspace changes, then drop everything that
  // belonged to the previous workspace (cached listings, expanded folders and
  // any half-typed create input) so the explorer cannot stay on the old folder.
  useEffect(() => {
    void (async () => {
      if (!root) return;
      await loadDir(root);
      const under = (path: string) =>
        path === root ||
        path.startsWith(`${root}/`) ||
        path.startsWith(`${root}\\`);
      setEntries((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([path]) => under(path))),
      );
      setExpanded((prev) => new Set([...prev].filter(under)));
      setCreating((prev) => (prev && under(prev.dir) ? prev : null));
    })();
  }, [root, loadDir]);

  const toggleDir = (dir: string) => {
    if (expanded.has(dir)) {
      setExpanded((prev) => {
        const next = new Set(prev);
        next.delete(dir);
        return next;
      });
    } else {
      setExpanded((prev) => new Set(prev).add(dir));
      if (!entries[dir]) void loadDir(dir);
    }
  };

  const refresh = () => {
    setEntries({});
    setExpanded(new Set());
    if (root) void loadDir(root);
  };

  const collapseAll = () => setExpanded(new Set());

  /** Expand every ancestor of `path` (loading them) so the explorer shows it. */
  const revealPath = useCallback(
    async (path: string) => {
      if (!root) return;
      const relative = path === root ? "" : path.startsWith(root) ? path.slice(root.length) : "";
      const parts = relative.split(/[\\/]+/).filter(Boolean);
      const dirs = [root];
      let dir = root;
      for (let index = 0; index < parts.length - 1; index++) {
        dir = joinPath(dir, parts[index]);
        dirs.push(dir);
      }
      await Promise.all(dirs.filter((candidate) => !entries[candidate]).map(loadDir));
      setExpanded((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const candidate of dirs) {
          if (!next.has(candidate)) {
            next.add(candidate);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    [root, entries, loadDir],
  );

  /** Open the inline create input, optionally inside a specific folder. */
  const startCreate = useCallback(
    (kind: "file" | "folder", dir?: string) => {
      if (!root) return false;
      const target = dir ?? root;
      if (dir) {
        setExpanded((prev) => new Set(prev).add(dir));
        if (!entries[dir]) void loadDir(dir);
      }
      setCreating({ kind, dir: target, value: "" });
      return true;
    },
    [root, entries, loadDir],
  );

  const cancelCreate = () => setCreating(null);
  const setCreateValue = (value: string) =>
    setCreating((prev) => (prev ? { ...prev, value } : prev));

  /** Create the pending file/folder. Resolves to the new file's path (files only). */
  const submitCreate = async (): Promise<string | null> => {
    if (!creating) return null;
    const name = creating.value.trim();
    if (!name) {
      setCreating(null);
      return null;
    }
    const path = joinPath(creating.dir, name);
    const dir = creating.dir;
    const kind = creating.kind;
    try {
      if (kind === "folder") await invoke("fs_create_dir", { path });
      else await invoke("fs_write_file", { path, content: "" });
      setCreating(null);
      await loadDir(dir);
      return kind === "file" ? path : null;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    }
  };

  return {
    root,
    entries,
    expanded,
    error,
    creating,
    loadDir,
    toggleDir,
    refresh,
    collapseAll,
    revealPath,
    startCreate,
    cancelCreate,
    setCreateValue,
    submitCreate,
  };
}

export type FileTree = ReturnType<typeof useFileTree>;
