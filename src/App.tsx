import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown,
  CalendarClock, Check, CheckCheck, ChevronRight, Clock3,
  FileText, History, Star, Folder, FolderPlus, Plus, Search, Sprout, Trash2, X,
  Pill, Sun, House, Bell, CheckCircle2, Pencil
} from 'lucide-react';
import {
  deleteNote, getActivities, getNotes, saveActivity, saveNote,
  getNoteGroups, saveNoteGroup, deleteNoteGroup,
  type NoteGroup,
  getMedications, saveMedication, deleteMedication, getDoseEvents, saveDoseEvent, deleteDoseEvent,
  getTodayItems, saveTodayItem, deleteTodayItem,
  type Activity, type Note, type Medication, type DoseEvent, type TodayItem, exportBackup, parseBackup, restoreBackup } from './storage';

type Tab = 'today' | 'medication' | 'notes' | 'history';
const tabs: { id: Tab; label: string; icon: typeof Sun }[] = [
  { id: 'today', label: 'Trang chủ', icon: House },
  { id: 'medication', label: 'Thuốc', icon: Pill },
  { id: 'notes', label: 'Ghi chú', icon: FileText },
  { id: 'history', label: 'Lịch sử', icon: History }
];

const makeId = () => crypto.randomUUID();
const dateLabel = (value: string) => new Intl.DateTimeFormat('vi-VN', {
  day: 'numeric', month: 'long', year: 'numeric'
}).format(new Date(value));
const timeLabel = (value: string) => new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit', minute: '2-digit'
}).format(new Date(value));
const localDateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const toLocalInput = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};



const getMedicationSlotsForToday = (medication: Medication, today: string) => {
  const reminderIsToday = Boolean(
    medication.reminderAt && localDateKey(new Date(medication.reminderAt)) === today
  );
  const oneTimeSlot = reminderIsToday
    ? new Date(medication.reminderAt!).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : undefined;
  const slots = [...(medication.times ?? []), ...(oneTimeSlot ? [oneTimeSlot] : [])];
  return [...new Set(slots)].filter(slotTime =>
    !medication.hiddenTodayKeys?.includes(today + ':' + (slotTime || 'unscheduled'))
  );
};

// Lowercase without Vietnamese accents, so "dien thoai" finds "điện thoại".
const foldText = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

