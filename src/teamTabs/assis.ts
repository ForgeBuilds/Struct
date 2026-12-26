/*
 * Author: F-AI
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
/**
 * Data layer for the Teams collaboration tab (collaborativetab.tsx).
 *
 * Everything talks to the Supabase tables from
 * `supabase/migrations/0008_teams.sql`: teams (groups with an agent
 * persona), team_members, friendships, chat_threads, thread_messages and
 * thread_reactions. Returns friendly "sign in required" errors when
 * Supabase isn't configured or nobody is signed in — the UI degrades to
 * an explanation instead of crashing.
 */

import { supabase } from "../lib/supabase";
import { getCurrentUser } from "../lib/auth";

export interface TeamProfile {
  id: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  /** profiles.plan, when the query selected it. */
  plan?: string | null;
  /** profiles.created_at, when the query selected it. */
  createdAt?: string | null;
}

export interface Team {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  agentName: string;
  agentInstructions: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeamMember extends TeamProfile {
  role: string;
  joinedAt: string;
}

export interface FriendRequest {
  id: string;
  requester: TeamProfile;
  /** Who the request is addressed to (the other person for outgoing requests). */
  addressee: TeamProfile;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
}

export interface ChatThread {
  id: string;
  teamId: string;
  title: string;
  createdBy: string;
  forkedFrom: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadMessage {
  id: string;
  threadId: string;
  authorId: string | null;
  authorKind: "user" | "agent";
  authorName: string;
  content: string;
  /** Set when this message is a reply/comment on another message. */
  parentId: string | null;
  /** Instagram-style in-conversation reply target. */
  replyToId: string | null;
  /** "normal" stays in the main feed; "thread" belongs to a dedicated thread view. */
  replyKind: "normal" | "thread" | null;
  /** True when the sender was addressing the team's agent. */
  targetAgent: boolean;
  createdAt: string;
  likeCount: number;
  likedByMe: boolean;
}

function requireClient() {
  const sb = supabase();
  if (!sb) throw new Error("Teams need Supabase configured (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) and you signed in.");
  return sb;
}

export async function requireUserId(): Promise<string> {
  const user = await getCurrentUser();
  if (!user) throw new Error("Sign in to use Teams — groups, friends and threads are stored in your account.");
  return user.id;
}

function profileOf(row: {
  id: string;
  email?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  plan?: string | null;
  created_at?: string | null;
}): TeamProfile {
  return {
    id: row.id,
    email: row.email ?? null,
    displayName: row.display_name?.trim() || row.email?.split("@")[0] || "Account",
    avatarUrl: row.avatar_url ?? null,
    plan: row.plan ?? null,
    createdAt: row.created_at ?? null,
  };
}

/**
 * Fetch profiles by id in a second query instead of using PostgREST embeds.
 * The embed syntax (`requester:requester_id(...)`) depends on FK relationship
 * names in the schema cache, which fails when PostgREST can't resolve the
 * two `friendships -> profiles` relationships.
 */
async function profilesByIdMap(
  sb: ReturnType<typeof requireClient>,
  ids: string[],
): Promise<Map<string, TeamProfile>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const { data, error } = await sb
    .from("profiles")
    .select("id, email, display_name, avatar_url, plan, created_at")
    .in("id", unique);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((row) => [row.id, profileOf(row)]));
}

/* ── Teams & members ──────────────────────────────────────────────────── */

