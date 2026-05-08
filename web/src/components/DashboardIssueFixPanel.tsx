import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { Bug, ExternalLink, Send, X } from "lucide-react";
import { Button, Spinner } from "@nous-research/ui";
import { api, type AutomationTask, type DashboardIssueConsoleEvent } from "@/lib/api";
import { cn } from "@/lib/utils";

const MAX_EVENTS = 20;

type ToastTone = "success" | "error" | "info";

interface InlineToast {
  message: string;
  tone: ToastTone;
}

function eventMessage(args: unknown[]): string {
  return args
    .map((arg) => {
      if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
      if (typeof arg === "string") return arg;
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    })
    .join(" ")
    .slice(0, 1000);
}

function pushLimited(
  setEvents: Dispatch<SetStateAction<DashboardIssueConsoleEvent[]>>,
  event: DashboardIssueConsoleEvent,
) {
  setEvents((current) => [...current, event].slice(-MAX_EVENTS));
}

export function DashboardIssueFixPanel() {
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [lastTask, setLastTask] = useState<AutomationTask | null>(null);
  const [toast, setToast] = useState<InlineToast | null>(null);
  const [consoleEvents, setConsoleEvents] = useState<DashboardIssueConsoleEvent[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const originalError = console.error;
    const originalWarn = console.warn;

    console.error = (...args: unknown[]) => {
      pushLimited(setConsoleEvents, {
        level: "error",
        message: eventMessage(args),
        timestamp: new Date().toISOString(),
      });
      originalError.apply(console, args);
    };

    console.warn = (...args: unknown[]) => {
      pushLimited(setConsoleEvents, {
        level: "warn",
        message: eventMessage(args),
        timestamp: new Date().toISOString(),
      });
      originalWarn.apply(console, args);
    };

    const onError = (event: ErrorEvent) => {
      pushLimited(setConsoleEvents, {
        level: "error",
        message: `${event.message}${event.filename ? ` at ${event.filename}:${event.lineno}` : ""}`,
        timestamp: new Date().toISOString(),
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      pushLimited(setConsoleEvents, {
        level: "error",
        message: event.reason instanceof Error ? `${event.reason.name}: ${event.reason.message}` : String(event.reason),
        timestamp: new Date().toISOString(),
      });
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);

    return () => {
      console.error = originalError;
      console.warn = originalWarn;
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      prevActive?.focus?.();
    };
  }, [open]);

  const route = `${window.location.pathname}${window.location.search}${window.location.hash}`;

  const showToast = (message: string, tone: ToastTone) => {
    setToast({ message, tone });
    window.setTimeout(() => setToast(null), 5000);
  };

  const handleSubmit = async () => {
    const trimmed = description.trim();
    if (!trimmed) {
      showToast("Describe what is wrong first.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const selectedText = window.getSelection()?.toString().slice(0, 1000) ?? "";
      const task = await api.createDashboardIssueFix({
        description: trimmed,
        route,
        page_title: document.title,
        user_agent: navigator.userAgent,
        selected_text: selectedText,
        console_events: consoleEvents,
      });
      setLastTask(task);
      setDescription("");
      setOpen(false);
      showToast(`Hermes fix task started: ${task.name}`, "success");
    } catch (error) {
      showToast(`Failed to start fix task: ${error}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="fixed bottom-4 right-4 z-[80] flex flex-col items-end gap-2">
        {toast && (
          <div
            role="status"
            className={cn(
              "max-w-xs border px-3 py-2 text-xs shadow-lg backdrop-blur-sm",
              toast.tone === "success" && "border-emerald-400/50 bg-emerald-950/80 text-emerald-100",
              toast.tone === "error" && "border-red-400/50 bg-red-950/80 text-red-100",
              toast.tone === "info" && "border-border bg-card/90 text-midground",
            )}
          >
            {toast.message}
          </div>
        )}

        {lastTask && !open && (
          <div className="w-72 border border-border bg-card/95 p-3 text-xs shadow-lg backdrop-blur-sm">
            <div className="mb-1 font-expanded text-[0.65rem] uppercase tracking-[0.12em] text-midground">
              Fix task {lastTask.status}
            </div>
            <div className="truncate text-muted-foreground">{lastTask.name}</div>
            <a
              href="/automation"
              className="mt-2 inline-flex items-center gap-1 text-primary hover:underline"
            >
              Open Automation <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        <Button
          type="button"
          onClick={() => setOpen(true)}
          className="gap-2 shadow-lg"
          aria-label="Report dashboard issue and ask Hermes to fix it"
        >
          <Bug className="h-4 w-4" />
          Fix This
        </Button>
      </div>

      {open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-issue-fix-title"
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={(event) => {
              if (event.target === event.currentTarget && !submitting) setOpen(false);
            }}
          >
            <div className="w-full max-w-2xl border border-border bg-card shadow-2xl">
              <div className="flex items-start justify-between gap-3 border-b border-border p-4">
                <div>
                  <h2
                    id="dashboard-issue-fix-title"
                    className="font-expanded text-sm font-bold uppercase tracking-[0.1em] text-midground"
                  >
                    Report dashboard issue
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Tell Hermes what is broken on this tab. The current route, selected text,
                    and recent console warnings/errors will be attached automatically.
                  </p>
                </div>
                <Button
                  ghost
                  size="icon"
                  type="button"
                  disabled={submitting}
                  onClick={() => setOpen(false)}
                  aria-label="Close issue fixer"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="space-y-4 p-4">
                <div className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-[7rem_1fr]">
                  <span className="uppercase tracking-[0.12em]">Route</span>
                  <code className="truncate text-midground">{route}</code>
                  <span className="uppercase tracking-[0.12em]">Console</span>
                  <span>{consoleEvents.length} captured warning/error events</span>
                </div>

                <label className="flex flex-col gap-2">
                  <span className="font-expanded text-xs uppercase tracking-[0.1em] text-midground">
                    What is wrong?
                  </span>
                  <textarea
                    ref={textareaRef}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Example: The save button says success, but the setting resets after refresh."
                    rows={7}
                    className="min-h-36 w-full resize-y border border-border bg-background px-3 py-2 font-mono text-sm text-midground outline-none focus:border-primary"
                  />
                </label>

                <div className="rounded border border-border/70 bg-background/60 p-3 text-xs text-muted-foreground">
                  Hermes will start a background automation task in the Hermes source checkout,
                  write logs under Hermes home, and show the run in the Automation tab.
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-border p-3">
                <Button
                  outlined
                  type="button"
                  disabled={submitting}
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="button" disabled={submitting} onClick={handleSubmit} className="gap-2">
                  {submitting ? <Spinner className="text-sm" /> : <Send className="h-4 w-4" />}
                  Send to Hermes
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
