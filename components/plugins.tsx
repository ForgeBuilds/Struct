
//If youre trying to change the string content from say one of the functions go 
// to i18n.ts to change it as i did this to maintain the multiple language compatibility and i apologize if its obscure 
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { IoAddOutline, IoArrowBack, IoClose, IoExtensionPuzzle } from "react-icons/io5";
import { useErrorHandler } from "../src/errorContext";
import { useTranslation } from "../src/i18n";
import {TbWorldWww} from "react-icons/tb";
import {
  connectGmail,
  disconnectGmail,
  gmailConnectedEmail,
  type GmailClientConfig,
} from "../src/gmail";
import {
  connectSpotify,
  disconnectSpotify,
  rememberSpotifyClientId,
  spotifyConnectedUser,
  spotifyProduct,
  spotifyRememberedClientId,
} from "../src/spotify";
import { connectCalendar, disconnectCalendar, calendarConnectedUser } from "../src/googleCalendar";
import {
  connectHiggsfield,
  disconnectHiggsfield,
  hasHiggsfieldClientConfig,
} from "../src/higgsfield";
import {
  loadMcpServers,
  makeServerId,
  saveMcpServers,
  type McpServerConfig,
} from "../src/mcp";
import { connectGitHub, disconnectGitHub, githubConnected } from "../src/github";
import {
  ensureFreeCadMcpServer,
  freecadConnected,
  freecadConnect,
  freecadDisable,
  freecadStatus,
  removeFreeCadMcpServer,
  type FreeCadStatus,
} from "../src/freecad";
import gmailIcon from "../src/assets/images/gmail.webp";
import robloxIcon from "../src/assets/images/roblox.webp";
import spotifyIcon from "../src/assets/images/spotify.webp";
import googleIcon from "../src/assets/images/googlecal.webp";
import freecadIcon from "../src/assets/images/fd.webp";
import githubIcon from "../src/assets/images/github.png";
interface Props {
  isOpen?: boolean;
  onClose?: () => void;
  /** Render the panel embedded in the Settings page instead of as a modal. */
  inline?: boolean;
  onOpenAiSettings?: () => void;
  /** Jump to Settings → MCP servers (where custom plugins are managed). */
  onOpenMcp?: () => void;
}

type View = "picker" | "gmail" | "spotify" | "calendar" | "github" | "freecad" | "higgsfield" | "create";


