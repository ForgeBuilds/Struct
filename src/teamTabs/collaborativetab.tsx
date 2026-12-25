/*
 * Author: F-AI
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
/**
 * Teams collaboration view — a Microsoft Teams-style interface as its own
 * main view (the main chat window is untouched):
 *
 *   left   — your teams, create-team form, friends (search people, send /
 *            accept friend requests, add friends to a team)
 *   middle — the selected team's members, agent persona, and threads
 *   right  — the open thread (chatthread.tsx), where the team's agent
 *            answers @agent-targeted messages
 *
 * Data lives in Supabase (supabase/migrations/0008_teams.sql) via
 * assis.ts. Without an account/configured project it shows a sign-in
 * explanation instead of failing.
 */

import { useCallback, useEffect, useState } from "react";
import type { AISettings } from "../types";
import { getCurrentUser } from "../lib/auth";
import { isSupabaseConfigured } from "../lib/supabase";
import {
  addTeamMember,
  createTeam,
  createThread,
  findProfileByEmail,
  listFriendships,
  listMyTeams,
  listTeamMembers,
  listThreads,
  removeTeamMember,
  respondFriendRequest,
  searchProfiles,
  sendFriendRequest,
  type ChatThread as ChatThreadT,
  type FriendRequest,
  type Team,
  type TeamMember,
  type TeamProfile,
} from "./assis";
import ChatThread from "./chatthread";
import { UserProfileSheet, type ProfileSheetTarget } from "./userprofile";

const panelClass = "py-3";
const headingClass =
  "mb-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]";
const inputClass =
  "w-full rounded-xl border border-transparent bg-(--fill-2) px-3 py-2 text-[12.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)] focus:border-(--border-strong)";
const smallBtnClass =
  "shrink-0 rounded-lg bg-(--fill-2) px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-(--fill-3) hover:text-[var(--text-primary)]";

function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/could not find the table|42P01|PGRST205|does not exist/i.test(message)) {
    return "Teams tables aren't in Supabase yet — run supabase/migrations/0008_teams.sql in the SQL editor, then reopen Teams.";
  }
  return message;
}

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
    ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-base)]"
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

