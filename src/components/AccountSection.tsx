/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */

import { memo, useState, type FormEvent, type ReactNode } from "react";
import {
  providerLabel,
  resetPassword,
  signOut,
  updateProfile,
  type NeoUser,
  type Profile,
} from "../lib/auth";
import { isSupabaseConfigured } from "../lib/supabase";
import { deleteAllCloudData } from "../lib/cloudSync";
import {
  IoAlertCircleOutline,
  IoCheckmark,
  IoCopyOutline,
  IoExit,
  IoOpenOutline,
  IoPersonCircleOutline,
  IoTrash,
} from "react-icons/io5";
import LoginModal from "./LoginModal";
import AccountActivityGraph from "./AccountActivityGraph";
import { TeamsProfileCard } from "../teamTabs/userprofile";
import { openExternalUrl } from "../lib/external";

interface AccountSectionProps {
  account: NeoUser | null;
  profile: Profile | null;
  authLoading?: boolean;
  /** Ask the app to re-read the account/profile after profile edits. */
  onAccountRefresh: () => void;
  /** Jump to another Settings category (provider keys, local data…). */
  onNavigate?: (section: "ai" | "data") => void;
  /** Jump to the Teams view (main window). */
  onOpenTeams?: () => void;
}

const CARD = "overflow-hidden rounded-lg bg-(--fill-0)";

const INPUT =
  "h-8 w-64 max-w-full rounded-md bg-(--fill-1) px-2.5 text-[12px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)";

const QUIET_BUTTON =
  "inline-flex items-center justify-center gap-1.5 rounded-md bg-(--fill-1) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40";

const ACCENT_BUTTON =
  "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1 text-[11.5px] font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";

function memberSince(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/** "email" → password account, github/google → OAuth provider label. */
function signInMethod(provider: string): string {
  if (provider === "email") return "Email & password";
  if (provider === "github" || provider === "google") return providerLabel(provider);
  return provider || "Unknown";
}

function planLabel(plan: string | null | undefined): string {
  if (!plan) return "Free";
  return plan.charAt(0).toUpperCase() + plan.slice(1);
}

function GroupTitle({ children }: { children: ReactNode }) {
  return (
    <div className="mb-1 mt-6 flex items-center gap-3">
      <p className="select-none text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">
        {children}
      </p>
      <span aria-hidden className="h-px min-w-6 flex-1 bg-(--border)" />
    </div>
  );
}

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-[var(--text-primary)]">{title}</p>
        {description && (
          <p className="mt-0.5 text-[11.5px] leading-[1.55] text-[var(--text-muted)]">
            {description}
          </p>
        )}
      </div>
      {children && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
      )}
    </div>
  );
}

function FactRow({
  label,
  value,
  children,
}: {
  label: string;
  value: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2">
      <span className="text-[11.5px] text-[var(--text-muted)]">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-[var(--text-primary)]">
        <span className="truncate">{value}</span>
        {children}
      </span>
    </div>
  );
}