export default function PluginsPanel({ isOpen = false, onClose = () => {}, inline = false, onOpenMcp }: Props) {
  const { t } = useTranslation();
  const { reportError } = useErrorHandler();
  const [view, setView] = useState<View>("picker");

  // ── Gmail setup state ───────────────────────────────────────────────
  const [gmail, setGmail] = useState<GmailClientConfig>({ email: "", appPassword: "" });
  const [gmailEmail, setGmailEmail] = useState<string | null>(null);
  const [gmailError, setGmailError] = useState("");
  const [gmailBusy, setGmailBusy] = useState(false);

  // ── Spotify setup state ───────────────────────────────────────────────
  const [spotifyClientId, setSpotifyClientId] = useState("");
  const [spotifyUser, setSpotifyUser] = useState<string | null>(null);
  const [spotifyPlan, setSpotifyPlan] = useState("");
  const [spotifyError, setSpotifyError] = useState("");
  const [spotifyBusy, setSpotifyBusy] = useState(false);

  const [calendarClientId, setCalendarClientId] = useState("");
  const [calendarUser, setCalendarUser] = useState<string | null>(null);
  const [calendarError, setCalendarError] = useState("");
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [githubToken, setGithubToken] = useState("");
  const [githubUser, setGithubUser] = useState<string | null>(null);
  const [githubError, setGithubError] = useState("");
  const [githubBusy, setGithubBusy] = useState(false);
  const [higgsKey, setHiggsKey] = useState("");
  const [higgsConnected, setHiggsConnected] = useState(false);
  const [higgsError, setHiggsError] = useState("");
  const [higgsBusy, setHiggsBusy] = useState(false);

  // ── "Create your own plugin" (custom MCP server) state ──────────────
  const [customName, setCustomName] = useState("");
  const [customTransport, setCustomTransport] = useState<"stdio" | "http">("stdio");
  const [customUrl, setCustomUrl] = useState("");
  const [customHeaders, setCustomHeaders] = useState("");
  const [customCommand, setCustomCommand] = useState("");
  const [customArgs, setCustomArgs] = useState("");
  const [customCwd, setCustomCwd] = useState("");
  const [customEnv, setCustomEnv] = useState("");
  const [customImport, setCustomImport] = useState("");
  const [customError, setCustomError] = useState("");
  const [customSaved, setCustomSaved] = useState<string[]>([]);

  // ── FreeCAD setup state ─────────────────────────────────────────────
  const [freecadState, setFreecadState] = useState<FreeCadStatus | null>(null);
  const [freecadError, setFreecadError] = useState("");
  const [freecadBusy, setFreecadBusy] = useState(false);
  const [freecadServerOn, setFreecadServerOn] = useState(false);

  const refreshFreecad = async () => {
    if (!window.neoDesktop) return;
    try {
      setFreecadState(await freecadStatus());
      setFreecadServerOn(freecadConnected());
    } catch (e) {
      setFreecadError(e instanceof Error ? e.message : String(e));
    }
  };

  // Reset the view and Gmail state whenever the panel opens (modal) or is
  // forced to render inline (e.g. inside the Settings panel).
  useEffect(() => {
    if (inline || isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the setup form whenever the panel opens
      setView("picker");
      setGmailError("");
      setGmailEmail(gmailConnectedEmail());
      setSpotifyError("");
      setSpotifyBusy(false);
      setCalendarError("");
      setCalendarBusy(false);
      setCalendarUser(calendarConnectedUser());
      setGithubUser(githubConnected() ? "Connected" : null);
      setHiggsConnected(hasHiggsfieldClientConfig());
      setHiggsError("");
      setSpotifyUser(spotifyConnectedUser());
      setSpotifyPlan(spotifyProduct());
      setSpotifyClientId(spotifyRememberedClientId());
      setFreecadError("");
      setFreecadServerOn(freecadConnected());
      void refreshFreecad();
    }
  }, [inline, isOpen]);

  // Escape closes only the modal form; an inline section doesn't consume keys.
  useEffect(() => {
    if (!inline && isOpen) {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      };
      window.addEventListener("keydown", onKey, true);
      return () => window.removeEventListener("keydown", onKey, true);
    }
  }, [inline, isOpen, onClose]);

  if (!isOpen && !inline) return null;

  /** Verify the App Password against Gmail, then persist it. */
  const submitGmail = async () => {
    setGmailError("");
    if (!gmail.email.trim() || !gmail.appPassword.replace(/\s+/g, "")) {
      setGmailError(t("plugins.gmailValidationError"));
      return;
    }
    setGmailBusy(true);
    try {
      const email = await connectGmail(gmail);
      setGmailEmail(email);
      setGmail({ email, appPassword: "" });
    } catch (e) {
      setGmailError(e instanceof Error ? e.message : String(e));
      reportError(e);
    } finally {
      setGmailBusy(false);
    }
  };

  const dropGmail = () => {
    disconnectGmail();
    setGmail({ email: "", appPassword: "" });
    setGmailEmail(null);
    setGmailError("");
  };

    // const customPLugin = async () => {
    //   alert("Coming Soon")
    // }

  /** Run the PKCE connect flow — opens the browser, waits for the callback. */
  const submitSpotify = async () => {
    setSpotifyError("");
    const id = spotifyClientId.trim();
    if (!id) {
      setSpotifyError(t("plugins.spotifyClientIdRequired"));
      return;
    }
    setSpotifyBusy(true);
    try {
      const name = await connectSpotify(id);
      rememberSpotifyClientId(id);
      setSpotifyUser(name);
      setSpotifyPlan(spotifyProduct());
    } catch (e) {
      setSpotifyError(e instanceof Error ? e.message : String(e));
      reportError(e);
    } finally {
      setSpotifyBusy(false);
    }
  };

  const dropSpotify = () => {
    disconnectSpotify();
    setSpotifyUser(null);
    setSpotifyPlan("");
    setSpotifyError("");
  };

  const dropCalendar = () => {
    disconnectCalendar();
    setCalendarUser(null);
    setCalendarError("");
  };

  const submitCalendar = async () => {
    setCalendarError("");
    const id = calendarClientId.trim();
    if (!id) { setCalendarError(t("plugins.clientIdRequired")); return; }
    setCalendarBusy(true);
    try { setCalendarUser(await connectCalendar({ clientId: id })); }
    catch (e) { setCalendarError(e instanceof Error ? e.message : String(e)); reportError(e); }
    finally { setCalendarBusy(false); }
  };

  const submitGitHub = async () => {
    setGithubError(""); setGithubBusy(true);
    try { setGithubUser(await connectGitHub(githubToken)); setGithubToken(""); }
    catch (e) { setGithubError(e instanceof Error ? e.message : String(e)); reportError(e); }
    finally { setGithubBusy(false); }
  };
  const dropGitHub = () => { disconnectGitHub(); setGithubUser(null); setGithubError(""); };

  const submitHiggsfield = async () => {
    setHiggsError(""); setHiggsBusy(true);
    try { await connectHiggsfield(higgsKey); setHiggsKey(""); setHiggsConnected(true); }
    catch (e) { setHiggsError(e instanceof Error ? e.message : String(e)); reportError(e); }
    finally { setHiggsBusy(false); }
  };
  const dropHiggsfield = () => { disconnectHiggsfield(); setHiggsConnected(false); setHiggsError(""); };

  /** Parse an optional JSON object field (headers / env). */
  const parseJsonField = (
    raw: string,
    label: string
  ): { value?: Record<string, string>; error?: string } => {
    const trimmed = raw.trim();
    if (!trimmed) return { value: {} };
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("expected a JSON object");
      }
      return {
        value: Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)])
        ),
      };
    } catch (e) {
      return { error: `${label}: ${e instanceof Error ? e.message : String(e)}` };
    }
  };

  /** Turn the form into an MCP server config and persist it. MCP servers are
   *  the app's plugin mechanism: the agent picks their tools up automatically. */
  const createCustomPlugin = () => {
    setCustomError("");
    setCustomSaved([]);
    const name = customName.trim();
    if (!name) {
      setCustomError("Give the plugin a name.");
      return;
    }
    let server: McpServerConfig;
    if (customTransport === "http") {
      const url = customUrl.trim();
      if (!url) {
        setCustomError("Enter the MCP endpoint URL.");
        return;
      }
      const headers = parseJsonField(customHeaders, "Headers");
      if (headers.error) {
        setCustomError(headers.error);
        return;
      }
      server = {
        id: makeServerId(),
        name,
        enabled: true,
        transport: "http",
        url,
        headers:
          Object.keys(headers.value ?? {}).length > 0 ? headers.value : undefined,
      };
    } else {
      const command = customCommand.trim();
      if (!command) {
        setCustomError("Enter the command to run.");
        return;
      }
      const env = parseJsonField(customEnv, "Environment");
      if (env.error) {
        setCustomError(env.error);
        return;
      }
      const args = (customArgs.match(/(?:[^\s"]+|"[^"]*")+/g) ?? []).map((a) =>
        a.replace(/^"|"$/g, "")
      );
      server = {
        id: makeServerId(),
        name,
        enabled: true,
        transport: "stdio",
        command,
        args,
        cwd: customCwd.trim() || undefined,
        env: Object.keys(env.value ?? {}).length > 0 ? env.value : undefined,
      };
    }
    saveMcpServers([...loadMcpServers(), server]);
    setCustomSaved([name]);
    setCustomName("");
    setCustomUrl("");
    setCustomHeaders("");
    setCustomCommand("");
    setCustomArgs("");
    setCustomCwd("");
    setCustomEnv("");
  };

  /** Import one or more servers from Claude Desktop / Cursor style JSON. */
  const importPluginJson = () => {
    setCustomError("");
    setCustomSaved([]);
    let parsed: unknown;
    try {
      parsed = JSON.parse(customImport);
    } catch (e) {
      setCustomError(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    const root =
      parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    const entries: Array<[string, Record<string, unknown>]> = [];
    const group = root.mcpServers;
    if (group && typeof group === "object" && !Array.isArray(group)) {
      for (const [name, cfg] of Object.entries(group as Record<string, unknown>)) {
        if (cfg && typeof cfg === "object") {
          entries.push([name, cfg as Record<string, unknown>]);
        }
      }
    } else {
      entries.push([String(root.name ?? "Custom plugin"), root]);
    }
    const added: McpServerConfig[] = [];
    for (const [name, cfg] of entries) {
      const url =
        typeof cfg.url === "string"
          ? cfg.url
          : typeof cfg.serverUrl === "string"
            ? cfg.serverUrl
            : "";
      const command = typeof cfg.command === "string" ? cfg.command : "";
      if (!url && !command) continue;
      const objectStrings = (value: unknown) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, String(v)])
            )
          : undefined;
      added.push({
        id: makeServerId(),
        name,
        enabled: true,
        transport: url ? "http" : "stdio",
        url: url || undefined,
        headers: objectStrings(cfg.headers),
        command: command || undefined,
        args: Array.isArray(cfg.args) ? cfg.args.map(String) : undefined,
        cwd: typeof cfg.cwd === "string" ? cfg.cwd : undefined,
        env: objectStrings(cfg.env),
      });
    }
    if (added.length === 0) {
      setCustomError("No usable servers found — each entry needs a url or command.");
      return;
    }
    saveMcpServers([...loadMcpServers(), ...added]);
    setCustomSaved(added.map((s) => s.name));
    setCustomImport("");
  };

  const connectFreecad = async () => {
    setFreecadError("");
    setFreecadBusy(true);
    try {
      const status = await freecadConnect();
      setFreecadState(status);
      await ensureFreeCadMcpServer();
      setFreecadServerOn(true);
      if (!status.rpcRunning) {
        setFreecadError(t("plugins.freecadLaunchNoRpc"));
      }
    } catch (e) {
      setFreecadError(e instanceof Error ? e.message : String(e));
      reportError(e);
    } finally {
      setFreecadBusy(false);
    }
  };

  const disconnectFreecad = () => {
    removeFreeCadMcpServer();
    setFreecadServerOn(false);
    void freecadDisable().then(setFreecadState).catch(() => undefined);
  };

  const content = view === "picker" ? (    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 w-full items-start">
      {/* <p className="m-0 mb-1 text-[11px] leading-4 text-[var(--text-muted)]">
        //{t("plugins.eachUnlocks")}
      </p> */}
      <button
        onClick={() => setView("gmail")}
        className="flex items-center gap-3 rounded-md border-(--border) bg-(--fill-0) px-3 py-2.5 text-left transition hover:bg-(--fill-2) w-50"
      >
        <img src={gmailIcon} alt="" className="h-6 w-8 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">
            Gmail
          </span>
          <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
            {gmailEmail ? t("plugins.connectedAs", { name: gmailEmail }) : t("plugins.gmailBlurb")}
          </span>
        </span>
        {gmailEmail && (
          <span className="shrink-0 rounded border-(--border-strong) px-1.5 py-px text-[9px] uppercase tracking-wide text-[var(--success)]">
            on
          </span>
        )}
      </button>
      <button
        onClick={() => setView("spotify")}
        className="flex items-center gap-3 rounded-md border-(--border) bg-(--fill-0) px-3 py-2.5 text-left transition hover:bg-(--fill-2) w-50"
      >
        <img src={spotifyIcon} alt="" className="h-8 w-8 shrink-0 rounded-2xl "/>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">
            Spotify
          </span>
          <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
            {spotifyUser ? t("plugins.connectedAs", { name: spotifyUser }) : t("plugins.spotifyBlurb")}
          </span>
        </span>
        {spotifyUser && (
          <span className="shrink-0 rounded border-(--border-strong) px-1.5 py-px text-[9px] uppercase tracking-wide text-[var(--success)]">
            Connected
          </span>
        )}
      </button>
      <button
        onClick={() => setView("github")}
        className="flex items-center gap-3 rounded-md border-(--border) bg-(--fill-0) px-3 py-2.5 text-left transition hover:bg-(--fill-2) w-50"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-(--fill-2) text-lg"><img src = {githubIcon} className = "h-7 w-7 shrink-0 rounded-2xl"></img></span>
        <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">GitHub</span><span className="block truncate text-[10.5px] text-[var(--text-muted)]">Repos and issues</span></span>
        {githubUser && <span className="text-[9px] text-[var(--success)]">Connected</span>}
      </button>
       <button
        onClick={() => alert("Enabled on default!")}
        className=" muted flex items-center gap-3 rounded-md border-(--border) bg-(--fill-0) px-3 py-2.5 text-left transition hover:bg-(--fill-2) w-50"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-(--fill-2) text-lg"><TbWorldWww size = {26}/></span>
        <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">Browser</span><span className="block truncate text-[10.5px] text-[var(--text-muted)]">A browser inside struct</span></span>
      </button>
      <button
        onClick={() => setView("calendar")}
        className="flex items-center gap-3 rounded-md border-(--border) bg-(--fill-0) px-3 py-2.5 text-left transition hover:bg-(--fill-2) w-50"
      >
        <img src={googleIcon} alt="" className="h-8 w-8 shrink-0 rounded-lg" />
        <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">Google Calendar</span><span className="block truncate text-[10.5px] text-[var(--text-muted)]">Manage your schedule</span></span>
        {calendarUser && <span className="text-[9px] text-[var(--success)]">Connected</span>}
      </button>
      <button
        title={t("plugins.comingSoon")}
        onClick ={()=>alert("Visit the mcp section inside the AI settings section")}
        className="flex items-center gap-3 rounded-md border-(--border) bg-(--fill-0) px-3 py-2.5 text-left opacity-60 hover:bg-(--fill-3) w-50"
      >
        <img src={robloxIcon} alt="" className="h-8 w-8 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">
            Roblox Studios
          </span>
          <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
            {t("plugins.robloxBlurb")}
          </span>
        </span>
      </button>
      <button
        onClick={() => setView("freecad")}
        className="flex items-center gap-3 rounded-md border-(--border) bg-(--fill-0) px-3 py-2.5 text-left transition hover:bg-(--fill-2) w-50"
      >
        <img src={freecadIcon} alt="" className="h-10 w-8 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]"/>
            FreeCAD
          
          <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
            {freecadServerOn ? t("plugins.freecadConnected") : t("plugins.freecadBlurb")}
          </span>
        </span>
        {freecadServerOn && (
          <span className="shrink-0 rounded border-(--border-strong) px-1.5 py-px text-[9px] uppercase tracking-wide text-[var(--success)]">
            on
          </span>
        )}
      </button>
      <button
        onClick={() => setView("higgsfield")}
        className="flex items-center gap-3 rounded-md border-(--border) bg-(--fill-0) px-3 py-2.5 text-left transition hover:bg-(--fill-2) w-50"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-(--fill-0)"><img src = "../../src/assets/images/higgs.svg"/></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">Higgsfield</span>
          <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
            {higgsConnected ? t("plugins.connected") : t("plugins.higgsfieldBlurb")}
          </span>
        </span>
        {higgsConnected && <span className="text-[9px] text-[var(--success)]">Connected</span>}
      </button>
      <button onClick = {() => setView("create")} className = " flex items-center gap-3 rounded-md border-(--border) bg-(--fill-0) px-3 py-2.5 my-3 text-left transition hover:bg-(--fill-2) w-50">
        <IoAddOutline size = {18}/>
        <span className = "block truncate text-[12.5px] font-medium text-[var(--text-primary)]">
          Custom plugin
        </span>
      </button>
    </div>
  ) : view === "create" ? (
    <CreatePluginSetup
      name={customName} setName={setCustomName}
      transport={customTransport} setTransport={setCustomTransport}
      url={customUrl} setUrl={setCustomUrl}
      headers={customHeaders} setHeaders={setCustomHeaders}
      command={customCommand} setCommand={setCustomCommand}
      args={customArgs} setArgs={setCustomArgs}
      cwd={customCwd} setCwd={setCustomCwd}
      env={customEnv} setEnv={setCustomEnv}
      importJson={customImport} setImportJson={setCustomImport}
      error={customError}
      saved={customSaved}
      onCreate={createCustomPlugin}
      onImport={importPluginJson}
      onOpenMcp={onOpenMcp}
    />
  ) : view === "freecad" ? (
    <FreeCadSetup
      status={freecadState}
      error={freecadError}
      busy={freecadBusy}
      serverOn={freecadServerOn}
      onConnect={() => void connectFreecad()}
      onDisconnect={disconnectFreecad}
      onRefresh={() => void refreshFreecad()}
      onDownload={() => window.neoDesktop?.openExternal("https://www.freecad.org/downloads.php")}
    />
  ) : view === "github" ? (
    <GitHubSetup token={githubToken} setToken={setGithubToken} user={githubUser} error={githubError} busy={githubBusy} onConnect={() => void submitGitHub()} onDisconnect={dropGitHub} />
  ) : view === "calendar" ? (
    <CalendarSetup clientId={calendarClientId} setClientId={setCalendarClientId} user={calendarUser} error={calendarError} busy={calendarBusy} onConnect={() => void submitCalendar()} onDisconnect={dropCalendar} />
  ) : view === "gmail" ? (
    <GmailSetup
      gmail={gmail}
      setGmail={setGmail}
      gmailEmail={gmailEmail}
      gmailError={gmailError}
      gmailBusy={gmailBusy}
      onConnect={() => void submitGmail()}
      onDisconnect={dropGmail}
    />
  ) : view === "higgsfield" ? (
    <HiggsfieldSetup apiKey={higgsKey} setApiKey={setHiggsKey} connected={higgsConnected} error={higgsError} busy={higgsBusy} onConnect={() => void submitHiggsfield()} onDisconnect={dropHiggsfield} />
  ) : (
    <SpotifySetup
      clientId={spotifyClientId}
      setClientId={setSpotifyClientId}
      user={spotifyUser}
      plan={spotifyPlan}
      error={spotifyError}
      busy={spotifyBusy}
      onConnect={() => void submitSpotify()}
      onDisconnect={dropSpotify}
    />
  );

  // Inline mode (Settings page): flat section — no modal card, no Close
  // button, no backdrop. Gmail view gets a small back link instead.
  if (inline) {
    return (
      <div className="flex flex-col gap-3">
        {(view === "gmail" || view === "spotify" || view === "calendar" || view === "github" || view === "freecad" || view === "higgsfield" || view === "create") && (
          <button
            onClick={() => setView("picker")}
            className="flex w-fit items-center gap-1.5 rounded-md px-2 py-1 -ml-2 text-[11.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
          >
            <IoArrowBack size={12} />
            {t("plugins.title")}
          </button>
        )}
        {content}
      </div>
    );
  }

  const shell = (
    <div className="flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-(--border-strong) bg-[var(--bg-elevated)]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-(--border) px-5 py-4">
        <div className="flex items-center gap-2">
          {(view === "gmail" || view === "spotify" || view === "calendar" || view === "github" || view === "freecad" || view === "higgsfield" || view === "create") ? (
            <button
              onClick={() => setView("picker")}
              aria-label={t("plugins.backToPlugins")}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
            >
              <IoArrowBack size={12} />
            </button>
          ) : (
            <IoExtensionPuzzle size={15} className="text-[var(--text-secondary)]" />
          )}
          <div>
            <h2 className="m-0 text-[14px] font-semibold text-[var(--text-primary)]">
              {view === "gmail" ? "Gmail" : view === "spotify" ? "Spotify" : view === "calendar" ? "Google Calendar" : view === "github" ? "GitHub" : view === "freecad" ? "FreeCAD" : view === "higgsfield" ? "Higgsfield" : view === "create" ? "Create your own plugin" : t("plugins.title")}
            </h2>
            <p className="m-0 text-[11.5px] text-[var(--text-muted)]">
              {view === "gmail"
                ? gmailEmail
                  ? t("plugins.connectedAs", { name: gmailEmail })
                  : t("plugins.connectGmail")
                : view === "github"
                  ? githubUser ? t("plugins.connectedAs", { name: githubUser }) : "Connect the agent to GitHub"
                : view === "calendar"
                  ? calendarUser ? t("plugins.connectedAs", { name: calendarUser }) : t("plugins.connectCalendar")
                  : view === "spotify"
                  ? spotifyUser
                    ? t("plugins.connectedAs", { name: spotifyUser })
                    : t("plugins.connectSpotify")
                  : view === "freecad"
                    ? freecadServerOn
                      ? t("plugins.freecadHeaderConnected")
                      : t("plugins.freecadHeaderDisconnected")
                    : view === "higgsfield"
                      ? higgsConnected
                        ? t("plugins.higgsfieldCapability")
                        : t("plugins.connectHiggsfield")
                      : view === "create"
                        ? "Add a custom MCP server"
                        : t("plugins.connectExternal")}
            </p>
          </div>
        </div>
        <button
          onClick={() => onClose()}
          aria-label={t("plugins.close")}
          className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
        >
          <IoClose size={12} />
        </button>
      </div>
      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-5">{content}</div>
      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-(--border) px-5 py-3">
        <span className="text-[10.5px] text-[var(--text-muted)]">
          {view === "gmail"
            ? t("plugins.gmailFooter")
            : view === "github" ? "GitHub API · repositories + issues"
            : view === "calendar" ? t("plugins.calendarHelp")
            : view === "spotify"
              ? t("plugins.spotifyFooter")
              : view === "freecad"
                ? t("plugins.freecadFooter")
                : view === "higgsfield"
                  ? t("plugins.higgsfieldFooter")
                  : view === "create"
                    ? "MCP · extends the agent's tools"
                    : t("plugins.moreSoon")}
        </span>
        <button
          onClick={() => onClose()}
          className="rounded-md bg-(--fill-2) px-2.5 py-1 text-[11px] text-[var(--text-primary)] transition hover:bg-(--fill-3)"
        >
          {t("plugins.close")}
        </button>
      </div>
    </div>
  );

  return createPortal(
    <div
      className="dialog-backdrop fixed inset-0 z-[96] flex items-center justify-center bg-black/50 p-6"
      onClick={() => onClose()}
    >
      {shell}
    </div>,
    document.body
  );
}

