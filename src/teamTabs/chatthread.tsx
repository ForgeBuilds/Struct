/*
 * Author: F-AI
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
/**
 * One team thread: a Teams-style message list where people post, reply
 * (comments nested under a message), like, fork the thread, and address
 * the team's agent — which answers back into the thread as an agent
 * message (see agentinteg.tsx). Live updates arrive via Supabase
 * Realtime (assis.subscribeThread); the list refetches on any change.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IoArrowBack,
  IoChatbubbleOutline,
  IoGitBranchOutline,
  IoHeart,
  IoHeartOutline,
} from "react-icons/io5";
import type { AISettings } from "../types";
import {
  forkThread,
  listThreadMessages,
  postThreadMessage,
  subscribeThread,
  toggleLike,
  type ChatThread as ChatThreadT,
  type Team,
  type ThreadMessage,
} from "./assis";
import { runTeamAgentReply, targetsAgent } from "./agentinteg";
import AgenticActivity from "../components/AgenticActivity";
import type { AgenticActivity as AgenticActivityType } from "../agentic";
import ThinkingIndicator from "../../components/ThinkingIndicator";

interface Props {
  team: Team;
  thread: ChatThreadT;
  currentUserId: string | null;
  currentUserName: string;
  settings: AISettings;
  onBack: () => void;
  onForkCreated: (fork: ChatThreadT) => void;
  onThreadUpdated: () => void;
  onOpenProfile?: (p: { id: string; displayName: string; email: null; avatarUrl: null }) => void;
  onOpenAgentProfile?: () => void;
}

function timeLabel(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";
}

const mergeById = (prev: ThreadMessage[], next: ThreadMessage[]): ThreadMessage[] => {
  const byId = new Map(prev.map((m) => [m.id, m]));
  for (const message of next) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
};

const dottedCanvasStyle = {
  backgroundColor: "var(--fill-0)",
  backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.12) 1px, transparent 1.25px)",
  backgroundSize: "18px 18px",
};

export default function ChatThread({
  team,
  thread,
  currentUserId,
  currentUserName,
  settings,
  onBack,
  onForkCreated,
  onThreadUpdated,
  onOpenProfile,
  onOpenAgentProfile,
}: Props) {
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [askAgent, setAskAgent] = useState(false);
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [replyChatRoot, setReplyChatRoot] = useState<ThreadMessage | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentActivities, setAgentActivities] = useState<AgenticActivityType[]>([]);
  const [pendingAgentActivity, setPendingAgentActivity] = useState<AgenticActivityType | null>(null);
  const agentApprovalRef = useRef<(approved: boolean) => void>(() => undefined);
  const [forking, setForking] = useState(false);
  const [burstId, setBurstId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const agentAbortRef = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    try {
      const fresh = await listThreadMessages(thread.id);
      setMessages((prev) => mergeById(prev, fresh));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [thread.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial thread fetch on mount
    void reload();
    const unsubscribe = subscribeThread(thread.id, () => void reload());
    return () => {
      unsubscribe();
      agentAbortRef.current?.abort();
      agentApprovalRef.current(false);
    };
  }, [reload, thread.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, thread.id]);

  const { topLevel, childrenByParent } = useMemo(() => {
    const byId = new Map(messages.map((m) => [m.id, m]));
    const rootOf = (message: ThreadMessage): string => {
      if (message.replyKind === "normal") return message.id;
      let current = message;
      const seen = new Set<string>();
      while (current.parentId && byId.has(current.parentId) && !seen.has(current.id)) {
        seen.add(current.id);
        current = byId.get(current.parentId)!;
      }
      return current.id;
    };
    const top: ThreadMessage[] = [];
    const children = new Map<string, ThreadMessage[]>();
    for (const message of messages) {
      if (message.replyKind === "normal") {
        top.push(message);
        continue;
      }
      const root = rootOf(message);
      if (root === message.id) {
        top.push(message);
      } else {
        const list = children.get(root) ?? [];
        list.push(message);
        children.set(root, list);
      }
    }
    return { topLevel: top, childrenByParent: children };
  }, [messages]);

  const rootForReply = (message: ThreadMessage): ThreadMessage => {
    if (!message.parentId) return message;
    const byId = new Map(messages.map((m) => [m.id, m]));
    let current = message;
    while (current.parentId && byId.has(current.parentId)) current = byId.get(current.parentId)!;
    return current;
  };

  const handleToggleLike = async (message: ThreadMessage) => {
    const nextLiked = !message.likedByMe;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === message.id
          ? { ...m, likedByMe: nextLiked, likeCount: Math.max(0, m.likeCount + (nextLiked ? 1 : -1)) }
          : m,
      ),
    );
    try {
      await toggleLike(message.id, message.likedByMe);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      void reload();
    }
  };

  const handleFork = async () => {
    setForking(true);
    setError(null);
    try {
      const fork = await forkThread(thread);
      onForkCreated(fork);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setForking(false);
    }
  };

  const runAgentTurn = async (context: ThreadMessage[]) => {
    const controller = new AbortController();
    agentAbortRef.current = controller;
    setAgentBusy(true);
    setAgentActivities([]);
    setPendingAgentActivity(null);
    try {
      const reply = await runTeamAgentReply({
        settings,
        team,
        threadTitle: thread.title,
        messages: context,
        signal: controller.signal,
        onActivity: (activity) =>
          setAgentActivities((prev) => {
            const index = prev.findIndex((item) => item.id === activity.id);
            return index >= 0
              ? prev.map((item) => (item.id === activity.id ? { ...item, ...activity } : item))
              : [...prev, activity];
          }),
        onApproval: (activity) =>
          new Promise<boolean>((resolve) => {
            agentApprovalRef.current = resolve;
            setPendingAgentActivity(activity);
          }),
      });
      const agentMessage = await postThreadMessage({
        threadId: thread.id,
        teamId: team.id,
        content: reply,
        authorName: team.agentName,
        authorKind: "agent",
      });
      setMessages((prev) => mergeById(prev, [agentMessage]));
      onThreadUpdated();
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setAgentBusy(false);
      setPendingAgentActivity(null);
      if (agentAbortRef.current === controller) agentAbortRef.current = null;
    }
  };

  const handleSend = async () => {
    const content = draft.trim();
    if (!content || agentBusy) return;
    setError(null);
    const targeted = askAgent || targetsAgent(content, team.agentName);
    const relativeTo = replyChatRoot ?? replyTo;
    try {
      const posted = await postThreadMessage({
        threadId: thread.id,
        teamId: team.id,
        content,
        parentId: replyChatRoot ? rootForReply(relativeTo!).id : null,
        replyToId: !replyChatRoot && replyTo ? replyTo.id : null,
        replyKind: replyChatRoot ? "thread" : replyTo ? "normal" : undefined,
        targetAgent: targeted,
        authorName: currentUserName,
      });
      const next = mergeById(messages, [posted]);
      setMessages(next);
      setDraft("");
      setReplyTo(null);
      setAskAgent(false);
      onThreadUpdated();
      if (targeted) void runAgentTurn(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDoubleTapLike = (message: ThreadMessage) => {
    setBurstId(message.id);
    window.setTimeout(() => setBurstId((current) => (current === message.id ? null : current)), 650);
    if (!message.likedByMe) void handleToggleLike(message);
  };

  const resolveAgentApproval = (approved: boolean) => {
    agentApprovalRef.current(approved);
    setPendingAgentActivity(null);
  };

  const openReplyChat = (message: ThreadMessage) => {
    setReplyChatRoot(message);
  };

  const startNormalReply = (message: ThreadMessage) => {
    setReplyChatRoot(null);
    setReplyTo(message);
  };

  // The agent renders exactly like any other participant (Meta AI in a group
  // chat): same avatar, same name line, same actions — it only differs in
  // that it answers when @tagged.
  // Teams-style bubbles: your messages on the right (accent), everyone else
  // — including the agent, who renders like any other participant — on the
  // left. Clicking an avatar/name opens that person's profile.
  const renderMessage = (message: ThreadMessage, isReply: boolean) => {
    const children = childrenByParent.get(message.id) ?? [];
    const authorName = message.authorName || "User";
    const own = !!message.authorId && message.authorId === currentUserId;
    const openAuthor = () =>
      message.authorKind === "agent"
        ? onOpenAgentProfile?.()
        : message.authorId
          ? onOpenProfile?.({ id: message.authorId, displayName: authorName, email: null, avatarUrl: null })
          : undefined;
    return (
      <div key={message.id} className={isReply ? "ml-11 border-l border-(--border) rounded-lg pl-3" : ""}>
        <div className={`flex gap-2.5 py-2 ${own ? "flex-row-reverse" : ""}`}>
          <button
            type="button"
            onClick={openAuthor}
            aria-label={`${authorName}'s profile`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-(--fill-2) text-[11px] font-bold text-[var(--text-primary)] ring-1 ring-(--border)"
          >
            {initials(authorName)}
          </button>
          <div className={`min-w-0 max-w-[78%] ${own ? "text-right" : ""}`}>
            {!own && (
              <div className="mb-0.5 flex flex-wrap items-baseline gap-x-2 text-[12px]">
                <button
                  type="button"
                  onClick={openAuthor}
                  className="font-semibold text-[var(--text-primary)] hover:underline"
                >
                  {authorName}
                </button>
                <span className="text-[var(--text-muted)]">{timeLabel(message.createdAt)}</span>
                {message.targetAgent && (
                  <span className="text-[11px] font-medium text-[var(--accent)]">@{team.agentName.split(/\s+/)[0]}</span>
                )}
              </div>
            )}
            <div className="relative inline-block max-w-full" onDoubleClick={() => handleDoubleTapLike(message)} title="">
              {message.replyKind === "normal" && message.replyToId && (
                <div className="mb-1 max-w-full rounded-xl border-l-2 border-(--border-strong) bg-(--fill-1)/80 px-2.5 py-1.5 text-left">
                  {(() => {
                    const referenced = messages.find((item) => item.id === message.replyToId);
                    return (
                      <>
                        <p className="truncate text-[10.5px] font-semibold text-[var(--text-secondary)]">
                          {referenced?.authorName ?? "Message"}
                        </p>
                        <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                          {referenced?.content ?? "Original message"}
                        </p>
                      </>
                    );
                  })()}
                </div>
              )}
              <p
                className={`whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-left text-[13.5px] leading-relaxed ${
                  own
                    ? "rounded-br-md bg-white text-black"
                    : "rounded-bl-md bg-(--fill-2) text-[var(--text-primary)]"
                }`}
              >
                {message.content}
              </p>
              {burstId === message.id && (
                <IoHeart size={44} className="pointer-events-none absolute inset-0 m-auto animate-bounce text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]" />
              )}
              {message.likeCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleToggleLike(message)}
                  aria-pressed={message.likedByMe}
                  title={message.likedByMe ? "Unlike" : "Like"}
                  aria-label={message.likedByMe ? "Unlike" : "Like"}
                  className={`absolute -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--bg-elevated)] shadow ring-1 ring-(--border) ${own ? "-left-2" : "-right-2"}`}
                >
                  <IoHeart size={11} className={message.likedByMe ? "text-[var(--danger)]" : "text-[var(--text-muted)]"} />
                </button>
              )}
            </div>
            <div className={`mt-1 flex items-center gap-4 text-[11.5px] text-[var(--text-muted)] ${own ? "justify-end" : ""}`}>
              <button
                type="button"
                onClick={() => void handleToggleLike(message)}
                title={message.likedByMe ? "Unlike" : "Like"}
                aria-label={message.likedByMe ? "Unlike" : "Like"}
                className={`flex h-7 w-7 items-center justify-center transition hover:text-[var(--text-primary)] ${message.likedByMe ? "text-[var(--danger)]" : ""}`}
                aria-pressed={message.likedByMe}
              >
                {message.likedByMe ? <IoHeart size={14} /> : <IoHeartOutline size={14} />}
              </button>
              {!isReply && (
                <>
                  <button
                    type="button"
                    onClick={() => startNormalReply(message)}
                    title="Reply"
                    aria-label="Reply"
                    className="flex h-7 w-7 items-center justify-center transition hover:text-[var(--text-primary)]"
                  >
                    <IoChatbubbleOutline size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => openReplyChat(message)}
                    title="Open thread"
                    aria-label="Open thread"
                    className="flex h-7 w-7 items-center justify-center transition hover:text-[var(--text-primary)]"
                  >
                    <IoGitBranchOutline size={15} />
                  </button>
                </>
              )}
              {children.length > 0 && (
                <button
                  type="button"
                  onClick={() => openReplyChat(message)}
                  title={`Open thread (${children.length})`}
                  aria-label={`Open thread (${children.length})`}
                  className="flex h-7 w-7 items-center justify-center transition hover:text-[var(--text-primary)]"
                >
                  <IoGitBranchOutline size={15} />
                </button>
              )}
              {own && <span>{timeLabel(message.createdAt)}</span>}
            </div>
          </div>
        </div>
      </div>
    );
  };;

  const activeReplyRoot =
    replyChatRoot
      ? messages.find((message) => message.id === replyChatRoot.id) ?? replyChatRoot
      : null;
  const activeReplyChildren = activeReplyRoot ? (childrenByParent.get(activeReplyRoot.id) ?? []) : [];

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl"
      style={dottedCanvasStyle}
    >
      <div className="flex items-center gap-2 rounded-t-2xl bg-(--fill-0)/75 px-4 py-2.5 backdrop-blur-md">
        <button
          type="button"
          onClick={() => {
            if (activeReplyRoot) {
              setReplyChatRoot(null);
              setReplyTo(null);
            } else {
              onBack();
            }
          }}
          aria-label={activeReplyRoot ? "Back to thread" : "Open teams panel"}
          title={activeReplyRoot ? "Back to thread" : "Open teams panel"}
          className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
        >
          <IoArrowBack size={15} />
        </button>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
            {activeReplyRoot ? "Replies" : thread.title}
          </h3>
          <p className="truncate text-[11px] text-[var(--text-muted)]">
            {activeReplyRoot
              ? `${activeReplyRoot.authorName} · ${thread.title}`
              : `${team.name} · @${team.agentName.split(/\s+/)[0]} is in this chat — tag them to ask${thread.forkedFrom ? " · fork" : ""}`}
          </p>
        </div>
        {!activeReplyRoot && (
          <button
            type="button"
            onClick={() => void handleFork()}
            disabled={forking}
            className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            {forking ? "Forking…" : "Fork thread"}
          </button>
        )}
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          {activeReplyRoot && (
            <>
              <div className="mb-2 rounded-2xl bg-(--fill-1)/90 px-4 py-3">
                <p className="text-[11.5px] font-semibold text-[var(--text-primary)]">{activeReplyRoot.authorName}</p>
                <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--text-primary)]">
                  {activeReplyRoot.content}
                </p>
              </div>
              {activeReplyChildren.length === 0 && (
                <p className="py-6 text-center text-[12px] text-[var(--text-muted)]">No replies yet.</p>
              )}
              {activeReplyChildren.map((reply) => renderMessage(reply, true))}
            </>
          )}
          {!activeReplyRoot && (
            <>
          {loading && <p className="py-8 text-center text-[12px] text-[var(--text-muted)]">Loading thread…</p>}
          {!loading && topLevel.length === 0 && (
            <p className="py-8 text-center text-[12px] text-[var(--text-muted)]">
              No messages yet. Say hello — or tag @{team.agentName.split(/\s+/)[0]} and they&apos;ll jump in.
            </p>
          )}
          {topLevel.map((message) => renderMessage(message, false))}
            </>
          )}
          {(agentActivities.length > 0 || pendingAgentActivity) && (
            <div className="px-1">
              <AgenticActivity
                items={agentActivities}
                pending={pendingAgentActivity}
                onApprove={() => resolveAgentApproval(true)}
                onDeny={() => resolveAgentApproval(false)}
              />
            </div>
          )}
          {agentBusy && (
            <div className="flex min-h-14 items-center gap-3 self-start rounded-2xl border border-(--border) bg-(--fill-1) px-4 py-3 text-[12px] text-[var(--text-muted)]">
              <style>{`
                @keyframes teams-thinking-wave {
                  0%, 100% { transform: scaleY(.35); opacity: .45; }
                  50% { transform: scaleY(1); opacity: 1; }
                }
              `}</style>
              <span aria-hidden="true" className="flex h-7 w-12 items-center justify-center gap-1">
                {[0, 1, 2, 3, 4, 5].map((bar) => (
                  <span
                    key={bar}
                    className="h-6 w-1 origin-center rounded-full bg-[var(--accent)]"
                    style={{
                      animation: "teams-thinking-wave 1.05s ease-in-out infinite",
                      animationDelay: `${bar * 90}ms`,
                    }}
                  />
                ))}
              </span>
              <ThinkingIndicator
                words={[`${team.agentName} is thinking`, "Using tools", "Working through it", "Preparing a reply"]}
                interval={2400}
                showIcon={false}
                className="min-w-0"
              />
              <button
                type="button"
                onClick={() => {
                  agentAbortRef.current?.abort();
                  agentApprovalRef.current(false);
                  setPendingAgentActivity(null);
                }}
                className="ml-2 font-medium text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]"
              >
                Stop
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-b-2xl bg-(--fill-0)/75 px-4 py-3 backdrop-blur-md">
        <div className="mx-auto w-full max-w-3xl">
          {error && (
            <p className="mb-2 rounded-lg bg-(--fill-1) px-3 py-2 text-[11.5px] text-[var(--danger)]">{error}</p>
          )}
          {replyTo && (
            <div className="mb-2 flex items-center gap-2 rounded-lg bg-(--fill-1) px-3 py-1.5 text-[11.5px] text-[var(--text-secondary)]">
              <span className="min-w-0 flex-1 truncate">
                Replying to <strong>{replyTo.authorName}</strong>: {replyTo.content}
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="shrink-0 font-medium hover:text-[var(--text-primary)]"
              >
                Cancel
              </button>
            </div>
          )}
          {!currentUserId && (
            <p className="mb-2 text-[11.5px] text-[var(--text-muted)]">Sign in to post in this thread.</p>
          )}
          <div className="flex items-center gap-1 rounded-full border border-(--border) bg-(--fill-1) py-1 pl-4 pr-1">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void handleSend();
                }
              }}
              rows={1}
              placeholder={
                activeReplyRoot
                  ? `Reply to ${activeReplyRoot.authorName}…`
                  : `Message ${team.name}… tag @${team.agentName.split(/\s+/)[0]} to ask them`
              }
              className="max-h-28 min-h-0 flex-1 resize-none bg-transparent py-1 text-[13.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)]"
            />
            <button
              type="button"
              onClick={() => setAskAgent((v) => !v)}
              aria-pressed={askAgent}
              title={`Send this message to ${team.agentName}`}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                askAgent
                  ? "bg-white text-black"
                  : "text-[var(--text-secondary)] hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
              }`}
            >
              @{team.agentName.split(/\s+/)[0]}
            </button>
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!draft.trim() || agentBusy || !currentUserId}
              className="shrink-0 px-3 py-1 text-[13px] font-semibold text-[var(--accent)] transition hover:opacity-80 disabled:opacity-40"
            >
              Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