export default function App() {
  const [tab, setTab] = useState<Tab>('today');
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteGroups, setNoteGroups] = useState<NoteGroup[]>([]);
  const [selectedNoteGroup, setSelectedNoteGroup] = useState("Tất cả");
  const [draftNoteGroup, setDraftNoteGroup] = useState("Chưa phân nhóm");
  const [activities, setActivities] = useState<Activity[]>([]);
  const [content, setContent] = useState('');
  const [reminderAt, setReminderAt] = useState('');
  const [showReminder, setShowReminder] = useState(false);
  const [showMedicationDetails, setShowMedicationDetails] = useState(false);
  const [showOverdue, setShowOverdue] = useState(false);
  const [editList, setEditList] = useState(false);
  const [clock, setClock] = useState(() => new Date().toTimeString().slice(0, 5));
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [draftPinned, setDraftPinned] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [uncheckPrompt, setUncheckPrompt] = useState<{ title: string; content: string; confirmLabel?: string; cancelLabel?: string; run: () => Promise<void> } | null>(null);
  const [showCompletionTime, setShowCompletionTime] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [doseEvents, setDoseEvents] = useState<DoseEvent[]>([]);
  const [todayItems, setTodayItems] = useState<TodayItem[]>([]);
  const [todayItemDraft, setTodayItemDraft] = useState("");
  const [todayItemRepeatDaily, setTodayItemRepeatDaily] = useState(false);
  const [editingTodayItemId, setEditingTodayItemId] = useState<string | null>(null);
  const [showTodayItemEditor, setShowTodayItemEditor] = useState(false);
  const [completionTarget, setCompletionTarget] = useState<{ kind: "note" | "todayItem"; id: string } | null>(null);
  const [completionTimeDraft, setCompletionTimeDraft] = useState("");
  const [completionTimeUnknown, setCompletionTimeUnknown] = useState(false);
  const todayItemInputRef = useRef<HTMLInputElement>(null);
  const [showMedicationForm, setShowMedicationForm] = useState(false);
  const [editingMedicationId, setEditingMedicationId] = useState<string | null>(null);
  const [medicationName, setMedicationName] = useState('');
  const [medicationDosage, setMedicationDosage] = useState('');
  const [medicationReminderAt, setMedicationReminderAt] = useState('');
  const [medicationTimes, setMedicationTimes] = useState<string[]>(['']);
  const [editingTakenAtId, setEditingTakenAtId] = useState<string | null>(null);
  const [takenAtDraft, setTakenAtDraft] = useState('');
  const [medicationInstructions, setMedicationInstructions] = useState('');
  const [savingMedication, setSavingMedication] = useState(false);
  const captureInputRef = useRef<HTMLTextAreaElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    const [storedNotes, storedActivities, storedMedications, storedDoseEvents, storedNoteGroups] = await Promise.all([
      getNotes(), getActivities(), getMedications(), getDoseEvents(), getNoteGroups()
    ]);
    let storedTodayItems = await getTodayItems();
    const todayKey = localDateKey(new Date());
    const recurringTemplates = storedTodayItems.filter(item =>
      item.repeatDaily &&
      !item.recurringFromId &&
      item.dateKey <= todayKey &&
      !item.skippedDateKeys?.includes(todayKey)
    );
    for (const template of recurringTemplates) {
      const existsToday = storedTodayItems.some(item => item.recurringFromId === template.id && item.dateKey === todayKey);
      if (template.dateKey !== todayKey && !existsToday) {
        const occurrence: TodayItem = {
          id: template.id + ':daily:' + todayKey, content: template.content, dateKey: todayKey,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          recurringFromId: template.id
        };
        await saveTodayItem(occurrence);
        storedTodayItems = [...storedTodayItems, occurrence];
      }
    }
    setNotes(storedNotes);
    setNoteGroups(storedNoteGroups);
    setActivities(storedActivities);
    setMedications(storedMedications);
    setDoseEvents(storedDoseEvents);
    setTodayItems(storedTodayItems);
  };

  useEffect(() => {
    const handleUpdateAvailable = () => setUpdateAvailable(true);
    window.addEventListener('dailynote:update-ready', handleUpdateAvailable);
    return () => window.removeEventListener('dailynote:update-ready', handleUpdateAvailable);
  }, []);

  useEffect(() => {
    const syncToday = () => {
      if (document.visibilityState === 'visible') {
        void refresh().catch(() => notify('Không thể đọc dữ liệu trên thiết bị này.'));
      }
    };
    void refresh().catch(() => notify('Không thể đọc dữ liệu trên thiết bị này.'));
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', syncToday);
    return () => {
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', syncToday);
    };
  }, []);

  useEffect(() => {
    const target = tab === 'medication' && editingMedicationId ? '.medication-form'
      : tab === 'today' && editingTodayItemId ? '.today-item-editor' : null;
    if (target) requestAnimationFrame(() => document.querySelector(target)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [tab, editingMedicationId, editingTodayItemId]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date().toTimeString().slice(0, 5)), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (showTodayItemEditor) todayItemInputRef.current?.focus();
  }, [showTodayItemEditor]);

  useEffect(() => {
    const handleSearchShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setTab('notes');
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    };
    window.addEventListener('keydown', handleSearchShortcut);
    return () => window.removeEventListener('keydown', handleSearchShortcut);
  }, []);

  const today = localDateKey(new Date());
  // Today's list follows the reminder date. A finished note stays for the rest of the day so it can be unticked.
  const todaysReminders = useMemo(() => notes.filter(n => {
    if (n.hiddenTodayKeys?.includes(today)) return false;
    const reminderDay = n.reminderAt ? localDateKey(new Date(n.reminderAt)) : undefined;
    const doneAt = n.confirmedAt || n.completedAt;
    if (reminderDay === today) return true;
    if (doneAt) return localDateKey(new Date(doneAt)) === today && (reminderDay ? reminderDay < today : Boolean(n.todayChecklist));
    return !reminderDay && Boolean(n.todayChecklist);
  }), [notes, today]);
  const overdueNotes = notes.filter(n => !n.completedAt && !n.confirmedAt && n.reminderAt && localDateKey(new Date(n.reminderAt)) < today);
  const pendingReminderCount = todaysReminders.filter(n => !n.completedAt && !n.confirmedAt).length;
  const medicationsForToday = useMemo(
    () => medications.filter(item => item.active && getMedicationSlotsForToday(item, today).length > 0),
    [medications, today]
  );
  const filtered = useMemo(() => notes.filter(n =>
    foldText(n.content).includes(foldText(query)) &&
    (selectedNoteGroup === "Tất cả" || (selectedNoteGroup === "Chưa phân nhóm" ? !n.group : n.group === selectedNoteGroup))
  ), [notes, query, selectedNoteGroup]);
  const importantNotes = notes.filter(n => n.pinned);
  const visibleNoteGroups = ["Chưa phân nhóm", "Cá nhân", "Gia đình", "Công việc", ...noteGroups.map(group => group.name)]
    .filter((name, index, items) => items.indexOf(name) === index);

  const clearToastTimer = () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = null;
  };

  const notify = (message: string) => {
    clearToastTimer();
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 4000);
  };

  const record = async (note: Note, action: Activity['action']) => {
    const activity: Activity = {
      id: makeId(), noteId: note.id, action, content: note.content, at: new Date().toISOString()
    };
    await saveActivity(activity);
    setActivities(items => [activity, ...items]);
    return activity.id;
  };

  const addNote = async () => {
    const value = content.trim();
    if (!value || busy) return;
    setBusy(true);
    const old = editingId ? notes.find(n => n.id === editingId) : undefined;
    const now = new Date().toISOString();
    const note: Note = {
      id: old?.id ?? makeId(), content: value,
      createdAt: old?.createdAt ?? now, updatedAt: now,
      reminderAt: reminderAt ? new Date(reminderAt).toISOString() : undefined,
      todayChecklist: old?.todayChecklist ?? false,
      // A new date cancels an earlier "hide from today".
      hiddenTodayKeys: toLocalInput(old?.reminderAt) === reminderAt ? old?.hiddenTodayKeys : undefined,
      pinned: draftPinned, completedAt: old?.completedAt, confirmedAt: old?.confirmedAt,
      group: draftNoteGroup === "Chưa phân nhóm" ? undefined : draftNoteGroup
    };
    try {
      await saveNote(note);
      await record(note, old ? 'edited' : 'created');
      await refresh();
      setContent('');
      setReminderAt('');
      setShowReminder(false);
      setDraftPinned(false);
      setEditingId(null);
      setDraftNoteGroup("Chưa phân nhóm");
      const saved = old ? 'Đã cập nhật' : 'Đã lưu';
      const day = note.reminderAt ? localDateKey(new Date(note.reminderAt)) : undefined;
      const todayKey = localDateKey(new Date());
      notify(!day ? saved + ' ghi chú'
        : day === todayKey ? saved + '. Đã có ở Trang chủ hôm nay'
        : day > todayKey ? saved + '. Sẽ hiện ở Trang chủ ngày ' + new Date(note.reminderAt!).toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric' })
        : saved + '. Ngày này đã qua');
    } catch {
      notify('Chưa lưu được. Vui lòng thử lại.');
    } finally { setBusy(false); }
  };

  const startEdit = (note: Note) => {
    setEditingId(note.id);
    setContent(note.content);
    setReminderAt(toLocalInput(note.reminderAt));
    setShowReminder(Boolean(note.reminderAt));
    setDraftPinned(note.pinned);
    setDraftNoteGroup(note.group || "Chưa phân nhóm");
    setTab('notes');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEdit = () => {
    setEditingId(null); setContent(''); setReminderAt(''); setShowReminder(false); setDraftPinned(false); setDraftNoteGroup("Chưa phân nhóm");
  };

  const saveTodayChecklistItem = async () => {
    const value = todayItemDraft.trim();
    if (!value) return;
    const old = editingTodayItemId ? todayItems.find(item => item.id === editingTodayItemId) : undefined;
    const template = old?.recurringFromId ? todayItems.find(item => item.id === old.recurringFromId) : old;
    const now = new Date().toISOString();
    const item: TodayItem = { id: old?.id ?? makeId(), content: value, dateKey: old?.dateKey ?? today, createdAt: old?.createdAt ?? now, updatedAt: now, completedAt: old?.completedAt, confirmedAt: old?.confirmedAt, recurringFromId: old?.recurringFromId, skippedDateKeys: old?.skippedDateKeys };
    try {
      if (template && old?.recurringFromId) {
        await saveTodayItem({ ...template, content: value, repeatDaily: todayItemRepeatDaily, updatedAt: now });
        await saveTodayItem(item);
      } else {
        await saveTodayItem({ ...item, repeatDaily: todayItemRepeatDaily });
      }
      await refresh();
      setTodayItemDraft("");
      setTodayItemRepeatDaily(false);
      setEditingTodayItemId(null);
      setShowTodayItemEditor(false);
      notify(old ? "Đã cập nhật việc hôm nay" : "Đã thêm vào danh sách hôm nay");
    } catch { notify("Chưa lưu được việc này."); }
  };

  const completeTodayItem = async (item: TodayItem) => {
    if (item.completedAt || item.confirmedAt) {
      setUncheckPrompt({ title: 'Bỏ đánh dấu đã xong?', content: item.content, run: async () => {
        try {
          await saveTodayItem({ ...item, completedAt: undefined, confirmedAt: undefined, updatedAt: new Date().toISOString() });
          await refresh();
          notify('Đã bỏ đánh dấu');
        } catch { notify('Chưa cập nhật được việc này.'); }
      } });
      return;
    }
    setCompletionTarget({ kind: "todayItem", id: item.id });
    setCompletionTimeDraft(toLocalInput(new Date().toISOString()));
    setCompletionTimeUnknown(false);
    setShowCompletionTime(false);
  };

  const removeTodayItem = async (item: TodayItem) => {
    const isRecurringTemplate = Boolean(item.repeatDaily && !item.recurringFromId);
    const recurringTemplate = item.recurringFromId
      ? todayItems.find(entry => entry.id === item.recurringFromId)
      : undefined;
    const message = isRecurringTemplate
      ? "Xoá việc lặp hằng ngày? Việc này sẽ không tự xuất hiện vào những ngày sau. Lịch sử cũ vẫn được giữ."
      : recurringTemplate
        ? "Ẩn việc lặp này trong hôm nay? Việc sẽ tiếp tục xuất hiện từ ngày mai."
        : "Xoá việc này khỏi danh sách hôm nay?";
    setUncheckPrompt({ title: recurringTemplate ? "Ẩn việc lặp trong hôm nay?" : "Xoá việc này?", content: message, confirmLabel: 'Đồng ý', cancelLabel: 'Không xoá', run: async () => {
      try {
        if (recurringTemplate) {
          const skippedDateKeys = [...new Set([...(recurringTemplate.skippedDateKeys ?? []), item.dateKey])];
          await saveTodayItem({ ...recurringTemplate, skippedDateKeys, updatedAt: new Date().toISOString() });
        }
        await deleteTodayItem(item.id);
        await refresh();
        notify(recurringTemplate ? "Đã ẩn việc lặp trong hôm nay" : "Đã xoá việc hôm nay");
      } catch {
        notify("Chưa xoá được việc này.");
      }
    } });
  };

  const saveBackupFile = async () => {
    try {
      const name = 'dailynote-sao-luu-' + today + '.json';
      const file = new File([JSON.stringify(await exportBackup())], name, { type: 'application/json' });
      // The share sheet is the reliable way to save a file from an installed app on a phone.
      if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(file);
        link.download = name;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
      notify('Đã tạo file sao lưu');
    } catch (error) {
      if ((error as Error).name !== 'AbortError') notify('Chưa sao lưu được. Vui lòng thử lại.');
    }
  };

  const chooseBackupFile = async (file: File) => {
    try {
      const backup = parseBackup(await file.text());
      setUncheckPrompt({ title: 'Khôi phục dữ liệu?', content: 'Dữ liệu trong file sẽ được thêm vào máy này. Không xoá gì; dữ liệu trùng sẽ lấy theo file.', confirmLabel: 'Khôi phục', cancelLabel: 'Huỷ', run: async () => {
        try {
          await restoreBackup(backup);
          await refresh();
          notify('Đã khôi phục dữ liệu');
        } catch { notify('Chưa khôi phục được. Dữ liệu cũ vẫn giữ nguyên.'); }
      } });
    } catch { notify('File này không phải file sao lưu DailyNote.'); }
  };

  const hasUnticked = pendingReminderCount > 0
    || todayItems.some(item => item.dateKey === today && !item.completedAt && !item.confirmedAt)
    || medicationsForToday.some(medication => getMedicationSlotsForToday(medication, today).some(slot =>
      !doseEvents.some(event => event.medicationId === medication.id && (event.dateKey === today ? (event.slotTime || '') === slot
        : !event.dateKey && !slot && Boolean(event.scheduledAt) && localDateKey(new Date(event.scheduledAt!)) === today))));

  const askHide = (content: string, run: () => Promise<void>) =>
    setUncheckPrompt({ title: 'Ẩn khỏi hôm nay?', content, confirmLabel: 'Ẩn', cancelLabel: 'Không ẩn', run });

  const hideNoteToday = async (note: Note) => askHide(note.content, async () => {
    const updated = { ...note, hiddenTodayKeys: [...(note.hiddenTodayKeys ?? []), today], updatedAt: new Date().toISOString() };
    try { await saveNote(updated); await refresh(); notify("Đã ẩn ghi chú khỏi danh sách hôm nay"); }
    catch { notify("Chưa cập nhật được việc này."); }
  });

  const hideMedicationSlotToday = async (medication: Medication, slotTime: string) => askHide(medication.name + (slotTime ? ' · ' + slotTime : ''), async () => {
    const key = today + ":" + (slotTime || "unscheduled");
    const updated = { ...medication, hiddenTodayKeys: [...(medication.hiddenTodayKeys ?? []), key], updatedAt: new Date().toISOString() };
    try { await saveMedication(updated); await refresh(); notify("Đã ẩn lần này khỏi hôm nay"); }
    catch { notify("Chưa cập nhật được việc này."); }
  });

  const hiddenNotes = notes.filter(n => n.hiddenTodayKeys?.includes(today) && (n.reminderAt ? localDateKey(new Date(n.reminderAt)) === today : n.todayChecklist));
  const hiddenMedications = medications.filter(m => m.hiddenTodayKeys?.some(key => key.startsWith(today + ':')));
  const hiddenCount = hiddenNotes.length + hiddenMedications.reduce((count, m) => count + (m.hiddenTodayKeys?.filter(key => key.startsWith(today + ':')).length ?? 0), 0);

  const showHiddenAgain = async () => {
    const updatedAt = new Date().toISOString();
    try {
      for (const note of hiddenNotes) await saveNote({ ...note, hiddenTodayKeys: note.hiddenTodayKeys?.filter(key => key !== today), updatedAt });
      for (const medication of hiddenMedications) await saveMedication({ ...medication, hiddenTodayKeys: medication.hiddenTodayKeys?.filter(key => !key.startsWith(today + ':')), updatedAt });
      await refresh();
      notify('Đã hiện lại');
    } catch { notify('Chưa cập nhật được. Vui lòng thử lại.'); }
  };

  const toggleComplete = async (note: Note) => {
    if (note.completedAt || note.confirmedAt) {
      setUncheckPrompt({ title: 'Bỏ đánh dấu đã xong?', content: note.content, run: async () => {
        try {
          const updated = { ...note, completedAt: undefined, confirmedAt: undefined, updatedAt: new Date().toISOString() };
          await saveNote(updated);
          await record(updated, 'reopened');
          await refresh();
          notify('Đã bỏ đánh dấu');
        } catch { notify('Chưa cập nhật được việc này.'); }
      } });
      return;
    }
    setCompletionTarget({ kind: "note", id: note.id });
    setCompletionTimeDraft(toLocalInput(new Date().toISOString()));
    setCompletionTimeUnknown(false);
    setShowCompletionTime(false);
  };

  const confirmCompletion = async () => {
    if (!completionTarget) return;
    const confirmedAt = new Date().toISOString();
    const completedAt = completionTimeUnknown || !completionTimeDraft
      ? undefined
      : new Date(completionTimeDraft).toISOString();
    try {
      if (completionTarget.kind === "note") {
        const note = notes.find(item => item.id === completionTarget.id);
        if (!note) return;
        const updated: Note = { ...note, completedAt, confirmedAt, updatedAt: confirmedAt };
        await saveNote(updated);
        await record(updated, 'completed');
      } else {
        const item = todayItems.find(entry => entry.id === completionTarget.id);
        if (!item) return;
        const updated: TodayItem = { ...item, completedAt, confirmedAt, updatedAt: confirmedAt };
        await saveTodayItem(updated);
      }
      setCompletionTarget(null);
      setCompletionTimeDraft("");
      setCompletionTimeUnknown(false);
      await refresh();
      notify('Đã xác nhận hoàn thành');
    } catch {
      notify('Chưa lưu được. Vui lòng thử lại.');
    }
  };

  const togglePin = async (note: Note) => {
    const updated = { ...note, pinned: !note.pinned, updatedAt: new Date().toISOString() };
    await saveNote(updated);
    await record(updated, updated.pinned ? 'pinned' : 'unpinned');
    if (note.id === editingId) setDraftPinned(updated.pinned);
    await refresh();
  };

  const moveNoteGroup = async (note: Note, groupName: string) => {
    const updated = { ...note, group: groupName === "Chưa phân nhóm" ? undefined : groupName, updatedAt: new Date().toISOString() };
    await saveNote(updated);
    await refresh();
  };

  const createNoteGroup = async () => {
    const name = window.prompt("Tên nhóm mới");
    const cleanName = name?.trim();
    if (!cleanName) return;
    if (visibleNoteGroups.some(item => item.toLocaleLowerCase("vi") === cleanName.toLocaleLowerCase("vi"))) {
      notify("Tên nhóm này đã có.");
      return;
    }
    await saveNoteGroup({ id: makeId(), name: cleanName });
    await refresh();
    setSelectedNoteGroup(cleanName);
    notify("Đã tạo nhóm ghi chú.");
  };

  const removeNoteGroup = async (group: NoteGroup) => {
    setUncheckPrompt({ title: `Xoá nhóm "${group.name}"?`, content: 'Ghi chú bên trong vẫn được giữ.', confirmLabel: 'Xoá nhóm', cancelLabel: 'Không xoá', run: async () => {
      for (const note of notes.filter(item => item.group === group.name)) {
        await saveNote({ ...note, group: undefined, updatedAt: new Date().toISOString() });
      }
      await deleteNoteGroup(group.id);
      if (selectedNoteGroup === group.name) setSelectedNoteGroup("Tất cả");
      await refresh();
      notify("Đã xóa nhóm. Ghi chú vẫn được giữ.");
    } });
  };

  const remove = async (note: Note) => {
    setUncheckPrompt({ title: 'Xoá ghi chú này?', content: note.content, confirmLabel: 'Xoá', cancelLabel: 'Không xoá', run: async () => {
      await record(note, 'deleted');
      await deleteNote(note.id);
      await refresh();
      notify('Đã xoá ghi chú');
    } });
  };

  const addMedication = async () => {
    const name = medicationName.trim();
    const dosage = medicationDosage.trim();
    const enteredTimes = medicationTimes.map(value => value.trim()).filter(Boolean);
    if (new Set(enteredTimes).size !== enteredTimes.length) {
      notify('Hai giờ uống không được trùng nhau.');
      return;
    }
    if (!name || savingMedication) {
      notify('Vui lòng nhập tên thuốc.');
      return;
    }
    setSavingMedication(true);
    const now = new Date().toISOString();
    const old = editingMedicationId ? medications.find(item => item.id === editingMedicationId) : undefined;
    const medication: Medication = {
      id: old?.id ?? makeId(), name, dosage: dosage || undefined,
      reminderAt: medicationReminderAt ? new Date(medicationReminderAt).toISOString() : undefined,
      times: enteredTimes.slice(0, 2),
      instructions: medicationInstructions.trim() || undefined,
      createdAt: old?.createdAt ?? now, updatedAt: now, active: old?.active ?? true, hiddenTodayKeys: old?.hiddenTodayKeys
    };
    try {
      await saveMedication(medication);
      await refresh();
      setMedicationName('');
      setMedicationDosage('');
      setMedicationReminderAt('');
      setMedicationTimes(['']);
      setMedicationInstructions('');
      setEditingMedicationId(null);
      setShowMedicationForm(false);
      setShowMedicationDetails(false);
      notify(old ? 'Đã cập nhật thuốc' : 'Đã thêm thuốc vào Daily');
    } catch {
      notify('Chưa lưu được thuốc. Vui lòng thử lại.');
    } finally {
      setSavingMedication(false);
    }
  };

  const startEditMedication = (medication: Medication) => {
    setEditingMedicationId(medication.id);
    setMedicationName(medication.name);
    setMedicationDosage(medication.dosage || '');
    setMedicationReminderAt(toLocalInput(medication.reminderAt));
    setMedicationTimes(medication.times?.length ? medication.times.slice(0, 2) : ['']);
    setMedicationInstructions(medication.instructions || '');
    setShowMedicationDetails(Boolean(medication.dosage || medication.reminderAt || medication.instructions));
    setShowMedicationForm(true);
  };

  const cancelMedicationEdit = () => {
    setShowMedicationDetails(false);
    setEditingMedicationId(null);
    setMedicationName('');
    setMedicationDosage('');
    setMedicationReminderAt('');
    setMedicationTimes(['']);
    setMedicationInstructions('');
    setShowMedicationForm(false);
  };

  const toggleMedicationToday = async (medication: Medication, slotTime = '') => {
    const dateKey = localDateKey(new Date());
    const slotKey = slotTime || 'unscheduled';
    const eventId = medication.id + ':' + dateKey + ':' + slotKey;
    const existing = doseEvents.find(event =>
      event.medicationId === medication.id && event.dateKey === dateKey &&
      (event.slotTime || '') === slotTime
    ) ?? doseEvents.find(event => event.id === medication.id + ':' + dateKey && event.medicationId === medication.id && event.dateKey === dateKey && (!slotTime || slotTime === medication.times?.[0]));
    if (existing) {
      setUncheckPrompt({ title: 'Bỏ xác nhận đã uống?', content: medication.name, run: async () => {
        try {
          await deleteDoseEvent(existing.id);
          setDoseEvents(items => items.filter(event => event.id !== existing.id));
          notify('Đã bỏ xác nhận lần này');
        } catch { notify('Chưa cập nhật được xác nhận. Vui lòng thử lại.'); }
      } });
      return;
    }
    setUncheckPrompt({ title: 'Bạn uống rồi phải không?', content: medication.name + (slotTime ? ' · ' + slotTime : ''), confirmLabel: 'Rồi', cancelLabel: 'Chưa', run: async () => {
    try {
      const event: DoseEvent = {
        id: eventId, medicationId: medication.id, medicationName: medication.name,
        dosage: medication.dosage || '', dateKey, slotTime: slotTime || undefined,
        status: 'taken', confirmedAt: new Date().toISOString()
      };
      await saveDoseEvent(event);
      setDoseEvents(items => [event, ...items]);
      notify('Đã ghi nhận lần uống này');
    } catch {
      notify('Chưa cập nhật được xác nhận. Vui lòng thử lại.');
    }
    } });
  };

  const updateTakenAt = async (event: DoseEvent, value: string): Promise<boolean> => {
    const updated = { ...event, takenAt: value ? new Date(value).toISOString() : undefined };
    try {
      await saveDoseEvent(updated);
      setDoseEvents(items => items.map(item => item.id === event.id ? updated : item));
      notify(value ? 'Đã lưu thời gian đã uống' : 'Đã bỏ thời gian đã uống');
      return true;
    } catch {
      notify('Chưa lưu được thời gian đã uống.');
      return false;
    }
  };

  const removeMedication = async (medication: Medication) => {
    setUncheckPrompt({ title: 'Xoá thuốc này?', content: medication.name + '. Lịch sử đã xác nhận vẫn được giữ.', confirmLabel: 'Xoá', cancelLabel: 'Không xoá', run: async () => {
      try {
        await deleteMedication(medication.id);
        await refresh();
        notify('Đã xóa thuốc khỏi danh sách');
      } catch {
        notify('Chưa xóa được thuốc.');
      }
    } });
  };

  const setMedicationActive = async (medication: Medication, active: boolean) => {
    const updated = { ...medication, active, updatedAt: new Date().toISOString() };
    try {
      await saveMedication(updated);
      await refresh();
      notify(active ? 'Đã kích hoạt lại lịch thuốc.' : 'Đã tạm ngưng lịch thuốc.');
    } catch {
      notify('Chưa cập nhật được lịch thuốc.');
    }
  };

  const doseStatusLabel = (status: DoseEvent['status']) =>
    status === 'taken' ? 'Đã xác nhận uống' : status === 'skipped' ? 'Đã xác nhận bỏ qua' : 'Chưa chắc';

  const heading = tab === 'today' ? 'Trang chủ' : tab === 'medication' ? 'Thuốc' : tab === 'notes' ? 'Ghi chú' : 'Lịch sử';
  const subtitle = '';

  return <div className="app-shell">
    {updateAvailable && <div className="update-banner" role="status">
      <span>DailyNote đã có phiên bản mới.</span>
      <button onClick={() => navigator.serviceWorker?.getRegistration().then(registration => registration?.waiting?.postMessage({ type: 'SKIP_WAITING' }))}>Cập nhật ngay</button>
      <button className="update-dismiss" aria-label="Để sau" onClick={() => setUpdateAvailable(false)}>Để sau</button>
    </div>}
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); setTab('today'); }}>
        <span className="brand-mark"><Sprout size={23} strokeWidth={2.2}/></span>
        <span><strong>DailyNote</strong></span>
      </a>
      <nav className="side-nav">
        {tabs.map(item => <button key={item.id} className={tab === item.id ? 'nav-item active' : 'nav-item'} onClick={() => setTab(item.id)}>
          <item.icon size={18} strokeWidth={1.8} /><span>{item.label}</span>
          {item.id === 'today' && pendingReminderCount > 0 && <em>{pendingReminderCount}</em>}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="version">DAILYNOTE · BẢN ĐẦU TIÊN</div>
      </div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <div className="mobile-brand"><span className="brand-mark"><Sprout size={22} strokeWidth={2.2}/></span><strong>DailyNote</strong></div>
      </header>

      <div className="content-wrap">
        {tab !== 'today' && <section className="page-heading">
          <div className="today-hero-copy">
            <div className="eyebrow">{new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</div>
            <h1>{heading}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </section>}

        {tab === 'today' && <>
          <section className={editList ? "section-block today-section-block" : "section-block today-section-block hide-actions"}>
            <div className="section-title"><div><span className="section-icon"><CheckCircle2 size={17}/></span><h3>Hôm nay<small className="today-date">{new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</small></h3></div><span className="count">{medicationsForToday.reduce((count, item) => count + getMedicationSlotsForToday(item, today).length, 0) + todaysReminders.length + todayItems.filter(item => item.dateKey === today).length}</span><button className="inline-link" onClick={() => { setEditingTodayItemId(null); setTodayItemDraft(""); setTodayItemRepeatDaily(false); setShowTodayItemEditor(true); }}><Plus size={15}/>Thêm việc hôm nay</button></div>

            {overdueNotes.length > 0 && <>
              <button type="button" className="overdue-toggle" aria-expanded={showOverdue} onClick={() => setShowOverdue(!showOverdue)}><Clock3 size={20}/><span>Còn {overdueNotes.length} việc chưa làm từ hôm trước</span><ChevronRight size={20}/></button>
              {showOverdue && <div className="note-list overdue-list">{overdueNotes.map(note => <NoteRow key={note.id} note={note} tapTicks onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove}/>)}</div>}
            </>}
            {hasUnticked && <p className="tick-hint"><ArrowDown size={20}/>Làm rồi thì chạm vào ô vuông</p>}
            {medicationsForToday.length > 0 && <><p className="medication-daily-hint">Thuốc theo giờ đã đặt</p>
            <div className="note-list">{medicationsForToday.flatMap(medication => {
              const slots = getMedicationSlotsForToday(medication, today);
              return slots.map(slotTime => {
                const event = doseEvents.find(item => item.medicationId === medication.id && item.dateKey === today && (item.slotTime || '') === slotTime)
                  ?? doseEvents.find(item => !item.dateKey && item.medicationId === medication.id && item.scheduledAt && localDateKey(new Date(item.scheduledAt)) === today && !slotTime);
                return <article className={event ? 'note-row completed' : 'note-row'} key={medication.id + '-' + (slotTime || 'unscheduled')}>
                  <button className={event ? 'check-button checked' : 'check-button'} aria-label={event ? 'Bỏ xác nhận đã uống liều này' : 'Xác nhận đã uống liều này'} onClick={() => void toggleMedicationToday(medication, slotTime)}>{event ? <Check size={15}/> : <span/>}</button>
                  <div className="note-body tappable" onClick={e => { if (!(e.target as HTMLElement).closest('.taken-at-editor')) void toggleMedicationToday(medication, slotTime); }}>
                    <div className="note-text">{medication.name}{slotTime ? <span className="daily-dose-time"> · {slotTime}</span> : null}</div>
                    <div className="note-meta">
                      {medication.dosage && <span>{medication.dosage}</span>}
                      {event ? <span><CheckCheck size={13}/>Đã xác nhận uống lúc {timeLabel(event.confirmedAt)}</span> : slotTime && slotTime < clock ? <span className="late-dose">Quá giờ uống · chưa ghi nhận</span> : <span>Chưa ghi nhận đã uống</span>}
                      {event?.takenAt && <span>Đã uống lúc {timeLabel(event.takenAt)}</span>}
                    </div>
                    {event && editingTakenAtId === event.id && <div className="taken-at-editor">
                      <label>Thời gian đã uống (không bắt buộc)</label>
                      <input type="datetime-local" value={takenAtDraft} onChange={e => setTakenAtDraft(e.target.value)} />
                      <button className="text-action" onClick={() => { void updateTakenAt(event, takenAtDraft).then(saved => { if (saved) setEditingTakenAtId(null); }); }}>Lưu thời gian</button>
                      <button className="text-action" onClick={() => setEditingTakenAtId(null)}>Huỷ</button>
                    </div>}
                  </div>
                  <div className="note-actions"><button aria-label="Sửa lịch thuốc" title="Sửa thuốc" onClick={() => { startEditMedication(medication); setTab("medication"); }}><Pencil size={16}/><span>Sửa</span></button><button aria-label="Ẩn lần này khỏi hôm nay" title="Chỉ ẩn khỏi hôm nay" onClick={() => void hideMedicationSlotToday(medication, slotTime)}><X size={16}/><span>Ẩn</span></button></div>
                  {event && editingTakenAtId !== event.id && <button className="text-action taken-at-button" onClick={() => { setTakenAtDraft(toLocalInput(event.takenAt)); setEditingTakenAtId(event.id); }}>{event.takenAt ? 'Sửa giờ uống' : 'Thêm giờ uống'}</button>}
                </article>;
              });
            })}</div></>}
            {todaysReminders.length > 0 && <><p className="medication-daily-hint">Việc cần làm</p><div className="note-list">{todaysReminders.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove} onRemoveToday={hideNoteToday} tapTicks/>)}</div></>}
            {todayItems.some(item => item.dateKey === today) && <><p className="medication-daily-hint">Việc khác</p><div className="note-list">{todayItems.filter(item => item.dateKey === today).map(item => <article className={item.completedAt || item.confirmedAt ? "note-row completed" : "note-row"} key={item.id}><button className={item.completedAt || item.confirmedAt ? "check-button checked" : "check-button"} aria-label={item.completedAt || item.confirmedAt ? "Bỏ đánh dấu hoàn thành" : "Đánh dấu việc đã hoàn thành"} onClick={() => void completeTodayItem(item)}>{item.completedAt || item.confirmedAt ? <Check size={15}/> : <span/>}</button><div className="note-body tappable" onClick={() => void completeTodayItem(item)}><div className="note-text">{item.content}</div><div className="note-meta">{(item.completedAt || item.confirmedAt) && <span><CheckCheck size={13}/>{item.completedAt ? `Đã hoàn thành · ${timeLabel(item.completedAt)}` : "Đã hoàn thành · Chưa xác định"}</span>}{item.confirmedAt ? <span>Xác nhận · {timeLabel(item.confirmedAt)}</span> : null}</div></div><div className="note-actions"><button className="edit-action" aria-label="Sửa việc hôm nay" onClick={() => { const source = item.recurringFromId ? todayItems.find(entry => entry.id === item.recurringFromId) : item; setEditingTodayItemId(item.id); setTodayItemDraft(item.content); setTodayItemRepeatDaily(Boolean(source?.repeatDaily)); setShowTodayItemEditor(true); }}><Pencil size={17}/><span>Sửa</span></button><button className="delete-action" aria-label="Xoá việc hôm nay" onClick={() => void removeTodayItem(item)}><Trash2 size={17}/><span>Xoá</span></button></div></article>)}</div></>}
            {(medicationsForToday.length > 0 || todaysReminders.length > 0 || todayItems.some(item => item.dateKey === today)) && <button type="button" className="edit-list-toggle" aria-pressed={editList} onClick={() => setEditList(!editList)}><Pencil size={18}/>{editList ? 'Xong, ẩn các nút' : 'Sửa danh sách'}</button>}
            {showTodayItemEditor && <div className="today-item-editor"><input ref={todayItemInputRef} value={todayItemDraft} onChange={e => setTodayItemDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void saveTodayChecklistItem(); if (e.key === "Escape") { setTodayItemDraft(""); setTodayItemRepeatDaily(false); setEditingTodayItemId(null); setShowTodayItemEditor(false); } }} placeholder="Nhập nội dung cần xác nhận..." aria-label="Việc cần xác nhận hôm nay"/><label className="repeat-daily-option"><input type="checkbox" checked={todayItemRepeatDaily} onChange={e => setTodayItemRepeatDaily(e.target.checked)}/>Lặp lại mỗi ngày</label><button className="primary-button" disabled={!todayItemDraft.trim()} onClick={() => void saveTodayChecklistItem()}>{editingTodayItemId ? "Lưu thay đổi" : "Lưu việc"}</button><button className="text-action" onClick={() => { setTodayItemDraft(""); setTodayItemRepeatDaily(false); setEditingTodayItemId(null); setShowTodayItemEditor(false); }}>Huỷ</button></div>}
            {hiddenCount > 0 && <button type="button" className="restore-hidden" onClick={() => void showHiddenAgain()}>Đã ẩn {hiddenCount} việc · <strong>Hiện lại</strong></button>}
            {medicationsForToday.length === 0 && todaysReminders.length === 0 && !todayItems.some(item => item.dateKey === today) && <div className="quiet-empty">Hôm nay chưa có gì cần xác nhận.</div>}
          </section>

          {importantNotes.length > 0 && <section className="section-block important-notes"><div className="section-title"><div><span className="section-icon important-icon"><Star size={18}/></span><h3>Ghi chú quan trọng</h3></div><span className="count">{importantNotes.length}</span></div><div className="note-list">{importantNotes.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove} showCompletion={false}/>)}</div></section>}

        </>}

        {tab === 'notes' && <section className="section-block notes-page">
          <section className="capture-card">
            <div className="capture-top"><div><span className="capture-kicker">{editingId ? 'SỬA GHI CHÚ' : 'GHI CHÚ'}</span><h2>{editingId ? 'Sửa nội dung' : 'Bạn cần nhớ gì?'}</h2></div></div>
            <textarea ref={captureInputRef} value={content} onChange={e => setContent(e.target.value)} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void addNote(); }} placeholder="Nhập điều cần nhớ..." rows={2} aria-label="Nội dung ghi chú" />
            {showReminder && <div className="reminder-picker"><CalendarClock size={17}/><label htmlFor="reminder-date">Nhắc tôi vào</label><div className="reminder-row"><div className={reminderAt ? 'reminder-field' : 'reminder-field empty'}><input id="reminder-date" type="datetime-local" value={reminderAt} onChange={e => setReminderAt(e.target.value)} onClick={e => { try { e.currentTarget.showPicker(); } catch { /* the browser opens the picker itself */ } }} />{!reminderAt && <span className="reminder-placeholder" aria-hidden="true">Chạm để chọn ngày giờ <ChevronRight size={18}/></span>}</div><button aria-label="Đóng chọn thời gian" onClick={() => { setShowReminder(false); setReminderAt(''); }}><X size={16}/></button></div></div>}
            <div className="capture-actions"><div className="capture-left-actions"><button className={showReminder ? 'text-action selected' : 'text-action'} onClick={() => { setShowReminder(!showReminder); if (showReminder) setReminderAt(''); }}><CalendarClock size={17}/> {showReminder ? 'Bỏ thời gian nhắc' : 'Thêm thời gian nhắc'}</button>{editingId && <button className="text-action" onClick={cancelEdit}>Huỷ sửa</button>}</div><button className="primary-button" disabled={!content.trim() || busy} onClick={() => void addNote()}>{busy ? 'Đang lưu...' : editingId ? 'Lưu thay đổi' : 'Lưu ghi chú'} <ChevronRight size={16}/></button></div>
            <div className="note-draft-group"><label htmlFor="note-group">Nhóm</label><select id="note-group" value={draftNoteGroup} onChange={e => setDraftNoteGroup(e.target.value)}>{visibleNoteGroups.map(group => <option key={group} value={group}>{group}</option>)}</select><button type="button" className={draftPinned ? 'draft-pin active' : 'draft-pin'} aria-pressed={draftPinned} onClick={() => setDraftPinned(!draftPinned)}><Star size={18} fill={draftPinned ? 'currentColor' : 'none'}/> Quan trọng</button></div>
          </section>
          <div className="search-box"><Search size={18}/><input ref={searchInputRef} value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm trong ghi chú..." aria-label="Tìm trong ghi chú" /><kbd>⌘ / Ctrl K</kbd></div>
          {importantNotes.length > 0 && <section className="notes-important-block">
            <div className="section-title"><div><span className="section-icon important-icon"><Star size={18}/></span><h3>Quan trọng</h3></div><span className="count">{importantNotes.length}</span></div>
            <div className="note-list">{importantNotes.filter(note => foldText(note.content).includes(foldText(query))).map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove} onMoveGroup={moveNoteGroup} groups={visibleNoteGroups} showCompletion={false}/>)}</div>
          </section>}
          <div className="note-group-toolbar">
            <div className="note-group-filters">
              {["Tất cả", ...visibleNoteGroups].map(group => <button key={group} className={selectedNoteGroup === group ? "group-filter active" : "group-filter"} onClick={() => setSelectedNoteGroup(group)}>{group}</button>)}
            </div>
            <button className="text-action add-group-button" onClick={() => void createNoteGroup()}><FolderPlus size={17}/>Thêm nhóm</button>
          </div>
          <div className="section-title"><div><h3>{selectedNoteGroup === "Tất cả" ? "Tất cả ghi chú" : selectedNoteGroup}</h3></div><span className="count">{filtered.length}</span></div>
          {filtered.length ? <div className="note-list">{filtered.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove} onMoveGroup={moveNoteGroup} groups={visibleNoteGroups} showCompletion={false}/>)}</div> : <div className="empty-card"><span className="empty-illustration"><Search size={22}/></span><div><strong>Không có ghi chú</strong><p>Thử chọn nhóm khác hoặc tạo ghi chú mới ở phía trên.</p></div></div>}
          {noteGroups.length > 0 && <section className="custom-groups-list"><div className="section-title"><div><Folder size={17}/><h3>Nhóm của tôi</h3></div></div>{noteGroups.map(group => <div className="custom-group-row" key={group.id}><span><Folder size={16}/>{group.name}</span><button className="text-action" onClick={() => void removeNoteGroup(group)}>Xóa nhóm</button></div>)}</section>}
        </section>}
        {tab === 'medication' && <section className="section-block medication-page">
          <div className="medication-intro">
            <div><span className="capture-kicker">THEO DÕI THUỐC</span><h2>Lịch uống của bạn</h2><p>Thêm tối đa hai giờ uống mỗi ngày. Bạn có thể sửa hoặc xóa lịch bất cứ lúc nào.</p></div>
            <button className="primary-button" onClick={() => showMedicationForm ? cancelMedicationEdit() : setShowMedicationForm(true)}><Plus size={16}/>{showMedicationForm ? 'Đóng' : 'Thêm thuốc'}</button>
          </div>
          {showMedicationForm && <div className="medication-form">
            <div className="medication-form-title">{editingMedicationId ? 'Chỉnh sửa thuốc' : 'Thêm thuốc mới'}</div>
            <label>Tên thuốc<input value={medicationName} onChange={e => setMedicationName(e.target.value)} placeholder="Ví dụ: Vitamin..." /></label>
            <div className="medication-times-field">
              <div className="medication-times-heading"><span>Giờ uống trong ngày (không bắt buộc)</span>{medicationTimes.length < 2 && <button type="button" className="text-action" onClick={() => setMedicationTimes(items => [...items, ''])}><Plus size={13}/>Thêm giờ thứ hai</button>}</div>
              {medicationTimes.map((time, index) => <div className="medication-time-input" key={index}>
                <label>{index === 0 ? 'Lần 1' : 'Lần 2'}<input type="time" value={time} onChange={e => setMedicationTimes(items => items.map((item, i) => i === index ? e.target.value : item))} /></label>
                {index > 0 && <button type="button" className="text-action" onClick={() => setMedicationTimes(items => items.filter((_, i) => i !== index))}>Xóa giờ này</button>}
              </div>)}
            </div>
            <button type="button" className="text-action more-details" aria-expanded={showMedicationDetails} onClick={() => setShowMedicationDetails(!showMedicationDetails)}>{showMedicationDetails ? 'Ẩn bớt chi tiết' : 'Thêm chi tiết'}<ChevronRight size={18}/></button>
            {showMedicationDetails && <>
            <label>Liều dùng (không bắt buộc)<input value={medicationDosage} onChange={e => setMedicationDosage(e.target.value)} placeholder="Ví dụ: 1 viên" /></label>
            <label>Ngày giờ nhắc một lần (không bắt buộc)<input type="datetime-local" value={medicationReminderAt} onChange={e => setMedicationReminderAt(e.target.value)} /></label>
            <label>Ghi chú (không bắt buộc)<input value={medicationInstructions} onChange={e => setMedicationInstructions(e.target.value)} placeholder="Ví dụ: theo đơn / sau bữa ăn" /></label>
            </>}
            <div className="medication-form-actions"><button className="text-action" onClick={cancelMedicationEdit}>Huỷ</button><button className="primary-button" disabled={savingMedication || !medicationName.trim()} onClick={() => void addMedication()}>{savingMedication ? 'Đang lưu...' : editingMedicationId ? 'Lưu thay đổi' : 'Thêm thuốc'}</button></div>
          </div>}
          <div className="medication-safety"><Bell size={15}/> Phiên bản này chưa gửi thông báo khi bạn đóng ứng dụng. Hãy dùng lời nhắc của thiết bị cho các giờ quan trọng.</div>
          {medications.filter(item => item.active).length ? <div className="medication-list">
            {medications.filter(item => item.active).map(medication => <article className="medication-card" key={medication.id}>
              <div className="medication-card-head"><div><strong>{medication.name}</strong><span>{[medication.dosage, medication.times?.length ? 'Giờ hằng ngày: ' + medication.times.join(' · ') : '', medication.instructions, medication.reminderAt ? 'Nhắc một lần: ' + dateLabel(medication.reminderAt) + ' · ' + timeLabel(medication.reminderAt) : ''].filter(Boolean).join(' · ') || 'Chưa đặt giờ uống'}</span></div><div className="medication-card-actions"><button className="text-action" onClick={() => startEditMedication(medication)}>Sửa</button><button className="text-action" onClick={() => void setMedicationActive(medication, false)}>Tạm ngưng</button><button className="text-action" onClick={() => void removeMedication(medication)}>Xóa</button></div></div>
            </article>)}
          </div> : <div className="empty-card medication-empty"><span className="empty-illustration"><Pill size={22}/></span><div><strong>Chưa có thuốc nào</strong><p>Thêm tên thuốc. Lịch nhắc và thời gian uống đều có thể để trống.</p></div></div>}
          {medications.some(item => !item.active) && <section className="section-block"><div className="section-title"><div><h3>Lịch đã tạm ngưng</h3></div></div><div className="note-list">{medications.filter(item => !item.active).map(item => <div className="inactive-medication" key={item.id}><div><strong>{item.name}</strong><span>{item.dosage}</span></div><div className="medication-card-actions"><button className="text-action" onClick={() => startEditMedication(item)}>Sửa</button><button className="text-action" onClick={() => void setMedicationActive(item, true)}>Kích hoạt lại</button><button className="text-action" onClick={() => void removeMedication(item)}>Xóa</button></div></div>)}</div></section>}
          {doseEvents.length > 0 && <section className="section-block"><div className="section-title"><div><h3>Lịch sử xác nhận</h3></div><span className="count">{doseEvents.length}</span></div><div className="timeline">{doseEvents.slice(0, 12).map(event => <div className="timeline-item" key={event.id}><span className="timeline-dot">{event.status === 'taken' ? <Check size={12}/> : <History size={11}/>}</span><div className="timeline-content"><strong>{event.medicationName} · {doseStatusLabel(event.status)}</strong><p>{event.dosage ? event.dosage + ' · ' : ''}Ngày: {event.dateKey || (event.scheduledAt ? dateLabel(event.scheduledAt) : '—')}</p><p>Thời gian xác nhận: {dateLabel(event.confirmedAt)} · {timeLabel(event.confirmedAt)}</p>{event.takenAt && <p>Thời gian đã uống: {dateLabel(event.takenAt)} · {timeLabel(event.takenAt)}</p>}</div></div>)}</div></section>}
        </section>}

        {tab === 'history' && <>
          <section className="section-block backup-block">
            <h3>Sao lưu dữ liệu</h3>
            <p>Dữ liệu chỉ nằm trên máy này. Hãy lưu một file sao lưu để không bị mất khi đổi máy.</p>
            <div className="backup-actions">
              <button type="button" className="primary-button" onClick={() => void saveBackupFile()}>Sao lưu</button>
              <button type="button" className="secondary-choice" onClick={() => restoreInputRef.current?.click()}>Khôi phục</button>
            </div>
            <input ref={restoreInputRef} type="file" accept=".json,application/json" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void chooseBackupFile(file); }}/>
          </section>
          {todayItems.some(item => item.completedAt || item.confirmedAt) && <section className="section-block"><div className="section-title"><div><h3>Việc đã xong</h3></div><span className="count">{todayItems.filter(item => item.completedAt || item.confirmedAt).length}</span></div><div className="timeline">{todayItems.filter(item => item.completedAt || item.confirmedAt).map(item => <div className="timeline-item" key={item.id}><span className="timeline-dot done"><Check size={12}/></span><div className="timeline-content"><strong>{item.content}</strong><p>Hoàn thành: {item.completedAt ? `${dateLabel(item.completedAt)} · ${timeLabel(item.completedAt)}` : "Chưa xác định thời gian"}</p>{item.confirmedAt && <p>Xác nhận: {dateLabel(item.confirmedAt)} · {timeLabel(item.confirmedAt)}</p>}</div></div>)}</div></section>}
          {notes.some(note => note.completedAt || note.confirmedAt) && <section className="section-block"><div className="section-title"><div><h3>Ghi chú đã hoàn thành</h3></div><span className="count">{notes.filter(note => note.completedAt || note.confirmedAt).length}</span></div><div className="timeline">{notes.filter(note => note.completedAt || note.confirmedAt).map(note => <div className="timeline-item" key={note.id}><span className="timeline-dot done"><Check size={12}/></span><div className="timeline-content"><strong>{note.content}</strong><p>Hoàn thành: {note.completedAt ? `${dateLabel(note.completedAt)} · ${timeLabel(note.completedAt)}` : "Chưa xác định thời gian"}</p>{note.confirmedAt && <p>Xác nhận: {dateLabel(note.confirmedAt)} · {timeLabel(note.confirmedAt)}</p>}</div></div>)}</div></section>}
          <section className="section-block"><div className="section-title"><div><h3>Dòng thời gian hoạt động</h3></div><span className="count">{activities.length}</span></div>
          {activities.length ? <div className="timeline">{activities.map(item => <div className="timeline-item" key={item.id}><span className={item.action === 'completed' ? 'timeline-dot done' : 'timeline-dot'}>{item.action === 'completed' ? <Check size={12}/> : <History size={11}/>}</span><div className="timeline-content"><strong>{activityLabel(item.action)}</strong><p>{item.content}</p><p>{dateLabel(item.at)} · {timeLabel(item.at)}</p></div></div>)}</div> : <div className="empty-card"><span className="empty-illustration"><History size={22}/></span><div><strong>Chưa có hoạt động</strong><p>Lịch sử sẽ lưu lại khi bạn tạo, sửa hoặc hoàn thành ghi chú.</p></div></div>}
        </section>
        </>}

        <footer className="page-footer"><span>DailyNote</span><span>Nhớ ít hơn, sống sâu hơn.</span></footer>
      </div>
    </main>

    <nav className="mobile-nav">{tabs.map(item => <button key={item.id} className={tab === item.id ? 'mobile-nav-item active' : 'mobile-nav-item'} onClick={() => setTab(item.id)}><item.icon size={19}/><span>{item.label}</span></button>)}</nav>
    {completionTarget && <div className="completion-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setCompletionTarget(null); }}>
      <section className="completion-modal" role="dialog" aria-modal="true" aria-labelledby="completion-modal-title">
        <div className="completion-modal-heading">
          <div><h2 id="completion-modal-title">Bạn làm rồi phải không?</h2><p>{completionTarget.kind === "note" ? notes.find(item => item.id === completionTarget.id)?.content : todayItems.find(item => item.id === completionTarget.id)?.content}</p></div>
          <button className="completion-modal-close" aria-label="Đóng" onClick={() => setCompletionTarget(null)}><X size={18}/></button>
        </div>
        {showCompletionTime ? <>
          <label className="completion-field-label" htmlFor="completion-time">Làm xong lúc</label>
          <input id="completion-time" className="completion-time-input" type="datetime-local" value={completionTimeDraft} disabled={completionTimeUnknown} onChange={event => setCompletionTimeDraft(event.target.value)} />
          <label className="completion-unknown-option"><input type="checkbox" checked={completionTimeUnknown} onChange={event => setCompletionTimeUnknown(event.target.checked)}/>Không nhớ giờ</label>
        </> : <button type="button" className="text-action change-time-button" onClick={() => setShowCompletionTime(true)}><Clock3 size={18}/> Đổi giờ</button>}
        <div className="completion-modal-actions">
          <button className="secondary-choice" onClick={() => setCompletionTarget(null)}>Chưa</button>
          <button className="primary-button" onClick={() => void confirmCompletion()}>Rồi</button>
        </div>
      </section>
    </div>}
    {uncheckPrompt && <div className="completion-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setUncheckPrompt(null); }}>
      <section className="completion-modal" role="alertdialog" aria-modal="true" aria-labelledby="uncheck-title">
        <div className="completion-modal-heading"><div><h2 id="uncheck-title">{uncheckPrompt.title}</h2><p>{uncheckPrompt.content}</p></div></div>
        <div className="completion-modal-actions">
          <button className="secondary-choice" autoFocus onClick={() => setUncheckPrompt(null)}>{uncheckPrompt.cancelLabel ?? 'Giữ nguyên'}</button>
          <button className="primary-button" onClick={() => { const { run } = uncheckPrompt; setUncheckPrompt(null); void run(); }}>{uncheckPrompt.confirmLabel ?? 'Bỏ đánh dấu'}</button>
        </div>
      </section>
    </div>}
    {toast && <div className="toast"><CheckCircle2 size={17}/><span>{toast}</span></div>}
  </div>;
}

