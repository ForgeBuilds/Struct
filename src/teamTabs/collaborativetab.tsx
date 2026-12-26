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

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { IoAdd, IoChatbubbleOutline, IoMenuOutline, IoSearchOutline } from "react-icons/io5";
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
  "w-full rounded-xl bg-(--fill-2) px-3 py-2 text-[12.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)] focus:border-(--border-strong)";
const smallBtnClass =
  "shrink-0 rounded-lg bg-(--fill-2) px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-(--fill-3) hover:text-[var(--text-primary)]";

const dottedCanvasStyle = {
  backgroundColor: "var(--fill-0)",
  backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.12) 1px, transparent 1.25px)",
  backgroundSize: "18px 18px",
};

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

function CollaborativeTab({
  settings,
  onOpenChat,
}: {
  settings: AISettings;
  onOpenChat?: () => void;
}) {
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
  // Left pane starts open on desktop and as a closed drawer on small screens.
  const [leftOpen, setLeftOpen] = useState(
    () => typeof window === "undefined" || window.matchMedia("(min-width: 768px)").matches,
  );
  // Teams that already got an automatic "General" chat this session, so a
  // failed/duplicate create isn't retried on every refresh.
  const generalAttemptedRef = useRef<Set<string>>(new Set());

  const selectedTeam = teams.find((t) => t.id === selectedTeamId) ?? null;
  const closeLeftOnSmallScreen = () => {
    if (window.matchMedia("(max-width: 767px)").matches) setLeftOpen(false);
  };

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
    if (threadList.length > 0) {
      setThreads(threadList);
      // Teams-like: opening a team lands straight in its most recent chat.
      setSelectedThread((prev) => threadList.find((t) => t.id === prev?.id) ?? threadList[0]);
      return;
    }
    // No chats yet: create the team's "General" chat and open it, so the
    // right pane is a real message composer instead of an empty state.
    setThreads([]);
    setSelectedThread(null);
    if (generalAttemptedRef.current.has(teamId)) return;
    generalAttemptedRef.current.add(teamId);
    try {
      const general = await createThread(teamId, "General");
      setThreads([general]);
      setSelectedThread(general);
    } catch (err) {
      setError(friendlyError(err));
    }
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

  const handleOpenGeneral = () =>
    void act(async () => {
      if (!selectedTeam) throw new Error("Select a team first.");
      generalAttemptedRef.current.delete(selectedTeam.id);
      await refreshTeamDetail(selectedTeam.id);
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
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl"
      style={dottedCanvasStyle}
    >
      <div className="flex items-center gap-3 rounded-t-2xl bg-(--fill-0)/75 px-3 py-2.5 backdrop-blur-md">
        {onOpenChat && (
          <button
            type="button"
            onClick={onOpenChat}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
            title="Return to chat"
          >
            <IoChatbubbleOutline size={16} />
            <span>Chat</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setLeftOpen((open) => !open)}
          aria-expanded={leftOpen}
          aria-controls="teams-left-pane"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
          title={leftOpen ? "Hide teams panel" : "Show teams panel"}
          aria-label={leftOpen ? "Hide teams panel" : "Show teams panel"}
        >
          <IoMenuOutline size={20} />
        </button>
        <button
          type="button"
          onClick={openOwnProfile}
          className="shrink-0 rounded-full transition hover:opacity-85"
          title="View your Teams profile"
        >
          <Avatar name={userName} size={32} src={userAvatarUrl} />
        </button>
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--text-primary)]">Collaborate</span>
        {notice && !error && <p className="max-w-[240px] truncate text-[11.5px] text-[var(--text-muted)]">{notice}</p>}
        {error && <p className="max-w-md text-right text-[11.5px] leading-snug text-[var(--danger)]">{error}</p>}
      </div>

      <div className="relative flex min-h-0 flex-1">
        {leftOpen && (
          <button
            type="button"
            aria-label="Close teams panel"
            onClick={() => setLeftOpen(false)}
            className="absolute inset-0 z-30 bg-black/55 md:hidden"
          />
        )}
        {/* ── Left: teams + friends (slides in/out; drawer on small screens) ── */}
        <aside
          id="teams-left-pane"
          aria-hidden={!leftOpen}
          inert={!leftOpen}
          className={`absolute inset-y-0 left-0 z-40 w-[min(330px,85vw)] overflow-hidden bg-(--fill-0)/82 shadow-2xl backdrop-blur-md transition-all duration-300 ease-out md:static md:z-auto md:h-auto md:shrink-0 md:shadow-none ${
            leftOpen
              ? "translate-x-0 opacity-100"
              : "-translate-x-full opacity-100 md:w-0 md:opacity-0"
          }`}
        >
          <div className="h-full w-[min(330px,85vw)] overflow-y-auto">
          <div className="sticky top-0 z-20 rounded-tl-2xl bg-(--fill-0)/72 px-3 pb-3 pt-3 backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Teams</h2>
              <p className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">Groups and people</p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-(--fill-1) text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
              title="Create team"
              aria-label="Create team"
            >
              <IoAdd size={17} />
            </button>
          </div>
          <div
            className="relative"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSearchOpen(false);
            }}
          >
            <IoSearchOutline
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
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
              className="h-9 w-full rounded-lg bg-(--fill-1) pl-9 pr-3 text-[12.5px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:bg-(--fill-2) focus:ring-1 focus:ring-(--border-strong)"
            />
            {searchOpen && teamQuery.trim().length >= 1 && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto rounded-xl bg-[var(--bg-elevated)] p-1.5 shadow-2xl">
                <p className="px-2 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                  People results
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
          <div className="mt-3 grid grid-cols-3 rounded-lg bg-(--fill-1) p-0.5" role="tablist" aria-label="Filter chats">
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
                className={`rounded-md px-2 py-1.5 text-[10.5px] font-medium transition ${
                  listFilter === value
                    ? "bg-(--fill-3) text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          </div>
          <div className="px-3 pb-4">
          {friends.length > 0 && (
            <div className="flex gap-3 overflow-x-auto py-3">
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
          {/* <div className="flex items-center justify-around py-3 text-center">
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
          </div> */}
          {showCreateForm && (
            <section className={panelClass}>
              <h3 className={headingClass}>Create a team</h3>
              <div className="flex flex-col gap-1.5">
                <input autoFocus value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} placeholder="Team name" className={inputClass} />
                <input value={teamForm.description} onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })} placeholder="What is this team for?" className={inputClass} />
                <input value={teamForm.agentName} onChange={(e) => setTeamForm({ ...teamForm, agentName: e.target.value })} placeholder="Agent name (default: Struct Agent)" className={inputClass} />
                <textarea value={teamForm.agentInstructions} onChange={(e) => setTeamForm({ ...teamForm, agentInstructions: e.target.value })} placeholder="Agent instructions (optional)" rows={2} className={`${inputClass} resize-none`} />
                <button type="button" onClick={handleCreateTeam} disabled={!teamForm.name.trim()} className=" rounded-lg bg-white px-3 py-1.5 text-[12px] font-semibold text-black transition hover:opacity-90 disabled:opacity-40">
                  Create
                </button>
              </div>
            </section>
          )}

          {listFilter !== "friends" && (
          <section id="teams-your-teams" className={`${panelClass} mt-3`}>
            <h3 className={headingClass}>Groups</h3>
            {loading && <p className="text-[11px] text-[var(--text-muted)]">Loading…</p>}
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
                  onClick={() => {
                    setSelectedTeamId(team.id);
                    closeLeftOnSmallScreen();
                  }}
                  className={`flex items-center gap-2.5 rounded-lg px-2 py-2 text-left transition ${
                    team.id === selectedTeamId
                      ? "bg-(--fill-2)"
                      : "hover:bg-(--fill-1)"
                  }`}
                >
                  <Avatar name={team.name} size={34}  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-[var(--text-primary)]">{team.name}</span>
                    <span className="block truncate text-[11px] text-[var(--text-muted)]">Agent: {team.agentName}</span>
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
            {/* {outgoing.length > 0 && (
              <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                Waiting on: {outgoing.map((r) => r.addressee.displayName).join(", ")}
              </p>
            )} */}

            <div className="mt-3 flex flex-col gap-1">
              {friends.length === 0 && <p className="text-[11.5px] text-[var(--text-muted)]">N/A</p>}
              {friends.map((friend) => (
                <div key={friend.id} className="group flex items-center gap-2 rounded-lg px-1.5 py-1.5 transition hover:bg-(--fill-1)">
                  <button
                    type="button"
                    onClick={() => setProfileTarget(friend)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    title={`${friend.displayName}'s profile`}
                  >
                    <Avatar name={friend.displayName} size={32} src={friend.avatarUrl} />
                    <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[var(--text-primary)]">
                      {friend.displayName}
                    </span>
                  </button>
                  {selectedTeam && (
                    <button
                      type="button"
                      className="shrink-0 rounded-md px-2 py-1 text-[10px] text-[var(--text-muted)] opacity-0 transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] group-hover:opacity-100 focus:opacity-100"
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
              <section className="mt-4 pt-3">
                {/* <h3 className={headingClass}>{selectedTeam.name}</h3> */}
                <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                  {
                    selectedTeam.agentInstructions}
                </p>
                <button
                  type="button"
                  onClick={openAgentProfile}
                  className="mt-2 flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-(--fill-1)"
                //   title={`${selectedTeam.agentName}'s profile`}
                >
                  <Avatar name={selectedTeam.agentName} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {selectedTeam.agentName}
                    </span>
                    <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
                       @{selectedTeam.agentName.split(/\s+/)[0]}
                    </span>
                  </span>
                </button>
                <section className="mt-4 pt-3">
                <h3 className={headingClass}>Chats</h3>
                <div className="mb-2 flex gap-1.5">
                  <input
                    value={threadTitle}
                    onChange={(e) => setThreadTitle(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleCreateThread()}
                    placeholder="New chat title"
                    className={inputClass}
                  />
                  <button type="button" onClick={handleCreateThread} className={smallBtnClass}>Start</button>
                </div>
                <div className="flex flex-col gap-0.5">
                  {threads.length === 0 && <p className="px-2 text-[11.5px] text-[var(--text-muted)]">No chats yet — start the first conversation.</p>}
                  {threads.map((thread) => (
                    <button
                      key={thread.id}
                      type="button"
                      onClick={() => {
                        setSelectedThread(thread);
                        closeLeftOnSmallScreen();
                      }}
                      className={`flex items-center gap-2.5 rounded-xl px-2 py-5 text-left transition ${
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

            </>
          )}
          </div>
          </div>
        </aside>

        {/* ── Right: open thread ── */}
        <section className="min-h-0 min-w-0 flex-1">
          {selectedTeam && selectedThread ? (
            <ChatThread
              team={selectedTeam}
              thread={selectedThread}
              currentUserId={userId}
              currentUserName={userName}
              settings={settings}
              onBack={() => setLeftOpen(true)}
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
                <Avatar name={selectedTeam.name} size={64}/>
                <h3 className="mt-4 text-[16px] font-bold text-[var(--text-primary)]">Opening {selectedTeam.name}…</h3>
                <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  Setting up the team chat — tag @{selectedTeam.agentName.split(/\s+/)[0]} and they&apos;ll answer right here.
                </p>
                <button
                  type="button"
                  onClick={handleOpenGeneral}
                  className="mt-4 rounded-xl bg-white px-4 py-2 text-[12.5px] font-semibold text-black transition hover:bg-white/85"
                >
                  Open General chat
                </button>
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

export default memo(CollaborativeTab);
