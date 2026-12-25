import { Spinner } from "@/components/ui/spinner";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useNavigate, useLocation } from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useInfiniteQuery,
} from "@tanstack/react-query";
import { useState, useEffect, useRef, type ComponentProps } from "react";
import {
  Archive,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Bug,
  CodeXml,
  Copy,
  Download,
  FileText,
  History,
  Mail,
  MessageSquare,
  Mic,
  Moon,
  MoreHorizontal,
  PanelLeft,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Square,
  Sun,
  Trash2,
  UserRound,
  Volume2,
  X,
  Sparkles,
} from "lucide-react";
import { lazy, Suspense } from "react";
const Answer = lazy(() => import("./Answer"));
import { LazyMotion, m, domAnimation } from "framer-motion";

import { toast, Toaster } from "sonner";
import { api, stream, type User, type Msg, type Doc, type Chat } from "./api";
import { Account, Modal } from "./Account";
import { Button } from "./components/ui/button";
import "@fontsource-variable/inter";

import "./style.css";
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
const prompts = [
  [
    CodeXml,
    "Explain a programming concept",
    "Explain a programming concept using a simple analogy.",
  ],
  [Bug, "Help me debug my code", "Help me debug my code. Here is the issue: "],
  [
    FileText,
    "Summarize a document",
    "Summarize the attached document and highlight key findings.",
  ],
  [Mail, "Write a professional email", "Write a professional email about "],
  [
    BookOpen,
    "Help me learn something new",
    "Teach me something new with a practical example.",
  ],
] as const;
function Icon({ title, ...props }: ComponentProps<"button">) {
  return <Button variant="ghost" title={title} aria-label={title} {...props} />;
}
function Welcome({ choose }: { choose: (s: string) => void }) {
  return (
    <LazyMotion features={domAnimation}>
      <m.div
        initial={{ opacity: 0.9, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        className="welcome"
      >
        <div className="art">
          <i />
          <i />
          <b>✦</b>
          <b>✦</b>
          <b>✦</b>
          <img src="/bot.svg" alt="" />
        </div>
        <h1>
          Hello! I'm <span>IntelliBot.</span>
        </h1>
        <p>How can I help you today?</p>
        <section>
          {prompts.map(([I, title, s], i) => (
            <button key={title} onClick={() => choose(s)}>
              <span className={"color" + i}>
                <I />
              </span>
              {title}
              <ArrowUpRight />
            </button>
          ))}
        </section>
      </m.div>
    </LazyMotion>
  );
}
const Speech = (
  window as unknown as {
    webkitSpeechRecognition?: new () => {
      start: () => void;
      onresult: (e: { results: { transcript: string }[][] }) => void;
      onerror: () => void;
    };
  }
).webkitSpeechRecognition;
function App() {
  const nav = useNavigate(),
    loc = useLocation(),
    id = Number(loc.pathname.split("/")[2]) || 0;
  const [modal, set] = useState(
    location.hash.startsWith("#verify/")
      ? "verify"
      : location.hash.startsWith("#reset/")
        ? "reset-password"
        : "",
  );
  useEffect(() => {
    if (loc.hash.startsWith("#verify/")) set("verify");
    if (loc.hash.startsWith("#reset/")) set("reset-password");
  }, [loc.hash]);
  const retryRegen = useRef(false);
  const [open, sidebar] = useState(innerWidth > 800),
    [search, find] = useState(""),
    [archive, arch] = useState(false);
  const [dark, theme] = useState(localStorage.theme === "dark"),
    [draft, write] = useState(""),
    [busy, lock] = useState(false),
    [pending, question] = useState(""),
    [output, answer] = useState(""),
    [error, fail] = useState(""),
    [menu, edit] = useState<Chat>();
  const input = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null),
    bottom = useRef<HTMLDivElement>(null),
    control = useRef<AbortController | null>(null);
  const account = useQuery({
    queryKey: ["user"],
    queryFn: () => api<User | null>("auth/session"),
    refetchOnWindowFocus: "always",
  });
  const user = account.data;
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === "accountChanged") location.replace("/");
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const settings = useQuery({
    queryKey: ["settings", user?.email],
    queryFn: () => api<{ theme: string }>("users/settings"),
    enabled: !!user,
  });
  useEffect(() => {
    if (settings.data) theme(settings.data.theme === "dark");
  }, [settings.data]);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);
  const chats = useInfiniteQuery({
    queryKey: ["list", user?.email, archive, search],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<Chat[]>(
        "conversations?archive=" +
          Number(archive) +
          "&q=" +
          encodeURIComponent(search) +
          "&page=" +
          pageParam,
      ),
    getNextPageParam: (last, pages) =>
      last.length === 40 ? pages.length + 1 : undefined,
    enabled: !!user,
  });
  const thread = useInfiniteQuery({
    queryKey: ["thread", user?.email, id],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<Chat & { messages: Msg[] }>(
        "conversations/" + id + "?page=" + pageParam,
      ),
    getNextPageParam: (last, pages) =>
      last.messages.length === 100 ? pages.length + 1 : undefined,
    enabled: !!id && !!user,
  });
  const docs = useQuery({
    queryKey: ["files", user?.email, id],
    queryFn: () => api<Doc[]>("documents?conversation=" + id),
    enabled: !!id && !!user,
  });
  const rows = chats.data?.pages.flat() || [],
    messages =
      thread.data?.pages
        .slice()
        .reverse()
        .flatMap((p) => p.messages) || [];
  useEffect(() => {
    bottom.current?.scrollIntoView();
  }, [output, pending, id, thread.data?.pages[0]]);
  function toggle() {
    theme(!dark);
    if (user)
      api("users/settings", { theme: dark ? "light" : "dark" }, "PATCH")
        .then(() => settings.refetch())
        .catch(report);
  }
  function report(e: Error) {
    toast.error(e.message);
  }
  function go(cid = 0) {
    if (busy) return;
    nav(cid ? "/c/" + cid : "/");
    write("");
    fail("");
    if (innerWidth <= 800) sidebar(false);
  }
  async function ensure() {
    if (id) return id;
    const c = await api<Chat>("conversations", {});
    nav("/c/" + c.id);
    client.invalidateQueries({ queryKey: ["list", user?.email] });
    return c.id;
  }
  async function update(path: string, data?: unknown, remove = false) {
    try {
      await api(path, data, remove ? "DELETE" : "PATCH");
      if (remove && path === "conversations/" + id) go();
      edit(undefined);
      await client.invalidateQueries();
    } catch (e) {
      report(e as Error);
    }
  }
  async function send(prompt = draft.trim(), regenerate = false) {
    if (!user) return set("login");
    if (!prompt || busy) return;
    control.current = new AbortController();
    lock(true);
    fail("");
    question(prompt);
    write("");
    answer("");
    try {
      const cid = await ensure();
      await stream(
        { conversation: cid, message: prompt, regenerate },
        control.current.signal,
        (s) => answer((v) => v + s),
      );
      await client.invalidateQueries();
    } catch (e) {
      write(prompt);
      retryRegen.current = regenerate;
      if (!control.current.signal.aborted) fail((e as Error).message);
    } finally {
      question("");
      answer("");
      lock(false);
      control.current = null;
    }
  }
  async function upload(f: File) {
    if (f.size > 10485760) return toast.error("10 MB maximum.");
    lock(true);
    try {
      const data = new FormData();
      data.append("conversation", String(await ensure()));
      data.append("file", f);
      await api("documents/upload", data);
      await client.invalidateQueries({ queryKey: ["files", user?.email] });
      toast.success("Document ready");
    } catch (e) {
      report(e as Error);
    } finally {
      lock(false);
    }
  }
  function choose(s: string) {
    write(s);
    input.current?.focus();
  }
  useEffect(() => {
    if ((id || loc.pathname === "/dashboard") && account.isSuccess && !user) {
      nav("/", { replace: true });
      set("login");
    }
  }, [id, user, account.isSuccess, loc.pathname, nav]);
  const issue = account.error || chats.error || thread.error || docs.error;
  return (
    <div className={"app " + (open ? "opened" : "")}>
      <Toaster theme={dark ? "dark" : "light"} />
      {open && (
        <>
          <div className="shade" onClick={() => sidebar(false)} />
          <aside>
            <div className="brand">
              <img src="/bot.svg" alt="" />
              IntelliBot
              <Icon title="Close sidebar" onClick={() => sidebar(false)}>
                <PanelLeft />
              </Icon>
            </div>
            <Button
              disabled={busy}
              onClick={() => {
                arch(false);
                find("");
                go();
              }}
            >
              <Plus />
              New chat
            </Button>
            <div className="search">
              <Search />
              <input
                placeholder="Search conversations"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            </div>
            <nav>
              {[true, false].map((pin) => {
                const group = rows.filter((r) => r.pinned === pin);
                return (
                  (group.length > 0 || !pin) && (
                    <div key={String(pin)}>
                      <h3>
                        {pin ? "Pinned" : archive ? "Archived" : "Recent chats"}
                      </h3>
                      {group.map((c) => (
                        <div
                          className={"row " + (id === c.id ? "active" : "")}
                          key={c.id}
                        >
                          <button
                            disabled={busy}
                            title={new Date(c.updated).toLocaleString()}
                            onClick={() => go(c.id)}
                          >
                            {pin ? <Pin /> : <MessageSquare />}
                            <span className="truncate">{c.title}</span>
                          </button>
                          <Icon
                            disabled={busy}
                            title="Conversation options"
                            onClick={() => edit(c)}
                          >
                            <MoreHorizontal />
                          </Icon>
                        </div>
                      ))}
                    </div>
                  )
                );
              })}
              {!rows.length && (
                <div className="empty">
                  <History />
                  {chats.isFetching
                    ? "Loading…"
                    : search
                      ? "No matches"
                      : archive
                        ? "No archived chats"
                        : user
                          ? "Your conversations will appear here."
                          : "Sign in to save your conversations."}
                </div>
              )}
              {chats.hasNextPage && (
                <Button variant="ghost" onClick={() => chats.fetchNextPage()}>
                  Load more
                </Button>
              )}
            </nav>
            <Button
              variant="ghost"
              className="side"
              onClick={() => arch(!archive)}
            >
              {archive ? <History /> : <Archive />}
              {archive ? "Recent chats" : "Archived chats"}
            </Button>
            <Button
              variant="ghost"
              className="side"
              onClick={() => set("settings")}
            >
              <Settings2 />
              Settings
            </Button>
            <button
              className="profile"
              onClick={() => set(user ? "profile" : "login")}
            >
              <span>{user ? user.name[0].toUpperCase() : <UserRound />}</span>
              <strong className="truncate">{user?.name || "Guest user"}</strong>
              <MoreHorizontal />
            </button>
          </aside>
        </>
      )}
      <main>
        <header>
          {!open && (
            <Icon title="Open sidebar" onClick={() => sidebar(true)}>
              <PanelLeft />
            </Icon>
          )}
          <Sparkles className="accent" />
          <strong className="truncate">
            {thread.data?.pages[0]?.title || "AI Assistant"}
          </strong>
          <div className="ml-auto flex items-center gap-2">
            {messages.length > 0 && (
              <Icon
                title="Export loaded messages"
                onClick={() => {
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(
                    new Blob([
                      messages
                        .map((m) => "## " + m.role + "\n" + m.content)
                        .join("\n\n"),
                    ]),
                  );
                  a.download = "IntelliBot.md";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                }}
              >
                <Download />
              </Icon>
            )}
            <Icon title="Toggle theme" onClick={toggle}>
              {dark ? <Sun /> : <Moon />}
            </Icon>
            {!user && (
              <Button variant="outline" onClick={() => set("login")}>
                Sign in
              </Button>
            )}
          </div>
        </header>
        <div className="scroll">
          {issue && <p role="alert">{issue.message}</p>}
          {thread.isLoading ? (
            <p className="m-auto flex items-center gap-2">
              <Spinner /> Loading chat…
            </p>
          ) : !messages.length && !pending ? (
            <Welcome choose={choose} />
          ) : (
            <div className="thread">
              {thread.hasNextPage && (
                <Button variant="ghost" onClick={() => thread.fetchNextPage()}>
                  Earlier messages
                </Button>
              )}
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <div className="bubble" key={m.id}>
                    {m.content}
                  </div>
                ) : (
                  <article key={m.id}>
                    <strong>
                      <img width="30" src="/bot.svg" alt="" />
                      IntelliBot
                    </strong>
                    <Suspense fallback={m.content}>
                      <Answer content={m.content} />
                    </Suspense>
                    <Icon
                      title="Copy"
                      onClick={() =>
                        navigator.clipboard
                          .writeText(m.content)
                          .then(() => toast.success("Copied"))
                          .catch(report)
                      }
                    >
                      <Copy />
                    </Icon>
                    {"speechSynthesis" in window && (
                      <Icon
                        title="Read aloud or stop"
                        onClick={() =>
                          speechSynthesis.speaking
                            ? speechSynthesis.cancel()
                            : speechSynthesis.speak(
                                new SpeechSynthesisUtterance(m.content),
                              )
                        }
                      >
                        <Volume2 />
                      </Icon>
                    )}
                    {i === messages.length - 1 && (
                      <Icon
                        title="Regenerate"
                        disabled={busy}
                        onClick={() => send(messages[i - 1].content, true)}
                      >
                        <RefreshCw />
                      </Icon>
                    )}
                  </article>
                ),
              )}
              {pending && (
                <>
                  <div className="bubble">{pending}</div>
                  <article aria-live="polite">
                    {output || (
                      <span className="flex items-center gap-2">
                        <Spinner />
                        Thinking…
                      </span>
                    )}
                  </article>
                </>
              )}
              <div ref={bottom} />
            </div>
          )}
        </div>
        <footer>
          {error && (
            <div role="alert">
              {error}{" "}
              <button onClick={() => send(draft.trim(), retryRegen.current)}>
                Retry
              </button>
            </div>
          )}
          <div className="composer">
            <div className="flex flex-wrap gap-1">
              {docs.data?.map((d) => (
                <Button
                  key={d.id}
                  className="max-w-full"
                  disabled={busy}
                  variant="outline"
                  title="Delete document"
                  onClick={() =>
                    confirm("Delete " + d.name + "?") &&
                    update("documents/" + d.id, undefined, true)
                  }
                >
                  <FileText />
                  <span className="truncate">{d.name}</span>
                  <X />
                </Button>
              ))}
            </div>
            <textarea
              ref={input}
              rows={2}
              maxLength={8000}
              placeholder="Ask IntelliBot anything..."
              aria-label="Message"
              value={draft}
              onChange={(e) => {
                write(e.target.value);
                fail("");
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <div className="flex items-center gap-2">
              <input
                hidden
                ref={file}
                type="file"
                accept=".txt,.docx,.pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) upload(f);
                  e.target.value = "";
                }}
              />
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => (user ? file.current?.click() : set("login"))}
              >
                <Paperclip />
                {busy && !pending ? "Uploading…" : "Attach"}
              </Button>
              <div className="ml-auto" />
              {Speech && (
                <Icon
                  title="Voice input"
                  onClick={() => {
                    const r = new Speech();
                    r.onresult = (e) =>
                      choose(draft + e.results[0][0].transcript);
                    r.onerror = () => toast.error("Speech unavailable");
                    r.start();
                    toast("Listening…");
                  }}
                >
                  <Mic />
                </Icon>
              )}
              <Button
                className="send"
                disabled={!pending && (busy || !draft.trim())}
                aria-label={pending ? "Stop" : "Send"}
                onClick={() => (pending ? control.current?.abort() : send())}
              >
                {pending ? <Square /> : <ArrowUp />}
              </Button>
            </div>
          </div>
          <small>
            IntelliBot can make mistakes. Check important information.
          </small>
        </footer>
      </main>
      {menu && (
        <Modal close={() => edit(undefined)}>
          <h2>Conversation</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              update("conversations/" + menu.id, {
                title: new FormData(e.currentTarget).get("title"),
              });
            }}
          >
            <input
              name="title"
              defaultValue={menu.title}
              required
              maxLength={120}
            />
            <Button>
              <Pencil />
              Rename
            </Button>
          </form>
          <Button
            variant="ghost"
            onClick={() =>
              update("conversations/" + menu.id, { pinned: !menu.pinned })
            }
          >
            <Pin />
            {menu.pinned ? "Unpin" : "Pin"}
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              update("conversations/" + menu.id, { archived: !menu.archived })
            }
          >
            <Archive />
            {menu.archived ? "Restore" : "Archive"}
          </Button>
          <Button
            variant="ghost"
            className="text-red-500"
            onClick={() =>
              confirm("Delete this chat and its documents permanently?") &&
              update("conversations/" + menu.id, undefined, true)
            }
          >
            <Trash2 />
            Delete
          </Button>
        </Modal>
      )}
      {modal === "settings" ? (
        <Modal close={() => set("")}>
          <h2>Settings</h2>
          <Button variant="outline" onClick={toggle}>
            {dark ? <Sun /> : <Moon />}Use {dark ? "light" : "dark"} mode
          </Button>
          <p>Think smarter. Ask anything. Get intelligent answers.</p>
          <p>
            Messages and relevant document excerpts are sent to the configured
            AI provider.
          </p>
        </Modal>
      ) : (
        modal && (
          <Account
            mode={modal}
            set={set}
            user={user}
            done={(accountUser) => {
              client.setQueryData(["user"], accountUser);
              if (modal === "login") nav("/dashboard", { replace: true });
              set("");
              client.invalidateQueries();
              localStorage.accountChanged = Date.now();
              toast.success(
                modal === "login" ? "Welcome back!" : "Profile saved.",
              );
            }}
          />
        )
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>
  </BrowserRouter>,
);
