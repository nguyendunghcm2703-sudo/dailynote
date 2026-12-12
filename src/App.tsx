import { useEffect, useMemo, useRef, useState } from 'react';
import { clearLocalPushJobs, pausePushSync, resumePushSync, syncPushSchedules, waitForPushSync } from './pushScheduler';
import {
  CalendarClock, Check, CheckCheck, ChevronRight, Clock3,
  FileText, History, Star, Folder, FolderPlus, Plus, Search, Settings, Sparkles, Trash2, X,
  Pill, Sun, Bell, CheckCircle2, Pencil
} from 'lucide-react';
import {
  deleteNote, getActivities, getNotes, saveActivity, saveNote,
  getNoteGroups, saveNoteGroup, deleteNoteGroup,
  type NoteGroup,
  getMedications, saveMedication, deleteMedication, getDoseEvents, saveDoseEvent, deleteDoseEvent,
  getTodayItems, saveTodayItem, deleteTodayItem,
  type Activity, type Note, type Medication, type DoseEvent, type TodayItem
} from './storage';

type Tab = 'today' | 'medication' | 'notes' | 'history' | 'settings';
const tabs: { id: Tab; label: string; icon: typeof Sun }[] = [
  { id: 'today', label: 'Hôm nay', icon: Sun },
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

const PUSH_SETUP_READY = false; // Enable only after D1, Worker Secrets, and end-to-end tests are complete.
const PUSH_ID_KEY = 'dailynote.push.subscriptionId';
const PUSH_TOKEN_KEY = 'dailynote.push.accessToken';

function toBase64UrlBytes(value: string): ArrayBuffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  return Uint8Array.from(binary, char => char.charCodeAt(0)).buffer as ArrayBuffer;
}

function createPushAccessToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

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
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [pushStatus, setPushStatus] = useState<'off' | 'on' | 'unsupported' | 'denied'>(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    return localStorage.getItem(PUSH_ID_KEY) && localStorage.getItem(PUSH_TOKEN_KEY) ? 'on' : 'off';
  });
  const [pushBusy, setPushBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [doseEvents, setDoseEvents] = useState<DoseEvent[]>([]);
  const [todayItems, setTodayItems] = useState<TodayItem[]>([]);
  const [dataReady, setDataReady] = useState(false);
  const [todayItemDraft, setTodayItemDraft] = useState("");
  const [todayItemRepeatDaily, setTodayItemRepeatDaily] = useState(false);
  const [editingTodayItemId, setEditingTodayItemId] = useState<string | null>(null);
  const [showTodayItemEditor, setShowTodayItemEditor] = useState(false);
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

  const refresh = async () => {
    const [storedNotes, storedActivities, storedMedications, storedDoseEvents, storedNoteGroups] = await Promise.all([
      getNotes(), getActivities(), getMedications(), getDoseEvents(), getNoteGroups()
    ]);
    let storedTodayItems = await getTodayItems();
    const todayKey = localDateKey(new Date());
    const recurringTemplates = storedTodayItems.filter(item => item.repeatDaily && !item.recurringFromId && item.dateKey <= todayKey);
    for (const template of recurringTemplates) {
      const existsToday = storedTodayItems.some(item => item.recurringFromId === template.id && item.dateKey === todayKey);
      if (template.dateKey !== todayKey && !existsToday) {
        const occurrence: TodayItem = {
          id: makeId(), content: template.content, dateKey: todayKey,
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
    setDataReady(true);
  };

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
    if (!dataReady || pushStatus !== 'on') return;
    const subscriptionId = localStorage.getItem(PUSH_ID_KEY);
    const accessToken = localStorage.getItem(PUSH_TOKEN_KEY);
    if (!subscriptionId || !accessToken) return;
    void syncPushSchedules(notes, medications, subscriptionId, accessToken);
  }, [dataReady, pushStatus, notes, medications]);

  useEffect(() => {
    if (showTodayItemEditor) todayItemInputRef.current?.focus();
  }, [showTodayItemEditor]);

  const today = localDateKey(new Date());
  const todaysReminders = useMemo(() => notes.filter(n => !n.completedAt && !n.hiddenTodayKeys?.includes(today) && (n.todayChecklist || (n.reminderAt && localDateKey(new Date(n.reminderAt)) === today))), [notes, today]);
  const medicationsForToday = useMemo(() => medications.filter(item => item.active && ((item.times?.length ?? 0) > 0 || (item.reminderAt && localDateKey(new Date(item.reminderAt)) === today))), [medications, today]);
  const filtered = useMemo(() => notes.filter(n =>
    n.content.toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi')) &&
    (selectedNoteGroup === "Tất cả" || (selectedNoteGroup === "Chưa phân nhóm" ? !n.group : n.group === selectedNoteGroup))
  ), [notes, query, selectedNoteGroup]);
  const importantNotes = notes.filter(n => n.pinned);
  const visibleNoteGroups = ["Chưa phân nhóm", "Cá nhân", "Gia đình", "Công việc", ...noteGroups.map(group => group.name)]
    .filter((name, index, items) => items.indexOf(name) === index);

  const enablePush = async () => {
    if (pushBusy || pushStatus === 'on') return;
    const accepted = window.confirm(
      'Để gửi thông báo, DailyNote sẽ gửi Push Subscription (địa chỉ nhận thông báo và khóa kỹ thuật) lên Cloudflare. Dữ liệu này được mã hóa khi lưu. Ghi chú, tên thuốc và nội dung lịch nhắc không được gửi. Cloudflare vẫn xử lý thông tin kết nối kỹ thuật khi nhận yêu cầu. Bạn có đồng ý không?'
    );
    if (!accepted) return;
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      notify('Thiết bị hoặc trình duyệt chưa hỗ trợ Web Push.');
      return;
    }
    setPushBusy(true);
    let browserSubscription: PushSubscription | null = null;
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushStatus(permission === 'denied' ? 'denied' : 'off');
        notify('Bạn chưa cấp quyền thông báo.');
        return;
      }
      const configResponse = await fetch('/api/push/config', { cache: 'no-store' });
      if (!configResponse.ok) throw new Error('Push service is not configured');
      const config = await configResponse.json() as { enabled: boolean; publicKey?: string };
      if (!config.enabled || !config.publicKey) throw new Error('Push service is not configured');

      const registration = await navigator.serviceWorker.ready;
      browserSubscription = await registration.pushManager.getSubscription();
      if (!browserSubscription) {
        browserSubscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: toBase64UrlBytes(config.publicKey)
        });
      }
      const accessToken = localStorage.getItem(PUSH_TOKEN_KEY) || createPushAccessToken();
      // Persist the capability before the request. If the response is lost after D1 commits,
      // the next attempt reuses this token and the Worker returns the same registration.
      localStorage.setItem(PUSH_TOKEN_KEY, accessToken);
      const response = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subscription: browserSubscription.toJSON(), accessToken })
      });
      if (!response.ok) throw new Error('Could not save push subscription');
      const result = await response.json() as { subscriptionId: string };
      localStorage.setItem(PUSH_ID_KEY, result.subscriptionId);
      resumePushSync();
      setPushStatus('on');
      notify('Đã bật thông báo.');
    } catch {
      // Keep the browser subscription and capability token: the server may have committed
      // the registration even if the response was lost. A retry can safely recover it.
      notify('Chưa bật được thông báo. Bạn có thể thử lại sau.');
    } finally {
      setPushBusy(false);
    }
  };

  const disablePush = async () => {
    if (pushBusy) return;
    if (!window.confirm('Tắt thông báo và yêu cầu xóa đăng ký cùng các lịch gửi đang chờ trên máy chủ?')) return;
    pausePushSync();
    await waitForPushSync();
    const subscriptionId = localStorage.getItem(PUSH_ID_KEY);
    const accessToken = localStorage.getItem(PUSH_TOKEN_KEY);
    if (!subscriptionId || !accessToken) {
      resumePushSync();
      notify('Không tìm thấy thông tin đăng ký trên thiết bị này.');
      return;
    }
    setPushBusy(true);
    try {
      const response = await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + accessToken },
        body: JSON.stringify({ subscriptionId })
      });
      if (!response.ok) throw new Error('Server deletion failed');
      clearLocalPushJobs();
      localStorage.removeItem(PUSH_ID_KEY);
      localStorage.removeItem(PUSH_TOKEN_KEY);
      setPushStatus('off');
      let browserRemoved = true;
      try {
        const registration = await navigator.serviceWorker.ready;
        const current = await registration.pushManager.getSubscription();
        if (current) browserRemoved = await current.unsubscribe();
      } catch {
        browserRemoved = false;
      }
      notify(browserRemoved
        ? 'Đã tắt và xóa đăng ký thông báo trên máy chủ.'
        : 'Đã xóa dữ liệu trên máy chủ, nhưng trình duyệt chưa xác nhận xóa đăng ký cục bộ.');
    } catch {
      resumePushSync();
      notify('Chưa xác nhận được việc xóa trên máy chủ. Thông tin đăng ký vẫn được giữ để bạn thử lại.');
    } finally {
      setPushBusy(false);
    }
  };

  const sendPushTest = async () => {
    if (pushBusy) return;
    const subscriptionId = localStorage.getItem(PUSH_ID_KEY);
    const accessToken = localStorage.getItem(PUSH_TOKEN_KEY);
    if (!subscriptionId || !accessToken) {
      setPushStatus('off');
      notify('Chưa có đăng ký thông báo trên thiết bị này.');
      return;
    }
    setPushBusy(true);
    try {
      const response = await fetch('/api/push/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + accessToken },
        body: JSON.stringify({ subscriptionId })
      });
      if (response.status === 429) {
        notify('Vui lòng chờ một phút trước khi gửi thử lại.');
        return;
      }
      if (!response.ok) throw new Error('Test push failed');
      const result = await response.json() as { delivered: boolean; removed?: boolean };
      if (result.removed) {
        try {
          const registration = await navigator.serviceWorker.ready;
          const current = await registration.pushManager.getSubscription();
          if (current) await current.unsubscribe();
        } catch {
          // The server registration is already deleted; a stale browser subscription can be removed in browser settings.
        }
        clearLocalPushJobs();
        localStorage.removeItem(PUSH_ID_KEY);
        localStorage.removeItem(PUSH_TOKEN_KEY);
        setPushStatus('off');
        notify('Đăng ký đã hết hiệu lực và được xóa.');
      } else {
        notify('Đã yêu cầu gửi thông báo thử.');
      }
    } catch {
      notify('Chưa gửi được thông báo thử.');
    } finally {
      setPushBusy(false);
    }
  };

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2600);
  };

  const record = async (note: Note, action: Activity['action']) => {
    const activity: Activity = {
      id: makeId(), noteId: note.id, action, content: note.content, at: new Date().toISOString()
    };
    await saveActivity(activity);
    setActivities(items => [activity, ...items]);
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
      hiddenTodayKeys: old?.hiddenTodayKeys,
      pinned: old?.pinned ?? false, completedAt: old?.completedAt,
      group: draftNoteGroup === "Chưa phân nhóm" ? undefined : draftNoteGroup
    };
    try {
      await saveNote(note);
      await record(note, old ? 'edited' : 'created');
      await refresh();
      setContent('');
      setReminderAt('');
      setShowReminder(false);
      setEditingId(null);
      setDraftNoteGroup("Chưa phân nhóm");
      notify(old ? 'Đã cập nhật ghi chú' : 'Đã lưu ghi chú');
    } catch {
      notify('Chưa lưu được. Vui lòng thử lại.');
    } finally { setBusy(false); }
  };

  const startEdit = (note: Note) => {
    setEditingId(note.id);
    setContent(note.content);
    setReminderAt(toLocalInput(note.reminderAt));
    setShowReminder(Boolean(note.reminderAt));
    setDraftNoteGroup(note.group || "Chưa phân nhóm");
    setTab('notes');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEdit = () => {
    setEditingId(null); setContent(''); setReminderAt(''); setShowReminder(false); setDraftNoteGroup("Chưa phân nhóm");
  };

  const saveTodayChecklistItem = async () => {
    const value = todayItemDraft.trim();
    if (!value) return;
    const old = editingTodayItemId ? todayItems.find(item => item.id === editingTodayItemId) : undefined;
    const template = old?.recurringFromId ? todayItems.find(item => item.id === old.recurringFromId) : old;
    const now = new Date().toISOString();
    const item: TodayItem = { id: old?.id ?? makeId(), content: value, dateKey: old?.dateKey ?? today, createdAt: old?.createdAt ?? now, updatedAt: now, completedAt: old?.completedAt, recurringFromId: old?.recurringFromId };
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
      notify(old ? "Đã cập nhật mục hôm nay" : "Đã thêm vào danh sách hôm nay");
    } catch { notify("Chưa lưu được mục này."); }
  };

  const completeTodayItem = async (item: TodayItem) => {
    const updated = { ...item, completedAt: item.completedAt ? undefined : new Date().toISOString(), updatedAt: new Date().toISOString() };
    try { await saveTodayItem(updated); await refresh(); }
    catch { notify("Chưa cập nhật được mục này."); }
  };

  const removeTodayItem = async (item: TodayItem) => {
    const isRecurringTemplate = Boolean(item.repeatDaily && !item.recurringFromId);
    const message = isRecurringTemplate
      ? "Xoá mục lặp hằng ngày? Mục này sẽ không tự xuất hiện vào những ngày sau. Lịch sử cũ vẫn được giữ."
      : "Xoá mục này khỏi danh sách hôm nay?";
    if (!window.confirm(message)) return;
    try { await deleteTodayItem(item.id); await refresh(); notify("Đã xoá mục hôm nay"); }
    catch { notify("Chưa xoá được mục này."); }
  };

  const hideNoteToday = async (note: Note) => {
    const updated = { ...note, hiddenTodayKeys: [...(note.hiddenTodayKeys ?? []), today], updatedAt: new Date().toISOString() };
    try { await saveNote(updated); await refresh(); notify("Đã ẩn ghi nhớ khỏi danh sách hôm nay"); }
    catch { notify("Chưa cập nhật được mục này."); }
  };

  const hideMedicationSlotToday = async (medication: Medication, slotTime: string) => {
    const key = today + ":" + (slotTime || "unscheduled");
    const updated = { ...medication, hiddenTodayKeys: [...(medication.hiddenTodayKeys ?? []), key], updatedAt: new Date().toISOString() };
    try { await saveMedication(updated); await refresh(); notify("Đã ẩn lần này khỏi hôm nay"); }
    catch { notify("Chưa cập nhật được mục này."); }
  };

  const toggleComplete = async (note: Note) => {
    const completed = !note.completedAt;
    const updated = { ...note, completedAt: completed ? new Date().toISOString() : undefined, updatedAt: new Date().toISOString() };
    await saveNote(updated);
    await record(updated, completed ? 'completed' : 'reopened');
    await refresh();
    notify(completed ? 'Đã đánh dấu hoàn thành' : 'Đã chuyển về chưa hoàn thành');
  };

  const togglePin = async (note: Note) => {
    const updated = { ...note, pinned: !note.pinned, updatedAt: new Date().toISOString() };
    await saveNote(updated);
    await record(updated, updated.pinned ? 'pinned' : 'unpinned');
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
    if (!window.confirm(`Xóa nhóm "${group.name}"? Ghi chú bên trong vẫn được giữ.`)) return;
    for (const note of notes.filter(item => item.group === group.name)) {
      await saveNote({ ...note, group: undefined, updatedAt: new Date().toISOString() });
    }
    await deleteNoteGroup(group.id);
    if (selectedNoteGroup === group.name) setSelectedNoteGroup("Tất cả");
    await refresh();
    notify("Đã xóa nhóm. Ghi chú vẫn được giữ.");
  };

  const remove = async (note: Note) => {
    if (!window.confirm('Xoá ghi nhớ này khỏi thiết bị?')) return;
    await record(note, 'deleted');
    await deleteNote(note.id);
    await refresh();
    notify('Đã xoá ghi nhớ');
  };

  const addMedication = async () => {
    const name = medicationName.trim();
    const dosage = medicationDosage.trim();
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
      times: medicationTimes.map(value => value.trim()).filter(Boolean).slice(0, 2),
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
    setShowMedicationForm(true);
  };

  const cancelMedicationEdit = () => {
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
    try {
      if (existing) {
        await deleteDoseEvent(existing.id);
        setDoseEvents(items => items.filter(event => event.id !== existing.id));
        notify('Đã bỏ xác nhận lần này');
      } else {
        const event: DoseEvent = {
          id: eventId, medicationId: medication.id, medicationName: medication.name,
          dosage: medication.dosage || '', dateKey, slotTime: slotTime || undefined,
          status: 'taken', confirmedAt: new Date().toISOString()
        };
        await saveDoseEvent(event);
        setDoseEvents(items => [event, ...items]);
        notify('Đã ghi nhận lần uống này');
      }
    } catch {
      notify('Chưa cập nhật được xác nhận. Vui lòng thử lại.');
    }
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
    if (!window.confirm('Xóa thuốc này khỏi danh sách? Lịch sử xác nhận trước đây vẫn được giữ.')) return;
    try {
      await deleteMedication(medication.id);
      await refresh();
      notify('Đã xóa thuốc khỏi danh sách');
    } catch {
      notify('Chưa xóa được thuốc.');
    }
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

  const heading = tab === 'today' ? 'Hôm nay' : tab === 'medication' ? 'Thuốc' : tab === 'notes' ? 'Ghi chú' : tab === 'history' ? 'Lịch sử' : 'Cài đặt';
  const subtitle = '';

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); setTab('today'); }}>
        <span className="brand-mark"><FileText size={20} /></span>
        <span><strong>DailyNote</strong></span>
      </a>
      <nav className="side-nav">
        {tabs.map(item => <button key={item.id} className={tab === item.id ? 'nav-item active' : 'nav-item'} onClick={() => setTab(item.id)}>
          <item.icon size={18} strokeWidth={1.8} /><span>{item.label}</span>
          {item.id === 'today' && todaysReminders.length > 0 && <em>{todaysReminders.length}</em>}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <button className="settings-button" onClick={() => setTab('settings')}><Settings size={17} /> Cài đặt</button>
        <div className="version">DAILYNOTE · BẢN ĐẦU TIÊN</div>
      </div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <div className="mobile-brand"><span className="brand-mark"><FileText size={18} /></span><strong>DailyNote</strong></div>
        <button className="icon-button" aria-label="Cài đặt" onClick={() => setTab('settings')}><Settings size={19}/></button>
      </header>

      <div className="content-wrap">
        <section className="page-heading">
          <div>
            <div className="eyebrow">{new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</div>
            <h1>{heading}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="heading-decoration"><Sparkles size={22} strokeWidth={1.5}/></div>
        </section>

        {tab === 'today' && <>
          <section className="section-block">
            <div className="section-title"><div><span className="section-icon"><CheckCircle2 size={17}/></span><h3>Hôm nay cần làm</h3></div><span className="count">{medicationsForToday.reduce((count, item) => count + (item.times?.length || (item.reminderAt ? 1 : 0)), 0) + todaysReminders.length + todayItems.filter(item => item.dateKey === today).length}</span><button className="inline-link" onClick={() => { setEditingTodayItemId(null); setTodayItemDraft(""); setTodayItemRepeatDaily(false); setShowTodayItemEditor(true); }}><Plus size={15}/>Thêm mục</button></div>
            {medicationsForToday.length > 0 && <><p className="medication-daily-hint">Thuốc theo giờ đã đặt</p>
            <div className="note-list">{medicationsForToday.flatMap(medication => {
              const slots = medication.times?.length ? medication.times : [medication.reminderAt ? new Date(medication.reminderAt).toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'}) : ''];
              return slots.filter(slotTime => !medication.hiddenTodayKeys?.includes(today + ":" + (slotTime || "unscheduled"))).map(slotTime => {
                const event = doseEvents.find(item => item.medicationId === medication.id && item.dateKey === today && (item.slotTime || '') === slotTime)
                  ?? doseEvents.find(item => !item.dateKey && item.medicationId === medication.id && item.scheduledAt && localDateKey(new Date(item.scheduledAt)) === today && !slotTime);
                return <article className={event ? 'note-row completed' : 'note-row'} key={medication.id + '-' + (slotTime || 'unscheduled')}>
                  <button className={event ? 'check-button checked' : 'check-button'} aria-label={event ? 'Bỏ xác nhận lần này' : 'Xác nhận lần này'} onClick={() => void toggleMedicationToday(medication, slotTime)}>{event ? <Check size={15}/> : <span/>}</button>
                  <div className="note-body">
                    <div className="note-text">{medication.name}{slotTime ? <span className="daily-dose-time"> · {slotTime}</span> : null}</div>
                    <div className="note-meta">
                      {medication.dosage && <span>{medication.dosage}</span>}
                      {event ? <span><CheckCheck size={13}/>Xác nhận lúc {timeLabel(event.confirmedAt)}</span> : <span>Chưa xác nhận</span>}
                      {event?.takenAt && <span>Đã uống lúc {timeLabel(event.takenAt)}</span>}
                    </div>
                    {event && editingTakenAtId === event.id && <div className="taken-at-editor">
                      <label>Thời gian đã uống (không bắt buộc)</label>
                      <input type="datetime-local" value={takenAtDraft} onChange={e => setTakenAtDraft(e.target.value)} />
                      <button className="text-action" onClick={() => { void updateTakenAt(event, takenAtDraft).then(saved => { if (saved) setEditingTakenAtId(null); }); }}>Lưu thời gian</button>
                      <button className="text-action" onClick={() => setEditingTakenAtId(null)}>Huỷ</button>
                    </div>}
                  </div>
                  <div className="note-actions"><button aria-label="Sửa lịch thuốc" title="Sửa thuốc" onClick={() => { startEditMedication(medication); setTab("medication"); }}><Pencil size={16}/></button><button aria-label="Ẩn lần này khỏi hôm nay" title="Chỉ ẩn khỏi hôm nay" onClick={() => void hideMedicationSlotToday(medication, slotTime)}><X size={16}/></button></div>
                  {event && editingTakenAtId !== event.id && <button className="text-action taken-at-button" onClick={() => { setTakenAtDraft(toLocalInput(event.takenAt)); setEditingTakenAtId(event.id); }}>{event.takenAt ? 'Sửa giờ uống' : 'Thêm giờ uống'}</button>}
                </article>;
              });
            })}</div></>}
            {todaysReminders.length > 0 && <><p className="medication-daily-hint">Việc cần làm</p><div className="note-list">{todaysReminders.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove} onRemoveToday={hideNoteToday}/>)}</div></>}
            {todayItems.some(item => item.dateKey === today) && <><p className="medication-daily-hint">Mục khác</p><div className="note-list">{todayItems.filter(item => item.dateKey === today).map(item => <article className={item.completedAt ? "note-row completed" : "note-row"} key={item.id}><button className={item.completedAt ? "check-button checked" : "check-button"} aria-label={item.completedAt ? "Bỏ xác nhận mục" : "Xác nhận mục"} onClick={() => void completeTodayItem(item)}>{item.completedAt ? <Check size={15}/> : <span/>}</button><div className="note-body" role="button" tabIndex={0} aria-label={`Chỉnh sửa mục: ${item.content}`} onClick={() => { const source = item.recurringFromId ? todayItems.find(entry => entry.id === item.recurringFromId) : item; setEditingTodayItemId(item.id); setTodayItemDraft(item.content); setTodayItemRepeatDaily(Boolean(source?.repeatDaily)); setShowTodayItemEditor(true); }} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const source = item.recurringFromId ? todayItems.find(entry => entry.id === item.recurringFromId) : item; setEditingTodayItemId(item.id); setTodayItemDraft(item.content); setTodayItemRepeatDaily(Boolean(source?.repeatDaily)); setShowTodayItemEditor(true); } }}><div className="note-text">{item.content}</div><div className="note-meta">{item.completedAt ? <span><CheckCheck size={13}/>Đã xác nhận lúc {timeLabel(item.completedAt)}</span> : null}</div></div><div className="note-actions"><button className="edit-action" aria-label="Sửa mục hôm nay" onClick={() => { const source = item.recurringFromId ? todayItems.find(entry => entry.id === item.recurringFromId) : item; setEditingTodayItemId(item.id); setTodayItemDraft(item.content); setTodayItemRepeatDaily(Boolean(source?.repeatDaily)); setShowTodayItemEditor(true); }}><Pencil size={17}/></button><button className="delete-action" aria-label="Xoá mục hôm nay" onClick={() => void removeTodayItem(item)}><Trash2 size={17}/></button></div></article>)}</div></>}
            {showTodayItemEditor && <div className="today-item-editor"><input ref={todayItemInputRef} value={todayItemDraft} onChange={e => setTodayItemDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void saveTodayChecklistItem(); if (e.key === "Escape") { setTodayItemDraft(""); setTodayItemRepeatDaily(false); setEditingTodayItemId(null); setShowTodayItemEditor(false); } }} placeholder="Nhập nội dung cần xác nhận..." aria-label="Mục cần xác nhận hôm nay"/><label className="repeat-daily-option"><input type="checkbox" checked={todayItemRepeatDaily} onChange={e => setTodayItemRepeatDaily(e.target.checked)}/>Lặp lại mỗi ngày</label><button className="primary-button" disabled={!todayItemDraft.trim()} onClick={() => void saveTodayChecklistItem()}>{editingTodayItemId ? "Lưu thay đổi" : "Lưu mục"}</button><button className="text-action" onClick={() => { setTodayItemDraft(""); setTodayItemRepeatDaily(false); setEditingTodayItemId(null); setShowTodayItemEditor(false); }}>Huỷ</button></div>}
            {!medicationsForToday.some(item => (item.times?.length ? item.times : [item.reminderAt ? new Date(item.reminderAt).toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'}) : '']).some(slot => !item.hiddenTodayKeys?.includes(today + ":" + (slot || "unscheduled")))) && todaysReminders.length === 0 && !todayItems.some(item => item.dateKey === today) && <div className="quiet-empty">Hôm nay chưa có gì cần xác nhận.</div>}
          </section>

          {importantNotes.length > 0 && <section className="section-block important-notes"><div className="section-title"><div><span className="section-icon important-icon"><Star size={18}/></span><h3>Ghi chú quan trọng</h3></div><span className="count">{importantNotes.length}</span></div><div className="note-list">{importantNotes.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove}/>)}</div></section>}

        </>}

        {tab === 'notes' && <section className="section-block notes-page">
          <section className="capture-card">
            <div className="capture-top"><div><span className="capture-kicker">{editingId ? 'SỬA GHI NHỚ' : 'GHI NHỚ'}</span><h2>{editingId ? 'Sửa nội dung' : 'Bạn cần nhớ gì?'}</h2></div><button type="button" className="capture-icon" aria-label="Bắt đầu ghi nhớ nhanh" title="Ghi nhớ nhanh" onClick={() => captureInputRef.current?.focus()}><Plus size={19}/></button></div>
            <textarea ref={captureInputRef} value={content} onChange={e => setContent(e.target.value)} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void addNote(); }} placeholder="Nhập điều cần nhớ..." rows={2} aria-label="Nội dung ghi nhớ" />
            {showReminder && <div className="reminder-picker"><CalendarClock size={17}/><label htmlFor="reminder-date">Nhắc tôi vào</label><input id="reminder-date" type="datetime-local" value={reminderAt} onChange={e => setReminderAt(e.target.value)} /><button aria-label="Đóng chọn thời gian" onClick={() => { setShowReminder(false); setReminderAt(''); }}><X size={16}/></button></div>}
            <div className="capture-actions"><div className="capture-left-actions"><button className={showReminder ? 'text-action selected' : 'text-action'} onClick={() => setShowReminder(!showReminder)}><CalendarClock size={17}/> {showReminder ? 'Bỏ thời gian nhắc' : 'Thêm thời gian nhắc'}</button>{editingId && <button className="text-action" onClick={cancelEdit}>Huỷ sửa</button>}</div><button className="primary-button" disabled={!content.trim() || busy} onClick={() => void addNote()}>{busy ? 'Đang lưu...' : editingId ? 'Lưu thay đổi' : 'Lưu ghi chú'} <ChevronRight size={16}/></button></div>
            <div className="note-draft-group"><label htmlFor="note-group">Nhóm</label><select id="note-group" value={draftNoteGroup} onChange={e => setDraftNoteGroup(e.target.value)}>{visibleNoteGroups.map(group => <option key={group} value={group}>{group}</option>)}</select></div>
          </section>
          <div className="search-box"><Search size={18}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm trong ghi chú..." /><kbd>⌘ K</kbd></div>
          {importantNotes.length > 0 && <section className="notes-important-block">
            <div className="section-title"><div><span className="section-icon important-icon"><Star size={18}/></span><h3>Quan trọng</h3></div><span className="count">{importantNotes.length}</span></div>
            <div className="note-list">{importantNotes.filter(note => note.content.toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi"))).map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove} onMoveGroup={moveNoteGroup} groups={visibleNoteGroups}/>)}</div>
          </section>}
          <div className="note-group-toolbar">
            <div className="note-group-filters">
              {["Tất cả", ...visibleNoteGroups].map(group => <button key={group} className={selectedNoteGroup === group ? "group-filter active" : "group-filter"} onClick={() => setSelectedNoteGroup(group)}>{group}</button>)}
            </div>
            <button className="text-action add-group-button" onClick={() => void createNoteGroup()}><FolderPlus size={17}/>Thêm nhóm</button>
          </div>
          <div className="section-title"><div><h3>{selectedNoteGroup === "Tất cả" ? "Tất cả ghi chú" : selectedNoteGroup}</h3></div><span className="count">{filtered.length}</span></div>
          {filtered.length ? <div className="note-list">{filtered.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove} onMoveGroup={moveNoteGroup} groups={visibleNoteGroups}/>)}</div> : <div className="empty-card"><span className="empty-illustration"><Search size={22}/></span><div><strong>Không có ghi chú</strong><p>Thử chọn nhóm khác hoặc tạo ghi chú mới ở phía trên.</p></div></div>}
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
            <label>Liều dùng (không bắt buộc)<input value={medicationDosage} onChange={e => setMedicationDosage(e.target.value)} placeholder="Ví dụ: 1 viên" /></label>
            <div className="medication-times-field">
              <div className="medication-times-heading"><span>Giờ uống trong ngày (không bắt buộc)</span>{medicationTimes.length < 2 && <button type="button" className="text-action" onClick={() => setMedicationTimes(items => [...items, ''])}><Plus size={13}/>Thêm giờ thứ hai</button>}</div>
              {medicationTimes.map((time, index) => <div className="medication-time-input" key={index}>
                <label>{index === 0 ? 'Lần 1' : 'Lần 2'}<input type="time" value={time} onChange={e => setMedicationTimes(items => items.map((item, i) => i === index ? e.target.value : item))} /></label>
                {index > 0 && <button type="button" className="text-action" onClick={() => setMedicationTimes(items => items.filter((_, i) => i !== index))}>Xóa giờ này</button>}
              </div>)}
            </div>
            <label>Ngày giờ nhắc một lần (không bắt buộc)<input type="datetime-local" value={medicationReminderAt} onChange={e => setMedicationReminderAt(e.target.value)} /></label>
            <label>Ghi chú (không bắt buộc)<input value={medicationInstructions} onChange={e => setMedicationInstructions(e.target.value)} placeholder="Ví dụ: theo đơn / sau bữa ăn" /></label>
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
          {todayItems.some(item => item.completedAt) && <section className="section-block"><div className="section-title"><div><h3>Mục đã xác nhận</h3></div><span className="count">{todayItems.filter(item => item.completedAt).length}</span></div><div className="timeline">{todayItems.filter(item => item.completedAt).map(item => <div className="timeline-item" key={item.id}><span className="timeline-dot done"><Check size={12}/></span><div className="timeline-content"><strong>{item.content}</strong><p>Đã xác nhận · {dateLabel(item.completedAt!) } · {timeLabel(item.completedAt!)}</p></div></div>)}</div></section>}
          <section className="section-block"><div className="section-title"><div><h3>Dòng thời gian hoạt động</h3></div><span className="count">{activities.length}</span></div>
          {activities.length ? <div className="timeline">{activities.map(item => <div className="timeline-item" key={item.id}><span className={item.action === 'completed' ? 'timeline-dot done' : 'timeline-dot'}>{item.action === 'completed' ? <Check size={12}/> : <History size={11}/>}</span><div className="timeline-content"><strong>{activityLabel(item.action)}</strong><p>{item.content}</p><p>{dateLabel(item.at)} · {timeLabel(item.at)}</p></div></div>)}</div> : <div className="empty-card"><span className="empty-illustration"><History size={22}/></span><div><strong>Chưa có hoạt động</strong><p>Lịch sử sẽ lưu lại khi bạn tạo, sửa hoặc hoàn thành ghi nhớ.</p></div></div>}
        </section>
        </>}

        {tab === 'settings' && <section className="section-block settings-page">
          <section className="settings-card">
            <div className="settings-card-heading"><Bell size={22}/><div><h2>Thông báo nhắc nhở</h2><p>Nhận thông báo từ DailyNote khi đến lịch nhắc.</p></div></div>
            <div className="settings-status"><span>Trạng thái</span><strong>{!PUSH_SETUP_READY ? 'Máy chủ chưa sẵn sàng' : pushStatus === 'on' ? 'Đang bật' : pushStatus === 'denied' ? 'Đã bị chặn trong trình duyệt' : pushStatus === 'unsupported' ? 'Thiết bị chưa hỗ trợ' : 'Chưa bật'}</strong></div>
            <p className="settings-description">Chức năng đang chờ cấu hình và kiểm tra máy chủ. Khi sẵn sàng, chỉ khi bạn chủ động bật, DailyNote mới gửi Push Subscription lên Cloudflare. Ghi chú, tên thuốc và nội dung lịch nhắc không được gửi.</p>
            {pushStatus === 'on' ? <div className="settings-actions"><button className="primary-button" type="button" onClick={() => void sendPushTest()} disabled={pushBusy}>{pushBusy ? 'Đang xử lý…' : 'Gửi thông báo thử'}</button><button className="secondary-button" type="button" onClick={() => void disablePush()} disabled={pushBusy}>Tắt và xóa đăng ký</button></div> : <button className="primary-button" type="button" onClick={() => void enablePush()} disabled={!PUSH_SETUP_READY || pushBusy || pushStatus === 'unsupported' || pushStatus === 'denied'}>{pushBusy ? 'Đang xử lý…' : PUSH_SETUP_READY ? 'Bật thông báo' : 'Chưa khả dụng'}</button>}
          </section>
          <section className="settings-card privacy-card">
            <div className="settings-card-heading"><Settings size={22}/><div><h2>Quyền riêng tư</h2><p>Dữ liệu cá nhân tiếp tục được lưu trên thiết bị.</p></div></div>
            <ul>
              <li>Ghi chú, tên thuốc và lịch sử không được gửi lên Cloudflare.</li>
              <li>Push Subscription chỉ được gửi lên máy chủ khi bạn chủ động bật và đồng ý.</li>
              <li>Bạn có thể tắt thông báo và yêu cầu xóa đăng ký bất cứ lúc nào.</li>
              <li>Nếu không bật thông báo, DailyNote vẫn sử dụng bình thường.</li>
            </ul>
          </section>
        </section>}

        <footer className="page-footer"><span>DailyNote</span><span>Ít phải nhớ hơn. Sống trọn vẹn hơn.</span></footer>
      </div>
    </main>

    <nav className="mobile-nav">{tabs.map(item => <button key={item.id} className={tab === item.id ? 'mobile-nav-item active' : 'mobile-nav-item'} onClick={() => setTab(item.id)}><item.icon size={19}/><span>{item.label}</span></button>)}</nav>
    {toast && <div className="toast"><CheckCircle2 size={17}/>{toast}</div>}
  </div>;
}

