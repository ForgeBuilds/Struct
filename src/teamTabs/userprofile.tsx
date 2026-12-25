/*
 * Author: F-AI
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
/**
 * User profiles for Teams, Instagram-profile style.
 *
 * `UserProfileSheet` opens when you click someone's avatar/name anywhere
 * in Teams (friends, members, message authors) — or your own, which shows
 * your Teams profile. `TeamsProfileCard` is the compact version embedded
 * in Settings → Account (AccountSection.tsx) with a jump back to Teams.
 */

import { useEffect, useState } from "react";
import { IoClose } from "react-icons/io5";
import AccountActivityGraph from "../components/AccountActivityGraph";
import {
  getProfileById,
  getProfileStats,
  listUserTeams,
  type ProfileStats,
  type TeamProfile,
} from "./assis";

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

function Avatar({
  name,
  size = 40,
  ring = false,
  src,
}: {
  name: string;
  size?: number;
  ring?: boolean;
  src?: string | null;
}) {
  const ringClass = ring
    ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-elevated)]"
    : "ring-1 ring-(--border)";
  if (src?.trim()) {
    return (
      <img
        src={src}
        alt=""
        className={`shrink-0 rounded-full object-cover ${ringClass}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full bg-(--fill-2) font-semibold text-[var(--text-primary)] ${ringClass}`}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.36) }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

function memberSinceLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `Member since ${date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}`;
}

const BADGE_CLASS =
  "rounded-full bg-(--fill-2) px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]";

export interface ProfileSheetTarget extends TeamProfile {
  bio?: string;
}

interface SheetProps {
  profile: ProfileSheetTarget;
  isMe: boolean;
  onClose: () => void;
  /** Shown for other people when provided (already-friends hides it). */
  onAddFriend?: () => void;
  /** A friend request is already pending with this person. */
  requestPending?: boolean;
  /** Shown when a team is selected in the Teams view. */
  onAddToTeam?: (label: string) => void;
  /** Shown for your own profile. */
  onOpenTeams?: () => void;
}

