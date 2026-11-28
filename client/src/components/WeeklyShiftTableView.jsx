import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Save,
  Lock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ArrowRightLeft
} from 'lucide-react';
import api from '../api';

const SHIFT_PRESETS = [
  {
    id: 'MORNING',
    label: 'Sabah',
    startTime: '08:00',
    endTime: '16:00',
    isOffDay: false,
    dot: 'bg-sky-400',
    text: 'text-sky-300'
  },
  {
    id: 'STANDARD',
    label: 'Vardiya 1',
    startTime: '09:00',
    endTime: '18:00',
    isOffDay: false,
    dot: 'bg-indigo-400',
    text: 'text-indigo-200'
  },
  {
    id: 'SHIFT2',
    label: 'Vardiya 2',
    startTime: '14:00',
    endTime: '23:00',
    isOffDay: false,
    dot: 'bg-amber-400',
    text: 'text-amber-200'
  },
  {
    id: 'NIGHT',
    label: 'Gece',
    startTime: '16:00',
    endTime: '01:00',
    isOffDay: false,
    dot: 'bg-purple-400',
    text: 'text-purple-200'
  },
  {
    id: 'OFF',
    label: 'İzin (OFF)',
    startTime: '00:00',
    endTime: '00:00',
    isOffDay: true,
    dot: 'bg-gray-500',
    text: 'text-gray-500'
  },
  {
    id: 'CUSTOM',
    label: 'Özel Saat',
    startTime: '10:00',
    endTime: '19:00',
    isOffDay: false,
    dot: 'bg-emerald-400',
    text: 'text-emerald-200'
  }
];

const TURKISH_DAY_HEADERS = [
  'PAZARTESİ',
  'SALI',
  'ÇARŞAMBA',
  'PERŞEMBE',
  'CUMA',
  'CUMARTESİ',
  'PAZAR'
];