interface GmailSetupProps {
  gmail: GmailClientConfig;
  setGmail: (g: GmailClientConfig) => void;
  gmailEmail: string | null;
  gmailError: string;
  gmailBusy: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  
}

const GMAIL_INPUT =
  "w-full rounded-md border border-(--border) bg-(--fill-1) px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:outline-none";

interface GitHubSetupProps { token: string; setToken: (v: string) => void; user: string | null; error: string; busy: boolean; onConnect: () => void; onDisconnect: () => void; }

function GitHubSetup(p: GitHubSetupProps) {
  return <div className="flex flex-col gap-3">
    <p className="m-0 text-[11px] leading-4 text-[var(--text-muted)]">Create a fine-grained token in GitHub Settings → Developer settings. Grant read access to repository metadata and issues; grant write access to issues only if you want the agent to create issues.</p>
    {p.user ? <div className="flex items-center gap-2 rounded-md border border-(--border) bg-(--fill-1) px-3 py-2.5"><span className="flex-1 text-[12px]">Connected as {p.user}</span><button onClick={p.onDisconnect}>{"Disconnect"}</button></div> : <><label className="flex flex-col gap-1"><span className="text-[11px]">Personal access token</span><input type="password" value={p.token} onChange={e => p.setToken(e.target.value)} className={GMAIL_INPUT} placeholder="github_pat_…" autoComplete="off" /></label><button onClick={p.onConnect} disabled={p.busy} className="rounded-md bg-(--fill-2) px-3 py-1.5 disabled:opacity-50">{p.busy ? "Connecting…" : "Connect GitHub"}</button></>}
    {p.error && <div className="text-[11px] text-[var(--danger)]">{p.error}</div>}
  </div>;
}

