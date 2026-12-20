/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */
import type { ToolAllowance, ToolCategoryId } from "./types";

/** Coarse presets shown in the composer menu and Settings → Agent. */
export type PermissionPresetId = "full" | "ask" | "read-only" | "none";

export interface PermissionPreset {
  id: PermissionPresetId;
  labelKey: string;
  descKey: string;
  dotClass: string;
  toolAllowance: ToolAllowance;
  autoApproveTools: boolean;
}

export const PERMISSION_PRESETS: PermissionPreset[] = [
  {
    id: "full",
    labelKey: "app.permFull",
    descKey: "app.permFullDesc",
    dotClass: "bg-emerald-500",
    toolAllowance: "all",
    autoApproveTools: true,
  },
  {
    id: "ask",
    labelKey: "app.permAsk",
    descKey: "app.permAskDesc",
    dotClass: "bg-amber-500",
    toolAllowance: "all",
    autoApproveTools: false,
  },
  {
    id: "read-only",
    labelKey: "app.toolReadOnly",
    descKey: "app.permReadDesc",
    dotClass: "bg-sky-500",
    toolAllowance: "read-only",
    autoApproveTools: false,
  },
  {
    id: "none",
    labelKey: "app.toolNone",
    descKey: "app.permNoneDesc",
    dotClass: "bg-red-500",
    toolAllowance: "none",
    autoApproveTools: false,
  },
];

export function permissionPresetId(
  toolAllowance?: ToolAllowance,
  autoApproveTools?: boolean,
): PermissionPresetId {
  if (toolAllowance === "none") return "none";
  if (toolAllowance === "read-only") return "read-only";
  return autoApproveTools ? "full" : "ask";
}

export function permissionPreset(id: PermissionPresetId): PermissionPreset {
  return PERMISSION_PRESETS.find((preset) => preset.id === id) ?? PERMISSION_PRESETS[1];
}

/** One row per switchable tool group in Settings → Agent. */
export const TOOL_CATEGORY_META: Array<{
  id: ToolCategoryId;
  labelKey: string;
  descKey: string;
}> = [
  { id: "files-read", labelKey: "permission.filesRead", descKey: "permission.filesReadDesc" },
  { id: "files-write", labelKey: "permission.filesWrite", descKey: "permission.filesWriteDesc" },
  { id: "shell", labelKey: "permission.shell", descKey: "permission.shellDesc" },
  { id: "network", labelKey: "permission.network", descKey: "permission.networkDesc" },
  { id: "desktop", labelKey: "permission.desktop", descKey: "permission.desktopDesc" },
  { id: "swarm", labelKey: "permission.swarm", descKey: "permission.swarmDesc" },
  { id: "media", labelKey: "permission.media", descKey: "permission.mediaDesc" },
  { id: "integrations", labelKey: "permission.integrations", descKey: "permission.integrationsDesc" },
  { id: "mcp", labelKey: "permission.mcp", descKey: "permission.mcpDesc" },
];