export async function listMyTeams(): Promise<Team[]> {
  const sb = requireClient();
  await requireUserId();
  const { data, error } = await sb
    .from("teams")
    .select("id, name, description, owner_id, agent_name, agent_instructions, created_at, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description ?? "",
    ownerId: row.owner_id,
    agentName: row.agent_name || "Struct Agent",
    agentInstructions: row.agent_instructions ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function createTeam(input: {
  name: string;
  description?: string;
  agentName?: string;
  agentInstructions?: string;
}): Promise<Team> {
  const sb = requireClient();
  const userId = await requireUserId();
  const { data, error } = await sb
    .from("teams")
    .insert({
      name: input.name.trim(),
      description: input.description?.trim() ?? "",
      owner_id: userId,
      agent_name: input.agentName?.trim() || "Struct Agent",
      agent_instructions: input.agentInstructions?.trim() ?? "",
    })
    .select("id, name, description, owner_id, agent_name, agent_instructions, created_at, updated_at")
    .single();
  if (error) throw new Error(error.message);
  return {
    id: data.id,
    name: data.name,
    description: data.description ?? "",
    ownerId: data.owner_id,
    agentName: data.agent_name || "Struct Agent",
    agentInstructions: data.agent_instructions ?? "",
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function listTeamMembers(teamId: string): Promise<TeamMember[]> {
  const sb = requireClient();
  const { data, error } = await sb
    .from("team_members")
    .select("user_id, role, joined_at")
    .eq("team_id", teamId)
    .order("joined_at", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const profiles = await profilesByIdMap(sb, rows.map((row) => row.user_id));
  return rows.flatMap((row) => {
    const profile = profiles.get(row.user_id);
    if (!profile) return [];
    return [{ ...profile, role: row.role, joinedAt: row.joined_at }];
  });
}

/** Add a user (by profile id, e.g. from the friends list) to a team. */
export async function addTeamMember(teamId: string, userId: string): Promise<void> {
  const sb = requireClient();
  const { error } = await sb
    .from("team_members")
    .insert({ team_id: teamId, user_id: userId, role: "member" });
  // 23505 = already a member — treat as success.
  if (error && error.code !== "23505") throw new Error(error.message);
}

/** Find a user by exact email (for inviting people who aren't friends yet). */
export async function findProfileByEmail(email: string): Promise<TeamProfile | null> {
  const sb = requireClient();
  const { data, error } = await sb
    .from("profiles")
    .select("id, email, display_name, avatar_url, plan, created_at")
    .ilike("email", email.trim())
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? profileOf(data) : null;
}

export async function removeTeamMember(teamId: string, userId: string): Promise<void> {
  const sb = requireClient();
  const { error } = await sb
    .from("team_members")
    .delete()
    .eq("team_id", teamId)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
}

/* ── Friends ──────────────────────────────────────────────────────────── */

export async function searchProfiles(query: string): Promise<TeamProfile[]> {
  const sb = requireClient();
  const me = await requireUserId();
  const q = query.trim();
  if (q.length < 1) return [];
  const like = `%${q}%`;
  const { data, error } = await sb
    .from("profiles")
    .select("id, email, display_name, avatar_url, plan, created_at")
    .or(`display_name.ilike.${like},email.ilike.${like}`)
    .neq("id", me)
    .limit(10);
  if (error) throw new Error(error.message);
  return (data ?? []).map(profileOf);
}

export async function sendFriendRequest(addresseeId: string): Promise<void> {
  const sb = requireClient();
  const me = await requireUserId();
  if (addresseeId === me) throw new Error("That's you.");
  const { error } = await sb
    .from("friendships")
    .insert({ requester_id: me, addressee_id: addresseeId, status: "pending" });
  // 23505 = a request already exists in some state — surface a friendly note.
  if (error) throw new Error(error.code === "23505" ? "A friend request already exists between you two." : error.message);
}

export async function respondFriendRequest(friendshipId: string, accept: boolean): Promise<void> {
  const sb = requireClient();
  const { error } = await sb
    .from("friendships")
    .update({ status: accept ? "accepted" : "declined" })
    .eq("id", friendshipId);
  if (error) throw new Error(error.message);
}

export async function listFriendships(): Promise<{
  friends: TeamProfile[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}> {
  const sb = requireClient();
  const me = await requireUserId();
  const { data, error } = await sb
    .from("friendships")
    .select("id, status, created_at, requester_id, addressee_id")
    .or(`requester_id.eq.${me},addressee_id.eq.${me}`)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);

  const rows = data ?? [];
  const profiles = await profilesByIdMap(
    sb,
    rows.flatMap((row) => [row.requester_id, row.addressee_id]),
  );
  const profileFor = (id: string): TeamProfile => profiles.get(id) ?? profileOf({ id });

  const friends: TeamProfile[] = [];
  const incoming: FriendRequest[] = [];
  const outgoing: FriendRequest[] = [];
  for (const row of rows) {
    const requester = profileFor(row.requester_id);
    const addressee = profileFor(row.addressee_id);
    if (row.status === "accepted") {
      friends.push(requester.id === me ? addressee : requester);
    } else if (row.status === "pending") {
      const entry: FriendRequest = {
        id: row.id,
        requester,
        addressee,
        status: "pending",
        createdAt: row.created_at,
      };
      if (addressee.id === me) incoming.push(entry);
      else outgoing.push(entry);
    }
  }
  return { friends, incoming, outgoing };
}

/* ── Profiles (for account/profile sheets) ────────────────────────────── */

export async function getProfileById(userId: string): Promise<TeamProfile | null> {
  const sb = requireClient();
  const { data, error } = await sb
    .from("profiles")
    .select("id, email, display_name, avatar_url, plan, created_at")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? profileOf(data) : null;
}

export interface ProfileStats {
  teams: number;
  friends: number;
  threadsStarted: number;
}

/** Counts shown on a user's Teams profile. RLS scopes rows to what the
 *  caller may see (own teams always; otherwise shared teams/friendship). */
export async function getProfileStats(userId: string): Promise<ProfileStats> {
  const sb = requireClient();
  const countOf = async (query: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count, error } = await query;
    if (error) throw new Error(error.message);
    return count ?? 0;
  };
  const [teams, friends, threadsStarted] = await Promise.all([
    countOf(
      sb.from("team_members").select("team_id", { count: "exact", head: true }).eq("user_id", userId),
    ),
    countOf(
      sb
        .from("friendships")
        .select("id", { count: "exact", head: true })
        .eq("status", "accepted")
        .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`),
    ),
    countOf(
      sb.from("chat_threads").select("id", { count: "exact", head: true }).eq("created_by", userId),
    ),
  ]);
  return { teams, friends, threadsStarted };
}

/** Teams this user belongs to that the caller can also see (mutual teams
 *  for other people; all of your own teams for yourself). */
export async function listUserTeams(userId: string): Promise<Team[]> {
  const sb = requireClient();
  const { data, error } = await sb
    .from("team_members")
    .select(
      "teams:team_id(id, name, description, owner_id, agent_name, agent_instructions, created_at, updated_at)",
    )
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((row) => {
    const team = Array.isArray(row.teams) ? row.teams[0] : row.teams;
    if (!team) return [];
    return [{
      id: team.id,
      name: team.name,
      description: team.description ?? "",
      ownerId: team.owner_id,
      agentName: team.agent_name || "Struct Agent",
      agentInstructions: team.agent_instructions ?? "",
      createdAt: team.created_at,
      updatedAt: team.updated_at,
    }];
  });
}

/* ── Threads & messages ───────────────────────────────────────────────── */

export async function listThreads(teamId: string): Promise<ChatThread[]> {
  const sb = requireClient();
  const { data, error } = await sb
    .from("chat_threads")
    .select("id, team_id, title, created_by, forked_from, created_at, updated_at")
    .eq("team_id", teamId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id,
    teamId: row.team_id,
    title: row.title,
    createdBy: row.created_by,
    forkedFrom: row.forked_from,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function createThread(teamId: string, title: string): Promise<ChatThread> {
  const sb = requireClient();
  const userId = await requireUserId();
  const { data, error } = await sb
    .from("chat_threads")
    .insert({ team_id: teamId, title: title.trim() || "Untitled thread", created_by: userId })
    .select("id, team_id, title, created_by, forked_from, created_at, updated_at")
    .single();
  if (error) throw new Error(error.message);
  return {
    id: data.id,
    teamId: data.team_id,
    title: data.title,
    createdBy: data.created_by,
    forkedFrom: data.forked_from,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

/** Copy a thread (title + messages) into a new forked thread in the same team. */
export async function forkThread(thread: ChatThread): Promise<ChatThread> {
  const sb = requireClient();
  const userId = await requireUserId();
  const fork = await createThread(thread.teamId, `${thread.title} (fork)`);
  const { data: messages, error: readError } = await sb
    .from("thread_messages")
    .select("author_id, author_kind, author_name, content, parent_id, target_agent")
    .eq("thread_id", thread.id)
    .order("created_at", { ascending: true });
  if (readError) throw new Error(readError.message);

  // Remap parent ids so reply structure survives the fork.
  const raw = await sb
    .from("thread_messages")
    .select("id")
    .eq("thread_id", thread.id)
    .order("created_at", { ascending: true });
  const oldIds = (raw.data ?? []).map((row: { id: string }) => row.id);
  const insertedIds = new Map<string, string>();
  for (const [index, message] of (messages ?? []).entries()) {
    const { data: inserted, error: insertError } = await sb
      .from("thread_messages")
      .insert({
        thread_id: fork.id,
        team_id: fork.teamId,
        author_id: message.author_id,
        author_kind: message.author_kind,
        author_name: message.author_name,
        content: message.content,
        parent_id: message.parent_id ? insertedIds.get(message.parent_id) ?? null : null,
        target_agent: message.target_agent,
      })
      .select("id")
      .single();
    if (insertError) throw new Error(insertError.message);
    if (oldIds[index] && inserted) insertedIds.set(oldIds[index], inserted.id);
  }

  const { error: linkError } = await sb
    .from("chat_threads")
    .update({ forked_from: thread.id })
    .eq("id", fork.id);
  if (linkError) throw new Error(linkError.message);
  void userId;
  return { ...fork, forkedFrom: thread.id };
}

export async function listThreadMessages(threadId: string): Promise<ThreadMessage[]> {
  const sb = requireClient();
  const me = await getCurrentUser().then((u) => u?.id ?? "").catch(() => "");
  const [{ data: messages, error }, { data: reactions }] = await Promise.all([
    sb
      .from("thread_messages")
      .select("id, thread_id, author_id, author_kind, author_name, content, parent_id, reply_to_id, reply_kind, target_agent, created_at")
      .eq("thread_id", threadId)
      .order("created_at", { ascending: true }),
    sb
      .from("thread_reactions")
      .select("message_id, user_id")
      .eq("kind", "like"),
  ]);
  if (error) throw new Error(error.message);

  const likeCounts = new Map<string, number>();
  const likedByMe = new Set<string>();
  for (const reaction of reactions ?? []) {
    likeCounts.set(reaction.message_id, (likeCounts.get(reaction.message_id) ?? 0) + 1);
    if (reaction.user_id === me) likedByMe.add(reaction.message_id);
  }
  return (messages ?? []).map((row) => ({
    id: row.id,
    threadId: row.thread_id,
    authorId: row.author_id,
    authorKind: row.author_kind === "agent" ? "agent" : "user",
    authorName: row.author_name || (row.author_kind === "agent" ? "Agent" : "User"),
    content: row.content,
    parentId: row.parent_id,
    replyToId: row.reply_to_id ?? null,
    replyKind: row.reply_kind ?? (row.parent_id ? "thread" : null),
    targetAgent: row.target_agent,
    createdAt: row.created_at,
    likeCount: likeCounts.get(row.id) ?? 0,
    likedByMe: likedByMe.has(row.id),
  }));
}

export async function postThreadMessage(input: {
  threadId: string;
  teamId: string;
  content: string;
  parentId?: string | null;
  replyToId?: string | null;
  replyKind?: "normal" | "thread";
  targetAgent?: boolean;
  authorName: string;
  authorKind?: "user" | "agent";
}): Promise<ThreadMessage> {
  const sb = requireClient();
  const kind = input.authorKind ?? "user";
  const authorId = kind === "agent" ? null : await requireUserId();
  const { data, error } = await sb
    .from("thread_messages")
    .insert({
      thread_id: input.threadId,
      team_id: input.teamId,
      author_id: authorId,
      author_kind: kind,
      author_name: input.authorName,
      content: input.content,
      parent_id: input.parentId ?? null,
      reply_to_id: input.replyToId ?? null,
      reply_kind: input.replyKind ?? null,
      target_agent: input.targetAgent ?? false,
    })
    .select("id, thread_id, author_id, author_kind, author_name, content, parent_id, reply_to_id, reply_kind, target_agent, created_at")
    .single();
  if (error) throw new Error(error.message);
  // Bump the thread so it floats to the top of the team's list.
  void sb.from("chat_threads").update({ updated_at: new Date().toISOString() }).eq("id", input.threadId);
  return {
    id: data.id,
    threadId: data.thread_id,
    authorId: data.author_id,
    authorKind: data.author_kind === "agent" ? "agent" : "user",
    authorName: data.author_name,
    content: data.content,
    parentId: data.parent_id,
    replyToId: data.reply_to_id ?? null,
    replyKind: data.reply_kind ?? (data.parent_id ? "thread" : null),
    targetAgent: data.target_agent,
    createdAt: data.created_at,
    likeCount: 0,
    likedByMe: false,
  };
}

/** Toggle my "like" on a message. Returns the new state. */
export async function toggleLike(messageId: string, currentlyLiked: boolean): Promise<boolean> {
  const sb = requireClient();
  const me = await requireUserId();
  if (currentlyLiked) {
    const { error } = await sb
      .from("thread_reactions")
      .delete()
      .eq("message_id", messageId)
      .eq("user_id", me)
      .eq("kind", "like");
    if (error) throw new Error(error.message);
    return false;
  }
  const { error } = await sb
    .from("thread_reactions")
    .insert({ message_id: messageId, user_id: me, kind: "like" });
  if (error && error.code !== "23505") throw new Error(error.message);
  return true;
}

/**
 * Subscribe to new messages/reactions in a thread (Supabase Realtime).
 * Returns an unsubscribe function. Falls back silently when realtime is
 * unavailable — the UI also refetches after its own actions.
 */
export function subscribeThread(
  threadId: string,
  onChange: () => void,
): () => void {
  const sb = supabase();
  if (!sb) return () => undefined;
  const channel = sb
    .channel(`thread-${threadId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "thread_messages", filter: `thread_id=eq.${threadId}` },
      () => onChange(),
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "thread_reactions" },
      () => onChange(),
    )
    .subscribe();
  return () => {
    void sb.removeChannel(channel);
  };
}