function activityLabel(action: Activity['action']) {
  const labels: Record<Activity['action'], string> = {
    created: 'Đã tạo ghi nhớ', edited: 'Đã chỉnh sửa ghi nhớ', completed: 'Đã hoàn thành',
    reopened: 'Đã mở lại ghi nhớ', pinned: 'Đã đánh dấu quan trọng', unpinned: 'Đã bỏ đánh dấu quan trọng', deleted: 'Đã xoá ghi nhớ'
  };
  return labels[action];
}

function NoteRow({ note, onEdit, onComplete, onPin, onDelete, onRemoveToday, onMoveGroup, groups }: {
  note: Note; onEdit: (note: Note) => void; onComplete: (note: Note) => void;
  onPin: (note: Note) => void; onDelete: (note: Note) => void; onRemoveToday?: (note: Note) => void;
  onMoveGroup?: (note: Note, group: string) => void; groups?: string[];
}) {
  return <article className={note.completedAt ? 'note-row completed' : 'note-row'}>
    <button className={note.completedAt ? 'check-button checked' : 'check-button'} aria-label={note.completedAt ? 'Bỏ hoàn thành' : 'Đánh dấu hoàn thành'} onClick={() => onComplete(note)}>{note.completedAt ? <Check size={15}/> : <span/>}</button>
    <div className="note-body"><div className="note-text">{note.content}</div><div className="note-meta">{note.group && <span><Folder size={13}/>{note.group}</span>}{note.reminderAt && <span><Clock3 size={13}/>{dateLabel(note.reminderAt)} · {timeLabel(note.reminderAt)}</span>}{note.completedAt && <span><CheckCheck size={13}/>Đã hoàn thành</span>}{!note.reminderAt && !note.completedAt && <span>{dateLabel(note.createdAt)}</span>}</div>{groups && onMoveGroup && <select className="note-row-group" aria-label="Chọn nhóm ghi chú" value={note.group || "Chưa phân nhóm"} onChange={e => onMoveGroup(note, e.target.value)}>{groups.map(group => <option key={group} value={group}>{group}</option>)}</select>}</div>
    <div className="note-actions">{onRemoveToday && <button aria-label="Ẩn khỏi danh sách hôm nay" title="Chỉ ẩn khỏi hôm nay" onClick={() => onRemoveToday(note)} className="delete-action"><X size={16}/></button>}<button aria-label="Chỉnh sửa ghi chú" onClick={() => onEdit(note)} className="edit-action"><Pencil size={14}/></button><button aria-label={note.pinned ? 'Bỏ đánh dấu quan trọng' : 'Đánh dấu quan trọng'} title={note.pinned ? "Bỏ quan trọng" : "Đánh dấu quan trọng"} onClick={() => onPin(note)} className={note.pinned ? 'pin-action pinned' : 'pin-action'}><Star size={17} fill={note.pinned ? "currentColor" : "none"}/></button><button aria-label="Xoá ghi chú" onClick={() => onDelete(note)} className="delete-action"><Trash2 size={15}/></button></div>
  </article>;
}