export function UserProfileSheet({
  profile,
  isMe,
  onClose,
  onAddFriend,
  requestPending = false,
  onAddToTeam,
  onOpenTeams,
}: SheetProps) {
  const isAgent = profile.id === "agent";
  const [resolved, setResolved] = useState<TeamProfile>(profile);
  const [stats, setStats] = useState<ProfileStats | null>(null);
  const [teamNames, setTeamNames] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        if (!isAgent) {
          const fetched = await getProfileById(profile.id);
          if (alive && fetched) setResolved(fetched);
          const [s, teams] = await Promise.all([getProfileStats(profile.id), listUserTeams(profile.id)]);
          if (!alive) return;
          setStats(s);
          setTeamNames(teams.map((t) => t.name));
        }
      } catch {
        /* profile stats are decorative — fail quiet */
      }
    })();
    return () => {
      alive = false;
    };
  }, [isAgent, profile.id]);

  const handle = resolved.email?.split("@")[0] || resolved.displayName.toLowerCase().replace(/\s+/g, "");
  const bio =
    profile.bio ||
    (isAgent
      ? "The team's agent. Tag them in a thread and they'll answer like any other member."
      : isMe
        ? "This is you — your Teams profile."
        : null);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-black/55 p-3 sm:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${resolved.displayName} profile`}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-[var(--bg-elevated)] p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-end">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
          >
            <IoClose size={16} />
          </button>
        </div>
        <div className="-mt-4 flex flex-col items-center text-center">
          <Avatar name={resolved.displayName} size={84} ring src={resolved.avatarUrl} />
          <h3 className="mt-3 text-[17px] font-bold text-[var(--text-primary)]">{resolved.displayName}</h3>
          <p className="text-[12px] text-[var(--text-muted)]">
            {resolved.email || `@${handle}`}
            {isAgent ? " · Agent" : ""}
          </p>
          {(resolved.plan || resolved.createdAt) && (
            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
              {resolved.plan && resolved.plan !== "free" && (
                <span className={BADGE_CLASS}>{resolved.plan}</span>
              )}
              {memberSinceLabel(resolved.createdAt) && (
                <span className={BADGE_CLASS}>{memberSinceLabel(resolved.createdAt)}</span>
              )}
            </div>
          )}
          {bio && <p className="mt-2 max-w-xs text-[12.5px] leading-relaxed text-[var(--text-secondary)]">{bio}</p>}

          {stats && (
            <div className="mt-4 flex items-center gap-8 text-center">
              <div>
                <p className="text-[15px] font-bold text-[var(--text-primary)]">{stats.teams}</p>
                <p className="text-[10.5px] text-[var(--text-muted)]">teams</p>
              </div>
              <div>
                <p className="text-[15px] font-bold text-[var(--text-primary)]">{stats.friends}</p>
                <p className="text-[10.5px] text-[var(--text-muted)]">friends</p>
              </div>
              <div>
                <p className="text-[15px] font-bold text-[var(--text-primary)]">{stats.threadsStarted}</p>
                <p className="text-[10.5px] text-[var(--text-muted)]">threads</p>
              </div>
            </div>
          )}

          {teamNames.length > 0 && (
            <div className="mt-4 w-full">
              <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">
                {isMe ? "Your teams" : "Teams together"}
              </p>
              <div className="flex flex-wrap justify-center gap-1.5">
                {teamNames.map((name) => (
                  <span
                    key={name}
                    className="rounded-full bg-(--fill-2) px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
                  >
                    {name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {!isAgent && (
            <div className="mt-4 w-full rounded-2xl bg-(--fill-1) px-3 py-3 text-left">
              <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">
                Activity
              </p>
              <AccountActivityGraph userId={profile.id} />
            </div>
          )}

          <div className="mt-5 flex w-full gap-2">
            {isMe && onOpenTeams && (
              <button
                type="button"
                onClick={() => {
                  onOpenTeams();
                  onClose();
                }}
                className="flex-1 rounded-xl bg-white px-4 py-2 text-[13px] font-semibold text-black transition hover:opacity-90"
              >
                Open Teams
              </button>
            )}
            {!isMe && requestPending && (
              <button
                type="button"
                disabled
                className="flex-1 cursor-default rounded-xl bg-(--fill-2) px-4 py-2 text-[13px] font-semibold text-[var(--text-muted)]"
              >
                Requested
              </button>
            )}
            {!isMe && !requestPending && onAddFriend && (
              <button
                type="button"
                onClick={() => {
                  onAddFriend();
                  onClose();
                }}
                className="flex-1 rounded-xl bg-white px-4 py-2 text-[13px] font-semibold text-black transition hover:opacity-90"
              >
                Add friend
              </button>
            )}
            {!isMe && onAddToTeam && (
              <button
                type="button"
                onClick={() => {
                  onAddToTeam(resolved.displayName);
                  onClose();
                }}
                className="flex-1 rounded-xl bg-(--fill-2) px-4 py-2 text-[13px] font-semibold text-[var(--text-primary)] transition hover:bg-(--fill-3)"
              >
                Add to team
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Compact card for Settings → Account ──────────────────────────────── */

export function TeamsProfileCard({
  userId,
  name,
  email,
  avatarUrl,
  onOpenTeams,
}: {
  userId: string;
  name: string;
  email?: string | null;
  avatarUrl?: string | null;
  onOpenTeams?: () => void;
}) {
  const [stats, setStats] = useState<ProfileStats | null>(null);

  useEffect(() => {
    let alive = true;
    void getProfileStats(userId)
      .then((s) => {
        if (alive) setStats(s);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [userId]);

  return (
    <div className="overflow-hidden rounded-lg bg-(--fill-0) p-4">
      <div className="flex items-center gap-3">
        <Avatar name={name} size={44} ring src={avatarUrl} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">{name}</p>
          <p className="truncate text-[11.5px] text-[var(--text-muted)]">
            {email ? `@${email.split("@")[0]} · ` : ""}Teams profile
          </p>
        </div>
        {onOpenTeams && (
          <button
            type="button"
            onClick={onOpenTeams}
            className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-[11.5px] font-semibold text-black transition hover:opacity-90"
          >
            Open Teams
          </button>
        )}
      </div>
      <div className="mt-3 flex items-center justify-around border-t border-(--border) pt-3 text-center">
        <div>
          <p className="text-[14px] font-bold text-[var(--text-primary)]">{stats?.teams ?? "—"}</p>
          <p className="text-[10.5px] text-[var(--text-muted)]">teams</p>
        </div>
        <div>
          <p className="text-[14px] font-bold text-[var(--text-primary)]">{stats?.friends ?? "—"}</p>
          <p className="text-[10.5px] text-[var(--text-muted)]">friends</p>
        </div>
        <div>
          <p className="text-[14px] font-bold text-[var(--text-primary)]">{stats?.threadsStarted ?? "—"}</p>
          <p className="text-[10.5px] text-[var(--text-muted)]">threads</p>
        </div>
      </div>
      <p className="mt-2 text-center text-[11px] text-[var(--text-muted)]">
        This is the profile other people see when they click your name in Teams.
      </p>
    </div>
  );
}
