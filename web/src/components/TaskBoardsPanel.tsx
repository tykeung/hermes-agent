/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Filter, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@nous-research/ui";
import {
  api,
  type DashboardTask,
  type DashboardTaskAssignee,
  type DashboardTaskStatus,
  type TaskBoard,
} from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const STATUSES: Array<{ id: DashboardTaskStatus; label: string; dot: string; description: string }> = [
  { id: "triage", label: "Triage", dot: "bg-violet-400", description: "Raw ideas to shape" },
  { id: "todo", label: "To Do", dot: "bg-slate-400", description: "Queued or dependency-bound" },
  { id: "ready", label: "Ready", dot: "bg-yellow-300", description: "Clear enough to assign" },
  { id: "in_progress", label: "In Progress", dot: "bg-emerald-400", description: "Claimed and moving" },
  { id: "blocked", label: "Blocked", dot: "bg-rose-400", description: "Needs input or unblock" },
  { id: "review", label: "Review", dot: "bg-sky-400", description: "Needs QA or approval" },
  { id: "completed", label: "Completed", dot: "bg-blue-400", description: "Shipped or closed" },
];

const ASSIGNEES: Array<{ id: DashboardTaskAssignee | "all"; label: string }> = [
  { id: "all", label: "All profiles" },
  { id: "unassigned", label: "Unassigned" },
  { id: "hermes", label: "Hermes Agent" },
  { id: "sub_agent", label: "Sub Agent" },
  { id: "tyler", label: "Tyler" },
];

const PRIORITIES = ["low", "normal", "high", "urgent"];

function assigneeLabel(value: string): string {
  return ASSIGNEES.find((item) => item.id === value)?.label ?? value;
}

function formatStatus(value: string): string {
  return STATUSES.find((status) => status.id === value)?.label ?? value.replace(/_/g, " ");
}

function taskCode(id: string): string {
  return `T_${id.replace(/^task_/, "").slice(0, 8).toUpperCase()}`;
}

function relativeTime(value: string): string {
  const ts = Date.parse(value);
  if (!Number.isFinite(ts)) return "just now";
  const seconds = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

interface QuickTaskFormProps {
  boardId: string;
  status: DashboardTaskStatus;
  onCreate: (payload: {
    board_id: string;
    title: string;
    status: DashboardTaskStatus;
    assignee: DashboardTaskAssignee;
    priority: string;
  }) => Promise<void>;
}

function QuickTaskForm({ boardId, status, onCreate }: QuickTaskFormProps) {
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState<DashboardTaskAssignee>("hermes");
  const [priority, setPriority] = useState("normal");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await onCreate({ board_id: boardId, title: title.trim(), status, assignee, priority });
      setTitle("");
      setAssignee("hermes");
      setPriority("normal");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-2">
      <Input
        placeholder={`Add to ${formatStatus(status)}…`}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") void submit();
        }}
      />
      <div className="grid grid-cols-[1fr_0.8fr_auto] gap-2">
        <select
          className="border border-border bg-background px-2 py-2 text-xs text-foreground"
          value={assignee}
          onChange={(event) => setAssignee(event.target.value as DashboardTaskAssignee)}
        >
          {ASSIGNEES.filter((item) => item.id !== "all").map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
        <select
          className="border border-border bg-background px-2 py-2 text-xs text-foreground"
          value={priority}
          onChange={(event) => setPriority(event.target.value)}
        >
          {PRIORITIES.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <Button size="sm" onClick={submit} disabled={saving} prefix={<Plus />}>
          Add
        </Button>
      </div>
    </div>
  );
}

interface TaskCardProps {
  task: DashboardTask;
  onUpdate: (taskId: string, updates: Partial<DashboardTask>) => Promise<void>;
  onDelete: (taskId: string) => Promise<void>;
}

