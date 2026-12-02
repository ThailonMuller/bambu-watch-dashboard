import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowRight, CalendarClock, CheckCircle2, Clock3, Download, Eye, EyeOff, GripVertical, Link2, LockKeyhole, Pencil, Plus, Printer, Sun, Moon, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useTheme } from "@/contexts/ThemeContext";
import { DEFAULT_SCHEDULE_COLUMN_WIDTHS, MIN_SCHEDULE_COLUMN_WIDTHS, SCHEDULE_COLUMN_WIDTHS_KEY, LEGACY_SCHEDULE_COLUMN_WIDTHS_KEY, SCHEDULE_TABLE_THEMES_KEY, fitScheduleColumnWidths, restoreScheduleColumnWidths, restoreScheduleTableThemes, type ScheduleTableThemes } from "@/lib/printSchedulePreferences";
import { calculateQueue, createSchedule, defaultStartAtForNewJob, formatDuration, formatDurationInput, formatElapsedDuration, formatRemainingTime, migratePrintSchedule, moveJob, parseDuration, SCHEDULE_STORAGE_KEY, selectCurrentPrint, toLocalDateTime, type PrintJob, type PrintSchedule as Schedule, type PrinterId, type PrinterQueue, type ScheduledPrintJob } from "../../../shared/printSchedule";

const SCHEDULE_COLUMN_NAMES = ["Ordem", "Nome do produto", "Duração", "Início", "Término", "Observação", "Ações"];

function readColumnWidths(): number[] {
  try {
    return restoreScheduleColumnWidths(localStorage.getItem(SCHEDULE_COLUMN_WIDTHS_KEY), localStorage.getItem(LEGACY_SCHEDULE_COLUMN_WIDTHS_KEY));
  } catch { return [...DEFAULT_SCHEDULE_COLUMN_WIDTHS]; }
}

function readTableThemes(): ScheduleTableThemes {
  try { return restoreScheduleTableThemes(localStorage.getItem(SCHEDULE_TABLE_THEMES_KEY)); }
  catch { return {}; }
}

function readSchedule(): { schedule: Schedule; error: string | null } {
  try {
    const saved = localStorage.getItem(SCHEDULE_STORAGE_KEY);
    if (!saved) return { schedule: createSchedule(), error: null };
    const parsed: unknown = JSON.parse(saved);
    const migrated = migratePrintSchedule(parsed);
    if (migrated) return { schedule: migrated, error: null };
    return { schedule: createSchedule(), error: "O cronograma salvo não pôde ser validado. Os dados antigos foram preservados; importe um backup válido para continuar." };
  } catch {
    return { schedule: createSchedule(), error: "Não foi possível ler o armazenamento local. Os dados anteriores não serão sobrescritos." };
  }
}