export function getMondayOfDate(d = new Date()) {
  const date = new Date(d);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function formatDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function calcShiftHours(startTime, endTime, isOffDay) {
  if (isOffDay || !startTime || !endTime) return 0;
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  let diff = eh * 60 + em - (sh * 60 + sm);
  if (diff <= 0) diff += 24 * 60; // overnight shift support
  return diff > 0 ? Math.round((diff / 60) * 10) / 10 : 0;
}

function getWeeksOfMonth(yearMonthStr) {
  const [yStr, mStr] = yearMonthStr.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const firstDayOfMonth = new Date(year, monthIdx, 1);
  const lastDayOfMonth = new Date(year, monthIdx + 1, 0);

  let curMonday = getMondayOfDate(firstDayOfMonth);
  const weeks = [];
  let index = 1;

  while (curMonday <= lastDayOfMonth && weeks.length < 6) {
    const mon = new Date(curMonday);
    const sun = new Date(curMonday);
    sun.setDate(sun.getDate() + 6);

    weeks.push({
      index,
      mondayDate: mon,
      mondayKey: formatDateKey(mon),
      label: `${mon.toLocaleDateString('tr-TR', {
        day: 'numeric',
        month: 'short'
      })} – ${sun.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}`
    });

    curMonday.setDate(curMonday.getDate() + 7);
    index++;
  }

  return weeks;
}

function isDateInVacation(dateKey, vac) {
  const dayStart = new Date(`${dateKey}T00:00:00`);
  const dayEnd = new Date(`${dateKey}T23:59:59.999`);
  return new Date(vac.startDate) <= dayEnd && new Date(vac.endDate) >= dayStart;
}

export default function WeeklyShiftTableView({
  company,
  employees,
  isOwner = true,
  onRefreshEmployees,
  onRefreshCompanies,
  showNotice,
  initialWeekMonday
}) {
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const base = initialWeekMonday || new Date();
    return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}`;
  });

  const [weekMonday, setWeekMonday] = useState(() => getMondayOfDate(initialWeekMonday || new Date()));
  const [activePreset, setActivePreset] = useState(SHIFT_PRESETS[1]); // Vardiya 1 09:00-18:00
  const [customStart, setCustomStart] = useState('10:00');
  const [customEnd, setCustomEnd] = useState('19:00');

  const [matrixDraft, setMatrixDraft] = useState({});
  const [approvedVacations, setApprovedVacations] = useState([]);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [savingMatrix, setSavingMatrix] = useState(false);
  const [approvingWeek, setApprovingWeek] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [dragSource, setDragSource] = useState(null); // { type: 'PRESET', preset } | { type: 'CELL', empId, dateKey }

  const monthWeeks = useMemo(() => getWeeksOfMonth(selectedMonth), [selectedMonth]);

  const weekDays = useMemo(() => {
    const list = [];
    const todayKey = formatDateKey(new Date());
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekMonday);
      d.setDate(weekMonday.getDate() + i);
      const key = formatDateKey(d);
      list.push({
        index: i,
        dateObj: d,
        dateKey: key,
        headerName: TURKISH_DAY_HEADERS[i],
        shortDate: d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }),
        isToday: key === todayKey
      });
    }
    return list;
  }, [weekMonday]);

  const fetchWeekMatrix = useCallback(async () => {
    if (!company?._id || !weekDays.length) return;
    setLoadingMatrix(true);
    const startKey = weekDays[0].dateKey;
    const endKey = weekDays[6].dateKey;

    try {
      const { data } = await api.get(
        `/shifts?companyId=${company._id}&startDate=${startKey}&endDate=${endKey}`
      );
      const dbShifts = data.shifts || [];
      const dbVacations = data.approvedVacations || [];
      setApprovedVacations(dbVacations);
      setPendingApprovalCount(data.pendingApprovalCount || 0);

      const shiftLookup = new Map();
      for (const s of dbShifts) {
        shiftLookup.set(`${s.employeeId}_${s.dateKey}`, s);
      }

      const nextDraft = {};
      for (const emp of employees) {
        const empId = emp._id;
        nextDraft[empId] = {};
        const empFixedDays = emp.workDays?.length ? emp.workDays : [1, 2, 3, 4, 5];
        const defStart = emp.shiftStartTime || company.settings?.shiftStartTime || '09:00';
        const defEnd = emp.shiftEndTime || company.settings?.shiftEndTime || '18:00';

        for (const day of weekDays) {
          const existing = shiftLookup.get(`${empId}_${day.dateKey}`);
          if (existing) {
            nextDraft[empId][day.dateKey] = {
              isOffDay: Boolean(existing.isOffDay),
              startTime: existing.startTime || defStart,
              endTime: existing.endTime || defEnd,
              label: existing.label || (existing.isOffDay ? 'OFF' : 'Vardiya'),
              approvalStatus: existing.approvalStatus || 'APPROVED'
            };
          } else {
            const isOff = !empFixedDays.includes(day.dateObj.getDay());
            nextDraft[empId][day.dateKey] = {
              isOffDay: isOff,
              startTime: defStart,
              endTime: defEnd,
              label: isOff ? 'OFF' : 'Standart',
              approvalStatus: 'APPROVED'
            };
          }
        }
      }

      setMatrixDraft(nextDraft);
      setHasUnsavedChanges(false);
    } catch (_) {
    } finally {
      setLoadingMatrix(false);
    }
  }, [company, employees, weekDays]);

  useEffect(() => {
    fetchWeekMatrix();
  }, [fetchWeekMatrix]);

  const getEmployeeVacationOnDate = useCallback(
    (empId, dateKey) => {
      return approvedVacations.find(
        (v) => String(v.employeeId) === String(empId) && isDateInVacation(dateKey, v)
      );
    },
    [approvedVacations]
  );

  // Check if an employee is transferred AWAY from their home branch on a given dateKey
  const getTransferAwayOnDate = useCallback(
    (emp, dateKey) => {
      if (!emp?.branchTransfers?.length) return null;
      const dayStart = new Date(`${dateKey}T00:00:00`);
      const dayEnd = new Date(`${dateKey}T23:59:59.999`);
      // If employee is a home employee here, check if they are transferred to a DIFFERENT branch on this day
      if (!emp.isTransferredHere) {
        return emp.branchTransfers.find(
          (tr) =>
            String(tr.toCompanyId) !== String(company?._id) &&
            new Date(tr.startDate) <= dayEnd &&
            new Date(tr.endDate) >= dayStart
        );
      }
      return null;
    },
    [company]
  );

  const buildCellFromPreset = (preset) => {
    const isCustom = preset.id === 'CUSTOM';
    return {
      isOffDay: preset.isOffDay,
      startTime: isCustom ? customStart : preset.startTime,
      endTime: isCustom ? customEnd : preset.endTime,
      label: isCustom ? `${customStart}–${customEnd}` : preset.label,
      approvalStatus: isOwner ? 'APPROVED' : 'PENDING_APPROVAL'
    };
  };

  const handleCellClick = (emp, dateKey) => {
    const vac = getEmployeeVacationOnDate(emp._id, dateKey);
    if (vac) {
      showNotice(
        `${emp.firstName} ${emp.lastName} bu tarihte onaylı izinde (${vac.type} İzin) olduğu için vardiya değiştirilemez.`,
        'error'
      );
      return;
    }

    const transferAway = getTransferAwayOnDate(emp, dateKey);
    if (transferAway) {
      showNotice(
        `${emp.firstName} ${emp.lastName} bu tarihte "${transferAway.toCompanyName}" şubesinde geçici görevli olduğu için buradan vardiya atanamaz.`,
        'error'
      );
      return;
    }

    const nextCell = buildCellFromPreset(activePreset);
    setMatrixDraft((prev) => ({
      ...prev,
      [emp._id]: {
        ...(prev[emp._id] || {}),
        [dateKey]: nextCell
      }
    }));
    setHasUnsavedChanges(true);
  };

  const handleDropOnCell = (targetEmp, targetDateKey) => {
    if (!dragSource) return;
    const vac = getEmployeeVacationOnDate(targetEmp._id, targetDateKey);
    const transferAway = getTransferAwayOnDate(targetEmp, targetDateKey);
    if (vac || transferAway) {
      setDragSource(null);
      return;
    }

    if (dragSource.type === 'PRESET') {
      const nextCell = buildCellFromPreset(dragSource.preset);
      setMatrixDraft((prev) => ({
        ...prev,
        [targetEmp._id]: {
          ...(prev[targetEmp._id] || {}),
          [targetDateKey]: nextCell
        }
      }));
      setHasUnsavedChanges(true);
    } else if (dragSource.type === 'CELL') {
      const { empId: srcEmpId, dateKey: srcDateKey } = dragSource;
      if (srcEmpId === targetEmp._id && srcDateKey === targetDateKey) {
        setDragSource(null);
        return;
      }
      const srcCell = matrixDraft[srcEmpId]?.[srcDateKey];
      const dstCell = matrixDraft[targetEmp._id]?.[targetDateKey];
      if (srcCell && dstCell) {
        setMatrixDraft((prev) => ({
          ...prev,
          [srcEmpId]: {
            ...(prev[srcEmpId] || {}),
            [srcDateKey]: { ...dstCell }
          },
          [targetEmp._id]: {
            ...(prev[targetEmp._id] || {}),
            [targetDateKey]: { ...srcCell }
          }
        }));
        setHasUnsavedChanges(true);
      }
    }
    setDragSource(null);
  };

  const handleSaveMatrix = async () => {
    if (!company?._id) return;
    setSavingMatrix(true);
    try {
      const entries = [];
      for (const emp of employees) {
        const empRow = matrixDraft[emp._id] || {};
        for (const day of weekDays) {
          const vac = getEmployeeVacationOnDate(emp._id, day.dateKey);
          const transferAway = getTransferAwayOnDate(emp, day.dateKey);
          if (vac || transferAway) continue;
          const cell = empRow[day.dateKey];
          if (cell) {
            entries.push({
              employeeId: emp._id,
              dateKey: day.dateKey,
              isOffDay: Boolean(cell.isOffDay),
              startTime: cell.startTime,
              endTime: cell.endTime,
              label: cell.label
            });
          }
        }
      }

      const { data } = await api.post('/shifts/bulk', {
        companyId: company._id,
        entries
      });
      showNotice(data.message);
      setHasUnsavedChanges(false);
      if (onRefreshEmployees) onRefreshEmployees(true);
      if (onRefreshCompanies) onRefreshCompanies();
      fetchWeekMatrix();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Tablo kaydedilemedi.', 'error');
    } finally {
      setSavingMatrix(false);
    }
  };

  const handleOwnerApproveOrRejectWeek = async (decision) => {
    if (!company?._id || !weekDays.length) return;
    setApprovingWeek(true);
    try {
      const { data } = await api.post('/shifts/approve-week', {
        companyId: company._id,
        startDate: weekDays[0].dateKey,
        endDate: weekDays[6].dateKey,
        decision
      });
      showNotice(data.message);
      fetchWeekMatrix();
      if (onRefreshCompanies) onRefreshCompanies();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Onay işlemi tamamlanamadı.', 'error');
    } finally {
      setApprovingWeek(false);
    }
  };

  const handleCopyPreviousWeekAll = async () => {
    if (!company?._id) return;
    try {
      const { data } = await api.post('/shifts/copy-week', {
        companyId: company._id,
        targetMondayKey: formatDateKey(weekMonday)
      });
      showNotice(data.message);
      fetchWeekMatrix();
      if (onRefreshCompanies) onRefreshCompanies();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Geçen hafta kopyalanamadı.', 'error');
    }
  };

  const handleExportWeeklyCsv = () => {
    const headers = [
      'PERSONEL',
      ...weekDays.map((d) => `${d.headerName} (${d.shortDate})`)
    ];

    const rows = employees.map((emp) => {
      const empRow = matrixDraft[emp._id] || {};
      const dayCells = weekDays.map((day) => {
        const vac = getEmployeeVacationOnDate(emp._id, day.dateKey);
        if (vac) return `"İZİNLİ (${vac.type})"`;
        const trAway = getTransferAwayOnDate(emp, day.dateKey);
        if (trAway) return `"GÖREVLİ (${trAway.toCompanyName})"`;
        const cell = empRow[day.dateKey];
        if (!cell || cell.isOffDay) return '"OFF"';
        return `"${cell.startTime} - ${cell.endTime}"`;
      });

      return [`"${emp.firstName} ${emp.lastName}"`, ...dayCells].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Haftalik_Shift_Tablosu_${company?.name || 'Sirket'}_${weekDays[0]?.dateKey}.csv`;
    link.click();
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* Owner Approval Banner when Branch Manager submitted shift changes */}
      {pendingApprovalCount > 0 && (
        <div className="bg-red-500/15 border border-red-500/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-bold text-white">
                🔴 Şube Müdürü Vardiya Değişikliği Onay Bekliyor ({pendingApprovalCount} hücre)
              </div>
              <p className="text-red-200 mt-0.5">
                {isOwner
                  ? 'Şube Müdürü bu haftanın vardiya planında değişiklik yaptı. Onayladığınızda vardiya kesinleşir ve personellere e-posta bildirimi gönderilir.'
                  : 'Yaptığınız vardiya değişiklikleri İşletme Sahibinin nihai onayını bekliyor.'}
              </p>
            </div>
          </div>

          {isOwner && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={approvingWeek}
                onClick={() => handleOwnerApproveOrRejectWeek('APPROVED')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Değişiklikleri Onayla</span>
              </button>
              <button
                type="button"
                disabled={approvingWeek}
                onClick={() => handleOwnerApproveOrRejectWeek('REJECTED')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-600/30 hover:bg-red-600/50 border border-red-500/40 text-red-200 text-xs font-semibold transition"
              >
                <XCircle className="w-4 h-4" />
                <span>Reddet</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* 1. Compact Header & Week Bar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-white tracking-wide uppercase">
            {company?.name} HAFTALIK SHİFT TABLOSU
          </h1>
          <p className="text-[11px] sm:text-xs text-gray-400">
            Üstteki vardiyaları gün kutucuklarına <strong>tıklayarak</strong> veya <strong>sürükleyip bırakarak</strong> atayabilirsiniz. İki hücreyi birbirinin üzerine sürükleyerek yer değiştirebilirsiniz.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => {
              const nextM = e.target.value;
              setSelectedMonth(nextM);
              const weeks = getWeeksOfMonth(nextM);
              if (weeks.length) setWeekMonday(weeks[0].mondayDate);
            }}
            className="bg-discord-sidebar border border-gray-700 rounded-xl px-2.5 py-1.5 text-xs text-white outline-none"
          />

          <button
            type="button"
            onClick={handleCopyPreviousWeekAll}
            title="Geçen haftanın tablosunu bu haftaya kopyala"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl bg-discord-sidebar hover:bg-discord-hover border border-gray-700 text-xs font-medium text-gray-200 transition"
          >
            <Copy className="w-3.5 h-3.5 text-indigo-400" />
            <span>Geçen Haftayı Kopyala</span>
          </button>

          <button
            type="button"
            onClick={handleExportWeeklyCsv}
            title="Excel / CSV Olarak İndir"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl bg-discord-sidebar hover:bg-discord-hover border border-gray-700 text-xs font-medium text-gray-200 transition"
          >
            <Download className="w-3.5 h-3.5 text-gray-400" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={handleSaveMatrix}
            disabled={savingMatrix}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 sm:py-2 rounded-xl text-xs font-semibold text-white transition ml-auto sm:ml-0 ${
              hasUnsavedChanges
                ? 'bg-emerald-600 hover:bg-emerald-500 shadow-lg shadow-emerald-600/25'
                : 'bg-discord-blurple hover:bg-discord-blurpleHover'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            {savingMatrix
              ? 'Kaydediliyor...'
              : isOwner
              ? 'Kaydet ve Onayla'
              : 'Onaya Gönder'}
          </button>
        </div>
      </div>

      {/* Horizontal Scrollable Week Pills for Month */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {monthWeeks.map((w) => {
          const active = formatDateKey(weekMonday) === w.mondayKey;
          return (
            <button
              key={w.mondayKey}
              type="button"
              onClick={() => setWeekMonday(w.mondayDate)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border shrink-0 transition ${
                active
                  ? 'bg-discord-blurple border-indigo-400 text-white shadow'
                  : 'bg-discord-sidebar border-gray-800 text-gray-400 hover:text-gray-200'
              }`}
            >
              {w.label}
            </button>
          );
        })}
      </div>

      {/* 2. Slim Shift Selector Bar (Draggable Presets!) */}
      <div className="bg-discord-sidebar border border-gray-800 rounded-xl p-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <span className="text-xs font-semibold text-gray-400 mr-1 shrink-0">
            Vardiya (Tıkla veya Sürükle):
          </span>
          {SHIFT_PRESETS.map((preset) => {
            const active = activePreset.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                draggable
                onDragStart={() => setDragSource({ type: 'PRESET', preset })}
                onDragEnd={() => setDragSource(null)}
                onClick={() => setActivePreset(preset)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border shrink-0 cursor-grab active:cursor-grabbing transition ${
                  active
                    ? 'bg-discord-active border-indigo-400 text-white shadow-sm'
                    : 'bg-discord-card border-gray-800 text-gray-400 hover:text-gray-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${preset.dot}`} />
                <span>{preset.label}</span>
                {!preset.isOffDay && preset.id !== 'CUSTOM' && (
                  <span className="font-mono text-[10px] text-gray-400">
                    {preset.startTime}–{preset.endTime}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activePreset.id === 'CUSTOM' && (
          <div className="flex items-center gap-1.5 bg-discord-darkest px-2.5 py-1.5 rounded-lg border border-gray-700 text-xs self-start sm:self-auto">
            <span className="text-gray-400 text-[11px]">Saat:</span>
            <input
              type="time"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="bg-transparent text-white font-mono outline-none"
            />
            <span className="text-gray-500">–</span>
            <input
              type="time"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="bg-transparent text-white font-mono outline-none"
            />
          </div>
        )}

        <div className="flex items-center justify-between sm:justify-end gap-1 text-xs text-gray-400 border-t sm:border-t-0 border-gray-800 pt-2 sm:pt-0">
          <button
            type="button"
            onClick={() => {
              const prev = new Date(weekMonday);
              prev.setDate(prev.getDate() - 7);
              setWeekMonday(prev);
            }}
            className="p-1.5 rounded-lg bg-discord-card sm:bg-transparent hover:bg-gray-800 text-gray-300"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-medium text-gray-300 px-2">
            {weekDays[0]?.shortDate} – {weekDays[6]?.shortDate}
          </span>
          <button
            type="button"
            onClick={() => {
              const next = new Date(weekMonday);
              next.setDate(next.getDate() + 7);
              setWeekMonday(next);
            }}
            className="p-1.5 rounded-lg bg-discord-card sm:bg-transparent hover:bg-gray-800 text-gray-300"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 3. Clean Spreadsheet-Style Table with Sticky Left PERSONEL Column */}
      <div className="bg-discord-sidebar border border-gray-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-discord-card border-b-2 border-indigo-500/40">
                <th className="sticky left-0 z-10 bg-discord-card py-3 px-3.5 sm:px-5 text-left text-xs font-bold uppercase tracking-wider text-gray-300 border-r border-gray-800 min-w-[160px] sm:w-60 shadow-[2px_0_5px_rgba(0,0,0,0.25)]">
                  PERSONEL
                </th>
                {weekDays.map((day) => (
                  <th
                    key={day.dateKey}
                    className={`py-2.5 sm:py-3 px-2.5 sm:px-3 text-center border-r last:border-r-0 border-gray-800 min-w-[108px] sm:min-w-[124px] ${
                      day.isToday ? 'bg-indigo-500/10' : ''
                    }`}
                  >
                    <div className="text-[11px] sm:text-xs font-bold text-white tracking-wider">
                      {day.headerName}
                    </div>
                    <div
                      className={`text-[10px] sm:text-[11px] font-normal mt-0.5 ${
                        day.isToday ? 'text-indigo-400 font-semibold' : 'text-gray-400'
                      }`}
                    >
                      {day.shortDate}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-800">
              {loadingMatrix ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-xs text-gray-400">
                    Tablo yükleniyor...
                  </td>
                </tr>
              ) : !employees.length ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-xs text-gray-500">
                    Henüz aktif personel bulunmuyor.
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const empRow = matrixDraft[emp._id] || {};
                  let workDaysCount = 0;
                  let totalHours = 0;

                  for (const day of weekDays) {
                    const vac = getEmployeeVacationOnDate(emp._id, day.dateKey);
                    const trAway = getTransferAwayOnDate(emp, day.dateKey);
                    if (vac || trAway) continue;
                    const c = empRow[day.dateKey];
                    if (c && !c.isOffDay) {
                      workDaysCount++;
                      totalHours += calcShiftHours(c.startTime, c.endTime, false);
                    }
                  }

                  return (
                    <tr key={emp._id} className="hover:bg-white/[0.02] transition">
                      {/* STICKY PERSONEL COLUMN ON MOBILE */}
                      <td className="sticky left-0 z-10 bg-discord-sidebar py-3 px-3.5 sm:px-5 border-r border-gray-800 shadow-[2px_0_5px_rgba(0,0,0,0.25)]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-white text-xs sm:text-sm truncate max-w-[130px] sm:max-w-none">
                            {emp.firstName} {emp.lastName}
                          </span>
                          {emp.isTransferredHere && (
                            <span
                              title={`Ana Şube: ${emp.homeCompanyName || 'Diğer Şube'}`}
                              className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                            >
                              🔄 Geçici Görevli
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 flex flex-wrap items-center gap-1">
                          <span className="truncate max-w-[90px] sm:max-w-none">{emp.role}</span>
                          <span>•</span>
                          <span className="text-indigo-300 font-medium">
                            {workDaysCount}g ({Math.round(totalHours)}s)
                          </span>
                        </div>
                      </td>

                      {/* 7 DAY CELLS */}
                      {weekDays.map((day) => {
                        const vac = getEmployeeVacationOnDate(emp._id, day.dateKey);
                        const transferAway = getTransferAwayOnDate(emp, day.dateKey);
                        const cell = empRow[day.dateKey];

                        // 1. Approved Vacation (Locked)
                        if (vac) {
                          return (
                            <td
                              key={day.dateKey}
                              onClick={() => handleCellClick(emp, day.dateKey)}
                              className="p-0 border-r last:border-r-0 border-gray-800 text-center bg-teal-500/10 cursor-not-allowed select-none"
                            >
                              <div className="py-3.5 px-2 flex flex-col items-center justify-center">
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-teal-300">
                                  İZİNLİ
                                  <Lock className="w-3 h-3 opacity-70" />
                                </span>
                                <span className="text-[10px] text-teal-400/80">{vac.type}</span>
                              </div>
                            </td>
                          );
                        }

                        // 2. Transferred Away to Another Branch on This Date (Locked)
                        if (transferAway) {
                          return (
                            <td
                              key={day.dateKey}
                              onClick={() => handleCellClick(emp, day.dateKey)}
                              className="p-0 border-r last:border-r-0 border-gray-800 text-center bg-indigo-500/10 cursor-not-allowed select-none"
                            >
                              <div className="py-3 px-1.5 flex flex-col items-center justify-center">
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-300">
                                  <ArrowRightLeft className="w-3 h-3" />
                                  BAŞKA ŞUBEDE
                                </span>
                                <span className="text-[10px] text-indigo-400/90 truncate max-w-[100px]">
                                  {transferAway.toCompanyName}
                                </span>
                              </div>
                            </td>
                          );
                        }

                        const isPendingCell = cell?.approvalStatus === 'PENDING_APPROVAL';

                        // 3. Weekly Off Day (OFF)
                        if (!cell || cell.isOffDay) {
                          return (
                            <td
                              key={day.dateKey}
                              draggable
                              onDragStart={() =>
                                setDragSource({ type: 'CELL', empId: emp._id, dateKey: day.dateKey })
                              }
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={() => handleDropOnCell(emp, day.dateKey)}
                              onClick={() => handleCellClick(emp, day.dateKey)}
                              className={`p-0 border-r last:border-r-0 border-gray-800 text-center cursor-pointer hover:bg-gray-800/50 transition select-none ${
                                isPendingCell ? 'bg-amber-500/5' : ''
                              }`}
                            >
                              <div className="py-4 px-2">
                                <span className="text-xs font-semibold text-gray-500">OFF</span>
                                {isPendingCell && (
                                  <div className="text-[9px] text-amber-400 font-semibold mt-0.5">
                                    Onay Bekliyor
                                  </div>
                                )}
                              </div>
                            </td>
                          );
                        }

                        // 4. Working Shift Hours
                        const startH = Number((cell.startTime || '09:00').split(':')[0]);
                        const timeColor =
                          startH < 9
                            ? 'text-sky-300'
                            : startH >= 15
                            ? 'text-purple-300'
                            : startH >= 12
                            ? 'text-amber-300'
                            : 'text-gray-100';

                        return (
                          <td
                            key={day.dateKey}
                            draggable
                            onDragStart={() =>
                              setDragSource({ type: 'CELL', empId: emp._id, dateKey: day.dateKey })
                            }
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => handleDropOnCell(emp, day.dateKey)}
                            onClick={() => handleCellClick(emp, day.dateKey)}
                            className={`p-0 border-r last:border-r-0 border-gray-800 text-center cursor-pointer hover:bg-indigo-500/10 transition select-none ${
                              isPendingCell ? 'bg-amber-500/10' : ''
                            }`}
                          >
                            <div className="py-3.5 px-2">
                              <div className={`font-mono font-semibold text-xs ${timeColor}`}>
                                {cell.startTime} – {cell.endTime}
                              </div>
                              {isPendingCell && (
                                <div className="text-[9px] text-amber-400 font-semibold mt-0.5">
                                  Onay Bekliyor
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
