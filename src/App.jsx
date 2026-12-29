import React, { useState, useEffect, useMemo } from 'react';
import {
  Music,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Plus,
  X,
  Copy,
  Check,
  Trash2,
  Clock,
  Lock,
  AlertCircle,
  Pencil,
} from 'lucide-react';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
} from 'firebase/firestore';

// 👇 여기에 본인의 firebaseConfig 값을 붙여넣으세요!
const firebaseConfig = {
  apiKey: "AIzaSyAvcZO1GTU2gQ85KMl-RO8G8nluzCHyRnY",
  authDomain: "band-timetable-453f4.firebaseapp.com",
  projectId: "band-timetable-453f4",
  storageBucket: "band-timetable-453f4.firebasestorage.app",
  messagingSenderId: "278163621329",
  appId: "1:278163621329:web:c3b3bde2254a07c5d34cf0",
  measurementId: "G-DFBXTRQGR3"
};

const hasFirebase = Boolean(firebaseConfig && firebaseConfig.apiKey && firebaseConfig.apiKey !== "복사한_값");

let app = null;
let auth = null;
let db = null;

if (hasFirebase) {
  app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

const STORAGE_KEY = 'magenta_band_reservations_v1';
const HOURS = Array.from({ length: 15 }, (_, i) => i + 9); // 09:00 ~ 23:00 (그리드 눈금)
const START_TIME_OPTIONS = Array.from({ length: 30 }, (_, i) => 9 + i * 0.5); // 09:00 ~ 23:30
const END_TIME_OPTIONS = Array.from({ length: 30 }, (_, i) => 9.5 + i * 0.5); // 09:30 ~ 24:00
const DAY_LABELS = ['월', '화', '수', '목', '금', '토', '일'];
const COLOR_OPTIONS = [
  { name: '마젠타', bg: 'bg-pink-100', border: 'border-pink-400', text: 'text-pink-900', dot: 'bg-pink-500' },
  { name: '인디고', bg: 'bg-indigo-100', border: 'border-indigo-400', text: 'text-indigo-900', dot: 'bg-indigo-500' },
  { name: '에메랄드', bg: 'bg-emerald-100', border: 'border-emerald-400', text: 'text-emerald-900', dot: 'bg-emerald-500' },
  { name: '앰버', bg: 'bg-amber-100', border: 'border-amber-400', text: 'text-amber-900', dot: 'bg-amber-500' },
  { name: '스카이', bg: 'bg-sky-100', border: 'border-sky-400', text: 'text-sky-900', dot: 'bg-sky-500' },
  { name: '바이올렛', bg: 'bg-violet-100', border: 'border-violet-400', text: 'text-violet-900', dot: 'bg-violet-500' },
];

const getMonday = (date) => {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
};

const formatDateISO = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatShortDate = (dateStr) => {
  const d = new Date(`${dateStr}T00:00:00`);
  const dayName = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
  return `${d.getMonth() + 1}/${d.getDate()}(${dayName})`;
};

// 16.5 -> "16:30", 16 -> "16:00"
const formatHour = (h) => {
  const hour = Math.floor(h);
  const min = Math.round((h - hour) * 60);
  return `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};

const getColorStyle = (colorName) =>
  COLOR_OPTIONS.find((c) => c.name === colorName) || COLOR_OPTIONS[0];

export default function App() {
  const [currentMonday, setCurrentMonday] = useState(() => getMonday(new Date()));
  const [reservations, setReservations] = useState([]);
  const [selectedTeam, setSelectedTeam] = useState('전체');
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // 추가/수정 모달 상태
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingId, setEditingId] = useState(null); // null이면 신규, 값이 있으면 수정 모드
  const [formDate, setFormDate] = useState(formatDateISO(new Date()));
  const [formStart, setFormStart] = useState(19);
  const [formEnd, setFormEnd] = useState(21);
  const [formTeam, setFormTeam] = useState('');
  const [formMemo, setFormMemo] = useState('');
  const [formColor, setFormColor] = useState('마젠타');
  const [formPin, setFormPin] = useState('');
  const [formError, setFormError] = useState('');

  // 상세 보기 모달 및 PIN 인증 상태
  const [selectedRes, setSelectedRes] = useState(null);
  const [inputPin, setInputPin] = useState('');
  const [pinVerified, setPinVerified] = useState(false);
  const [pinError, setPinError] = useState('');

  const [toastMsg, setToastMsg] = useState('');
  const [lastCreated, setLastCreated] = useState(null);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 2500);
  };

  useEffect(() => {
    if (hasFirebase && auth && db) {
      let unsubSnap = null;

      const unsubAuth = onAuthStateChanged(auth, (u) => {
        if (u) {
          setUser(u);
          const q = query(collection(db, 'reservations'), orderBy('date', 'asc'));
          if (unsubSnap) unsubSnap();
          unsubSnap = onSnapshot(
            q,
            (snapshot) => {
              const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
              setReservations(items);
              setLoading(false);
            },
            (err) => {
              console.error('Firestore 읽기 오류:', err);
              setLoading(false);
            }
          );
        } else {
          signInAnonymously(auth).catch((err) => {
            console.error('익명 로그인 오류:', err);
            setLoading(false);
          });
        }
      });

      return () => {
        unsubAuth();
        if (unsubSnap) unsubSnap();
      };
    } else {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          setReservations(JSON.parse(saved));
        } else {
          setReservations([]);
        }
      } catch {
        setReservations([]);
      }
      setLoading(false);
    }
  }, []);

  const saveLocal = (next) => {
    setReservations(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const weekDates = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(currentMonday);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [currentMonday]);

  const weekDateStrings = useMemo(
    () => weekDates.map((d) => formatDateISO(d)),
    [weekDates]
  );

  const weekReservations = useMemo(() => {
    return reservations.filter((r) => weekDateStrings.includes(r.date));
  }, [reservations, weekDateStrings]);

  const teamsInWeek = useMemo(() => {
    const names = Array.from(new Set(weekReservations.map((r) => r.teamName)));
    return ['전체', ...names];
  }, [weekReservations]);

  const filteredReservations = useMemo(() => {
    if (selectedTeam === '전체') return weekReservations;
    return weekReservations.filter((r) => r.teamName === selectedTeam);
  }, [weekReservations, selectedTeam]);

  const todayISO = formatDateISO(new Date());

  const rangeLabel = useMemo(() => {
    const start = weekDates[0];
    const end = weekDates[6];
    return `${start.getFullYear()}년 ${start.getMonth() + 1}월 ${start.getDate()}일 ~ ${
      end.getMonth() + 1
    }월 ${end.getDate()}일`;
  }, [weekDates]);

  const moveWeek = (delta) => {
    const next = new Date(currentMonday);
    next.setDate(next.getDate() + delta * 7);
    setCurrentMonday(next);
    setSelectedTeam('전체');
  };

  const goToday = () => {
    setCurrentMonday(getMonday(new Date()));
    setSelectedTeam('전체');
  };

  // excludeId: 수정 시 자기 자신은 중복 검사에서 제외
  const hasConflict = (date, start, end, excludeId = null) => {
    return reservations.some(
      (r) =>
        r.id !== excludeId &&
        r.date === date &&
        start < r.endTime &&
        end > r.startTime
    );
  };

  const openAddModal = (dateStr, startHour = 19) => {
    setEditingId(null);
    setFormDate(dateStr || todayISO);
    setFormStart(startHour);
    setFormEnd(Math.min(startHour + 2, 24));
    setFormTeam('');
    setFormMemo('');
    setFormColor('마젠타');
    setFormPin('');
    setFormError('');
    setIsAddOpen(true);
  };

  const openEditModal = (res) => {
    setSelectedRes(null);
    setEditingId(res.id);
    setFormDate(res.date);
    setFormStart(Number(res.startTime));
    setFormEnd(Number(res.endTime));
    setFormTeam(res.teamName);
    setFormMemo(res.memo || '');
    setFormColor(res.color || '마젠타');
    setFormPin(res.pin);
    setFormError('');
    setIsAddOpen(true);
  };

  const handleCopyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast('카톡 공지 문구가 복사되었습니다!');
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      showToast('카톡 공지 문구가 복사되었습니다!');
    }
  };

  const buildNoticeText = (type, r) => {
    const memoPart = r.memo ? ` (${r.memo})` : '';
    return `📌 [합주 ${type}]\n팀명 : ${r.teamName}${memoPart}\n${formatShortDate(r.date)} ${formatHour(
      r.startTime
    )}~${formatHour(r.endTime)}`;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    const team = formTeam.trim();
    if (!team) {
      setFormError('팀명을 입력해 주세요.');
      return;
    }
    if (formStart >= formEnd) {
      setFormError('종료 시간은 시작 시간보다 늦어야 합니다.');
      return;
    }
    if (!/^\d{4}$/.test(formPin)) {
      setFormError('수정/취소용 PIN 번호는 숫자 4자리로 입력해 주세요.');
      return;
    }
    if (hasConflict(formDate, formStart, formEnd, editingId)) {
      setFormError('이미 다른 팀의 합주가 예약된 시간대입니다.');
      return;
    }

    const payload = {
      date: formDate,
      startTime: Number(formStart),
      endTime: Number(formEnd),
      teamName: team,
      memo: formMemo.trim(),
      color: formColor,
      pin: formPin,
    };

    try {
      if (editingId) {
        // 수정 모드
        if (hasFirebase && db) {
          await updateDoc(doc(db, 'reservations', editingId), payload);
        } else {
          saveLocal(
            reservations.map((r) => (r.id === editingId ? { ...r, ...payload } : r))
          );
        }
        setLastCreated({ id: editingId, ...payload });
        setIsAddOpen(false);
        setEditingId(null);
        showToast('예약이 수정되었습니다!');
      } else {
        // 신규 예약 모드
        const newItem = { ...payload, createdAt: Date.now() };
        if (hasFirebase && db) {
          const docRef = await addDoc(collection(db, 'reservations'), newItem);
          setLastCreated({ id: docRef.id, ...newItem });
        } else {
          const itemWithId = { id: `local_${Date.now()}`, ...newItem };
          saveLocal([...reservations, itemWithId]);
          setLastCreated(itemWithId);
        }
        setIsAddOpen(false);
        showToast('예약이 완료되었습니다!');
      }
    } catch {
      setFormError('저장 중 오류가 발생했습니다.');
    }
  };

  const handleVerifyPin = (e) => {
    if (e) e.preventDefault();
    if (!selectedRes) return;
    if (inputPin === selectedRes.pin) {
      setPinVerified(true);
      setPinError('');
    } else {
      setPinError('PIN 번호가 일치하지 않습니다.');
    }
  };

  const handleDelete = async () => {
    if (!selectedRes || !pinVerified) return;

    try {
      if (hasFirebase && db) {
        await deleteDoc(doc(db, 'reservations', selectedRes.id));
      } else {
        saveLocal(reservations.filter((r) => r.id !== selectedRes.id));
      }
      const notice = buildNoticeText('취소', selectedRes);
      await handleCopyText(notice);
      setSelectedRes(null);
      setInputPin('');
      setPinVerified(false);
      setPinError('');
    } catch {
      setPinError('삭제 중 오류가 발생했습니다.');
    }
  };

  const ROW_HEIGHT = 48;

  return (
    <div className="min-h-screen bg-slate-50 flex justify-center">
      <div className="w-full max-w-md bg-white min-h-screen shadow-sm flex flex-col relative">
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
          <div className="px-4 pt-4 pb-3">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-pink-600 text-white flex items-center justify-center shadow-sm">
                  <Music className="w-5 h-5" />
                </div>
                <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                  마젠타 합주 타임테이블
                </h1>
              </div>
              <button
                onClick={goToday}
                className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
              >
                오늘
              </button>
            </div>

            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 mb-3">
              <button
                onClick={() => moveWeek(-1)}
                className="p-1.5 rounded-lg hover:bg-white text-slate-600 transition"
                aria-label="이전 주"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Calendar className="w-4 h-4 text-pink-600" />
                <span>{rangeLabel}</span>
              </div>
              <button
                onClick={() => moveWeek(1)}
                className="p-1.5 rounded-lg hover:bg-white text-slate-600 transition"
                aria-label="다음 주"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              <span className="shrink-0 px-2.5 py-1 rounded-full bg-pink-50 text-pink-700 text-xs font-semibold">
                이번 주 {weekReservations.length}건
              </span>
              {teamsInWeek.map((team) => {
                const active = selectedTeam === team;
                return (
                  <button
                    key={team}
                    onClick={() => setSelectedTeam(team)}
                    className={`shrink-0 px-3 py-1 rounded-full text-xs font-medium border transition ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {team}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-[40px_repeat(7,1fr)] border-t border-slate-100 bg-white">
            <div className="h-12" />
            {weekDates.map((d, idx) => {
              const iso = formatDateISO(d);
              const isToday = iso === todayISO;
              const isSat = idx === 5;
              const isSun = idx === 6;
              return (
                <div
                  key={iso}
                  className={`h-12 flex flex-col items-center justify-center border-l border-slate-100 ${
                    isToday ? 'bg-pink-50/60' : ''
                  }`}
                >
                  <span
                    className={`text-[11px] font-medium ${
                      isSun
                        ? 'text-rose-500'
                        : isSat
                        ? 'text-blue-500'
                        : 'text-slate-500'
                    }`}
                  >
                    {DAY_LABELS[idx]}
                  </span>
                  <span
                    className={`text-xs font-bold mt-0.5 w-6 h-6 flex items-center justify-center rounded-full ${
                      isToday
                        ? 'bg-pink-600 text-white'
                        : isSun
                        ? 'text-rose-600'
                        : isSat
                        ? 'text-blue-600'
                        : 'text-slate-800'
                    }`}
                  >
                    {d.getDate()}
                  </span>
                </div>
              );
            })}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto pb-24">
          {loading ? (
            <div className="py-20 text-center text-sm text-slate-400">
              시간표를 불러오는 중...
            </div>
          ) : (
            <div className="grid grid-cols-[40px_repeat(7,1fr)] relative">
              <div>
                {HOURS.map((h) => (
                  <div
                    key={h}
                    style={{ height: ROW_HEIGHT }}
                    className="pr-1.5 text-right text-[10px] font-medium text-slate-400 pt-1 border-b border-slate-100"
                  >
                    {h}
                  </div>
                ))}
              </div>

              {weekDates.map((d) => {
                const iso = formatDateISO(d);
                const dayItems = filteredReservations.filter((r) => r.date === iso);
                return (
                  <div
                    key={iso}
                    className="relative border-l border-slate-100"
                    style={{ height: HOURS.length * ROW_HEIGHT }}
                  >
                    {HOURS.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => openAddModal(iso, h)}
                        style={{ height: ROW_HEIGHT }}
                        className="w-full border-b border-slate-100 hover:bg-pink-50/40 active:bg-pink-100/50 transition block"
                        aria-label={`${iso} ${h}시 예약`}
                      />
                    ))}

                    {dayItems.map((item) => {
                      const top = (item.startTime - 9) * ROW_HEIGHT + 2;
                      const height = (item.endTime - item.startTime) * ROW_HEIGHT - 4;
                      const c = getColorStyle(item.color);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setSelectedRes(item);
                            setInputPin('');
                            setPinVerified(false);
                            setPinError('');
                          }}
                          style={{ top, height }}
                          className={`absolute left-0.5 right-0.5 rounded-lg border-l-[3px] px-1 py-1 text-left overflow-hidden shadow-xs hover:brightness-95 transition ${c.bg} ${c.border} ${c.text}`}
                        >
                          <div className="text-[10px] font-bold leading-tight truncate">
                            {item.teamName}
                          </div>
                          {item.memo && height >= 42 && (
                            <div className="text-[9px] opacity-80 leading-tight mt-0.5 line-clamp-2">
                              {item.memo}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </main>

        {lastCreated && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-[416px] z-40">
            <div className="bg-slate-900 text-white rounded-2xl p-3 shadow-lg flex items-center justify-between gap-2">
              <div className="text-xs leading-snug truncate">
                <span className="font-bold text-pink-300">{lastCreated.teamName}</span>{' '}
                {formatShortDate(lastCreated.date)} {formatHour(lastCreated.startTime)}~
                {formatHour(lastCreated.endTime)}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => handleCopyText(buildNoticeText('일정', lastCreated))}
                  className="px-2.5 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 text-xs font-semibold flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  복사
                </button>
                <button
                  onClick={() => setLastCreated(null)}
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30">
          <button
            onClick={() => openAddModal(todayISO, 19)}
            className="flex items-center gap-1.5 px-5 py-3 rounded-full bg-pink-600 hover:bg-pink-700 active:scale-95 text-white text-sm font-bold shadow-lg shadow-pink-600/25 transition"
          >
            <Plus className="w-4 h-4" />
            합주 예약
          </button>
        </div>

        {toastMsg && (
          <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-slate-900/90 text-white text-xs font-medium px-4 py-2 rounded-full shadow-lg flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-emerald-400" />
            {toastMsg}
          </div>
        )}

        {/* 예약 등록 / 수정 모달 */}
        {isAddOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900">
                  {editingId ? '합주 일정 수정하기' : '합주 예약하기'}
                </h2>
                <button
                  onClick={() => {
                    setIsAddOpen(false);
                    setEditingId(null);
                  }}
                  className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    날짜
                  </label>
                  <input
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      시작 시간
                    </label>
                    <select
                      value={formStart}
                      onChange={(e) => setFormStart(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500"
                    >
                      {START_TIME_OPTIONS.map((h) => (
                        <option key={h} value={h}>
                          {formatHour(h)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      종료 시간
                    </label>
                    <select
                      value={formEnd}
                      onChange={(e) => setFormEnd(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500"
                    >
                      {END_TIME_OPTIONS.map((h) => (
                        <option key={h} value={h}>
                          {formatHour(h)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    팀명
                  </label>
                  <input
                    type="text"
                    value={formTeam}
                    onChange={(e) => setFormTeam(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    곡명 / 메모 (선택)
                  </label>
                  <input
                    type="text"
                    value={formMemo}
                    onChange={(e) => setFormMemo(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    색상 선택
                  </label>
                  <div className="flex items-center gap-2.5">
                    {COLOR_OPTIONS.map((c) => (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => setFormColor(c.name)}
                        className={`w-7 h-7 rounded-full ${c.dot} transition ${
                          formColor === c.name
                            ? 'ring-2 ring-offset-2 ring-slate-900 scale-110'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                        aria-label={c.name}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    수정/취소용 PIN 번호 (숫자 4자리)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={formPin}
                    onChange={(e) => setFormPin(e.target.value.replace(/\D/g, ''))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-pink-500"
                    required
                  />
                </div>

                {formError && (
                  <div className="flex items-center gap-1.5 text-xs font-medium text-rose-600 bg-rose-50 rounded-xl px-3 py-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full py-3 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-sm font-bold transition"
                >
                  {editingId ? '수정 완료하기' : '예약 등록하기'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* 상세 정보 모달 */}
        {selectedRes && (
          <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-xl">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold mb-2">
                    <Clock className="w-3.5 h-3.5" />
                    {formatShortDate(selectedRes.date)} {formatHour(selectedRes.startTime)}~
                    {formatHour(selectedRes.endTime)}
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">
                    {selectedRes.teamName}
                  </h2>
                  {selectedRes.memo && (
                    <p className="text-sm text-slate-600 mt-1">{selectedRes.memo}</p>
                  )}
                </div>
                <button
                  onClick={() => setSelectedRes(null)}
                  className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <button
                onClick={() => handleCopyText(buildNoticeText('안내', selectedRes))}
                className="w-full py-2.5 mb-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 transition"
              >
                <Copy className="w-4 h-4" />
                카톡 공지 문구 복사하기
              </button>

              <div className="border-t border-slate-100 pt-4">
                {!pinVerified ? (
                  <form onSubmit={handleVerifyPin}>
                    <label className="flex items-center gap-1 text-xs font-semibold text-slate-600 mb-2">
                      <Lock className="w-3.5 h-3.5" />
                      일정 관리 (PIN 4자리 입력)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={inputPin}
                        onChange={(e) => {
                          setInputPin(e.target.value.replace(/\D/g, ''));
                          setPinError('');
                        }}
                        className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-slate-900"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
                      >
                        확인
                      </button>
                    </div>
                    {pinError && (
                      <p className="text-xs text-rose-600 mt-1.5">{pinError}</p>
                    )}
                  </form>
                ) : (
                  <div>
                    <div className="flex items-center gap-1 text-xs font-semibold text-emerald-600 mb-2.5">
                      <Check className="w-3.5 h-3.5" />
                      PIN 인증 완료! 일정을 수정하거나 취소할 수 있습니다.
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => openEditModal(selectedRes)}
                        className="py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        수정하기
                      </button>
                      <button
                        onClick={handleDelete}
                        className="py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        취소하기
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
