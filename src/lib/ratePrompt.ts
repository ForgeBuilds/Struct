/**
 * Persistence for the "enjoying Struct?" rating prompt.
 *
 * The prompt is a nudge, not a nag: it may appear on launch, but once the user
 * rates the project, dismisses it, or asks to be reminded later, we remember
 * that in localStorage so it stays quiet.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const STORAGE_KEY_RATED = "neo:rate:rated";
const STORAGE_KEY_DISMISSED = "neo:rate:dismissed";
const STORAGE_KEY_SNOOZED_UNTIL = "neo:rate:snoozed-until";
const STORAGE_KEY_FIRST_SEEN = "neo:rate:first-seen";

/** How long "Maybe later" hides the prompt. */
export const RATE_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

/** Grace period after the first launch, so a brand-new user is never asked
 *  to rate an app they have not used yet. */
export const RATE_MIN_AGE_MS = 3 * 24 * 60 * 60 * 1000;

/** Where "Rate" sends people — the project's GitHub page. */
export const RATE_URL = "https://github.com/Lumorix-studios/Struct";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function read(key: string): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* quota / private mode — best-effort */
  }
}

// ---------------------------------------------------------------------------
// Public state
// ---------------------------------------------------------------------------

/** True once the user has said they rated the project. */
export function hasRated(): boolean {
  return read(STORAGE_KEY_RATED) === "1";
}

/** Remember that the user rated the project, so we never ask again. */
export function markRated(): void {
  write(STORAGE_KEY_RATED, "1");
}

/** True once the user chose "No thanks". */
export function isDismissed(): boolean {
  return read(STORAGE_KEY_DISMISSED) === "1";
}

/** Hide the prompt permanently. */
export function markDismissed(): void {
  write(STORAGE_KEY_DISMISSED, "1");
}

/** Epoch milliseconds before which the prompt should stay hidden (0 = no snooze). */
export function snoozedUntil(): number {
  const raw = read(STORAGE_KEY_SNOOZED_UNTIL);
  const value = raw ? Number(raw) : 0;
  return Number.isFinite(value) ? value : 0;
}

/** Hide the prompt for a while. Defaults to {@link RATE_SNOOZE_MS}. */
export function snoozeRatePrompt(ms: number = RATE_SNOOZE_MS): void {
  write(STORAGE_KEY_SNOOZED_UNTIL, String(Date.now() + ms));
}

/** Whether the prompt should be shown right now. */
export function isRatePromptDue(): boolean {
  if (hasRated() || isDismissed()) return false;
  const firstSeen = firstSeenAt();
  if (firstSeen > 0 && Date.now() - firstSeen < RATE_MIN_AGE_MS) return false;
  return Date.now() >= snoozedUntil();
}

/** Epoch milliseconds when the app was first launched (0 = never recorded). */
export function firstSeenAt(): number {
  const raw = read(STORAGE_KEY_FIRST_SEEN);
  const value = raw ? Number(raw) : 0;
  return Number.isFinite(value) ? value : 0;
}

/** Record the first launch once, so the grace period can be measured. */
export function noteFirstLaunch(): void {
  if (firstSeenAt() > 0) return;
  write(STORAGE_KEY_FIRST_SEEN, String(Date.now()));
}
