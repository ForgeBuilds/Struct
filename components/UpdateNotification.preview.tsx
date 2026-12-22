import UpdateNotification from "./UpdateNotification";
import type { UpdateCheckResult } from "../src/lib/updateCheck";

const RESULT: UpdateCheckResult = {
  latestVersion: "1.19.0",
  release: {
    tag_name: "v1.19.0",
    published_at: new Date().toISOString(),
    html_url: "https://github.com/Lumorix-studios/Struct/releases",
    assets: [
      {
        name: "Struct-1.19.0.deb",
        size: 120_000_000,
        browser_download_url: "https://example.com/Struct-1.19.0.deb",
      },
    ],
  },
  isUpdateAvailable: true,
  downloadUrl: "https://example.com/Struct-1.19.0.deb",
  error: null,
};

export default function UpdateNotificationPreview() {
  return (
    <div className="relative h-72 text-[var(--text-primary)]">
      <UpdateNotification result={RESULT} available onDismiss={() => undefined} />
    </div>
  );
}
