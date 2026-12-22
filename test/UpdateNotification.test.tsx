import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import UpdateNotification from "../components/UpdateNotification";
import type { UpdateCheckResult } from "../src/lib/updateCheck";

const result: UpdateCheckResult = {
  latestVersion: "1.19.0",
  release: {
    tag_name: "v1.19.0",
    published_at: "2026-12-20T00:00:00Z",
    html_url: "https://github.com/Lumorix-studios/Struct/releases",
    assets: [
      {
        name: "Struct.deb",
        size: 1,
        browser_download_url: "https://example.com/Struct.deb",
      },
    ],
  },
  isUpdateAvailable: true,
  downloadUrl: "https://example.com/Struct.deb",
  error: null,
};

describe("UpdateNotification", () => {
  it("renders the version and install action", () => {
    render(<UpdateNotification result={result} available onDismiss={() => undefined} />);
    expect(screen.getByText(/Update available/i)).toBeTruthy();
    expect(screen.getByText(/v1\.19\.0/)).toBeTruthy();
    expect(screen.getByText("Install")).toBeTruthy();
  });

  it("offers the release page when the release has no installer", () => {
    render(
      <UpdateNotification
        result={{ ...result, downloadUrl: null }}
        available
        onDismiss={() => undefined}
      />,
    );
    expect(screen.getByText(/Open release page/i)).toBeTruthy();
  });
});