interface FreeCadSetupProps {
  status: FreeCadStatus | null;
  error: string;
  busy: boolean;
  serverOn: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onRefresh: () => void;
  onDownload: () => void;
}

function FreeCadSetup(p: FreeCadSetupProps) {
  const { t } = useTranslation();
  const native = Boolean(window.neoDesktop);
  const found = Boolean(p.status?.executable);
  const version = p.status?.addonVersion ? ` v${p.status.addonVersion}` : "";
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[11px] leading-4 text-[var(--text-muted)]">
        {t("plugins.freecadIntro")}
      </p>

      {!native ? (
        <div className="rounded-md border border-(--border) px-2.5 py-2 text-[11px] leading-4 text-[var(--text-muted)]">
          {t("plugins.freecadDesktopOnly")}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-1.5 rounded-md  bg-(--fill-1) px-3 py-2.5 text-[11.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">FreeCAD</span>
              <span className={found ? "text-[var(--success)]" : "text-[var(--danger)]"}>
                {found ? t("plugins.freecadDetected") : t("plugins.freecadNotFound")}
              </span>
            </div>
            {found && (
              <div className="truncate text-[10.5px] text-[var(--text-muted)]" title={p.status?.executable ?? ""}>
                {p.status?.executable}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">{t("plugins.freecadAddon")}</span>
              <span className={p.status?.addonInstalled ? "text-[var(--success)]" : "text-[var(--text-muted)]"}>
                {p.status?.addonInstalled
                  ? `${t("plugins.freecadInstalled")}${version}`
                  : t("plugins.freecadNotInstalled")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">{t("plugins.freecadRpcBridge")}</span>
              <span className={p.status?.rpcRunning ? "text-[var(--success)]" : "text-[var(--text-muted)]"}>
                {p.status?.rpcRunning
                  ? t("plugins.freecadRpcRunning", { address: "127.0.0.1:9875" })
                  : t("plugins.freecadRpcStopped")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">{t("plugins.freecadAgent")}</span>
              <span className={p.serverOn ? "text-[var(--success)]" : "text-[var(--text-muted)]"}>
                {p.serverOn ? t("plugins.freecadAgentConnected") : t("plugins.freecadAgentDisconnected")}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!found ? (
              <button
                onClick={p.onDownload}
                className="rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)] transition hover:bg-(--fill-3)"
              >
                {t("plugins.freecadDownload")}
              </button>
            ) : p.serverOn ? (
              <button
                onClick={p.onDisconnect}
                className="rounded-md  px-3 py-1.5 text-[12px] text-[var(--text-secondary)] transition hover:bg-red-500/10 hover:text-[var(--danger)]"
              >
                {t("plugins.freecadDisconnect")}
              </button>
            ) : (
              <button
                onClick={p.onConnect}
                disabled={p.busy}
                className="rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)] transition hover:bg-(--fill-3) disabled:opacity-50"
              >
                {p.busy ? t("plugins.freecadBusy") : t("plugins.freecadLaunchConnect")}
              </button>
            )}
            <button
              onClick={p.onRefresh}
              className="rounded-md  px-2.5 py-1.5 text-[11.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2)"
            >
              {t("plugins.freecadRefresh")}
            </button>
          </div>

          {p.status?.addonInstalled && !p.status?.rpcRunning && (
            <p className="m-0 text-[10.5px] leading-4 text-[var(--text-muted)]">
              {p.status.addonWasInstalled === false
                ? t("plugins.freecadRestartHint")
                : t("plugins.freecadStartingHint")}
            </p>
          )}
        </>
      )}

      {p.error && (
        <div className="rounded-md border border-(--danger) px-2.5 py-2 text-[11px] leading-4 text-[var(--danger)]">
          {p.error}
        </div>
      )}
    </div>
  );
}

interface CalendarSetupProps { clientId: string; setClientId: (v: string) => void; user: string | null; error: string; busy: boolean; onConnect: () => void; onDisconnect: () => void; }

function CalendarSetup(p: CalendarSetupProps) {
  const { t } = useTranslation();
  return <div className="flex flex-col gap-3">
    <p className="m-0 text-[11px] leading-4 text-[var(--text-muted)]">{t("plugins.calendarHelp")}</p>
    {p.user ? <div className="flex items-center gap-2 rounded-md border border-(--border) bg-(--fill-1) px-3 py-2.5"><img src={googleIcon} alt="" className="h-7 w-7"/><span className="flex-1 text-[12px]">{p.user}</span><button onClick={p.onDisconnect}>{t("plugins.disconnect")}</button></div> : <><label className="flex flex-col gap-1"><span className="text-[11px]">{t("plugins.clientId")}</span><input value={p.clientId} onChange={e => p.setClientId(e.target.value)} className={GMAIL_INPUT} placeholder="Google OAuth Client ID" /></label><button onClick={p.onConnect} disabled={p.busy} className="rounded-md bg-(--fill-2) px-3 py-1.5 disabled:opacity-50">{p.busy ? t("plugins.connecting") : t("plugins.connect")}</button></>}
    {p.error && <div className="text-[11px] text-[var(--danger)]">{p.error}</div>}
  </div>;
}

/** Gmail setup: App Password sign-in → connected readout. */
function GmailSetup(p: GmailSetupProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      {p.gmailEmail ? (
        <div className="flex items-center gap-2 rounded-md border border-(--border) bg-(--fill-1) px-3 py-2.5">
          <img src={gmailIcon} alt="" className="h-7 w-7 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
              {p.gmailEmail}
            </div>
            <div className="text-[10.5px] text-[var(--success)]">{t("plugins.gmailCapability")}</div>
          </div>
          <button
            onClick={p.onDisconnect}
            className="shrink-0 rounded border border-(--border-strong) px-2 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-red-500/10 hover:text-[var(--danger)]"
          >
            {t("plugins.disconnect")}
          </button>
        </div>
      ) : (
        <>
          <p className="m-0 text-[11px] leading-4 text-[var(--text-muted)]">
            {t("plugins.gmailHelp")}
          </p>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              {t("plugins.gmailAddress")}
            </span>
            <input
              value={p.gmail.email}
              onChange={(e) => p.setGmail({ ...p.gmail, email: e.target.value })}
              placeholder="you@gmail.com"
              spellCheck={false}
              className={GMAIL_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">{t("plugins.appPassword")}</span>
            <input
              type="password"
              value={p.gmail.appPassword}
              onChange={(e) => p.setGmail({ ...p.gmail, appPassword: e.target.value })}
              placeholder={t("plugins.appPasswordPlaceholder")}
              spellCheck={false}
              className={GMAIL_INPUT}
            />
          </label>
          <button
            onClick={p.onConnect}
            disabled={p.gmailBusy}
            className="flex items-center justify-center gap-1.5 rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)] transition hover:bg-(--fill-3) disabled:opacity-50"
          >
            {p.gmailBusy ? t("plugins.connecting") : t("plugins.connectGmailButton")}
          </button>
        </>
      )}
      {p.gmailError && (
        <div className="rounded-md border border-(--danger) px-2.5 py-2 text-[11px] leading-4 text-[var(--danger)]">
          {p.gmailError}
        </div>
      )}
    </div>
  );
}

interface SpotifySetupProps {
  clientId: string;
  setClientId: (v: string) => void;
  user: string | null;
  /** "premium" | "free" | "" — playback control needs Premium. */
  plan: string;
  error: string;
  busy: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}

/**
 * Spotify setup: paste your own app's Client ID → PKCE consent in the OS
 * browser → connected readout. No client secret, no developer approval
 * needed; the redirect URI (http://127.0.0.1:43821/callback) is fixed and
 * must be registered in the Spotify dashboard app settings.
 */
function SpotifySetup(p: SpotifySetupProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      {p.user ? (
        <div className="flex items-center gap-2 rounded-md border border-(--border) bg-(--fill-1) px-3 py-2.5">
          <img src={spotifyIcon} alt="" className="h-7 w-7 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
              {p.user}
              {p.plan && (
                <span className="ml-1.5 text-[10.5px] font-normal text-[var(--text-muted)]">
                  {p.plan === "premium" ? t("plugins.premium") : t("plugins.free")}
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-[var(--success)]">
              {p.plan === "premium"
                ? t("plugins.spotifyPremiumCap")
                : p.plan === "free"
                  ? t("plugins.spotifyFreeCap")
                  : t("plugins.connected")}
            </div>
          </div>
          <button
            onClick={p.onDisconnect}
            className="shrink-0 rounded border border-(--border-strong) px-2 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-red-500/10 hover:text-[var(--danger)]"
          >
            {t("plugins.disconnect")}
          </button>
        </div>
      ) : (
        <>
          <p className="m-0 text-[11px] leading-4 text-[var(--text-muted)]">
            {t("plugins.spotifyHelp")}
          </p>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">{t("plugins.clientId")}</span>
            <input
              value={p.clientId}
              onChange={(e) => p.setClientId(e.target.value)}
              placeholder={t("plugins.clientIdPlaceholder")}
              spellCheck={false}
              className={GMAIL_INPUT}
            />
          </label>
          <button
            onClick={p.onConnect}
            disabled={p.busy}
            className="flex items-center justify-center gap-1.5 rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)] transition hover:bg-(--fill-3) disabled:opacity-50"
          >
            {p.busy ? t("plugins.waitingBrowser") : t("plugins.connectSpotifyButton")}
          </button>
        </>
      )}
      {p.error && (
        <div className="rounded-md border border-(--danger) px-2.5 py-2 text-[11px] leading-4 text-[var(--danger)]">
          {p.error}
        </div>
      )}
    </div>
  );
}

interface HiggsfieldSetupProps { apiKey: string; setApiKey: (v: string) => void; connected: boolean; error: string; busy: boolean; onConnect: () => void; onDisconnect: () => void; }

/**
 * Higgsfield setup: paste an API key from the Higgsfield console
 * (https://open.higgsfield.ai) → the agent can generate images/videos,
 * billed to the Higgsfield USD balance. No OAuth — the key is the credential.
 */
function HiggsfieldSetup(p: HiggsfieldSetupProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[11px] leading-4 text-[var(--text-muted)]">
        {t("plugins.higgsfieldHelp")}{" "}
        <button
          type="button"
          onClick={() => window.neoDesktop?.openExternal("https://open.higgsfield.ai")}
          className="text-[var(--accent)] underline underline-offset-2"
        >
          open.higgsfield.ai
        </button>
      </p>
      {p.connected ? (
        <div className="flex items-center gap-2 rounded-md border border-(--border) bg-(--fill-1) px-3 py-2.5">
          <span className="flex-1 text-[12px]">
            {t("plugins.higgsfieldCapability")}
            <span className="block text-[10.5px] text-[var(--success)]">{t("plugins.connected")}</span>
          </span>
          <button
            onClick={p.onDisconnect}
            className="shrink-0 rounded border border-(--border-strong) px-2 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-red-500/10 hover:text-[var(--danger)]"
          >
            {t("plugins.disconnect")}
          </button>
        </div>
      ) : (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">{t("plugins.higgsfieldApiKey")}</span>
            <input
              type="password"
              value={p.apiKey}
              onChange={(e) => p.setApiKey(e.target.value)}
              placeholder="hf_…"
              autoComplete="off"
              spellCheck={false}
              className={GMAIL_INPUT}
            />
          </label>
          <button
            onClick={p.onConnect}
            disabled={p.busy}
            className="rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)] transition hover:bg-(--fill-3) disabled:opacity-50"
          >
            {p.busy ? t("plugins.connecting") : t("plugins.connectHiggsfieldButton")}
          </button>
        </>
      )}
      {p.error && (
        <div className="rounded-md border border-(--danger) px-2.5 py-2 text-[11px] leading-4 text-[var(--danger)]">
          {p.error}
        </div>
      )}
    </div>
  );
}

interface CreatePluginSetupProps {
  name: string;
  setName: (v: string) => void;
  transport: "stdio" | "http";
  setTransport: (v: "stdio" | "http") => void;
  url: string;
  setUrl: (v: string) => void;
  headers: string;
  setHeaders: (v: string) => void;
  command: string;
  setCommand: (v: string) => void;
  args: string;
  setArgs: (v: string) => void;
  cwd: string;
  setCwd: (v: string) => void;
  env: string;
  setEnv: (v: string) => void;
  importJson: string;
  setImportJson: (v: string) => void;
  error: string;
  saved: string[];
  onCreate: () => void;
  onImport: () => void;
  onOpenMcp?: () => void;
}

/** "Create your own plugin" form: a custom MCP server, which is how Struct
 *  plugins work. Saved servers are enabled immediately and synced to the
 *  signed-in account like every other MCP config. */
function CreatePluginSetup(p: CreatePluginSetupProps) {
  const fieldLabel = "text-[11px] font-medium text-[var(--text-secondary)]";
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[11px] leading-4 text-[var(--text-muted)]">
        Plugins are MCP servers. Describe one below and the agent can call its tools on the next request.
      </p>

      <div className="flex items-center gap-1 self-start rounded-md bg-(--fill-1) p-0.5">
        {(["stdio", "http"] as const).map((tr) => (
          <button
            key={tr}
            type="button"
            onClick={() => p.setTransport(tr)}
            className={`rounded px-2.5 py-1 text-[11px] transition ${
              p.transport === tr
                ? "bg-(--fill-2) text-[var(--text-primary)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
            }`}
          >
            {tr === "stdio" ? "Local command" : "Remote HTTP"}
          </button>
        ))}
      </div>

      <label className="flex flex-col gap-1">
        <span className={fieldLabel}>Plugin name</span>
        <input
          value={p.name}
          onChange={(e) => p.setName(e.target.value)}
          placeholder="My plugin"
          spellCheck={false}
          className={GMAIL_INPUT}
        />
      </label>

      {p.transport === "http" ? (
        <>
          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>MCP endpoint URL</span>
            <input
              value={p.url}
              onChange={(e) => p.setUrl(e.target.value)}
              placeholder="https://example.com/mcp"
              spellCheck={false}
              className={GMAIL_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>Headers (JSON, optional)</span>
            <input
              value={p.headers}
              onChange={(e) => p.setHeaders(e.target.value)}
              placeholder='{"Authorization": "Bearer …"}'
              spellCheck={false}
              className={GMAIL_INPUT + " font-mono text-[11px]"}
            />
          </label>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>Command</span>
            <input
              value={p.command}
              onChange={(e) => p.setCommand(e.target.value)}
              placeholder="npx"
              spellCheck={false}
              className={GMAIL_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>Arguments</span>
            <input
              value={p.args}
              onChange={(e) => p.setArgs(e.target.value)}
              placeholder="-y @modelcontextprotocol/server-filesystem /path/to/folder"
              spellCheck={false}
              className={GMAIL_INPUT + " font-mono text-[11px]"}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>Working directory (optional)</span>
            <input
              value={p.cwd}
              onChange={(e) => p.setCwd(e.target.value)}
              placeholder="/path/to/project"
              spellCheck={false}
              className={GMAIL_INPUT + " font-mono text-[11px]"}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>Environment (JSON, optional)</span>
            <input
              value={p.env}
              onChange={(e) => p.setEnv(e.target.value)}
              placeholder='{"API_KEY": "value"}'
              spellCheck={false}
              className={GMAIL_INPUT + " font-mono text-[11px]"}
            />
          </label>
        </>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={p.onCreate}
          className="rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)] transition hover:bg-(--fill-3)"
        >
          Add plugin
        </button>
        <span className="text-[10.5px] text-[var(--text-muted)]">New plugins start enabled.</span>
      </div>

      {p.error && (
        <div className="rounded-md border border-(--danger) px-2.5 py-2 text-[11px] leading-4 text-[var(--danger)]">
          {p.error}
        </div>
      )}

      {p.saved.length > 0 && (
        <div className="rounded-md border border-(--border) bg-(--fill-1) px-3 py-2.5 text-[11.5px] leading-4">
          <p className="m-0 text-[var(--success)]">Added {p.saved.join(", ")}.</p>
          {p.onOpenMcp ? (
            <button
              type="button"
              onClick={p.onOpenMcp}
              className="mt-1 text-[var(--accent)] underline underline-offset-2"
            >
              Manage in MCP servers
            </button>
          ) : (
            <p className="m-0 mt-1 text-[10.5px] text-[var(--text-muted)]">
              Manage it in Settings → MCP servers.
            </p>
          )}
        </div>
      )}

      <div className="mt-1 border-t border-(--border) pt-3">
        <p className="m-0 mb-1 text-[11px] font-medium text-[var(--text-secondary)]">Import from JSON</p>
        <p className="m-0 mb-1.5 text-[10.5px] leading-4 text-[var(--text-muted)]">
          Paste a Claude Desktop / Cursor style config (<code>mcpServers</code>) or a single server object.
        </p>
        <textarea
          value={p.importJson}
          onChange={(e) => p.setImportJson(e.target.value)}
          rows={4}
          spellCheck={false}
          placeholder={`{
  "mcpServers": {
    "memory": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-memory"] }
  }
}`}
          className="w-full resize-none rounded-md border border-(--border) bg-(--fill-1) px-2.5 py-1.5 font-mono text-[10.5px] text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:outline-none"
        />
        <button
          type="button"
          onClick={p.onImport}
          disabled={!p.importJson.trim()}
          className="mt-1.5 rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)] transition hover:bg-(--fill-3) disabled:opacity-50"
        >
          Import config
        </button>
      </div>
    </div>
  );
}