function TaskCard({ task, onUpdate, onDelete }: TaskCardProps) {
  return (
    <article className={`border bg-background/70 p-3 ${task.priority === "urgent" || task.priority === "high" ? "border-rose-400/70" : "border-border"}`}>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="h-3 w-3 border border-foreground/70" />
        <span className="font-mono">{taskCode(task.id)}</span>
        <button
          className="ml-auto text-muted-foreground hover:text-destructive"
          title="Delete task"
          onClick={() => void onDelete(task.id)}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-3 text-sm font-medium uppercase tracking-wide text-foreground">{task.title}</div>
      {task.description ? <p className="mt-2 text-xs text-muted-foreground">{task.description}</p> : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <select
          className="border border-border bg-background px-2 py-2 text-xs text-foreground"
          value={task.assignee}
          onChange={(event) => void onUpdate(task.id, { assignee: event.target.value as DashboardTaskAssignee })}
        >
          {ASSIGNEES.filter((item) => item.id !== "all").map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
        <select
          className="border border-border bg-background px-2 py-2 text-xs text-foreground"
          value={task.status}
          onChange={(event) => void onUpdate(task.id, { status: event.target.value as DashboardTaskStatus })}
        >
          {STATUSES.map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}
        </select>
      </div>
      <div className="mt-3 flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
        <span>{assigneeLabel(task.assignee)}</span>
        <span className="border border-border px-1.5 py-0.5 text-primary">{task.priority}</span>
        <span className="ml-auto">{relativeTime(task.updated_at)}</span>
      </div>
    </article>
  );
}

interface TaskBoardsPanelProps {
  showToast: (message: string, type: "success" | "error") => void;
}

export function TaskBoardsPanel({ showToast }: TaskBoardsPanelProps) {
  const [boards, setBoards] = useState<TaskBoard[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState<string>("");
  const [tasks, setTasks] = useState<DashboardTask[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<DashboardTaskStatus | "all">("all");
  const [assigneeFilter, setAssigneeFilter] = useState<DashboardTaskAssignee | "all">("all");
  const [showArchived, setShowArchived] = useState(false);
  const [newBoardName, setNewBoardName] = useState("");

  const selectedBoard = boards.find((board) => board.id === selectedBoardId) ?? boards[0];

  const loadBoards = useCallback(async () => {
    const nextBoards = await api.getTaskBoards();
    setBoards(nextBoards);
    setSelectedBoardId((current) => current || nextBoards[0]?.id || "");
  }, []);

  const loadTasks = useCallback(async () => {
    const boardId = selectedBoard?.id;
    if (!boardId) return;
    const nextTasks = await api.getTaskBoardTasks(boardId, showArchived);
    setTasks(nextTasks);
  }, [selectedBoard?.id, showArchived]);

  const refresh = useCallback(async () => {
    try {
      await loadBoards();
      await loadTasks();
    } catch (error) {
      showToast(`Failed to refresh task boards: ${error}`, "error");
    }
  }, [loadBoards, loadTasks, showToast]);

  useEffect(() => {
    loadBoards().catch((error) => showToast(`Failed to load task boards: ${error}`, "error"));
  }, [loadBoards, showToast]);

  useEffect(() => {
    loadTasks().catch((error) => showToast(`Failed to load board tasks: ${error}`, "error"));
  }, [loadTasks, showToast]);

  const filteredTasks = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return tasks.filter((task) => {
      const matchesSearch = !needle || [task.title, task.description, task.status, task.assignee, task.priority]
        .join(" ")
        .toLowerCase()
        .includes(needle);
      const matchesStatus = statusFilter === "all" || task.status === statusFilter;
      const matchesAssignee = assigneeFilter === "all" || task.assignee === assigneeFilter;
      return matchesSearch && matchesStatus && matchesAssignee;
    });
  }, [assigneeFilter, search, statusFilter, tasks]);

  const stats = useMemo(() => ({
    total: tasks.filter((task) => !task.archived && task.status !== "archived").length,
    active: tasks.filter((task) => !task.archived && !["completed", "archived"].includes(task.status)).length,
    blocked: tasks.filter((task) => !task.archived && task.status === "blocked").length,
    completed: tasks.filter((task) => !task.archived && task.status === "completed").length,
  }), [tasks]);

  const createBoard = async () => {
    if (!newBoardName.trim()) return;
    try {
      const board = await api.createTaskBoard({ name: newBoardName.trim(), description: "Project-specific task board" });
      setBoards((current) => [board, ...current]);
      setSelectedBoardId(board.id);
      setTasks([]);
      setNewBoardName("");
      showToast(`Created board ${board.name}`, "success");
    } catch (error) {
      showToast(`Failed to create board: ${error}`, "error");
    }
  };

  const deleteBoard = async () => {
    if (!selectedBoard || boards.length <= 1) return;
    try {
      await api.deleteTaskBoard(selectedBoard.id);
      const remaining = boards.filter((board) => board.id !== selectedBoard.id);
      setBoards(remaining);
      setSelectedBoardId(remaining[0]?.id ?? "");
      setTasks([]);
      showToast(`Deleted board ${selectedBoard.name}`, "success");
    } catch (error) {
      showToast(`Failed to delete board: ${error}`, "error");
    }
  };

  const createTask = async (payload: Parameters<typeof api.createTaskBoardTask>[0]) => {
    try {
      const task = await api.createTaskBoardTask(payload);
      setTasks((current) => [task, ...current]);
      await loadBoards();
    } catch (error) {
      showToast(`Failed to create task: ${error}`, "error");
    }
  };

  const updateTask = async (taskId: string, updates: Partial<DashboardTask>) => {
    try {
      const task = await api.updateTaskBoardTask(taskId, updates);
      setTasks((current) => current.map((item) => (item.id === taskId ? task : item)));
      await loadBoards();
    } catch (error) {
      showToast(`Failed to update task: ${error}`, "error");
    }
  };

  const deleteTask = async (taskId: string) => {
    try {
      await api.deleteTaskBoardTask(taskId);
      setTasks((current) => current.filter((task) => task.id !== taskId));
      await loadBoards();
    } catch (error) {
      showToast(`Failed to delete task: ${error}`, "error");
    }
  };

  return (
    <Card className="overflow-hidden border-primary/25 bg-card/95">
      <CardHeader>
        <CardTitle className="flex flex-col gap-3 text-base xl:flex-row xl:items-center xl:justify-between">
          <span className="flex items-center gap-2"><Filter className="h-4 w-4" /> Project task boards</span>
          <span className="grid grid-cols-4 gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
            <span><strong className="block text-base text-foreground">{stats.total}</strong>total</span>
            <span><strong className="block text-base text-foreground">{stats.active}</strong>active</span>
            <span><strong className="block text-base text-foreground">{stats.blocked}</strong>blocked</span>
            <span><strong className="block text-base text-foreground">{stats.completed}</strong>done</span>
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="grid gap-3 rounded-lg border border-border bg-background/50 p-3 xl:grid-cols-[minmax(220px,0.8fr)_minmax(260px,1fr)_auto] xl:items-end">
          <div className="grid gap-2">
            <Label>Board</Label>
            <select
              className="border border-border bg-background px-3 py-2 text-sm text-foreground"
              value={selectedBoard?.id ?? ""}
              onChange={(event) => setSelectedBoardId(event.target.value)}
            >
              {boards.map((board) => (
                <option key={board.id} value={board.id}>{board.name} · {board.task_count}</option>
              ))}
            </select>
          </div>
          <div className="grid gap-2">
            <Label>New board</Label>
            <div className="flex gap-2">
              <Input
                placeholder="Project name…"
                value={newBoardName}
                onChange={(event) => setNewBoardName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void createBoard();
                }}
              />
              <Button onClick={createBoard} prefix={<Plus />}>New board</Button>
            </div>
          </div>
          <Button onClick={deleteBoard} disabled={boards.length <= 1} prefix={<Trash2 />}>
            Delete board
          </Button>
        </div>

        <div className="grid gap-3 rounded-lg border border-border bg-background/50 p-3 lg:grid-cols-[1fr_180px_180px_auto_auto] lg:items-end">
          <div className="grid gap-2">
            <Label>Search</Label>
            <Input placeholder="Filter cards…" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>Status</Label>
            <select className="border border-border bg-background px-3 py-2 text-sm text-foreground" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as DashboardTaskStatus | "all")}>
              <option value="all">All statuses</option>
              {STATUSES.map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}
            </select>
          </div>
          <div className="grid gap-2">
            <Label>Assignee</Label>
            <select className="border border-border bg-background px-3 py-2 text-sm text-foreground" value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value as DashboardTaskAssignee | "all")}>
              {ASSIGNEES.map((assignee) => <option key={assignee.id} value={assignee.id}>{assignee.label}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 pb-2 text-xs uppercase tracking-wide text-muted-foreground">
            <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
            Show archived
          </label>
          <Button onClick={() => void refresh()} prefix={<RefreshCw />}>Refresh</Button>
        </div>

        {selectedBoard ? <div className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Current project: {selectedBoard.name}</div> : null}

        <div className="grid gap-4 xl:grid-cols-3 2xl:grid-cols-4">
          {STATUSES.map((status) => {
            const columnTasks = filteredTasks.filter((task) => task.status === status.id);
            return (
              <section key={status.id} className="rounded-lg border border-border bg-background/40 p-3">
                <header className="mb-3 border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-full ${status.dot}`} />
                    <h3 className="text-sm font-semibold uppercase tracking-wide">{status.label}</h3>
                    <span className="ml-auto text-xs text-muted-foreground">{columnTasks.length}</span>
                  </div>
                  <p className="mt-2 text-[11px] uppercase tracking-wide text-muted-foreground">{status.description}</p>
                </header>
                {selectedBoard ? <QuickTaskForm boardId={selectedBoard.id} status={status.id} onCreate={createTask} /> : null}
                <div className="mt-3 grid gap-2">
                  {columnTasks.length === 0 ? (
                    <div className="grid min-h-20 place-items-center border border-dashed border-border text-xs uppercase tracking-widest text-muted-foreground">– no tasks –</div>
                  ) : (
                    columnTasks.map((task) => <TaskCard key={task.id} task={task} onUpdate={updateTask} onDelete={deleteTask} />)
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