function activityLabel(action: Activity['action']) {
  const labels: Record<Activity['action'], string> = {
    created: 'Đã tạo ghi chú', edited: 'Đã chỉnh sửa ghi chú', completed: 'Đã hoàn thành',
    reopened: 'Đã mở lại ghi chú', pinned: 'Đã đánh dấu quan trọng', unpinned: 'Đã bỏ đánh dấu quan trọng', deleted: 'Đã xoá ghi chú'
  };
  return labels[action];
}

function NoteRow({ note, onEdit, onComplete, onPin, onDelete, onRemoveToday, onMoveGroup, groups, showCompletion, tapTicks }: {
  note: Note; onEdit: (note: Note) => void; onComplete: (note: Note) => void;
  onPin: (note: Note) => void; onDelete: (note: Note) => void; onRemoveToday?: (note: Note) => void;
  onMoveGroup?: (note: Note, group: string) => void; groups?: string[]; showCompletion?: boolean; tapTicks?: boolean;
}) {
  return <article className={note.completedAt || note.confirmedAt ? 'note-row completed' : 'note-row'}>
    {showCompletion !== false && <button className={note.completedAt || note.confirmedAt ? 'check-button checked' : 'check-button'} aria-label={note.completedAt || note.confirmedAt ? 'Bỏ hoàn thành' : 'Đánh dấu hoàn thành'} onClick={() => onComplete(note)}>{note.completedAt || note.confirmedAt ? <Check size={15}/> : <span/>}</button>}
    <div className={tapTicks ? 'note-body tappable' : 'note-body'} onClick={tapTicks ? () => onComplete(note) : undefined}><div className="note-text">{note.content}</div><div className="note-meta">{note.group && <span><Folder size={13}/>{note.group}</span>}{note.reminderAt && <span><Clock3 size={13}/>{dateLabel(note.reminderAt)} · {timeLabel(note.reminderAt)}</span>}{(note.completedAt || note.confirmedAt) && <span><CheckCheck size={13}/>{note.completedAt ? `Đã hoàn thành · ${timeLabel(note.completedAt)}` : "Đã hoàn thành · Chưa xác định"}</span>}{note.confirmedAt && <span>Xác nhận · {timeLabel(note.confirmedAt)}</span>}{!note.reminderAt && !note.completedAt && !note.confirmedAt && <span>{dateLabel(note.createdAt)}</span>}</div>{groups && onMoveGroup && <select className="note-row-group" aria-label="Chọn nhóm ghi chú" value={note.group || "Chưa phân nhóm"} onChange={e => onMoveGroup(note, e.target.value)}>{groups.map(group => <option key={group} value={group}>{group}</option>)}</select>}</div>
    <div className="note-actions">{onRemoveToday && <button aria-label="Ẩn khỏi danh sách hôm nay" title="Chỉ ẩn khỏi hôm nay" onClick={() => onRemoveToday(note)} className="delete-action"><X size={16}/><span>Ẩn</span></button>}<button aria-label="Chỉnh sửa ghi chú" onClick={() => onEdit(note)} className="edit-action"><Pencil size={14}/><span>Sửa</span></button><button aria-label={note.pinned ? 'Bỏ đánh dấu quan trọng' : 'Đánh dấu quan trọng'} title={note.pinned ? "Bỏ quan trọng" : "Đánh dấu quan trọng"} onClick={() => onPin(note)} className={note.pinned ? 'pin-action pinned' : 'pin-action'}><Star size={17} fill={note.pinned ? "currentColor" : "none"}/><span>Quan trọng</span></button><button aria-label="Xoá ghi chú" onClick={() => onDelete(note)} className="delete-action"><Trash2 size={15}/><span>Xoá</span></button></div>
  </article>;
}