export default function CollaborativeTab({ settings }: { settings: AISettings }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [userName, setUserName] = useState("You");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(null);
  const [profileTarget, setProfileTarget] = useState<ProfileSheetTarget | null>(null);
  const [teamQuery, setTeamQuery] = useState("");
  const [listFilter, setListFilter] = useState<"all" | "teams" | "friends">("all");
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [threads, setThreads] = useState<ChatThreadT[]>([]);
  const [selectedThread, setSelectedThread] = useState<ChatThreadT | null>(null);
  const [friends, setFriends] = useState<TeamProfile[]>([]);
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [teamForm, setTeamForm] = useState({ name: "", description: "", agentName: "", agentInstructions: "" });
  const [peopleResults, setPeopleResults] = useState<TeamProfile[]>([]);
  const [peopleSearching, setPeopleSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [threadTitle, setThreadTitle] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);

  const selectedTeam = teams.find((t) => t.id === selectedTeamId) ?? null;

  const refreshFriends = useCallback(async () => {
    const data = await listFriendships();
    setFriends(data.friends);
    setIncoming(data.incoming);
    setOutgoing(data.outgoing);
  }, []);

  const refreshTeams = useCallback(async () => {
    const list = await listMyTeams();
    setTeams(list);
    setSelectedTeamId((prev) => prev ?? list[0]?.id ?? null);
  }, []);

  const refreshTeamDetail = useCallback(async (teamId: string) => {
    const [memberList, threadList] = await Promise.all([listTeamMembers(teamId), listThreads(teamId)]);
    setMembers(memberList);
    setThreads(threadList);
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      setLoading(true);
      try {
        const user = await getCurrentUser();
        if (!user) {
          if (alive) setLoading(false);
          return;
        }
        if (alive) {
          setUserId(user.id);
          setUserName(user.name || user.email.split("@")[0] || "You");
          setUserEmail(user.email ?? null);
          setUserAvatarUrl(user.avatarUrl ?? null);
        }
        await refreshTeams();
        await refreshFriends();
        setError(null);
      } catch (err) {
        if (alive) setError(friendlyError(err));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [refreshTeams, refreshFriends]);

  useEffect(() => {
    if (!selectedTeamId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale team detail when nothing is selected
      setMembers([]);
      setThreads([]);
      setSelectedThread(null);
      return;
    }
    void refreshTeamDetail(selectedTeamId).catch((err) =>
      setError(friendlyError(err)),
    );
    setSelectedThread(null);
  }, [selectedTeamId, refreshTeamDetail]);

  const act = async (fn: () => Promise<void>, success?: string) => {
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (success) setNotice(success);
    } catch (err) {
      setError(friendlyError(err));
    }
  };

  const handleCreateTeam = () =>
    void act(async () => {
      const team = await createTeam(teamForm);
      setTeamForm({ name: "", description: "", agentName: "", agentInstructions: "" });
      setShowCreateForm(false);
      await refreshTeams();
      setSelectedTeamId(team.id);
    }, "Team created.");

  // Live people lookup for the top search box: as soon as there are letters,
  // show a dropdown of users whose name or email contains them.
  useEffect(() => {
    const q = teamQuery.trim();
    if (q.length < 1) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale people results when the query is too short
      setPeopleResults([]);
      setPeopleSearching(false);
      return;
    }
    let alive = true;
    setPeopleSearching(true);
    const timer = window.setTimeout(() => {
      void searchProfiles(q)
        .then((results) => {
          if (alive) setPeopleResults(results);
        })
        .catch(() => {
          if (alive) setPeopleResults([]);
        })
        .finally(() => {
          if (alive) setPeopleSearching(false);
        });
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [teamQuery]);

  const handleInviteByEmail = () =>
    void act(async () => {
      if (!selectedTeam) throw new Error("Select a team first.");
      const profile = await findProfileByEmail(inviteEmail);
      if (!profile) throw new Error("No account found with that email.");
      await addTeamMember(selectedTeam.id, profile.id);
      setInviteEmail("");
      await refreshTeamDetail(selectedTeam.id);
    }, "Member added.");

  const handleCreateThread = () =>
    void act(async () => {
      if (!selectedTeam) throw new Error("Select a team first.");
      const thread = await createThread(selectedTeam.id, threadTitle);
      setThreadTitle("");
      await refreshTeamDetail(selectedTeam.id);
      setSelectedThread(thread);
    });

  if (!isSupabaseConfigured) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <div className={`${panelClass} max-w-md text-center`}>
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">Teams aren't configured here</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
            Teams, friends and shared threads live in Supabase. Set VITE_SUPABASE_URL and
            VITE_SUPABASE_ANON_KEY (see .env.example), apply supabase/migrations/0008_teams.sql, and sign in.
          </p>
        </div>
      </div>
    );
  }

  if (!loading && !userId) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <div className={`${panelClass} max-w-md text-center`}>
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">Sign in to use Teams</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
            Groups, friends and shared threads are stored in your account. Sign in from the account menu,
            then come back here.
          </p>
        </div>
      </div>
    );
  }

  const isOwner = selectedTeam?.ownerId === userId;

  const openOwnProfile = () => {
    if (!userId) return;
    setProfileTarget({ id: userId, displayName: userName, email: userEmail, avatarUrl: userAvatarUrl });
  };
  const openAgentProfile = () => {
    if (!selectedTeam) return;
    setProfileTarget({
      id: "agent",
      displayName: selectedTeam.agentName,
      email: null,
      avatarUrl: null,
      bio: selectedTeam.agentInstructions || undefined,
    });
  };
  const filteredTeams = teamQuery.trim()
    ? teams.filter((team) => team.name.toLowerCase().includes(teamQuery.trim().toLowerCase()))
    : teams;

  return (
    <div className="flex h-full min-h-0 flex-col bg-(--fill-0)">
      <div className="flex items-center gap-3 border-b border-(--border) px-4 py-2.5">
        <button type="button" onClick={openOwnProfile} className="flex min-w-0 flex-1 items-center gap-3 text-left" title="View your Teams profile">
          <Avatar name={userName} size={32} src={userAvatarUrl} />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-bold text-[var(--text-primary)]">{userName}</span>
            <span className="block truncate text-[11.5px] text-[var(--text-muted)]">Teams · your people &amp; agents</span>
          </span>
        </button>
        {error && <p className="max-w-md text-right text-[11.5px] leading-snug text-[var(--danger)]">{error}</p>}
        {notice && <p className="text-[11.5px] text-[var(--text-muted)]">{notice}</p>}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[330px_1fr] max-md:grid-cols-1">
        {/* ── Left: teams + friends ── */}
        <aside className="min-h-0 overflow-y-auto border-r border-(--border) p-3 max-md:border-b max-md:border-r-0">
          <div
            className="relative mb-2"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSearchOpen(false);
            }}
          >
            <input
              value={teamQuery}
              onChange={(e) => {
                setTeamQuery(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(e) => e.key === "Escape" && setSearchOpen(false)}
              placeholder="Search teams or people"
              aria-label="Search teams or people"
              className="w-full rounded-full border border-transparent bg-(--fill-2) px-3.5 py-1.5 text-[12.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
            />
            {searchOpen && teamQuery.trim().length >= 1 && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-(--border) bg-[var(--bg-elevated)] p-1 shadow-2xl">
                <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">
                  People
                </p>
                {peopleSearching && peopleResults.length === 0 ? (
                  <p className="px-2.5 py-2 text-[11.5px] text-[var(--text-muted)]">Searching…</p>
                ) : peopleResults.length === 0 ? (
                  <p className="px-2.5 py-2 text-[11.5px] text-[var(--text-muted)]">No people match “{teamQuery.trim()}”.</p>
                ) : (
                  peopleResults.map((person) => {
                    const alreadyFriend = friends.some((f) => f.id === person.id);
                    const requested = outgoing.some((r) => r.addressee.id === person.id);
                    const incomingRequest = incoming.find((r) => r.requester.id === person.id);
                    return (
                      <div
                        key={person.id}
                        className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 transition hover:bg-(--fill-1)"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setProfileTarget(person);
                            setSearchOpen(false);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          title={`${person.displayName}'s profile`}
                        >
                          <Avatar name={person.displayName} size={30} src={person.avatarUrl} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                              {person.displayName}
                            </span>
                            {person.email && (
                              <span className="block truncate text-[10.5px] text-[var(--text-muted)]">{person.email}</span>
                            )}
                          </span>
                        </button>
                        {alreadyFriend ? (
                          <span className="shrink-0 px-2 text-[10.5px] font-medium text-[var(--text-muted)]">Friends</span>
                        ) : incomingRequest ? (
                          <button
                            type="button"
                            className={smallBtnClass}
                            onClick={() =>
                              void act(async () => {
                                await respondFriendRequest(incomingRequest.id, true);
                                await refreshFriends();
                              }, `${person.displayName} is now your friend.`)
                            }
                          >
                            Accept
                          </button>
                        ) : requested ? (
                          <span className="shrink-0 px-2 text-[10.5px] font-medium text-[var(--text-muted)]">Requested</span>
                        ) : (
                          <button
                            type="button"
                            className={smallBtnClass}
                            onClick={() =>
                              void act(async () => {
                                await sendFriendRequest(person.id);
                                await refreshFriends();
                              }, `Friend request sent to ${person.displayName}.`)
                            }
                          >
                            Add friend
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
          <div className="mb-1 flex gap-1.5" role="tablist" aria-label="Filter chats">
            {(
              [
                ["all", "All"],
                ["teams", "Teams"],
                ["friends", "Friends"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={listFilter === value}
                onClick={() => setListFilter(value)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  listFilter === value
                    ? "bg-(--fill-3) text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-(--fill-1)"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {friends.length > 0 && (
            <div className="flex gap-3 overflow-x-auto pb-1">
              {friends.map((friend) => (
                <button
                  key={friend.id}
                  type="button"
                  title={`View ${friend.displayName}'s profile`}
                  onClick={() => setProfileTarget(friend)}
                  className="flex shrink-0 flex-col items-center gap-1"
                >
                  <Avatar name={friend.displayName} size={52} ring src={friend.avatarUrl} />
                  <span className="max-w-[56px] truncate text-[10px] text-[var(--text-secondary)]">{friend.displayName}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-around border-b border-(--border) py-3 text-center">
            <div>
              <p className="text-[14px] font-bold text-[var(--text-primary)]">{teams.length}</p>
              <p className="text-[10.5px] text-[var(--text-muted)]">teams</p>
            </div>
            <div>
              <p className="text-[14px] font-bold text-[var(--text-primary)]">{friends.length}</p>
              <p className="text-[10.5px] text-[var(--text-muted)]">friends</p>
            </div>
            <div>
              <p className="text-[14px] font-bold text-[var(--text-primary)]">{incoming.length}</p>
              <p className="text-[10.5px] text-[var(--text-muted)]">requests</p>
            </div>
          </div>
          <div className="flex gap-2 py-3">
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="flex-1 rounded-xl bg-white px-3 py-2 text-[12.5px] font-semibold text-black transition hover:opacity-90"
            >
              + New team
            </button>
          </div>

          {showCreateForm && (
            <section className={panelClass}>
              <h3 className={headingClass}>Create a team</h3>
              <div className="flex flex-col gap-1.5">
                <input autoFocus value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} placeholder="Team name" className={inputClass} />
                <input value={teamForm.description} onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })} placeholder="What is this team for?" className={inputClass} />
                <input value={teamForm.agentName} onChange={(e) => setTeamForm({ ...teamForm, agentName: e.target.value })} placeholder="Agent name (default: Struct Agent)" className={inputClass} />
                <textarea value={teamForm.agentInstructions} onChange={(e) => setTeamForm({ ...teamForm, agentInstructions: e.target.value })} placeholder="Agent instructions (optional)" rows={2} className={`${inputClass} resize-none`} />
                <button type="button" onClick={handleCreateTeam} disabled={!teamForm.name.trim()} className="rounded-lg bg-white px-3 py-1.5 text-[12px] font-semibold text-black transition hover:opacity-90 disabled:opacity-40">
                  Create team
                </button>
              </div>
            </section>
          )}

          {listFilter !== "friends" && (
          <section id="teams-your-teams" className={`${panelClass} mt-3`}>
            <h3 className={headingClass}>Your teams</h3>
            {loading && <p className="text-[12px] text-[var(--text-muted)]">Loading…</p>}
            {!loading && filteredTeams.length === 0 && (
              <p className="text-[12px] text-[var(--text-muted)]">
                {teamQuery.trim() ? "No teams match your search." : "No teams yet — tap “New team” to make your first."}
              </p>
            )}
            <div className="flex flex-col gap-1">
              {filteredTeams.map((team) => (
                <button
                  key={team.id}
                  type="button"
                  onClick={() => setSelectedTeamId(team.id)}
                  className={`flex items-center gap-2.5 rounded-xl px-2 py-2 text-left transition ${
                    team.id === selectedTeamId ? "bg-(--fill-2)" : "hover:bg-(--fill-1)"
                  }`}
                >
                  <Avatar name={team.name} size={40} ring={team.id === selectedTeamId} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-[var(--text-primary)]">{team.name}</span>
                    <span className="block truncate text-[11px] text-[var(--text-muted)]">Agent · {team.agentName}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
          )}

          {listFilter !== "teams" && (
          <section id="teams-friends" className={`${panelClass} mt-3`}>
            <h3 className={headingClass}>Friends</h3>
            {incoming.length > 0 && (
              <div className="mt-3">
                <p className={headingClass}>Requests to you</p>
                {incoming.map((request) => (
                  <div key={request.id} className="mb-1 flex items-center gap-2 rounded-lg bg-(--fill-1) px-2 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--text-primary)]">{request.requester.displayName}</span>
                    <button type="button" className={smallBtnClass} onClick={() => void act(async () => { await respondFriendRequest(request.id, true); await refreshFriends(); }, "Friend added.")}>Accept</button>
                    <button type="button" className={smallBtnClass} onClick={() => void act(async () => { await respondFriendRequest(request.id, false); await refreshFriends(); })}>Decline</button>
                  </div>
                ))}
              </div>
            )}
            {outgoing.length > 0 && (
              <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                Waiting on: {outgoing.map((r) => r.addressee.displayName).join(", ")}
              </p>
            )}

            <div className="mt-3 flex flex-col gap-1">
              {friends.length === 0 && <p className="text-[11.5px] text-[var(--text-muted)]">No friends yet — type a name in the search box above to add someone.</p>}
              {friends.map((friend) => (
                <div key={friend.id} className="flex items-center gap-2 rounded-lg bg-(--fill-1) px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => setProfileTarget(friend)}
                    className="min-w-0 flex-1 truncate text-left text-[12px] text-[var(--text-primary)] hover:underline"
                    title={`${friend.displayName}'s profile`}
                  >
                    {friend.displayName}
                  </button>
                  {selectedTeam && (
                    <button
                      type="button"
                      className={smallBtnClass}
                      onClick={() =>
                        void act(async () => {
                          await addTeamMember(selectedTeam.id, friend.id);
                          await refreshTeamDetail(selectedTeam.id);
                        }, `${friend.displayName} added to ${selectedTeam.name}.`)
                      }
                    >
                      Add to team
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
          )}

          {selectedTeam && (
            <>
              <section className="mt-4 border-t border-(--border) pt-3">
                <h3 className={headingClass}>{selectedTeam.name}</h3>
                <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                  {selectedTeam.description ||
                    selectedTeam.agentInstructions ||
                    `Agent: ${selectedTeam.agentName} — tag them in a thread and they'll answer.`}
                </p>
                <button
                  type="button"
                  onClick={openAgentProfile}
                  className="mt-2 flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-(--fill-1)"
                  title={`${selectedTeam.agentName}'s profile`}
                >
                  <Avatar name={selectedTeam.agentName} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {selectedTeam.agentName}
                    </span>
                    <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
                      Agent · @{selectedTeam.agentName.split(/\s+/)[0]}
                    </span>
                  </span>
                </button>
                {members.map((member) => (
                  <div key={member.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition hover:bg-(--fill-1)">
                    <button
                      type="button"
                      onClick={() => setProfileTarget(member)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      title={`${member.displayName}'s profile`}
                    >
                      <Avatar name={member.displayName} size={32} src={member.avatarUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                          {member.displayName}
                          {member.id === userId ? " (you)" : ""}
                        </span>
                        <span className="block truncate text-[10.5px] text-[var(--text-muted)]">{member.role}</span>
                      </span>
                    </button>
                    {isOwner && member.id !== userId && (
                      <button
                        type="button"
                        className={smallBtnClass}
                        onClick={() => void act(async () => { await removeTeamMember(selectedTeam.id, member.id); await refreshTeamDetail(selectedTeam.id); }, "Member removed.")}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                <div className="mt-2 flex gap-1.5">
                  <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="Invite by email" className={inputClass} />
                  <button type="button" onClick={handleInviteByEmail} className={smallBtnClass}>Add</button>
                </div>
              </section>

              <section className="mt-4 border-t border-(--border) pt-3">
                <h3 className={headingClass}>Threads</h3>
                <div className="mb-2 flex gap-1.5">
                  <input
                    value={threadTitle}
                    onChange={(e) => setThreadTitle(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleCreateThread()}
                    placeholder="New thread title"
                    className={inputClass}
                  />
                  <button type="button" onClick={handleCreateThread} className={smallBtnClass}>Start</button>
                </div>
                <div className="flex flex-col gap-0.5">
                  {threads.length === 0 && <p className="px-2 text-[11.5px] text-[var(--text-muted)]">No threads yet — start the first conversation.</p>}
                  {threads.map((thread) => (
                    <button
                      key={thread.id}
                      type="button"
                      onClick={() => setSelectedThread(thread)}
                      className={`flex items-center gap-2.5 rounded-xl px-2 py-2 text-left transition ${
                        selectedThread?.id === thread.id ? "bg-(--fill-2)" : "hover:bg-(--fill-1)"
                      }`}
                    >
                      <Avatar name={thread.title} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                          {thread.title}
                          {thread.forkedFrom ? <span className="ml-1.5 text-[9.5px] font-semibold uppercase text-[var(--text-muted)]">fork</span> : null}
                        </span>
                        <span className="block text-[10.5px] text-[var(--text-muted)]">
                          {new Date(thread.updatedAt).toLocaleDateString([], { month: "short", day: "numeric" })}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}
        </aside>

        {/* ── Right: open thread ── */}
        <section className="min-h-0 min-w-0">
          {selectedTeam && selectedThread ? (
            <ChatThread
              team={selectedTeam}
              thread={selectedThread}
              currentUserId={userId}
              currentUserName={userName}
              settings={settings}
              onBack={() => setSelectedThread(null)}
              onForkCreated={(fork) => {
                void refreshTeamDetail(selectedTeam.id);
                setSelectedThread(fork);
              }}
              onThreadUpdated={() => void refreshTeamDetail(selectedTeam.id)}
              onOpenProfile={(p) => setProfileTarget(p)}
              onOpenAgentProfile={openAgentProfile}
            />
          ) : selectedTeam ? (
            <div className="flex h-full flex-col items-center justify-center overflow-y-auto px-6">
              <div className="m-auto flex w-full max-w-md flex-col items-center py-8 text-center">
                <Avatar name={selectedTeam.name} size={72} ring />
                <h3 className="mt-4 text-[17px] font-bold text-[var(--text-primary)]">{selectedTeam.name}</h3>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  {members.length} member{members.length === 1 ? "" : "s"} · {threads.length} thread{threads.length === 1 ? "" : "s"} · Agent @{selectedTeam.agentName.split(/\s+/)[0]}
                </p>
                <p className="mt-3 max-w-sm text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  {selectedTeam.description ||
                    selectedTeam.agentInstructions ||
                    `Pick a thread on the left, or start a new one. Tag @${selectedTeam.agentName.split(/\s+/)[0]} and they'll answer right in the thread.`}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex h-full overflow-y-auto px-6">
              <div className="m-auto flex w-full max-w-md flex-col items-center py-8">
              <h3 className="text-[17px] font-bold text-[var(--text-primary)]">No team selected</h3>
              <p className="mt-1 max-w-sm text-center text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                Create a team, add your people, and your agent joins as another member you can tag in threads.
              </p>
              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(true)}
                  className="rounded-xl bg-white px-5 py-2 text-[13px] font-semibold text-black transition hover:opacity-90"
                >
                  Create a team
                </button>
              </div>
              <div className="mt-8 grid w-full max-w-md grid-cols-3 gap-1.5">
                {[0, 1, 2].map((tile) => (
                  <button
                    key={tile}
                    type="button"
                    onClick={() => setShowCreateForm(true)}
                    aria-label="Create a team"
                    className="flex aspect-square items-center justify-center rounded-xl border border-dashed border-(--border-strong) text-[22px] text-[var(--text-faint)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                  >
                    +
                  </button>
                ))}
              </div>
              <p className="mt-3 max-w-sm text-center text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                Your team threads will live here.
              </p>
              </div>
            </div>
          )}
        </section>
      </div>

      {profileTarget && (
        <UserProfileSheet
          profile={profileTarget}
          isMe={profileTarget.id === userId}
          requestPending={outgoing.some((r) => r.addressee.id === profileTarget.id)}
          onClose={() => setProfileTarget(null)}
          onOpenTeams={
            profileTarget.id === userId ? () => setProfileTarget(null) : undefined
          }
          onAddFriend={
            profileTarget.id !== userId &&
            profileTarget.id !== "agent" &&
            !friends.some((f) => f.id === profileTarget.id) &&
            !outgoing.some((r) => r.addressee.id === profileTarget.id)
              ? () =>
                  void act(async () => {
                    await sendFriendRequest(profileTarget.id);
                    await refreshFriends();
                  }, "Friend request sent.")
              : undefined
          }
          onAddToTeam={
            profileTarget.id !== userId && profileTarget.id !== "agent" && selectedTeam
              ? (label) =>
                  void act(async () => {
                    await addTeamMember(selectedTeam.id, profileTarget.id);
                    await refreshTeamDetail(selectedTeam.id);
                  }, `${label} added to ${selectedTeam.name}.`)
              : undefined
          }
        />
      )}
    </div>
  );
}
