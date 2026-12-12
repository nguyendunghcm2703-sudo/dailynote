import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock, Check, CheckCheck, ChevronRight, CircleHelp, Clock3,
  FileText, History, Pin, Plus, Search, Settings, Sparkles, Trash2, X,
  Pill, Sun, CalendarDays, Bell, CheckCircle2, Pencil
} from 'lucide-react';
import {
  deleteNote, getActivities, getNotes, saveActivity, saveNote,
  type Activity, type Note
} from './storage';

type Tab = 'today' | 'medication' | 'notes' | 'history';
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

export default function App() {
  const [tab, setTab] = useState<Tab>('today');
  const [notes, setNotes] = useState<Note[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [content, setContent] = useState('');
  const [reminderAt, setReminderAt] = useState('');
  const [showReminder, setShowReminder] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  const refresh = async () => {
    const [storedNotes, storedActivities] = await Promise.all([getNotes(), getActivities()]);
    setNotes(storedNotes);
    setActivities(storedActivities);
  };

  useEffect(() => {
    void refresh().catch(() => notify('Không thể đọc dữ liệu trên thiết bị này.'));
  }, []);

  const today = localDateKey(new Date());
  const todaysReminders = useMemo(() => notes.filter(n => n.reminderAt && localDateKey(new Date(n.reminderAt)) === today && new Date(n.reminderAt).getTime() >= Date.now() && !n.completedAt), [notes, today]);
  const overdue = useMemo(() => notes.filter(n => n.reminderAt && n.reminderAt < new Date().toISOString() && !n.completedAt), [notes]);
  const filtered = useMemo(() => notes.filter(n => n.content.toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi'))), [notes, query]);
  const pinned = notes.filter(n => n.pinned && !n.completedAt);
  const active = notes.filter(n => !n.completedAt);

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
      pinned: old?.pinned ?? false, completedAt: old?.completedAt
    };
    try {
      await saveNote(note);
      await record(note, old ? 'edited' : 'created');
      await refresh();
      setContent('');
      setReminderAt('');
      setShowReminder(false);
      setEditingId(null);
      notify(old ? 'Đã cập nhật ghi nhớ' : 'Đã lưu ghi nhớ');
    } catch {
      notify('Chưa lưu được. Vui lòng thử lại.');
    } finally { setBusy(false); }
  };

  const startEdit = (note: Note) => {
    setEditingId(note.id);
    setContent(note.content);
    setReminderAt(toLocalInput(note.reminderAt));
    setShowReminder(Boolean(note.reminderAt));
    setTab('today');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEdit = () => {
    setEditingId(null); setContent(''); setReminderAt(''); setShowReminder(false);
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

  const remove = async (note: Note) => {
    if (!window.confirm('Xoá ghi nhớ này khỏi thiết bị?')) return;
    await record(note, 'deleted');
    await deleteNote(note.id);
    await refresh();
    notify('Đã xoá ghi nhớ');
  };

  const heading = tab === 'today' ? 'Hôm nay' : tab === 'medication' ? 'Thuốc' : tab === 'notes' ? 'Ghi chú' : 'Lịch sử';
  const subtitle = tab === 'today' ? 'Một ngày nhẹ nhàng, không bỏ sót điều quan trọng.' : tab === 'notes' ? 'Những điều bạn muốn giữ lại.' : tab === 'history' ? 'Nhìn lại những gì đã được ghi nhận.' : 'Theo dõi lịch uống thuốc một cách rõ ràng.';

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); setTab('today'); }}>
        <span className="brand-mark"><FileText size={20} /></span>
        <span><strong>DailyNote</strong><small>Remember less. Live more.</small></span>
      </a>
      <div className="nav-label">KHÔNG GIAN CỦA BẠN</div>
      <nav className="side-nav">
        {tabs.map(item => <button key={item.id} className={tab === item.id ? 'nav-item active' : 'nav-item'} onClick={() => setTab(item.id)}>
          <item.icon size={18} strokeWidth={1.8} /><span>{item.label}</span>
          {item.id === 'today' && todaysReminders.length > 0 && <em>{todaysReminders.length}</em>}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="offline-pill"><span /> Dữ liệu lưu trên thiết bị</div>
        <button className="settings-button" onClick={() => notify('Cài đặt sẽ được bổ sung ở giai đoạn tiếp theo.')}><Settings size={17} /> Cài đặt</button>
        <div className="version">DAILYNOTE · BẢN ĐẦU TIÊN</div>
      </div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <div className="mobile-brand"><span className="brand-mark"><FileText size={18} /></span><strong>DailyNote</strong></div>
        <div className="topbar-note"><span className="status-dot" /> Lưu trữ ngoại tuyến</div>
        <button className="icon-button" aria-label="Cài đặt" onClick={() => notify('Cài đặt sẽ được bổ sung ở giai đoạn tiếp theo.')}><Settings size={19}/></button>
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
          <section className="capture-card">
            <div className="capture-top"><div><span className="capture-kicker">{editingId ? 'CHỈNH SỬA GHI NHỚ' : 'GHI NHỚ NHANH'}</span><h2>{editingId ? 'Cập nhật điều bạn muốn nhớ.' : 'Bạn không muốn quên điều gì?'}</h2></div><span className="capture-icon"><Plus size={19}/></span></div>
            <textarea value={content} onChange={e => setContent(e.target.value)} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void addNote(); }} placeholder="Viết điều cần nhớ ở đây..." rows={2} aria-label="Nội dung ghi nhớ" />
            {showReminder && <div className="reminder-picker"><CalendarClock size={17}/><label htmlFor="reminder-date">Nhắc tôi vào</label><input id="reminder-date" type="datetime-local" value={reminderAt} onChange={e => setReminderAt(e.target.value)} /><button aria-label="Đóng chọn thời gian" onClick={() => { setShowReminder(false); setReminderAt(''); }}><X size={16}/></button></div>}
            <div className="capture-actions"><div className="capture-left-actions"><button className={showReminder ? 'text-action selected' : 'text-action'} onClick={() => setShowReminder(!showReminder)}><CalendarClock size={17}/> {showReminder ? 'Bỏ thời gian nhắc' : 'Thêm thời gian nhắc'}</button>{editingId && <button className="text-action" onClick={cancelEdit}>Huỷ sửa</button>}</div><button className="primary-button" disabled={!content.trim() || busy} onClick={() => void addNote()}>{busy ? 'Đang lưu...' : editingId ? 'Lưu thay đổi' : 'Lưu ghi nhớ'} <ChevronRight size={16}/></button></div>
            <div className="capture-hint">Ghi trước, sắp xếp sau. Không cần chọn loại ghi nhớ.</div>
          </section>

          {overdue.length > 0 && <section className="section-block"><div className="section-title"><div><span className="section-icon warning"><Clock3 size={17}/></span><h3>Đang quá hạn</h3></div><span className="count">{overdue.length}</span></div><div className="note-list">{overdue.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove}/>)}</div></section>}

          <section className="section-block"><div className="section-title"><div><span className="section-icon"><CalendarDays size={17}/></span><h3>Hôm nay</h3></div><span className="count">{todaysReminders.length}</span></div>
            {todaysReminders.length ? <div className="note-list">{todaysReminders.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove}/>)}</div> : <div className="empty-card"><span className="empty-illustration"><Sun size={23}/></span><div><strong>Hôm nay đang khá thoáng</strong><p>Những việc có thời gian nhắc sẽ xuất hiện ở đây.</p></div></div>}
          </section>

          {pinned.length > 0 && <section className="section-block"><div className="section-title"><div><span className="section-icon"><Pin size={17}/></span><h3>Đã ghim</h3></div><span className="count">{pinned.length}</span></div><div className="note-list">{pinned.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove}/>)}</div></section>}

          <section className="section-block"><div className="section-title"><div><span className="section-icon"><FileText size={17}/></span><h3>Ghi nhớ gần đây</h3></div><button className="inline-link" onClick={() => setTab('notes')}>Xem tất cả <ChevronRight size={14}/></button></div>
            {active.length ? <div className="note-list">{active.filter(n => !n.reminderAt || localDateKey(new Date(n.reminderAt)) !== today).slice(0,4).map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove}/>)}</div> : <div className="quiet-empty">Chưa có ghi nhớ nào. Bắt đầu bằng ô ghi nhanh phía trên nhé.</div>}
          </section>
        </>}

        {tab === 'notes' && <section className="section-block notes-page">
          <div className="search-box"><Search size={18}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm trong ghi chú..." /><kbd>⌘ K</kbd></div>
          <div className="section-title"><div><h3>Tất cả ghi nhớ</h3></div><span className="count">{filtered.length}</span></div>
          {filtered.length ? <div className="note-list">{filtered.map(note => <NoteRow key={note.id} note={note} onEdit={startEdit} onComplete={toggleComplete} onPin={togglePin} onDelete={remove}/>)}</div> : <div className="empty-card"><span className="empty-illustration"><Search size={22}/></span><div><strong>Không tìm thấy ghi nhớ</strong><p>Thử một từ khoá khác hoặc tạo ghi nhớ mới ở màn hình Hôm nay.</p></div></div>}
        </section>}

        {tab === 'medication' && <section className="medication-placeholder">
          <div className="medication-symbol"><Pill size={27}/></div><span className="capture-kicker">THEO DÕI THUỐC</span><h2>Một nơi rõ ràng cho lịch uống thuốc.</h2><p>Phần này sẽ được xây dựng riêng với lịch uống, xác nhận từng lần và lịch sử không bị mất khi chỉnh sửa.</p><div className="coming-soon"><CircleHelp size={16}/> Đang trong kế hoạch triển khai</div><small>Chưa sử dụng DailyNote để theo dõi hoặc xác nhận liều thuốc ở phiên bản này.</small></section>}

        {tab === 'history' && <section className="section-block"><div className="section-title"><div><h3>Dòng thời gian hoạt động</h3></div><span className="count">{activities.length}</span></div>
          {activities.length ? <div className="timeline">{activities.map(item => <div className="timeline-item" key={item.id}><span className={item.action === 'completed' ? 'timeline-dot done' : 'timeline-dot'}>{item.action === 'completed' ? <Check size={12}/> : <History size={11}/>}</span><div className="timeline-content"><strong>{activityLabel(item.action)}</strong><p>{item.content}</p><p>{dateLabel(item.at)} · {timeLabel(item.at)}</p></div></div>)}</div> : <div className="empty-card"><span className="empty-illustration"><History size={22}/></span><div><strong>Chưa có hoạt động</strong><p>Lịch sử sẽ lưu lại khi bạn tạo, sửa hoặc hoàn thành ghi nhớ.</p></div></div>}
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
    reopened: 'Đã mở lại ghi nhớ', pinned: 'Đã ghim ghi nhớ', unpinned: 'Đã bỏ ghim', deleted: 'Đã xoá ghi nhớ'
  };
  return labels[action];
}