function Badge({ children, accent = false }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[9.5px] uppercase tracking-[0.08em] ${
        accent
          ? "bg-(--accent-soft) text-(--accent)"
          : "bg-(--fill-2) text-[var(--text-faint)]"
      }`}
    >
      {children}
    </span>
  );
}

function Avatar({
  src,
  fallback,
  size = 56,
}: {
  src: string;
  fallback: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        onError={() => setFailed(true)}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-full border border-(--border) object-cover"
      />
    );
  }

  return (
    <span
      style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}
      className="flex shrink-0 items-center justify-center rounded-full border border-(--border) bg-(--fill-2) font-medium text-[var(--text-secondary)]"
    >
      {fallback}
    </span>
  );
}

const AccountSection = memo(function AccountSection({
  account,
  profile,
  authLoading = false,
  onAccountRefresh,
  onNavigate,
  onOpenTeams,
}: AccountSectionProps) {
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dangerOpen, setDangerOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);

  const profileName = profile?.name ?? account?.name ?? "";
  const profileAvatar = profile?.avatarUrl ?? account?.avatarUrl ?? "";
  const profileSource = `${profileName}\u0000${profileAvatar}`;

  const [draft, setDraft] = useState({
    name: profileName,
    avatarUrl: profileAvatar,
    from: profileSource,
  });

  // Reset edited values when a fresh profile is loaded.
  if (draft.from !== profileSource) {
    setDraft({
      name: profileName,
      avatarUrl: profileAvatar,
      from: profileSource,
    });
  }

  const dirty = draft.name !== profileName || draft.avatarUrl !== profileAvatar;

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const displayName = draft.name.trim();
    if (!displayName) {
      setError("Please enter a display name.");
      setNotice(null);
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      await updateProfile({
        displayName,
        avatarUrl: draft.avatarUrl.trim() || null,
      });
      onAccountRefresh();
      setNotice("Profile saved and synced to your Struct account.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const sendPasswordReset = async () => {
    if (!account?.email) return;
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      await resetPassword(account.email);
      setNotice(`Password reset email sent to ${account.email}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setResetting(false);
    }
  };

  const copyUserId = async () => {
    if (!account) return;
    try {
      await navigator.clipboard.writeText(account.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Could not copy the user ID to the clipboard.");
    }
  };

  const removeCloudData = async () => {
    setDeleting(true);
    setError(null);
    setNotice(null);

    try {
      await deleteAllCloudData();
      setDangerOpen(false);
      setNotice("Synced data deleted from your account.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
    }
  };

  // Packaged apps receive these Vite values at build time; a runtime .env file
  // beside the installer cannot change the already-built renderer bundle.
  if (!isSupabaseConfigured) {
    return (
      <div className={`${CARD} p-5 text-[12px] leading-6 text-[var(--text-muted)]`}>
        <div className="mb-2 flex items-center gap-2 text-[var(--text-primary)]">
          <IoAlertCircleOutline size={16} />
          <p className="text-[13px] font-medium">Sign-in is disabled in this build</p>
        </div>
        <p className="mb-2">
          This build was packaged without <code>VITE_SUPABASE_URL</code> and{" "}
          <code>VITE_SUPABASE_ANON_KEY</code>, so cloud sign-in / sync cannot work.
        </p>
        <p className="mb-2">
          <strong>Local build:</strong> copy <code>.env.example</code> to <code>.env</code>, fill in
          both values from Supabase Dashboard → Project Settings → API, then run{" "}
          <code>npm run build:desktop</code> again.
        </p>
        <p className="mb-2">
          <strong>CI build:</strong> add both values as GitHub repository secrets (
          <code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>) and re-run the
          workflow.
        </p>
        <p>
          Details: <code>SUPABASE_SETUP.md</code>
        </p>
      </div>
    );
  }

  if (authLoading) {
    return (
      <div className="flex items-center gap-2.5 rounded-lg border border-(--border) bg-(--fill-0) px-4 py-3 text-[12px] text-[var(--text-muted)]">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-(--fill-3) border-t-(--accent)" />
        Restoring your session…
      </div>
    );
  }

  if (!account) {
    return (
      <div>
        <div className={`${CARD} px-6 py-10 text-center`}>
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-(--fill-2) text-[var(--text-muted)]">
            <IoPersonCircleOutline size={32} />
          </span>
          <p className="mt-4 text-[16px] font-medium text-[var(--text-primary)]">
            Sign in to Struct
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-[12px] leading-5 text-[var(--text-muted)]">
            Sync chats and settings across devices, keep provider keys encrypted in your
            account, and pick up where you left off anywhere.
          </p>
          <button
            type="button"
            onClick={() => setLoginOpen(true)}
            className={`${ACCENT_BUTTON} mt-5`}
            style={{ background: "var(--accent)", color: "var(--on-accent)" }}
          >
            Sign in
          </button>
          <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />
        </div>

        {/* <GroupTitle>Works across devices</GroupTitle>
        <div className={CARD}>
          {[
            {
              icon: <IoCloudOutline size={15} />,
              title: "Chats & sessions",
              description: "Every conversation follows your account.",
            },
            {
              icon: <IoSettingsOutline size={15} />,
              title: "Settings",
              description: "Appearance, agent, editor and shortcut preferences.",
            },
            {
              icon: <IoKeyOutline size={15} />,
              title: "Provider keys",
              description: "Kept encrypted (AES-256-GCM) in your account, never on disk.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="flex items-center gap-3 border-b border-(--border) px-3 py-3 last:border-b-0"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-(--fill-1) text-[var(--text-muted)]">
                {item.icon}
              </span>
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-[var(--text-primary)]">{item.title}</p>
                <p className="text-[11px] leading-4 text-[var(--text-muted)]">
                  {item.description}
                </p>
              </div>
            </div>
          ))}
        </div> */}
      </div>
    );
  }

  const initials = (draft.name.trim() || account.email || "A").charAt(0).toUpperCase();
  const since = memberSince(profile?.createdAt);
  const shortId = `${account.id.slice(0, 8)}…`;

  return (
    <div>
      {(error || notice) && (
        <div
          role={error ? "alert" : "status"}
          className={`mb-3 flex items-start gap-2 rounded-md border px-3 py-2 text-[11.5px] leading-4 ${
            error
              ? "border-red-400/30 bg-red-400/5 text-[var(--danger)]"
              : "border-(--border) bg-(--fill-0) text-[var(--text-secondary)]"
          }`}
        >
          {error ? (
            <IoAlertCircleOutline size={14} className="mt-px shrink-0" />
          ) : (
            <IoCheckmark size={14} className="mt-px shrink-0" />
          )}
          <span>{error ?? notice}</span>
        </div>
      )}

      {profile?.dbError && (
        <p className="mb-3 rounded-md border border-(--border) bg-(--fill-1) px-3 py-2 text-[11px] leading-4 text-[var(--text-muted)]">
          Profile details could not be loaded: {profile.dbError}
        </p>
      )}

      <div className={`${CARD} flex flex-col items-center gap-3.5 p-4 text-center sm:flex-row sm:text-left`}>
        <Avatar
          key={draft.avatarUrl}
          src={draft.avatarUrl.trim()}
          fallback={initials}
          size={48}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium text-[var(--text-primary)]">
            {draft.name || "Your account"}
          </p>
          <p className="truncate text-[12px] text-[var(--text-muted)]">
            {account.email || "No email address"}
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-1.5 sm:justify-start bg-transparent">
            {/* <Badge>{signInMethod(account.provider)}</Badge> */}
            {profile?.plan && <Badge>{planLabel(profile.plan)}</Badge>}
            {/* {profile?.byokEnabled && <Badge accent>BYOK</Badge>} */}
            {since && <Badge>Member since {since}</Badge>}
          </div>
        </div>
      </div>

      {/* <GroupTitle>Chat activity</GroupTitle> */}
      <p className = "py-1"></p>
      <div className={`${CARD} px-3 py-3`}>
        <AccountActivityGraph userId={account.id} />
      </div>

      <div className="mt-3">
        <TeamsProfileCard
          userId={account.id}
          name={draft.name || account.name || "Your account"}
          email={account.email}
          avatarUrl={draft.avatarUrl}
          onOpenTeams={onOpenTeams}
        />
      </div>

      {/* <GroupTitle>Profile</GroupTitle> */}
            <p className = "py-3"></p>

      <form onSubmit={(event) => void saveProfile(event)} className={CARD}>
        <SettingRow
          title="Display name"
          description="Shown on your messages and in the account menu."
        >
          <input
            type="text"
            value={draft.name}
            onChange={(event) => {
              setNotice(null);
              setDraft((current) => ({ ...current, name: event.target.value }));
            }}
            placeholder="Your name"
            maxLength={80}
            autoComplete="name"
            aria-label="Display name"
            className={INPUT}
          />
        </SettingRow>
        <SettingRow
          title="Avatar URL"
          description="Direct image link. Leave empty to show your initials."
        >
          <input
            type="url"
            value={draft.avatarUrl}
            onChange={(event) => {
              setNotice(null);
              setDraft((current) => ({ ...current, avatarUrl: event.target.value }));
            }}
            placeholder="https://example.com/photo.png"
            autoComplete="url"
            maxLength={2048}
            aria-label="Avatar URL"
            className={INPUT}
          />
        </SettingRow>
        <div className="flex items-center justify-end gap-3 border-t border-(--border) px-3 py-2.5">
          {dirty && (
            <button
              type="button"
              disabled={saving || deleting}
              onClick={() => {
                setDraft({ name: profileName, avatarUrl: profileAvatar, from: profileSource });
                setError(null);
                setNotice(null);
              }}
              className={QUIET_BUTTON}
            >
              Discard
            </button>
          )}
          <button
            type="submit"
            disabled={!dirty || saving || deleting}
            className={ACCENT_BUTTON}
            style={{ background: "var(--accent)", color: "var(--on-accent)" }}
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>

      {/* <GroupTitle>Account</GroupTitle> */}
            <p className = "py-4"></p>

      <div className={`${CARD} divide-y divide-(--border)`}>
        <FactRow label="Email" value={account.email || "No email on file"} />
        <FactRow label="Sign-in method" value={signInMethod(account.provider)} />
        <FactRow label="User ID" value={shortId}>
          <button
            type="button"
            onClick={() => void copyUserId()}
            title={account.id}
            aria-label="Copy user ID"
            className="rounded p-0.5 text-[var(--text-faint)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
          >
            {copied ? <IoCheckmark size={13} /> : <IoCopyOutline size={13} />}
          </button>
        </FactRow>
        <FactRow label="Plan" value={planLabel(profile?.plan)} />
        <FactRow label="Member since" value={since ?? "—"} />
        <FactRow
          label="Provider keys"
          value={profile?.byokEnabled ? "Encrypted" : "Unavailable"}
        >
          <button
            type="button"
            onClick={() => onNavigate?.("ai")}
            aria-label="Manage provider keys"
            className="rounded p-0.5 text-[var(--text-faint)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
          >
            <IoOpenOutline size={12} />
          </button>
        </FactRow>
      </div>

      <p className = "py-3"></p>

      <div className={`${CARD} divide-y divide-(--border)`}>
        {account.provider === "email" && (
          <SettingRow
            title="Password"
            description={`Send a reset link to ${account.email || "your email"}.`}
          >
            <button
              type="button"
              onClick={() => void sendPasswordReset()}
              disabled={resetting || !account.email}
              className={QUIET_BUTTON}
            >
              {resetting ? "Sending…" : "Send reset email"}
            </button>
          </SettingRow>
        )}
        <SettingRow
          title="Account website"
          description="Manage email, password and linked providers in the browser."
        >
          <button
            type="button"
            onClick={() => void openExternalUrl("https://f-ai-labs.github.io/F-AI_HQ/")}
            className={QUIET_BUTTON}
          >
            <IoOpenOutline size={13} />
            Open
          </button>
        </SettingRow>
        <SettingRow
          title="Sign out"
          description="Cloud data stays in your account for the next sign-in."
        >
          <button type="button" onClick={() => void signOut()} className={QUIET_BUTTON}>
            <IoExit size={13} />
            Sign out
          </button>
        </SettingRow>
      </div>

      <GroupTitle>Synced data</GroupTitle>
      <div className={CARD}>
        {!dangerOpen ? (
          <SettingRow
            title="Delete synced data"
            description="Removes synced chats, settings and encrypted provider keys from your account. Device copies stay put."
          >
            <button
              type="button"
              disabled={saving || deleting}
              onClick={() => setDangerOpen(true)}
              className={`${QUIET_BUTTON} hover:text-[var(--danger)]`}
            >
              <IoTrash size={13} />
              Delete…
            </button>
          </SettingRow>
        ) : (
          <div className="px-3 py-3.5">
            <p className="text-[12px] leading-5 text-[var(--danger)]">
              This can’t be undone. Export anything important first.
            </p>
            <div className="mt-3 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDangerOpen(false)}
                className={QUIET_BUTTON}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void removeCloudData()}
                className="rounded-md border border-red-400/40 px-3 py-1 text-[11.5px] text-[var(--danger)] transition hover:bg-red-400/10 disabled:opacity-40"
              >
                {deleting ? "Deleting…" : "Confirm delete"}
              </button>
            </div>
          </div>
        )}
        <div className="border-t border-(--border)">
          <SettingRow
            title="Local & cloud data settings"
            description="Clear caches, inspect recents or export a settings snapshot."
          >
            <button type="button" onClick={() => onNavigate?.("data")} className={QUIET_BUTTON}>
              Open
            </button>
          </SettingRow>
        </div>
      </div>
    </div>
  );
});

export default AccountSection;
