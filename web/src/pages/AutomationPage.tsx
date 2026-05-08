/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bot, Clock, FileText, Play, RefreshCw, Terminal, Zap } from "lucide-react";
import { Badge, Button, H2, Spinner } from "@nous-research/ui";
import { api, type AutomationTask, type CronJob } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TaskBoardsPanel } from "@/components/TaskBoardsPanel";
import { Toast } from "@/components/Toast";
import { useToast } from "@/hooks/useToast";

function formatTime(value?: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}

function statusTone(status: string): "success" | "warning" | "destructive" {
  if (status === "completed") return "success";
  if (status === "failed") return "destructive";
  return "warning";
}

export default function AutomationPage() {
  const [tasks, setTasks] = useState<AutomationTask[]>([]);
  const [jobs, setJobs] = useState<CronJob[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [name, setName] = useState("");
  const [workdir, setWorkdir] = useState("");
  const [prompt, setPrompt] = useState("");
  const { toast, showToast } = useToast();

  const selectedTask = useMemo(
    () => tasks.find((task) => task.id === selectedTaskId) ?? tasks[0] ?? null,
    [selectedTaskId, tasks],
  );

  const loadTasks = useCallback(async () => {
    const nextTasks = await api.getAutomationTasks();
    setTasks(nextTasks);
    if (!selectedTaskId && nextTasks.length > 0) {
      setSelectedTaskId(nextTasks[0].id);
    }
  }, [selectedTaskId]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [nextTasks, nextJobs] = await Promise.all([
        api.getAutomationTasks(),
        api.getCronJobs(),
      ]);
      setTasks(nextTasks);
      setJobs(nextJobs);
      if (!selectedTaskId && nextTasks.length > 0) {
        setSelectedTaskId(nextTasks[0].id);
      }
    } catch (e) {
      showToast(`Failed to load automation dashboard: ${e}`, "error");
    } finally {
      setLoading(false);
    }
  }, [selectedTaskId, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      loadTasks().catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadTasks]);

  useEffect(() => {
    if (!selectedTask) {
      setLogLines([]);
      return;
    }
    api
      .getAutomationTaskLog(selectedTask.id, 300)
      .then((result) => setLogLines(result.lines))
      .catch(() => setLogLines([]));
  }, [selectedTask]);

  const handleRun = async () => {
    if (!prompt.trim()) {
      showToast("Prompt is required", "error");
      return;
    }
    setRunning(true);
    try {
      const task = await api.createAutomationTask({
        prompt: prompt.trim(),
        name: name.trim() || undefined,
        workdir: workdir.trim() || undefined,
      });
      showToast(`Started ${task.name}`, "success");
      setPrompt("");
      setName("");
      setSelectedTaskId(task.id);
      await loadTasks();
    } catch (e) {
      showToast(`Failed to start task: ${e}`, "error");
    } finally {
      setRunning(false);
    }
  };

  const handleCreateScheduled = async () => {
    if (!prompt.trim()) {
      showToast("Prompt is required", "error");
      return;
    }
    try {
      await api.createCronJob({
        prompt: prompt.trim(),
        schedule: "every 4h",
        name: name.trim() || "Dashboard automation",
        deliver: "local",
      });
      showToast("Created a recurring every-4-hours automation job", "success");
      const nextJobs = await api.getCronJobs();
      setJobs(nextJobs);
    } catch (e) {
      showToast(`Failed to schedule task: ${e}`, "error");
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner className="text-2xl text-primary" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Toast toast={toast} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Bot className="h-4 w-4" />
            Automation command center
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="automation-name">Task name</Label>
                <Input
                  id="automation-name"
                  placeholder="Research market catalysts"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="automation-workdir">Working directory (optional)</Label>
                <Input
                  id="automation-workdir"
                  placeholder="/Users/openclaw/swing-trade-broker"
                  value={workdir}
                  onChange={(e) => setWorkdir(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="automation-prompt">What should Hermes do?</Label>
              <textarea
                id="automation-prompt"
                className="flex min-h-[130px] w-full border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                placeholder="Run the scanner smoke test, summarize failures, and propose the next fix."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button onClick={handleRun} disabled={running} prefix={<Play />}>
                {running ? "Starting…" : "Run now"}
              </Button>
              <Button onClick={handleCreateScheduled} prefix={<Clock />}>
                Schedule every 4h
              </Button>
              <Button onClick={loadAll} prefix={<RefreshCw />}>
                Refresh
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <TaskBoardsPanel showToast={showToast} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.8fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Zap className="h-4 w-4" />
              Dashboard-launched tasks ({tasks.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {tasks.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                No dashboard tasks yet. Use “Run now” above to launch one.
              </div>
            ) : (
              tasks.map((task) => (
                <button
                  key={task.id}
                  className={`border p-3 text-left transition hover:bg-accent ${
                    selectedTask?.id === task.id ? "border-primary bg-accent" : "border-border"
                  }`}
                  onClick={() => setSelectedTaskId(task.id)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium">{task.name}</div>
                      <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                        {task.prompt}
                      </div>
                    </div>
                    <Badge tone={statusTone(task.status)}>{task.status}</Badge>
                  </div>
                  <div className="mt-3 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                    <span>Started: {formatTime(task.created_at)}</span>
                    <span>PID: {task.pid ?? "—"}</span>
                    <span>Exit: {task.exit_code ?? "—"}</span>
                    <span className="truncate">Dir: {task.workdir}</span>
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Terminal className="h-4 w-4" />
              Task log
            </CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="max-h-[520px] overflow-auto whitespace-pre-wrap bg-black p-3 font-mono text-xs text-green-200">
              {selectedTask ? logLines.join("\n") || "No log output yet." : "Select a task to view logs."}
            </pre>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4" />
            Scheduled automations ({jobs.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <div className="py-6 text-sm text-muted-foreground">
              No scheduled jobs yet. Use the Cron page for full scheduling controls.
            </div>
          ) : (
            <div className="grid gap-2 md:grid-cols-2">
              {jobs.slice(0, 6).map((job) => (
                <div key={job.id} className="border border-border p-3">
                  <div className="flex items-center justify-between gap-3">
                    <H2 variant="sm">{job.name || job.prompt.slice(0, 48)}</H2>
                    <Badge tone={job.enabled ? "success" : "warning"}>{job.state}</Badge>
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">
                    {job.schedule_display} · next {formatTime(job.next_run_at)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