function NoteRow({ note, onEdit, onComplete, onPin, onDelete }: {
  note: Note; onEdit: (note: Note) => void; onComplete: (note: Note) => void;
  onPin: (note: Note) => void; onDelete: (note: Note) => void;
}) {
  return <article className={note.completedAt ? 'note-row completed' : 'note-row'}>
    <button className={note.completedAt ? 'check-button checked' : 'check-button'} aria-label={note.completedAt ? 'Bỏ hoàn thành' : 'Đánh dấu hoàn thành'} onClick={() => onComplete(note)}>{note.completedAt ? <Check size={15}/> : <span/>}</button>
    <div className="note-body"><div className="note-text">{note.content}</div><div className="note-meta">{note.reminderAt && <span><Clock3 size={13}/>{dateLabel(note.reminderAt)} · {timeLabel(note.reminderAt)}</span>}{note.completedAt && <span><CheckCheck size={13}/>Đã hoàn thành</span>}{!note.reminderAt && !note.completedAt && <span>{dateLabel(note.createdAt)}</span>}</div></div>
    <div className="note-actions"><button aria-label="Chỉnh sửa ghi nhớ" onClick={() => onEdit(note)} className="edit-action"><Pencil size={14}/></button><button aria-label={note.pinned ? 'Bỏ ghim' : 'Ghim ghi nhớ'} onClick={() => onPin(note)} className={note.pinned ? 'pin-action pinned' : 'pin-action'}><Pin size={15}/></button><button aria-label="Xoá ghi nhớ" onClick={() => onDelete(note)} className="delete-action"><Trash2 size={15}/></button></div>
  </article>;
}