function DateCell({ timestamp }: { timestamp: number }) {
  const date = new Date(timestamp);
  const fullDate = date.toLocaleString("pt-BR", { dateStyle: "full", timeStyle: "short" });
  return <time className="schedule-date" dateTime={date.toISOString()} title={fullDate} aria-label={fullDate}><span className="schedule-weekday">{date.toLocaleDateString("pt-BR", { weekday: "long" }).replace("-feira", "")}</span><strong className="schedule-time">{date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</strong></time>;
}

function formatWeekdayTime(timestamp: number): string {
  const date = new Date(timestamp);
  const weekday = date.toLocaleDateString("pt-BR", { weekday: "long" }).replace("-feira", "");
  const capitalizedWeekday = weekday.charAt(0).toLocaleUpperCase("pt-BR") + weekday.slice(1);
  return `${capitalizedWeekday} · ${date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`;
}

type QueueWithSchedule = PrinterQueue & { scheduled: ScheduledPrintJob[] };

function getQueueProgress(queue: QueueWithSchedule, now: number) {
  const currentPrint = selectCurrentPrint(queue, queue.scheduled, now);
  const nextPrint = currentPrint ? null : queue.scheduled.filter(job => job.startAt > now).sort((first, second) => first.startAt - second.startAt)[0] ?? null;
  const currentRemainingMs = currentPrint ? currentPrint.endAt - now : null;
  const progressPercent = currentPrint ? Math.max(0, Math.min(100, ((now - currentPrint.startAt) / (currentPrint.endAt - currentPrint.startAt)) * 100)) : 0;
  const countdownLabel = currentPrint
    ? currentRemainingMs! > 0 ? `Faltam ${formatRemainingTime(currentRemainingMs!)}` : "Previsão ultrapassada"
    : nextPrint ? `Começa em ${formatRemainingTime(nextPrint.startAt - now)}` : queue.jobs.length ? "Fila finalizada" : "Sem impressões planejadas";
  const queueState: "active" | "upcoming" | "finished" | "empty" = currentPrint ? "active" : nextPrint ? "upcoming" : queue.jobs.length ? "finished" : "empty";
  return { currentPrint, nextPrint, currentRemainingMs, progressPercent, countdownLabel, queueState };
}

function downloadFile(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type JobForm = { id: string | null; printerId: string; productName: string; duration: string; notes: string; position: number; startAt: string };

export default function PrintSchedule() {
  const { theme: siteTheme } = useTheme();
  const [tableThemes, setTableThemes] = useState<ScheduleTableThemes>(readTableThemes);
  const [initial] = useState(readSchedule);
  const [schedule, setSchedule] = useState(initial.schedule);
  const [storageError, setStorageError] = useState(initial.error);
  const [lastSaved, setLastSaved] = useState<number | null>(null);
  const [filter, setFilter] = useState("all");
  const [showStatusDashboard, setShowStatusDashboard] = useState(false);
  const [form, setForm] = useState<JobForm | null>(null);
  const [formError, setFormError] = useState("");
  const [dragged, setDragged] = useState<{ jobId: string; printerId: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [backupToImport, setBackupToImport] = useState<Schedule | null>(null);
  const [columnWidths, setColumnWidths] = useState<number[]>(readColumnWidths);
  const [animatingJobId, setAnimatingJobId] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const importRef = useRef<HTMLInputElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const [tableViewportWidth, setTableViewportWidth] = useState(0);
  const renderedColumnWidths = useMemo(() => fitScheduleColumnWidths(columnWidths, tableViewportWidth), [columnWidths, tableViewportWidth]);
  const resizeRef = useRef<{ index: number; startX: number; startWidth: number; scale: number } | null>(null);
  const animationTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const observer = new ResizeObserver(([entry]) => setTableViewportWidth(Math.max(0, Math.floor(entry.contentRect.width) - 2)));
    observer.observe(view);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try { localStorage.setItem(SCHEDULE_COLUMN_WIDTHS_KEY, JSON.stringify(columnWidths)); } catch { /* Column sizing is a convenience preference. */ }
  }, [columnWidths]);

  useEffect(() => {
    try { localStorage.setItem(SCHEDULE_TABLE_THEMES_KEY, JSON.stringify(tableThemes)); } catch { /* Table themes are optional display preferences. */ }
  }, [tableThemes]);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const resize = resizeRef.current;
      if (!resize) return;
      const width = Math.max(MIN_SCHEDULE_COLUMN_WIDTHS[resize.index], Math.min(560, resize.startWidth + (event.clientX - resize.startX) / resize.scale));
      setColumnWidths(current => current.map((value, index) => index === resize.index ? width : value));
    };
    const finish = () => { resizeRef.current = null; document.body.classList.remove("schedule-column-resizing"); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.clearTimeout(animationTimerRef.current);
      document.body.classList.remove("schedule-column-resizing");
    };
  }, []);

  useEffect(() => {
    if (initial.error && storageError) return;
    try {
      localStorage.setItem(SCHEDULE_STORAGE_KEY, JSON.stringify(schedule));
      setLastSaved(Date.now());
      setStorageError(null);
    } catch {
      setStorageError("Não foi possível salvar neste navegador. Exporte um backup para não perder suas alterações.");
    }
  }, [schedule, initial.error]);

  useEffect(() => {
    const handler = (event: StorageEvent) => {
      if (event.key !== SCHEDULE_STORAGE_KEY || !event.newValue) return;
      try {
        const parsed: unknown = JSON.parse(event.newValue);
        const migrated = migratePrintSchedule(parsed);
        if (migrated) setSchedule(migrated);
      } catch { /* An invalid external write must not replace the current queue. */ }
    };
    window.addEventListener("storage", handler);
    return () => { window.removeEventListener("storage", handler); };
  }, []);

  const computed = useMemo(() => schedule.queues.map(queue => ({ ...queue, scheduled: calculateQueue(queue) })), [schedule]);
  const count = computed.reduce((sum, queue) => sum + queue.jobs.length, 0);
  const totalMinutes = computed.reduce((sum, queue) => sum + queue.jobs.reduce((acc, job) => acc + job.durationMinutes, 0), 0);
  const lastEnd = count ? Math.max(...computed.flatMap(queue => queue.scheduled.map(job => job.endAt))) : null;
  const formQueue = schedule.queues.find(queue => queue.printerId === form?.printerId);
  const positionCount = formQueue ? formQueue.jobs.filter(job => job.id !== form?.id).length + 1 : 1;
  const parsedDuration = form ? parseDuration(form.duration) : null;
  const formPreview = useMemo(() => {
    if (!form || !formQueue || parsedDuration == null || !form.startAt) return null;
    const startAt = new Date(form.startAt).getTime();
    if (!Number.isFinite(startAt) || startAt < 0) return null;
    return { startAt, endAt: startAt + parsedDuration * 60_000 };
  }, [form, formQueue, parsedDuration]);

  const openAdd = (printerId = filter === "all" ? "a1" : filter) => {
    const queue = schedule.queues.find(item => item.printerId === printerId)!;
    const startAt = defaultStartAtForNewJob(queue, Date.now());
    setForm({ id: null, printerId, productName: "", duration: "", notes: "", position: queue.jobs.length, startAt: toLocalDateTime(startAt) });
    setFormError("");
  };
  const openEdit = (queue: PrinterQueue, job: PrintJob, position: number) => {
    const startAt = calculateQueue(queue).find(item => item.id === job.id)?.startAt ?? Date.now();
    setForm({ id: job.id, printerId: queue.printerId, productName: job.productName, duration: formatDurationInput(job.durationMinutes), notes: job.notes, position, startAt: toLocalDateTime(startAt) });
    setFormError("");
  };
  const saveJob = () => {
    const requestedStartAt = form?.startAt ? new Date(form.startAt).getTime() : Number.NaN;
    if (!form || parsedDuration == null || !form.productName.trim() || !Number.isFinite(requestedStartAt) || requestedStartAt < 0) {
      setFormError("Informe o produto, um início válido e uma duração maior que zero. Use horas:minutos, como 12:45 ou 00:38, com minutos de 00 a 59.");
      return;
    }
    if (!formQueue) return;
    const originalQueue = form.id ? schedule.queues.find(queue => queue.jobs.some(item => item.id === form.id)) : undefined;
    const originalStartAt = originalQueue ? calculateQueue(originalQueue).find(item => item.id === form.id)?.startAt : undefined;
    const rememberStartAt = !form.id || originalQueue?.printerId !== form.printerId || originalStartAt !== requestedStartAt;
    const jobs = formQueue.jobs.filter(item => item.id !== form.id);
    const position = Math.max(0, Math.min(jobs.length, form.position));
    const job: PrintJob = { id: form.id ?? crypto.randomUUID(), productName: form.productName.trim(), durationMinutes: parsedDuration, notes: form.notes.trim(), startAt: requestedStartAt };
    setSchedule(current => {
      const transferred = form.id ? moveJob(current, form.id, form.printerId, position) : current;
      const queues = transferred.queues.map(queue => {
        const nextJobs = queue.jobs.filter(item => item.id !== form.id);
        if (queue.printerId === form.printerId) {
          nextJobs.splice(Math.max(0, Math.min(nextJobs.length, position)), 0, job);
          return { ...queue, ...(rememberStartAt ? { lastStartAt: requestedStartAt } : {}), jobs: nextJobs };
        }
        return { ...queue, jobs: nextJobs };
      });
      return { ...current, queues };
    });
    if (!form.id) {
      setAnimatingJobId(job.id);
      window.clearTimeout(animationTimerRef.current);
      animationTimerRef.current = window.setTimeout(() => setAnimatingJobId(null), 460);
    }
    toast.success(form.id ? "Impressão atualizada" : "Impressão adicionada", { description: "O início é individual; o término é calculado pela duração." });
    setForm(null);
  };
  const reorder = (jobId: string, printerId: string, position: number) => {
    setSchedule(current => moveJob(current, jobId, printerId, position));
    toast.success("Ordem atualizada", { description: "Os horários individuais das impressões foram preservados." });
  };
  const deleteJob = (queue: PrinterQueue, job: PrintJob, index: number) => {
    const restoreManualSelection = queue.currentJobId === job.id;
    setSchedule(current => ({ ...current, queues: current.queues.map(item => {
      if (item.printerId !== queue.printerId) return item;
      const jobs = item.jobs.filter(entry => entry.id !== job.id);
      if (item.currentJobId !== job.id) return { ...item, jobs };
      const nextQueue = { ...item, jobs };
      delete nextQueue.currentJobId;
      return nextQueue;
    }) }));
    toast.success("Impressão removida; horários das demais tarefas preservados.", { action: { label: "Desfazer", onClick: () => setSchedule(current => ({ ...current, queues: current.queues.map(item => {
      if (item.printerId !== queue.printerId || item.jobs.some(entry => entry.id === job.id)) return item;
      const jobs = [...item.jobs]; jobs.splice(Math.min(index, jobs.length), 0, job);
      return { ...item, jobs, ...(restoreManualSelection ? { currentJobId: job.id } : {}) };
    }) })) } });
  };
  const setCurrentPrint = (printerId: string, jobId: string, selected: boolean) => {
    setSchedule(current => ({ ...current, queues: current.queues.map(queue => queue.printerId === printerId ? { ...queue, currentJobId: selected ? jobId : null } : queue) }));
    toast.success(selected ? "Impressão atualizada" : "Impressão atual desmarcada");
  };
  const resumeAutomaticCurrentPrint = (printerId: string) => {
    setSchedule(current => ({ ...current, queues: current.queues.map(queue => {
      if (queue.printerId !== printerId) return queue;
      const automaticQueue = { ...queue };
      delete automaticQueue.currentJobId;
      return automaticQueue;
    }) }));
    toast.success("Detecção automática retomada");
  };
  const startColumnResize = (index: number, event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const renderedWidth = event.currentTarget.closest("th")?.getBoundingClientRect().width ?? columnWidths[index];
    resizeRef.current = { index, startX: event.clientX, startWidth: columnWidths[index], scale: renderedWidth / columnWidths[index] };
    document.body.classList.add("schedule-column-resizing");
  };
  const adjustColumnWidth = (index: number, delta: number) => {
    setColumnWidths(current => current.map((width, column) => column === index ? Math.max(MIN_SCHEDULE_COLUMN_WIDTHS[index], Math.min(560, width + delta)) : width));
  };
  const onDrop = (printerId: string, position: number, key: string) => {
    if (!dragged) return;
    const source = schedule.queues.find(queue => queue.printerId === dragged.printerId);
    const sourceIndex = source?.jobs.findIndex(job => job.id === dragged.jobId) ?? -1;
    const adjustedPosition = dragged.printerId === printerId && sourceIndex < position ? position - 1 : position;
    if (dragged.jobId !== key) reorder(dragged.jobId, printerId, adjustedPosition);
    setDragged(null); setDropTarget(null);
  };
  const importBackup = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 10_000_000) throw new Error("Arquivo muito grande.");
      const parsed: unknown = JSON.parse(await file.text());
      const migrated = migratePrintSchedule(parsed);
      if (!migrated) throw new Error("Backup inválido.");
      setBackupToImport(migrated);
    } catch { toast.error("O arquivo não é um backup válido do cronograma FR3D."); }
    if (importRef.current) importRef.current.value = "";
  };
  const exportCsv = () => {
    const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const rows = [["Impressora", "Ordem", "Produto", "Horas corridas", "Duração", "Início", "Término", "Observação"], ...computed.flatMap(queue => queue.scheduled.map(job => [queue.name, String(job.order), job.productName, String(job.durationMinutes / 60).replace(".", ","), formatDuration(job.durationMinutes), new Date(job.startAt).toLocaleString("pt-BR"), new Date(job.endAt).toLocaleString("pt-BR"), job.notes]))];
    downloadFile("\uFEFF" + rows.map(row => row.map(escape).join(";")).join("\r\n"), "cronograma-fr3d.csv", "text/csv;charset=utf-8");
  };

  return <div className="schedule-view" ref={viewRef}>
    <div className="section-heading schedule-heading"><div><p className="eyebrow">PLANEJAMENTO DA PRODUÇÃO</p><h2>Cronograma de impressão</h2><p>Uma fila por impressora. Cada impressão possui início próprio e término calculado pela duração.</p></div><Button onClick={() => openAdd()} disabled={!!initial.error && !!storageError}><Plus size={16} /> Nova impressão</Button></div>
    {storageError && <div className="schedule-alert" role="alert">{storageError}</div>}
    <section className="schedule-summary" aria-label="Resumo do cronograma">
      <div><span className="schedule-summary-icon"><Printer size={18} /></span><span><small>Filas independentes</small><strong>{schedule.queues.length} impressoras</strong></span></div>
      <div><span className="schedule-summary-icon"><CalendarClock size={18} /></span><span><small>Impressões planejadas</small><strong>{count} {count === 1 ? "impressão" : "impressões"}</strong></span></div>
      <div><span className="schedule-summary-icon"><Clock3 size={18} /></span><span><small>Tempo de máquina somado</small><strong>{formatDuration(totalMinutes, true)}</strong></span></div>
      <div><span className="schedule-summary-icon"><CheckCircle2 size={18} /></span><span><small>Última entrega prevista</small><strong className="schedule-summary-end">{lastEnd ? new Date(lastEnd).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "Nenhuma impressão"}</strong></span></div>
    </section>
    <div className="schedule-toolbar">
      <div className="schedule-filters" role="group" aria-label="Filtrar por impressora">{[{ id: "all", name: "Todas" }, ...schedule.queues.map(queue => ({ id: queue.printerId, name: queue.name }))].map(item => <button key={item.id} data-printer={item.id} aria-pressed={filter === item.id} className={filter === item.id ? "selected" : ""} onClick={() => setFilter(item.id)}>{item.name}<span>{item.id === "all" ? count : schedule.queues.find(queue => queue.printerId === item.id)?.jobs.length}</span></button>)}</div>
      <div className="schedule-tools">
        <button type="button" className="secondary-button schedule-view-toggle" aria-pressed={showStatusDashboard} aria-controls="schedule-visualization" onClick={() => setShowStatusDashboard(current => !current)}>{showStatusDashboard ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}{showStatusDashboard ? "Mostrar tarefas" : "Ocultar tarefas"}</button>
        <button className="secondary-button" disabled={!count} onClick={exportCsv}><Download size={14} /> CSV</button>
        <button className="secondary-button" onClick={() => downloadFile(JSON.stringify(schedule, null, 2), "cronograma-fr3d-backup.json", "application/json")}><Download size={14} /> Backup</button>
        <button className="secondary-button" onClick={() => importRef.current?.click()}><Upload size={14} /> Importar</button>
        <input ref={importRef} className="sr-only" type="file" accept=".json,application/json" aria-label="Importar backup do cronograma" onChange={event => void importBackup(event.target.files?.[0])} />
      </div>
    </div>
    <div id="schedule-visualization" className="schedule-visualization">
      {showStatusDashboard ? <section className="schedule-mini-dashboard" role="group" aria-label="Status das impressoras">
        {computed.map(queue => {
          const progress = getQueueProgress(queue, clockNow);
          const tableTheme = tableThemes[queue.printerId] ?? siteTheme;
          const lastCompletedPrint = progress.queueState === "finished" ? queue.scheduled.reduce<ScheduledPrintJob | null>((latest, job) => !latest || job.endAt > latest.endAt ? job : latest, null) : null;
          const dashboardPrint = progress.currentPrint ?? progress.nextPrint ?? lastCompletedPrint;
          const printStateLabel = progress.currentPrint ? "Impressão atual" : progress.nextPrint ? "Próxima impressão" : lastCompletedPrint ? "Última impressão" : null;
          const progressPercent = progress.currentPrint ? Math.round(progress.progressPercent) : progress.nextPrint ? 0 : lastCompletedPrint ? 100 : 0;
          return <div className={`schedule-mini-card schedule-queue-${queue.printerId}`} data-printer={queue.printerId} data-table-theme={tableTheme} data-queue-state={progress.queueState} key={queue.printerId}>
            <strong className="schedule-mini-card-name">{queue.name}</strong>
            {dashboardPrint && <div className="schedule-mini-print-info">
              <span className="schedule-mini-print-state">{printStateLabel}</span>
              <strong className="schedule-mini-print-title" title={dashboardPrint.productName}>{dashboardPrint.productName}</strong>
            </div>}
            <div className="schedule-mini-progress-track" role="progressbar" aria-label={dashboardPrint ? `Progresso de ${dashboardPrint.productName}` : `Progresso da fila ${queue.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent} aria-valuetext={`${progressPercent}% concluído · ${progress.countdownLabel}`}><span style={{ width: `${progressPercent}%` }} /></div>
            <div className="schedule-mini-progress-meta"><span className="schedule-mini-countdown">{progress.countdownLabel}</span><strong className="schedule-mini-percent">{progressPercent}%</strong></div>
          </div>;
        })}
      </section> : <>
    {computed.filter(queue => filter === "all" || queue.printerId === filter).map(queue => {
      const total = queue.jobs.reduce((sum, job) => sum + job.durationMinutes, 0);
      const disabled = !!initial.error && !!storageError;
      const printerId: PrinterId = queue.printerId;
      const tableTheme = tableThemes[printerId] ?? siteTheme;
      const { currentPrint, nextPrint, currentRemainingMs, progressPercent, countdownLabel, queueState } = getQueueProgress(queue, clockNow);
      return <section className={`schedule-queue schedule-queue-${queue.printerId}`} data-table-theme={tableTheme} data-queue-state={queueState} key={queue.printerId} aria-label={`Fila de impressão ${queue.name}`}>
        <div className="schedule-queue-heading"><div className="schedule-machine"><div className={`printer-mark printer-mark-${queue.printerId === "a1-rosa" ? "pink" : queue.printerId === "p1s" ? "violet" : "blue"}`}><Printer size={20} /></div><div><h3>{queue.name} <span>{queue.jobs.length} na fila</span></h3><p>Bambu Lab {queue.name} <span>·</span> {formatDuration(total, true)} de produção</p></div></div><div className="schedule-queue-actions"><button type="button" className="theme-toggle schedule-table-theme-toggle" onClick={() => setTableThemes(current => ({ ...current, [printerId]: tableTheme === "dark" ? "light" : "dark" }))} aria-label={`Ativar tema ${tableTheme === "dark" ? "claro" : "escuro"} na planilha ${queue.name}`} title={`Mudar somente esta planilha para tema ${tableTheme === "dark" ? "claro" : "escuro"}`}>{tableTheme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</button><button className="secondary-button" disabled={disabled} onClick={() => openAdd(queue.printerId)}><Plus size={14} /> Adicionar impressão</button></div></div>
        <div className="schedule-start-panel">
          <div className="schedule-current-progress">
            <div className="schedule-current-heading">
              <Clock3 size={18} aria-hidden="true" />
              <div>
                <strong>{currentPrint ? "Impressão atual" : nextPrint ? "Próxima impressão" : "Nenhuma impressão em andamento"}</strong>
                <small>{currentPrint?.productName ?? nextPrint?.productName ?? (queue.jobs.length ? "Fila finalizada" : "Fila vazia")}</small>
              </div>
              {queue.currentJobId !== undefined && <button type="button" className="schedule-current-auto" onClick={() => resumeAutomaticCurrentPrint(queue.printerId)} title="Voltar a identificar automaticamente pelo horário">Automático</button>}
            </div>
            <div className="schedule-progress-line">
              <div className="schedule-progress-track" role="progressbar" aria-label={`Progresso de ${currentPrint?.productName ?? nextPrint?.productName ?? `fila ${queue.name}`}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPercent)} aria-valuetext={countdownLabel}><span style={{ width: `${progressPercent}%` }} /></div>
              <strong className={currentPrint && currentRemainingMs! <= 0 ? "is-overdue" : ""}>{countdownLabel}</strong>
            </div>
          </div>
        </div>
        <div className="schedule-table-scroll" aria-label={`Tabela de impressões ${queue.name}`}>
          <table className="schedule-table" style={{ width: `max(100%, ${renderedColumnWidths.reduce((sum, width) => sum + width, 0)}px)` }}>
            <colgroup>{renderedColumnWidths.map((width, index) => <col key={index} style={{ width: `${width}px` }} />)}</colgroup>
            <thead>
              <tr>
                {SCHEDULE_COLUMN_NAMES.map((name, index) => (
                  <th scope="col" key={name}>
                    {name === "Ações" ? <span className="sr-only">Ações</span> : name}
                    {index < SCHEDULE_COLUMN_NAMES.length - 1 && (
                      <button
                        type="button"
                        className="schedule-column-resizer"
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={`Redimensionar coluna ${name}`}
                        aria-valuemin={MIN_SCHEDULE_COLUMN_WIDTHS[index]}
                        aria-valuemax={560}
                        aria-valuenow={Math.round(columnWidths[index])}
                        title="Arraste ou use as setas esquerda/direita para ajustar a largura"
                        onPointerDown={event => startColumnResize(index, event)}
                        onKeyDown={event => {
                          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                            event.preventDefault();
                            adjustColumnWidth(index, event.key === "ArrowLeft" ? -12 : 12);
                          }
                        }}
                      ><span aria-hidden="true" /></button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {queue.scheduled.map((job, index) => {
                const rowClassName = [
                  dragged?.jobId === job.id ? "is-dragging" : "",
                  dropTarget === job.id ? "is-drop-target" : "",
                  currentPrint?.id === job.id ? "is-current" : "",
                  animatingJobId === job.id ? "schedule-add-animation" : "",
                ].filter(Boolean).join(" ");
                return (
                  <tr
                    key={job.id}
                    className={rowClassName}
                    aria-current={currentPrint?.id === job.id ? "true" : undefined}
                    onDragOver={event => { if (!dragged || disabled) return; event.preventDefault(); setDropTarget(job.id); }}
                    onDrop={event => { event.preventDefault(); onDrop(queue.printerId, index, job.id); }}
                  >
                    <td><div className="schedule-order"><button className="schedule-grip" draggable={!disabled} aria-label={`Arrastar ${job.productName}`} title="Arraste para mudar a ordem ou transferir de impressora" onDragStart={event => { event.dataTransfer.setData("text/plain", job.id); event.dataTransfer.effectAllowed = "move"; setDragged({ jobId: job.id, printerId: queue.printerId }); }} onDragEnd={() => { setDragged(null); setDropTarget(null); }}><GripVertical size={18} /></button><b>{String(job.order).padStart(2, "0")}</b><span className="schedule-order-arrows"><button disabled={disabled || index === 0} onClick={() => reorder(job.id, queue.printerId, index - 1)} aria-label={`Mover ${job.productName} para cima`}><ArrowUp size={12} /></button><button disabled={disabled || index === queue.jobs.length - 1} onClick={() => reorder(job.id, queue.printerId, index + 1)} aria-label={`Mover ${job.productName} para baixo`}><ArrowDown size={12} /></button></span></div></td>
                    <td><div className="schedule-product"><strong>{job.productName}</strong><label className="schedule-current-checkbox" title="Confirmar qual impressão está ativa nesta máquina"><input type="checkbox" checked={currentPrint?.id === job.id} disabled={disabled} aria-label={`Impressão atual: ${job.productName}`} onChange={event => setCurrentPrint(queue.printerId, job.id, event.currentTarget.checked)} /><span>Atual</span></label></div></td>
                    <td><div className="schedule-duration"><strong>{formatElapsedDuration(job.durationMinutes)}</strong></div></td>
                    <td><button type="button" className="schedule-start-display" onClick={() => openEdit(queue, job, index)} aria-label={`Editar horário de início ${job.productName}`} disabled={disabled} title="Editar data, horário e detalhes da impressão"><DateCell timestamp={job.startAt} /></button></td>
                    <td><DateCell timestamp={job.endAt} /></td>
                    <td><p className="schedule-notes">{job.notes || <span>Sem observação</span>}</p></td>
                    <td><div className="schedule-row-actions"><button disabled={disabled} className="icon-button schedule-edit" onClick={() => openEdit(queue, job, index)} aria-label={`Editar ${job.productName}`} title="Editar impressão"><Pencil size={18} /></button><button disabled={disabled} className="icon-button schedule-delete" onClick={() => deleteJob(queue, job, index)} aria-label={`Remover ${job.productName}`} title="Remover impressão"><Trash2 size={18} /></button></div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className={`schedule-drop-end ${dropTarget === queue.printerId ? "is-drop-target" : ""}`} onDragOver={event => { if (!dragged || disabled) return; event.preventDefault(); setDropTarget(queue.printerId); }} onDrop={event => { event.preventDefault(); onDrop(queue.printerId, queue.jobs.length, queue.printerId); }}>{queue.jobs.length === 0 ? <div className="schedule-empty"><CalendarClock size={28} /><strong>Esta fila está livre</strong><p>Adicione a primeira impressão e defina o horário de início.</p><button className="text-action" disabled={disabled} onClick={() => openAdd(queue.printerId)}><Plus size={14} /> Planejar uma impressão</button></div> : <div className="schedule-queue-footer"><span><Link2 size={13} /> {dragged ? "Solte aqui para mover ao final desta fila" : "Horários individuais por impressão"}</span><span>Fim previsto <strong>{formatWeekdayTime(Math.max(...queue.scheduled.map(job => job.endAt)))}</strong></span></div>}</div>
      </section>;
    })}
    <div className="schedule-local-note"><LockKeyhole size={16} /><div><strong>{storageError ? "Armazenamento requer atenção" : lastSaved ? "Alterações salvas neste navegador" : "Controle local"}</strong><p>O cronograma é um planejamento manual; não inicia impressões nem altera a telemetria. Os dados ficam neste navegador, sem sincronização entre dispositivos. Exporte um backup para preservar suas filas.</p></div>{!storageError && <CheckCircle2 size={16} />}</div>
      </>}
    </div>
    <Dialog open={!!form} onOpenChange={open => { if (!open) setForm(null); }}>
      <DialogContent className={`schedule-dialog schedule-dialog-${form?.printerId ?? "a1"}`}>
        <DialogHeader>
          <DialogTitle>{form?.id ? "Editar impressão" : "Nova impressão"}</DialogTitle>
          <DialogDescription>Informe a data e o horário desta impressão. O início é independente; o término é calculado pela duração. Mudar a posição altera apenas a ordem exibida.</DialogDescription>
        </DialogHeader>
        {form && <form onSubmit={event => { event.preventDefault(); saveJob(); }} className="schedule-form">
          <div className="schedule-form-grid">
            <div>
              <Label htmlFor="schedule-printer">Impressora</Label>
              <select id="schedule-printer" value={form.printerId} onChange={event => {
                const printerId = event.target.value;
                const queue = schedule.queues.find(item => item.printerId === printerId)!;
                const position = queue.jobs.filter(job => job.id !== form.id).length;
                const startAt = form.id ? new Date(form.startAt).getTime() : defaultStartAtForNewJob(queue, Date.now());
                setForm({ ...form, printerId, position, startAt: toLocalDateTime(startAt) });
              }}>{schedule.queues.map(queue => <option value={queue.printerId} key={queue.printerId}>{queue.name}</option>)}</select>
            </div>
            <div>
              <Label htmlFor="schedule-position">Posição na fila</Label>
              <select id="schedule-position" value={form.position} onChange={event => {
                const position = Number(event.target.value);
                setForm({ ...form, position });
              }}>{Array.from({ length: positionCount }, (_, index) => <option key={index} value={index}>#{index + 1}{index === positionCount - 1 ? " · final da fila" : ""}</option>)}</select>
            </div>
          </div>
          <div>
            <Label htmlFor="schedule-product">Nome do produto</Label>
            <Input id="schedule-product" placeholder="Ex.: Vaso orgânico — lote 01" value={form.productName} maxLength={200} onChange={event => setForm({ ...form, productName: event.target.value })} autoFocus required />
          </div>
          <div className="schedule-form-start-field">
            <Label htmlFor="schedule-start-at">Horário de início (obrigatório)</Label>
            <Input id="schedule-start-at" type="datetime-local" value={form.startAt} onChange={event => setForm({ ...form, startAt: event.target.value })} required aria-describedby="schedule-start-at-hint" />
            <p id="schedule-start-at-hint" className="schedule-form-hint">{form.id ? "Horário original desta impressão; a troca de impressora e da posição o preserva. O término considera apenas esta duração." : "Pré-preenchido com o horário atual; se houver um início futuro já registrado nesta impressora, ele será lembrado. O término considera apenas esta duração."}</p>
          </div>
          <div>
            <Label htmlFor="schedule-duration">Duração · horas e minutos</Label>
            <div className="schedule-duration-input-wrap"><Clock3 size={16} aria-hidden="true" /><Input id="schedule-duration" type="text" inputMode="text" placeholder="12:45 ou 00:38" value={form.duration} maxLength={100} onChange={event => setForm({ ...form, duration: event.target.value })} onBlur={() => { if (parsedDuration != null) setForm({ ...form, duration: formatDurationInput(parsedDuration) }); }} required aria-invalid={!!form.duration.trim() && parsedDuration == null} aria-describedby="schedule-duration-hint" /><span aria-hidden="true">h:min</span></div>
            <p id="schedule-duration-hint" className="schedule-form-hint" role="status" aria-live="polite">{parsedDuration == null ? (form.duration.trim() ? "Duração inválida. Use HH:MM, com minutos de 00 a 59 e duração maior que zero." : "Digite horas:minutos. Ex.: 12:45 = 12 h 45 min; 00:38 = 38 min. Acima de 24 h: 28:00.") : `${formatElapsedDuration(parsedDuration)} de impressão · conversão automática`}</p>
          </div>
          <div>
            <Label htmlFor="schedule-notes">Observação <span className="schedule-optional">(opcional)</span></Label>
            <Textarea id="schedule-notes" placeholder="Cor, material, detalhes do lote ou orientações…" value={form.notes} maxLength={2000} onChange={event => setForm({ ...form, notes: event.target.value })} rows={3} />
          </div>
          {formPreview && <div className="schedule-preview"><div><span>Início informado</span><DateCell timestamp={formPreview.startAt} /></div><ArrowRight size={18} /><div><span>Término previsto</span><DateCell timestamp={formPreview.endAt} /></div></div>}
          {formError && <p className="schedule-form-error" role="alert">{formError}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => setForm(null)}>Cancelar</Button><Button type="submit"><CheckCircle2 size={15} /> {form.id ? "Salvar alterações" : "Adicionar à fila"}</Button></DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
    <Dialog open={!!backupToImport} onOpenChange={open => { if (!open) setBackupToImport(null); }}><DialogContent><DialogHeader><DialogTitle>Restaurar backup do cronograma?</DialogTitle><DialogDescription>As filas atuais serão substituídas pelas {backupToImport?.queues.reduce((sum, queue) => sum + queue.jobs.length, 0)} impressões do arquivo. Antes da restauração, um backup das filas atuais será baixado automaticamente.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setBackupToImport(null)}>Cancelar</Button><Button onClick={() => { if (!backupToImport) return; downloadFile(JSON.stringify(schedule, null, 2), "cronograma-fr3d-antes-da-restauracao.json", "application/json"); try { localStorage.setItem(SCHEDULE_STORAGE_KEY, JSON.stringify(backupToImport)); setStorageError(null); } catch { toast.error("Não foi possível salvar o backup neste navegador."); return; } setSchedule(backupToImport); setBackupToImport(null); toast.success("Backup restaurado e filas recalculadas."); }}>Restaurar backup</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
