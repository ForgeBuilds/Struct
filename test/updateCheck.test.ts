import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkForUpdate,
  compareVersions,
  findPlatformAsset,
  parseVersion,
} from "../src/lib/updateCheck";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("updateCheck", () => {
  it("parses and compares versions", () => {
    expect(parseVersion("v1.19.0")).toBe("1.19.0");
    expect(compareVersions("1.19.0", "1.20.0")).toBe(-1);
    expect(compareVersions("2.0.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
  });

  it("picks a platform asset and falls back to any installer", () => {
    const asset = findPlatformAsset([
      { name: "Struct.deb", size: 1, browser_download_url: "https://x/Struct.deb" },
    ]);
    expect(asset?.url).toBe("https://x/Struct.deb");
    expect(findPlatformAsset([])).toBeNull();
  });

  it("falls back to the cached release when GitHub is unreachable", async () => {
    localStorage.setItem(
      "neo:update:last-release",
      JSON.stringify({
        release: {
          tag_name: "v9.0.0",
          html_url: "https://example.com/release",
          assets: [
            {
              name: "Struct.deb",
              size: 1,
              browser_download_url: "https://example.com/Struct.deb",
            },
          ],
        },
      }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    const result = await checkForUpdate("1.0.0");
    expect(result.stale).toBe(true);
    expect(result.error).toBe("offline");
    expect(result.isUpdateAvailable).toBe(true);
    expect(result.latestVersion).toBe("9.0.0");
    expect(result.downloadUrl).toBe("https://example.com/Struct.deb");
  });

  it("reports rate limiting without inventing an update", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 403, statusText: "Forbidden" }) as Response),
    );
    const result = await checkForUpdate("1.0.0");
    expect(result.error).toContain("rate-limiting");
    expect(result.isUpdateAvailable).toBe(false);
    expect(result.stale).toBeUndefined();
  });
});
