import React, { useEffect, useState, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity,
  Users,
  CalendarRange,
  QrCode,
  Settings,
  Plus,
  LogOut,
  Search,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  UserPlus,
  Archive,
  RotateCcw,
  Send,
  Shield,
  Briefcase,
  UserCheck,
  Palmtree,
  ExternalLink,
  Copy,
  Download,
  CreditCard,
  X,
  Trash2,
  Bell,
  ChevronLeft,
  ChevronRight,
  Check,
  Calendar,
  Megaphone,
  Menu,
  MapPin,
  Fingerprint,
  FileText,
  ArrowRightLeft,
  HelpCircle,
  Printer,
  LayoutDashboard,
  Smartphone
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api, { getDisplayOrigin } from '../api';
import WeeklyShiftTableView from '../components/WeeklyShiftTableView';
import AnnouncementsView from '../components/AnnouncementsView';
import AllBranchesOverview from '../components/AllBranchesOverview';
import AuditLogsView from '../components/AuditLogsView';

const NAV_ITEMS = [
  { id: 'ALL_BRANCHES', label: 'Tüm Şubeler Özeti', icon: LayoutDashboard, ownerOnly: true },
  { id: 'LIVE_REPORT', label: 'Aktif Rapor', icon: Activity },
  { id: 'EMPLOYEES', label: 'Personel Yönetimi', icon: Users },
  { id: 'WEEKLY_SHIFTS', label: 'Haftalık Mesai', icon: Calendar },
  { id: 'ANNOUNCEMENTS', label: 'Duyurular', icon: Megaphone },
  { id: 'MONTHLY', label: 'Aylık Özet & Puantaj', icon: CalendarRange },
  { id: 'KIOSK', label: 'Kiosk Modu', icon: QrCode },
  { id: 'AUDIT_LOGS', label: 'İşlem Kayıtları', icon: FileText, ownerOnly: true },
  { id: 'SETTINGS', label: 'Ayarlar & GPS', icon: Settings }
];

const WORK_DAYS_LIST = [
  { day: 1, label: 'Pzt' },
  { day: 2, label: 'Sal' },
  { day: 3, label: 'Çar' },
  { day: 4, label: 'Per' },
  { day: 5, label: 'Cum' },
  { day: 6, label: 'Cmt' },
  { day: 0, label: 'Paz' }
];

const SHIFT_PRESETS = [
  { id: 'MORNING', label: 'Sabah', startTime: '08:00', endTime: '16:00', isOffDay: false, color: 'bg-sky-500/20 border-sky-500/40 text-sky-300' },
  { id: 'STANDARD', label: 'Standart', startTime: '09:00', endTime: '18:00', isOffDay: false, color: 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300' },
  { id: 'MIDDLE', label: 'Orta', startTime: '12:00', endTime: '20:00', isOffDay: false, color: 'bg-amber-500/20 border-amber-500/40 text-amber-300' },
  { id: 'NIGHT', label: 'Akşam/Gece', startTime: '16:00', endTime: '23:59', isOffDay: false, color: 'bg-purple-500/20 border-purple-500/40 text-purple-300' },
  { id: 'OFF', label: 'Boş Gün (OFF)', startTime: '00:00', endTime: '00:00', isOffDay: true, color: 'bg-gray-800 border-gray-700 text-gray-400' },
  { id: 'CUSTOM', label: 'Özel Saat', startTime: '10:00', endTime: '19:00', isOffDay: false, color: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' }
];

function getMondayOfDate(d = new Date()) {
  const date = new Date(d);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

function formatDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function calcShiftHours(startTime, endTime, isOffDay) {
  if (isOffDay || !startTime || !endTime) return 0;
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? Math.round((diff / 60) * 10) / 10 : 0;
}

export default function ModeratorDashboard({ session, onLogout, onRefreshSession }) {
  const navigate = useNavigate();
  const isOwner = session?.role === 'MODERATOR';
  const isBranchManager = Boolean(session?.isBranchManager || session?.employee?.isBranchManager);

  const [companies, setCompanies] = useState([]);
  const [selectedCompany, setSelectedCompany] = useState(null);
  const [activeNav, setActiveNav] = useState('LIVE_REPORT');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState(null);

  // Add Company Modal
  const [showAddCompany, setShowAddCompany] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');

  // Temporary Cross-Branch Transfer Form State (inside Özlük & Vardiya tab)
  const [transferForm, setTransferForm] = useState({
    toCompanyId: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    note: ''
  });
  const [savingTransfer, setSavingTransfer] = useState(false);
  const [resettingPasskey, setResettingPasskey] = useState(false);

  // Live Report State
  const [liveReport, setLiveReport] = useState(null);
  const [loadingLive, setLoadingLive] = useState(false);
  const [manualModal, setManualModal] = useState(null);
  const [manualTimestamp, setManualTimestamp] = useState('');

  // Employees & Split-Pane Drawer State
  const [employees, setEmployees] = useState([]);
  const [empCounts, setEmpCounts] = useState({
    active: 0,
    archived: 0,
    expiredInvites: 0,
    pendingVacations: 0
  });
  const [showArchived, setShowArchived] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [drawerTab, setDrawerTab] = useState('GENEL'); // 'GENEL' | 'OZLUK' | 'IZIN' | 'GUVENLIK'
  const [empVacations, setEmpVacations] = useState([]);
  const [showAddEmployeeModal, setShowAddEmployeeModal] = useState(false);
  const [sendingInviteId, setSendingInviteId] = useState(null);

  // Dynamic Shift Planner State (inside Özlük & Vardiya tab)
  const [weekMonday, setWeekMonday] = useState(() => getMondayOfDate(new Date()));
  const [activePreset, setActivePreset] = useState(SHIFT_PRESETS[1]); // Standart 09:00-18:00
  const [customBrushStart, setCustomBrushStart] = useState('10:00');
  const [customBrushEnd, setCustomBrushEnd] = useState('18:00');
  const [weekDraft, setWeekDraft] = useState({}); // { 'YYYY-MM-DD': { isOffDay, startTime, endTime, label } }
  const [savingShifts, setSavingShifts] = useState(false);

  // New Employee Form
  const [newEmp, setNewEmp] = useState({
    firstName: '',
    lastName: '',
    username: '',
    email: '',
    role: 'Yazılım Mühendisi',
    employmentType: 'Tam Zamanlı',
    workMode: 'Ofis (Onsite)',
    scheduleType: 'FIXED',
    shiftStartTime: '09:00',
    shiftEndTime: '18:00',
    annualLeaveTotal: 14
  });

  // New Vacation Form (inside Drawer Tab 3)
  const [newVac, setNewVac] = useState({
    type: 'Ücretli',
    durationType: 'Tam Gün',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    hoursCount: 2,
    description: ''
  });

  // Monthly Summary State
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [monthlyData, setMonthlyData] = useState(null);
  const [selectedMonthlyRow, setSelectedMonthlyRow] = useState(null);

  // Kiosk Preview State
  const [kioskPreview, setKioskPreview] = useState(null);

  // Settings & Billing State
  const [settingsForm, setSettingsForm] = useState({
    name: '',
    shiftStartTime: '09:00',
    shiftEndTime: '18:00',
    lateThresholdMinutes: 15,
    qrRotationSeconds: 30,
    scanCooldownSeconds: 60,
    allowOnlineRemoteCheckIn: true,
    workDays: [1, 2, 3, 4, 5],
    breakMinutes: 60,
    clampEarlyCheckIn: true,
    overtimeThresholdMinutes: 60,
    enforceLateMakeup: true,
    locationEnabled: false,
    latitude: '',
    longitude: '',
    radiusMeters: 50,
    addressLabel: ''
  });
  const [capturingGps, setCapturingGps] = useState(false);
  const [billingInfo, setBillingInfo] = useState(null);

  const showNotice = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  // Load Moderator's Companies
  const fetchCompanies = useCallback(async () => {
    try {
      const { data } = await api.get('/companies');
      const list = data.companies || [];
      setCompanies(list);
      if (list.length) {
        setSelectedCompany((prev) => {
          if (!prev) return list[0];
          return list.find((c) => c._id === prev._id) || list[0];
        });
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    fetchCompanies();
  }, [fetchCompanies]);

  // Sync Settings & New Employee Pre-fill when company changes
  useEffect(() => {
    if (selectedCompany) {
      const defStart = selectedCompany.settings?.shiftStartTime || '09:00';
      const defEnd = selectedCompany.settings?.shiftEndTime || '18:00';
      setSettingsForm({
        name: selectedCompany.name || '',
        shiftStartTime: defStart,
        shiftEndTime: defEnd,
        lateThresholdMinutes: selectedCompany.settings?.lateThresholdMinutes ?? 15,
        qrRotationSeconds: selectedCompany.settings?.qrRotationSeconds ?? 30,
        scanCooldownSeconds: selectedCompany.settings?.scanCooldownSeconds ?? 60,
        allowOnlineRemoteCheckIn: selectedCompany.settings?.allowOnlineRemoteCheckIn !== false,
        workDays: selectedCompany.settings?.workDays || [1, 2, 3, 4, 5],
        breakMinutes: selectedCompany.settings?.breakMinutes ?? 60,
        clampEarlyCheckIn: selectedCompany.settings?.clampEarlyCheckIn !== false,
        overtimeThresholdMinutes: selectedCompany.settings?.overtimeThresholdMinutes ?? 60,
        enforceLateMakeup: selectedCompany.settings?.enforceLateMakeup !== false,
        locationEnabled: Boolean(selectedCompany.location?.enabled),
        latitude: selectedCompany.location?.latitude ?? '',
        longitude: selectedCompany.location?.longitude ?? '',
        radiusMeters: selectedCompany.location?.radiusMeters ?? 50,
        addressLabel: selectedCompany.location?.addressLabel || ''
      });
      setNewEmp((prev) => ({
        ...prev,
        shiftStartTime: defStart,
        shiftEndTime: defEnd
      }));
    }
  }, [selectedCompany]);

  // Fetch Live Report
  const fetchLiveReport = useCallback(async () => {
    if (!selectedCompany) return;
    setLoadingLive(true);
    try {
      const { data } = await api.get(`/attendance/live-report?companyId=${selectedCompany._id}`);
      setLiveReport(data);
    } catch (_) {
    } finally {
      setLoadingLive(false);
    }
  }, [selectedCompany]);

  // Fetch Employees
  const fetchEmployees = useCallback(
    async (syncSelected = false) => {
      if (!selectedCompany) return;
      try {
        const { data } = await api.get(
          `/employees?companyId=${selectedCompany._id}&archived=${showArchived}&search=${encodeURIComponent(empSearch)}`
        );
        const list = data.employees || [];
        setEmployees(list);
        if (data.counts) setEmpCounts(data.counts);
        if (syncSelected) {
          setSelectedEmployee((prev) => {
            if (!prev) return null;
            return list.find((e) => e._id === prev._id) || prev;
          });
        }
      } catch (_) {}
    },
    [selectedCompany, showArchived, empSearch]
  );

  // Fetch Monthly Summary
  const fetchMonthlySummary = useCallback(async () => {
    if (!selectedCompany) return;
    try {
      const { data } = await api.get(
        `/attendance/monthly-summary?companyId=${selectedCompany._id}&month=${selectedMonth}`
      );
      setMonthlyData(data);
    } catch (_) {}
  }, [selectedCompany, selectedMonth]);

  // Fetch Kiosk Preview
  const fetchKioskPreview = useCallback(async () => {
    if (!selectedCompany) return;
    try {
      const { data } = await api.get(`/companies/${selectedCompany._id}/kiosk-qr`);
      setKioskPreview(data);
    } catch (_) {}
  }, [selectedCompany]);

  // Fetch Billing Status
  const fetchBilling = useCallback(async () => {
    try {
      const { data } = await api.get('/billing/status');
      setBillingInfo(data);
    } catch (_) {}
  }, []);

  useEffect(() => {
    if (!selectedCompany) return;
    if (activeNav === 'LIVE_REPORT') fetchLiveReport();
    if (activeNav === 'EMPLOYEES' || activeNav === 'WEEKLY_SHIFTS' || activeNav === 'ANNOUNCEMENTS') fetchEmployees();
    if (activeNav === 'MONTHLY') fetchMonthlySummary();
    if (activeNav === 'KIOSK') fetchKioskPreview();
    if (activeNav === 'SETTINGS') fetchBilling();
  }, [
    selectedCompany,
    activeNav,
    fetchLiveReport,
    fetchEmployees,
    fetchMonthlySummary,
    fetchKioskPreview,
    fetchBilling
  ]);

  // Load vacations when an employee is selected in the drawer
  const fetchEmployeeVacations = useCallback(
    async (empId) => {
      if (!selectedCompany || !empId) return;
      try {
        const { data } = await api.get(`/vacations?companyId=${selectedCompany._id}&employeeId=${empId}`);
        setEmpVacations(data.vacations || []);
      } catch (_) {}
    },
    [selectedCompany]
  );

  // Load 7-day shift assignments for the selected employee & weekMonday
  const fetchEmployeeWeekShifts = useCallback(
    async (emp, mondayDate) => {
      if (!selectedCompany || !emp?._id) return;
      const days = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(mondayDate);
        d.setDate(mondayDate.getDate() + i);
        days.push(d);
      }
      const startKey = formatDateKey(days[0]);
      const endKey = formatDateKey(days[6]);

      try {
        const { data } = await api.get(
          `/shifts?companyId=${selectedCompany._id}&employeeId=${emp._id}&startDate=${startKey}&endDate=${endKey}`
        );
        const map = {};
        const dbMap = new Map((data.shifts || []).map((s) => [s.dateKey, s]));

        for (const d of days) {
          const k = formatDateKey(d);
          const existing = dbMap.get(k);
          if (existing) {
            map[k] = {
              isOffDay: existing.isOffDay,
              startTime: existing.startTime,
              endTime: existing.endTime,
              label: existing.label
            };
          } else {
            const empDays = emp.workDays?.length ? emp.workDays : [1, 2, 3, 4, 5];
            const isOff = !empDays.includes(d.getDay());
            map[k] = {
              isOffDay: isOff,
              startTime: emp.shiftStartTime || selectedCompany.settings?.shiftStartTime || '09:00',
              endTime: emp.shiftEndTime || selectedCompany.settings?.shiftEndTime || '18:00',
              label: isOff ? 'Boş Gün (OFF)' : 'Standart'
            };
          }
        }
        setWeekDraft(map);
      } catch (_) {}
    },
    [selectedCompany]
  );

  useEffect(() => {
    if (selectedEmployee?._id) {
      fetchEmployeeVacations(selectedEmployee._id);
      fetchEmployeeWeekShifts(selectedEmployee, weekMonday);
    }
  }, [selectedEmployee?._id, weekMonday, fetchEmployeeVacations, fetchEmployeeWeekShifts]);

  // Handlers
  const handleCreateCompany = async (e) => {
    e.preventDefault();
    if (!newCompanyName.trim()) return;
    try {
      const { data } = await api.post('/companies', { name: newCompanyName });
      setCompanies((prev) => [...prev, data.company]);
      setSelectedCompany(data.company);
      setNewCompanyName('');
      setShowAddCompany(false);
      showNotice(data.message);
    } catch (err) {
      showNotice(err.response?.data?.message || 'Şirket oluşturulamadı.', 'error');
    }
  };

  const handleCreateEmployee = async (e) => {
    e.preventDefault();
    if (!selectedCompany) return;
    try {
      const { data } = await api.post('/employees', {
        ...newEmp,
        companyId: selectedCompany._id
      });
      showNotice(data.message);
      setShowAddEmployeeModal(false);
      setNewEmp({
        firstName: '',
        lastName: '',
        username: '',
        email: '',
        role: 'Yazılım Mühendisi',
        employmentType: 'Tam Zamanlı',
        workMode: 'Ofis (Onsite)',
        scheduleType: 'FIXED',
        shiftStartTime: selectedCompany.settings?.shiftStartTime || '09:00',
        shiftEndTime: selectedCompany.settings?.shiftEndTime || '18:00',
        annualLeaveTotal: 14
      });
      fetchEmployees();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Personel eklenemedi.', 'error');
    }
  };

  const handleUpdateEmployee = async (e) => {
    e.preventDefault();
    if (!selectedEmployee) return;
    try {
      const { data } = await api.put(`/employees/${selectedEmployee._id}`, selectedEmployee);
      setSelectedEmployee(data.employee);
      showNotice(data.message);
      fetchEmployees();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Güncelleme başarısız.', 'error');
    }
  };

  const handlePaintDayShift = (dateKey) => {
    const isCustom = activePreset.id === 'CUSTOM';
    setWeekDraft((prev) => ({
      ...prev,
      [dateKey]: {
        isOffDay: activePreset.isOffDay,
        startTime: isCustom ? customBrushStart : activePreset.startTime,
        endTime: isCustom ? customBrushEnd : activePreset.endTime,
        label: isCustom ? `${customBrushStart}–${customBrushEnd}` : activePreset.label
      }
    }));
  };

  const handleSaveWeekShifts = async () => {
    if (!selectedCompany || !selectedEmployee) return;
    setSavingShifts(true);
    try {
      const entries = Object.entries(weekDraft).map(([dateKey, val]) => ({
        dateKey,
        ...val
      }));
      const { data } = await api.post('/shifts/bulk', {
        companyId: selectedCompany._id,
        employeeId: selectedEmployee._id,
        entries
      });
      // Always persist scheduleType: 'DYNAMIC' on the employee record when saving dynamic shifts
      const empRes = await api.put(`/employees/${selectedEmployee._id}`, {
        ...selectedEmployee,
        scheduleType: 'DYNAMIC'
      });
      setSelectedEmployee(empRes.data.employee);
      showNotice(data.message);
      fetchEmployees(true);
    } catch (err) {
      showNotice(err.response?.data?.message || 'Vardiya kaydedilemedi.', 'error');
    } finally {
      setSavingShifts(false);
    }
  };

  const handleCopyPreviousWeek = async () => {
    if (!selectedCompany || !selectedEmployee) return;
    try {
      const { data } = await api.post('/shifts/copy-week', {
        companyId: selectedCompany._id,
        employeeId: selectedEmployee._id,
        targetMondayKey: formatDateKey(weekMonday)
      });
      showNotice(data.message);
      fetchEmployeeWeekShifts(selectedEmployee, weekMonday);
    } catch (err) {
      showNotice(err.response?.data?.message || 'Geçen hafta kopyalanamadı.', 'error');
    }
  };

  const handleSendInviteLink = async (empId) => {
    setSendingInviteId(empId);
    try {
      const { data } = await api.post(`/employees/${empId}/send-invite`);
      showNotice(data.message);
      if (selectedEmployee?._id === empId) {
        setSelectedEmployee(data.employee);
      }
      fetchEmployees();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Bağlantı e-postası gönderilemedi.', 'error');
    } finally {
      setSendingInviteId(null);
    }
  };

  const handleArchiveEmployee = async (empId) => {
    const reason = window.prompt(
      'Personeli arşivleme (işten ayrılış) nedenini yazabilirsiniz (İsteğe bağlı):',
      'İşten ayrıldı'
    );
    if (reason === null) return;
    try {
      const { data } = await api.patch(`/employees/${empId}/archive`, { reason });
      showNotice(data.message);
      setSelectedEmployee(null);
      fetchEmployees();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Arşivleme başarısız.', 'error');
    }
  };

  const handleRestoreEmployee = async (empId) => {
    try {
      const { data } = await api.patch(`/employees/${empId}/restore`);
      showNotice(data.message);
      setSelectedEmployee(null);
      fetchEmployees();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Geri yükleme başarısız.', 'error');
    }
  };

  const handleAddVacation = async (e) => {
    e.preventDefault();
    if (!selectedEmployee) return;
    try {
      const { data } = await api.post('/vacations', {
        ...newVac,
        employeeId: selectedEmployee._id
      });
      showNotice(data.message);
      fetchEmployeeVacations(selectedEmployee._id);
      fetchEmployees(true);
    } catch (err) {
      showNotice(err.response?.data?.message || 'İzin tanımlanamadı.', 'error');
    }
  };

  const handleVacationDecision = async (vacId, status) => {
    let moderatorNote = '';
    if (status === 'REJECTED') {
      const note = window.prompt('Reddetme nedenini yazabilirsiniz (İsteğe bağlı):', '');
      if (note === null) return;
      moderatorNote = note;
    }
    try {
      const { data } = await api.patch(`/vacations/${vacId}/status`, {
        status,
        moderatorNote
      });
      showNotice(data.message);
      fetchEmployeeVacations(selectedEmployee._id);
      fetchEmployees(true);
    } catch (err) {
      showNotice(err.response?.data?.message || 'İzin durumu güncellenemedi.', 'error');
    }
  };

  const handleDeleteVacation = async (vacId) => {
    try {
      const { data } = await api.delete(`/vacations/${vacId}`);
      showNotice(data.message);
      fetchEmployeeVacations(selectedEmployee._id);
      fetchEmployees(true);
    } catch (err) {
      showNotice(err.response?.data?.message || 'İzin silinemedi.', 'error');
    }
  };

  const handleManualLogSubmit = async (e) => {
    e.preventDefault();
    if (!manualModal || !selectedCompany) return;
    try {
      const { data } = await api.post('/attendance/manual', {
        companyId: selectedCompany._id,
        employeeId: manualModal.employeeId,
        type: manualModal.type,
        timestamp: manualTimestamp || new Date().toISOString()
      });
      showNotice(data.message);
      setManualModal(null);
      fetchLiveReport();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Manuel kayıt eklenemedi.', 'error');
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!selectedCompany) return;
    try {
      const { data } = await api.put(`/companies/${selectedCompany._id}`, {
        name: settingsForm.name,
        location: {
          enabled: Boolean(settingsForm.locationEnabled),
          latitude:
            settingsForm.latitude !== '' && settingsForm.latitude !== null
              ? Number(settingsForm.latitude)
              : null,
          longitude:
            settingsForm.longitude !== '' && settingsForm.longitude !== null
              ? Number(settingsForm.longitude)
              : null,
          radiusMeters: Math.max(15, Number(settingsForm.radiusMeters || 50)),
          addressLabel: settingsForm.addressLabel || ''
        },
        settings: {
          shiftStartTime: settingsForm.shiftStartTime,
          shiftEndTime: settingsForm.shiftEndTime,
          lateThresholdMinutes: Number(settingsForm.lateThresholdMinutes),
          qrRotationSeconds: Number(settingsForm.qrRotationSeconds),
          scanCooldownSeconds: Number(settingsForm.scanCooldownSeconds),
          allowOnlineRemoteCheckIn: settingsForm.allowOnlineRemoteCheckIn,
          workDays: settingsForm.workDays,
          breakMinutes: Number(settingsForm.breakMinutes ?? 60),
          clampEarlyCheckIn: Boolean(settingsForm.clampEarlyCheckIn),
          overtimeThresholdMinutes: Number(settingsForm.overtimeThresholdMinutes ?? 60),
          enforceLateMakeup: Boolean(settingsForm.enforceLateMakeup)
        }
      });
      setSelectedCompany(data.company);
      setCompanies((prev) => prev.map((c) => (c._id === data.company._id ? { ...c, ...data.company } : c)));
      showNotice(data.message);
    } catch (err) {
      showNotice(err.response?.data?.message || 'Ayarlar kaydedilemedi.', 'error');
    }
  };

  const handleCaptureWorkplaceGps = () => {
    if (!navigator.geolocation) {
      showNotice('Tarayıcınız GPS konum servisini desteklemiyor.', 'error');
      return;
    }
    setCapturingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSettingsForm((prev) => ({
          ...prev,
          locationEnabled: true,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6))
        }));
        setCapturingGps(false);
        showNotice('Mevcut GPS koordinatlarınız alındı. Kaydetmek için Ayarları Kaydet butonuna tıklayın.');
      },
      (err) => {
        setCapturingGps(false);
        showNotice(`Konum alınamadı (${err.message}). Lütfen tarayıcıdan konum izni verin.`, 'error');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleCreateBranchTransfer = async (e) => {
    e.preventDefault();
    if (!selectedEmployee) return;
    if (!transferForm.toCompanyId) {
      showNotice('Lütfen personelin görevlendirileceği hedef şubeyi seçin.', 'error');
      return;
    }
    setSavingTransfer(true);
    try {
      const { data } = await api.post(`/employees/${selectedEmployee._id}/branch-transfer`, transferForm);
      setSelectedEmployee(data.employee);
      showNotice(data.message);
      fetchEmployees(true);
    } catch (err) {
      showNotice(err.response?.data?.message || 'Geçici görevlendirme kaydedilemedi.', 'error');
    } finally {
      setSavingTransfer(false);
    }
  };

  const handleDeleteBranchTransfer = async (transferId) => {
    if (!selectedEmployee) return;
    try {
      const { data } = await api.delete(`/employees/${selectedEmployee._id}/branch-transfer/${transferId}`);
      setSelectedEmployee(data.employee);
      showNotice(data.message);
      fetchEmployees(true);
    } catch (err) {
      showNotice(err.response?.data?.message || 'Görevlendirme silinemedi.', 'error');
    }
  };

  const handleResetEmployeePasskey = async () => {
    if (!selectedEmployee) return;
    setResettingPasskey(true);
    try {
      const { data } = await api.post(`/employees/${selectedEmployee._id}/reset-passkey`);
      setSelectedEmployee(data.employee);
      showNotice(data.message);
      fetchEmployees(true);
    } catch (err) {
      showNotice(err.response?.data?.message || 'Cihaz kilidi sıfırlanamadı.', 'error');
    } finally {
      setResettingPasskey(false);
    }
  };

  const handleToggleBranchManager = async (nextVal) => {
    if (!selectedEmployee || !isOwner) return;
    try {
      const { data } = await api.put(`/employees/${selectedEmployee._id}`, {
        ...selectedEmployee,
        isBranchManager: nextVal
      });
      setSelectedEmployee(data.employee);
      showNotice(data.message);
      fetchEmployees(true);
    } catch (err) {
      showNotice(err.response?.data?.message || 'Şube Müdürü yetkisi güncellenemedi.', 'error');
    }
  };

  const handlePrintMonthlyPdf = () => {
    window.print();
  };

  const handleExportMonthlyCsv = () => {
    if (!monthlyData?.rows?.length) return;
    const headers = [
      'Personel Ad Soyad',
      'Unvan',
      'Çalışma Düzeni',
      'Çalışılan Gün',
      'Normal Mesai (Saat)',
      'Fazla Mesai (>1s Saat)',
      'Toplam Fiili Saat',
      'Eksik Süre (Saat)',
      'Geç Kalma (Gün / Dk)',
      'Erken Çıkış (Gün / Dk)',
      'Tatil / OFF Mesaisi (Gün)',
      'Ücretli İzin (Gün)',
      'Ücretsiz İzin (Gün)',
      'Mazeret / Raporlu (Gün)',
      'Kalan Yıllık İzin'
    ];
    const csvRows = [
      headers.join(';'),
      ...monthlyData.rows.map((r) =>
        [
          `"${r.employee.firstName} ${r.employee.lastName}"`,
          `"${r.employee.role || ''}"`,
          `"${r.employee.scheduleType === 'DYNAMIC' ? 'Dinamik Vardiya' : 'Sabit Mesai'}"`,
          r.stats.workedDays,
          r.stats.normalWorkedHours ?? r.stats.totalWorkedHours,
          r.stats.overtimeHours ?? 0,
          r.stats.totalWorkedHours,
          r.stats.missingHours ?? 0,
          `"${r.stats.lateDays} kez (${r.stats.totalLateMinutes || 0} dk)"`,
          `"${r.stats.earlyLeaveDays} kez (${r.stats.totalEarlyLeaveMinutes || 0} dk)"`,
          r.stats.holidayWorkedDays ?? 0,
          r.stats.paidLeaveDays,
          r.stats.unpaidLeaveDays,
          (r.stats.mazeretLeaveDays || 0) + (r.stats.raporluDays || 0),
          r.employee.annualLeaveRemaining
        ].join(';')
      )
    ];
    const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Puantaj_${selectedCompany?.name || 'Sirket'}_${selectedMonth}.csv`;
    link.click();
  };

  const renderStatusBadge = (emp) => {
    if (emp.computedStatus === 'ARCHIVED') {
      return (
        <span className="whitespace-nowrap shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-gray-700 text-gray-300">
          Arşivlendi
        </span>
      );
    }
    if (emp.computedStatus === 'INVITE_EXPIRED') {
      return (
        <span className="whitespace-nowrap shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/30">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          Davet Süresi Doldu
        </span>
      );
    }
    if (emp.computedStatus === 'PENDING_INVITE') {
      return (
        <span className="whitespace-nowrap shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
          Davet Bekliyor
        </span>
      );
    }
    return (
      <span className="whitespace-nowrap shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
        Aktif
      </span>
    );
  };

  // Build current 7 days for the Dynamic Shift Planner grid
  const currentWeekDays = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekMonday);
    d.setDate(weekMonday.getDate() + i);
    const key = formatDateKey(d);
    const draft = weekDraft[key] || {
      isOffDay: false,
      startTime: '09:00',
      endTime: '18:00',
      label: 'Standart'
    };
    currentWeekDays.push({
      dateObj: d,
      dateKey: key,
      dayShort: d.toLocaleDateString('tr-TR', { weekday: 'short' }),
      dayNum: d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' }),
      ...draft,
      hours: calcShiftHours(draft.startTime, draft.endTime, draft.isOffDay)
    });
  }

  const plannedWorkDaysCount = currentWeekDays.filter((d) => !d.isOffDay).length;
  const plannedTotalHours =
    Math.round(currentWeekDays.reduce((acc, d) => acc + d.hours, 0) * 10) / 10;

  const totalAlertBadges = (empCounts.expiredInvites || 0) + (empCounts.pendingVacations || 0);
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeNav)?.label || 'Panel';

  return (
    <div className="min-h-screen bg-discord-main text-gray-100 flex flex-col lg:flex-row overflow-x-hidden">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-20 lg:bottom-5 right-4 left-4 sm:left-auto sm:right-5 z-50 px-4 py-3 rounded-xl shadow-2xl border text-xs font-semibold flex items-center gap-2.5 ${
            toast.type === 'error'
              ? 'bg-red-950/95 border-red-500/40 text-red-200'
              : 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* MOBILE TOP APP BAR (< lg) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-discord-sidebar border-b border-gray-800 px-3.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="relative p-2 rounded-xl bg-discord-card text-gray-200 border border-gray-800"
            aria-label="Menüyü Aç"
          >
            <Menu className="w-5 h-5" />
            {totalAlertBadges > 0 && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500" />
            )}
          </button>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              {selectedCompany ? selectedCompany.name : 'QR Personel Takip'}
            </div>
            <div className="text-[11px] text-indigo-400 font-semibold truncate">
              {activeNavLabel}
            </div>
          </div>
        </div>

        {/* Mobile Quick Company Switcher Pills */}
        <div className="flex items-center gap-1.5 shrink-0">
          {companies.slice(0, 3).map((comp) => {
            const isSelected = selectedCompany?._id === comp._id;
            const initials = comp.name
              .split(' ')
              .map((w) => w[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();
            return (
              <button
                key={comp._id}
                onClick={() => {
                  setSelectedCompany(comp);
                  setSelectedEmployee(null);
                }}
                className={`w-8 h-8 rounded-xl text-xs font-bold flex items-center justify-center transition ${
                  isSelected
                    ? 'bg-discord-blurple text-white shadow'
                    : 'bg-discord-card text-gray-400 border border-gray-800'
                }`}
              >
                {initials}
              </button>
            );
          })}
          <button
            onClick={() => setShowAddCompany(true)}
            className="w-8 h-8 rounded-xl bg-discord-card text-emerald-400 border border-gray-800 flex items-center justify-center"
            title="Yeni Şirket Ekle"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* MOBILE SLIDE-OVER BACKDROP */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden fixed inset-0 bg-black/70 z-40 backdrop-blur-xs"
        />
      )}

      {/* SIDEBAR CONTAINER (Fixed Slide-Over on Mobile, Permanent Left Rail + Sidebar on Desktop) */}
      <div
        className={`fixed inset-y-0 left-0 z-50 flex transition-transform duration-200 ease-out lg:static lg:translate-x-0 shrink-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* 1. Leftmost Discord Server Rail (ekipçe Brand Logo -> All Branches Overview + Multi-Company Switcher with Red Notification Bubbles) */}
        <aside className="w-[68px] sm:w-[72px] bg-discord-rail flex flex-col items-center py-4 gap-3 border-r border-gray-800/80 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isOwner) {
                setActiveNav('ALL_BRANCHES');
                setMobileMenuOpen(false);
              }
            }}
            title={
              isOwner
                ? 'Tüm Şubeler Genel Bakış & Günlük Rapor Ayarları'
                : 'ekipçe — Şube Yönetim Paneli'
            }
            className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-2xl overflow-hidden bg-white p-0.5 shadow-md border transition shrink-0 ${
              activeNav === 'ALL_BRANCHES'
                ? 'ring-2 ring-indigo-400 border-indigo-400'
                : 'border-indigo-500/30 hover:scale-105'
            }`}
          >
            <img src="/logo.jpg" alt="ekipçe" className="w-full h-full object-contain rounded-xl" />
          </button>
          <div className="w-8 h-[2px] bg-gray-800 rounded-full" />

          {companies.map((comp) => {
            const isSelected = selectedCompany?._id === comp._id && activeNav !== 'ALL_BRANCHES';
            const initials = comp.name
              .split(' ')
              .map((w) => w[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();
            const pendingTotal = comp.pendingCounts?.total || 0;

            return (
              <button
                key={comp._id}
                onClick={() => {
                  setSelectedCompany(comp);
                  setSelectedEmployee(null);
                  if (activeNav === 'ALL_BRANCHES') setActiveNav('LIVE_REPORT');
                  setMobileMenuOpen(false);
                }}
                title={`${comp.name}${pendingTotal > 0 ? ` (${pendingTotal} Bekleyen Bildirim)` : ''}`}
                className={`relative group w-11 h-11 sm:w-12 sm:h-12 flex items-center justify-center font-bold text-sm transition-all ${
                  isSelected
                    ? 'rounded-2xl bg-discord-blurple text-white shadow-lg shadow-indigo-500/30'
                    : 'rounded-3xl bg-discord-main text-gray-300 hover:rounded-2xl hover:bg-discord-blurple hover:text-white'
                }`}
              >
                {isSelected && (
                  <span className="absolute -left-3 w-1.5 h-8 bg-white rounded-r-full" />
                )}
                {initials}
                {pendingTotal > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-extrabold flex items-center justify-center border-2 border-discord-rail shadow">
                    {pendingTotal}
                  </span>
                )}
              </button>
            );
          })}

          {isOwner && (
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                setShowAddCompany(true);
              }}
              title="Yeni Şube / Şirket Ekle"
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-3xl hover:rounded-2xl bg-discord-main hover:bg-emerald-600 text-emerald-400 hover:text-white flex items-center justify-center transition-all"
            >
              <Plus className="w-6 h-6" />
            </button>
          )}
        </aside>

        {/* 2. Secondary Vertical Navigation Bar */}
        <aside className="w-60 bg-discord-sidebar flex flex-col justify-between border-r border-gray-800/80 shrink-0">
          <div>
            {/* Company Header */}
            <div className="h-14 px-4 border-b border-gray-800 flex items-center justify-between gap-2">
              <h2 className="font-bold text-sm text-white truncate">
                {selectedCompany ? selectedCompany.name : 'Şirket Seçin'}
              </h2>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                  {isOwner ? 'Ana Yönetici' : 'Şube Müdürü'}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="lg:hidden p-1 text-gray-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Nav Links */}
            <nav className="p-2.5 space-y-1">
              {NAV_ITEMS.filter((item) => !item.ownerOnly || isOwner).map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                const currentCompCounts =
                  companies.find((c) => c._id === selectedCompany?._id)?.pendingCounts || {};
                const empBadgeCount =
                  item.id === 'EMPLOYEES'
                    ? (empCounts.expiredInvites || 0) + (empCounts.pendingVacations || 0)
                    : 0;
                const shiftPendingCount =
                  item.id === 'WEEKLY_SHIFTS' && isOwner ? currentCompCounts.pendingShifts || 0 : 0;

                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold transition ${
                      active
                        ? 'bg-discord-active text-white'
                        : 'text-gray-400 hover:bg-discord-hover hover:text-gray-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon className={`w-4 h-4 ${active ? 'text-indigo-400' : 'text-gray-400'}`} />
                      <span>{item.label}</span>
                    </div>
                    {empBadgeCount > 0 && (
                      <span
                        title="Bekleyen izin talebi veya süresi dolan davet var"
                        className="px-1.5 py-0.5 text-[10px] rounded-full bg-red-500 text-white font-bold"
                      >
                        {empBadgeCount}
                      </span>
                    )}
                    {shiftPendingCount > 0 && (
                      <span
                        title="Şube Müdürünün gönderdiği vardiya değişiklikleri onay bekliyor"
                        className="px-1.5 py-0.5 text-[10px] rounded-full bg-red-500 text-white font-bold animate-pulse"
                      >
                        Onay ({shiftPendingCount})
                      </span>
                    )}
                  </button>
                );
              })}

              {/* If logged in as a Branch Manager (Employee), provide quick button back to their personal /m portal */}
              {!isOwner && isBranchManager && (
                <button
                  type="button"
                  onClick={() => navigate('/m')}
                  className="w-full mt-3 flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 text-xs font-semibold transition"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>Kişisel QR Portalıma Dön</span>
                </button>
              )}
            </nav>
          </div>

          {/* Moderator / Branch Manager Profile & UxonIs Footer */}
          <div className="bg-discord-card border-t border-gray-800">
            <div className="p-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-discord-blurple flex items-center justify-center text-xs font-bold text-white shrink-0">
                  {(session?.user?.name || session?.employee?.firstName || 'Y')[0]?.toUpperCase()}
                </div>
                <div className="truncate">
                  <div className="text-xs font-bold text-white truncate">
                    {session?.user?.name ||
                      `${session?.employee?.firstName || ''} ${session?.employee?.lastName || ''}`}
                  </div>
                  <div className="text-[10px] text-gray-400 truncate">
                    {isOwner ? 'İşletme Sahibi' : 'Şube Müdürü'}
                  </div>
                </div>
              </div>
              <button
                onClick={onLogout}
                title="Çıkış Yap"
                className="p-2 rounded-lg text-gray-400 hover:text-red-400 hover:bg-gray-800 transition"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
            <div className="px-3 pb-2.5 pt-1 border-t border-gray-800/60 flex items-center justify-between text-[11px] text-gray-500">
              <span>ekipçe</span>
              <span>
                Made by{' '}
                <a
                  href="https://company.uxonis.co/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-gray-300 hover:text-white font-semibold no-underline transition-colors"
                >
                  Uxonis
                </a>
              </span>
            </div>
          </div>
        </aside>
      </div>

      {/* 3. Main Content Area */}
      <main className="flex-1 flex flex-col lg:h-screen lg:overflow-y-auto pb-20 lg:pb-0">
        {!selectedCompany ? (
          <div className="m-auto text-center p-6 sm:p-8 max-w-md space-y-4">
            <QrCode className="w-12 h-12 text-indigo-400 mx-auto" />
            <h2 className="text-xl font-bold text-white">Hoş Geldiniz! İlk Şirketinizi Oluşturun</h2>
            <p className="text-xs text-gray-400">
              Personellerinizi eklemek ve canlı QR Kiosk ekranını başlatmak için (+) butonuna tıklayarak ilk şirketinizi oluşturun.
            </p>
            <button
              onClick={() => setShowAddCompany(true)}
              className="px-5 py-2.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold"
            >
              + Yeni Şirket Oluştur
            </button>
          </div>
        ) : (
          <div className="p-3.5 sm:p-6 space-y-5 sm:space-y-6 flex-1">
            {/* VIEW 0: TÜM ŞUBELER GENEL BAKIŞ (Owner Only) */}
            {activeNav === 'ALL_BRANCHES' && isOwner && (
              <AllBranchesOverview
                showNotice={showNotice}
                onSelectBranch={(branchId) => {
                  const found = companies.find((c) => c._id === branchId);
                  if (found) {
                    setSelectedCompany(found);
                    setActiveNav('LIVE_REPORT');
                  }
                }}
              />
            )}

            {/* VIEW 1: AKTİF RAPOR */}
            {activeNav === 'LIVE_REPORT' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h1 className="text-xl font-bold text-white">Aktif Rapor & Canlı Yoklama</h1>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {selectedCompany.name} — Kişiye özel vardiya ve izinlere göre anlık durum
                    </p>
                  </div>
                  <button
                    onClick={fetchLiveReport}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-discord-sidebar hover:bg-discord-hover border border-gray-700 text-xs font-semibold text-gray-200 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingLive ? 'animate-spin' : ''}`} />
                    Raporu Yenile
                  </button>
                </div>

                {/* Forgotten Check-Out Yesterday Alert */}
                {liveReport?.missingYesterdayCheckOut?.length > 0 && (
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                      <div className="text-xs text-amber-200">
                        <strong>Dün Çıkış Kaydı Eksik Personeller:</strong>{' '}
                        {liveReport.missingYesterdayCheckOut.map((m) => m.name).join(', ')} dün çıkış QR kodunu okutmayı unuttu. Bugünkü girişleri etkilenmez; dilerseniz manuel çıkış saati ekleyebilirsiniz.
                      </div>
                    </div>
                  </div>
                )}

                {/* KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
                    <span className="text-xs text-gray-400">İçerideki Personel</span>
                    <div className="text-2xl font-extrabold text-emerald-400 mt-1">
                      {liveReport?.summary?.currentlyInCount ?? 0}
                    </div>
                    <span className="text-[11px] text-gray-500">Şu an aktif mesaide</span>
                  </div>
                  <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
                    <span className="text-xs text-gray-400">Geç Kalanlar</span>
                    <div className="text-2xl font-extrabold text-red-400 mt-1">
                      {liveReport?.summary?.lateCount ?? 0}
                    </div>
                    <span className="text-[11px] text-gray-500">Kendi vardiyasına geç kalan</span>
                  </div>
                  <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
                    <span className="text-xs text-gray-400">Çıkış Yapanlar</span>
                    <div className="text-2xl font-extrabold text-amber-400 mt-1">
                      {liveReport?.summary?.checkedOutCount ?? 0}
                    </div>
                    <span className="text-[11px] text-gray-500">Mesaisini tamamlayan</span>
                  </div>
                  <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
                    <span className="text-xs text-gray-400">İzinli / Boş Gün</span>
                    <div className="text-2xl font-extrabold text-indigo-400 mt-1">
                      {liveReport?.summary?.onLeaveCount ?? 0}
                    </div>
                    <span className="text-[11px] text-gray-500">Onaylı izin veya vardiya tatili</span>
                  </div>
                  <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
                    <span className="text-xs text-gray-400">Gelmeyenler</span>
                    <div className="text-2xl font-extrabold text-gray-300 mt-1">
                      {liveReport?.summary?.absentCount ?? 0}
                    </div>
                    <span className="text-[11px] text-gray-500">Vardiyası olup giriş yapmayan</span>
                  </div>
                </div>

                {/* Roster List (Mobile Cards on < md, Full Table on >= md) */}
                <div className="bg-discord-sidebar border border-gray-800 rounded-2xl overflow-hidden">
                  <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-gray-800 flex items-center justify-between gap-2">
                    <h3 className="text-xs sm:text-sm font-bold text-white">
                      Bugünkü Personel Yoklama Listesi
                    </h3>
                    <span className="whitespace-nowrap shrink-0 text-[11px] sm:text-xs font-medium px-2.5 py-0.5 rounded-full bg-discord-card text-gray-300 border border-gray-800">
                      {liveReport?.summary?.totalActiveStaff ?? 0} Aktif Personel
                    </span>
                  </div>

                  {/* Mobile Card List (< md) */}
                  <div className="md:hidden divide-y divide-gray-800/70">
                    {!liveReport?.roster?.length ? (
                      <div className="p-8 text-center text-xs text-gray-500">
                        Bu şirkette henüz aktif personel bulunmuyor.
                      </div>
                    ) : (
                      liveReport.roster.map((r) => (
                        <div key={r._id} className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-white">
                                {r.firstName} {r.lastName}
                              </div>
                              <div className="text-xs text-gray-400 mt-0.5">
                                {r.role} • {r.workMode}
                              </div>
                            </div>
                            <div className="shrink-0">
                              {r.liveState === 'IN' && (
                                <span className="whitespace-nowrap inline-block px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[11px] font-semibold border border-emerald-500/30">
                                  İçeride {r.isLate ? '(Geç)' : ''}
                                </span>
                              )}
                              {r.liveState === 'OUT' && (
                                <span className="whitespace-nowrap inline-block px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 text-[11px] font-semibold border border-amber-500/30">
                                  Çıkış Yaptı {r.isEarlyLeave ? '(Erken)' : ''}
                                </span>
                              )}
                              {r.liveState === 'ON_LEAVE' && (
                                <span className="whitespace-nowrap inline-block px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 text-[11px] font-semibold border border-indigo-500/30">
                                  Onaylı İzinli
                                </span>
                              )}
                              {r.liveState === 'OFF_DAY' && (
                                <span className="whitespace-nowrap inline-block px-2.5 py-0.5 rounded-full bg-gray-800 text-gray-300 text-[11px] font-semibold border border-gray-700">
                                  Vardiya Tatili (OFF)
                                </span>
                              )}
                              {r.liveState === 'ABSENT' && (
                                <span className="whitespace-nowrap inline-block px-2.5 py-0.5 rounded-full bg-red-500/15 text-red-300 text-[11px] font-semibold border border-red-500/30">
                                  Giriş Yok
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 bg-discord-card px-3 py-2 rounded-xl border border-gray-800/80 text-xs">
                            <div>
                              <span className="text-gray-400">Vardiya: </span>
                              {r.effectiveSchedule?.isOffDay ? (
                                <span className="text-gray-300 font-semibold">Boş Gün (OFF)</span>
                              ) : (
                                <span className="font-mono text-indigo-300 font-semibold">
                                  {r.effectiveSchedule?.startTime} – {r.effectiveSchedule?.endTime}
                                </span>
                              )}
                              <span className="text-[11px] text-gray-500 ml-1.5">
                                ({r.scheduleType === 'DYNAMIC' ? 'Dinamik' : 'Sabit'})
                              </span>
                            </div>

                            <div className="flex items-center gap-3 font-mono text-[11px]">
                              <span className="text-gray-400">
                                G:{' '}
                                <strong className="text-gray-200">
                                  {r.firstCheckInTime
                                    ? new Date(r.firstCheckInTime).toLocaleTimeString('tr-TR', {
                                        hour: '2-digit',
                                        minute: '2-digit'
                                      })
                                    : '—'}
                                </strong>
                              </span>
                              <span className="text-gray-400">
                                Ç:{' '}
                                <strong className="text-gray-200">
                                  {r.lastCheckOutTime
                                    ? new Date(r.lastCheckOutTime).toLocaleTimeString('tr-TR', {
                                        hour: '2-digit',
                                        minute: '2-digit'
                                      })
                                    : '—'}
                                </strong>
                              </span>
                            </div>
                          </div>

                          <div className="flex justify-end">
                            <button
                              onClick={() => {
                                setManualTimestamp(new Date().toISOString().slice(0, 16));
                                setManualModal({
                                  employeeId: r._id,
                                  name: `${r.firstName} ${r.lastName}`,
                                  type: r.liveState === 'IN' ? 'CHECK_OUT' : 'CHECK_IN'
                                });
                              }}
                              className="px-3 py-1.5 rounded-lg bg-discord-card hover:bg-gray-700 text-gray-200 border border-gray-700 text-xs font-medium"
                            >
                              + Manuel Giriş / Çıkış Ekle
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Desktop Table (>= md) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-gray-800 text-gray-400 bg-discord-card whitespace-nowrap">
                          <th className="py-3 px-4">Personel</th>
                          <th className="py-3 px-4">Bugünkü Vardiya</th>
                          <th className="py-3 px-4">Anlık Durum</th>
                          <th className="py-3 px-4">İlk Giriş</th>
                          <th className="py-3 px-4">Son Çıkış</th>
                          <th className="py-3 px-4 text-right">Manuel Müdahale</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-800/60">
                        {!liveReport?.roster?.length ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-gray-500">
                              Bu şirkette henüz aktif personel bulunmuyor.
                            </td>
                          </tr>
                        ) : (
                          liveReport.roster.map((r) => (
                            <tr key={r._id} className="hover:bg-discord-hover/50">
                              <td className="py-3 px-4 font-semibold text-white">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span>
                                    {r.firstName} {r.lastName}
                                  </span>
                                  {r.isBranchManager && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                      Şube Müdürü
                                    </span>
                                  )}
                                  {r.isTransferredHere && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                                      🔄 Geçici Görevli ({r.homeCompanyName || 'Diğer Şube'})
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-gray-400 font-normal mt-0.5">
                                  {r.role} • {r.workMode}
                                </div>
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                {r.effectiveSchedule?.isOffDay ? (
                                  <span className="text-gray-500 font-medium">Boş Gün (OFF)</span>
                                ) : (
                                  <span className="font-mono text-indigo-300">
                                    {r.effectiveSchedule?.startTime} – {r.effectiveSchedule?.endTime}
                                  </span>
                                )}
                                <div className="text-[10px] text-gray-500">
                                  {r.scheduleType === 'DYNAMIC'
                                    ? `Dinamik Vardiya${r.effectiveSchedule?.label ? ` (${r.effectiveSchedule.label})` : ''}`
                                    : 'Sabit Mesai'}
                                </div>
                                {r.isLate && r.requiredCheckOutTime && (
                                  <div className="text-[10px] text-amber-300 font-semibold mt-0.5">
                                    ⏱️ Telafi Çıkış: {r.requiredCheckOutTime} (+{r.lateMinutes} dk)
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {r.liveState === 'IN' && (
                                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-semibold">
                                      İçeride {r.isLate ? `(${r.lateMinutes || ''}dk Geç)` : ''}
                                    </span>
                                  )}
                                  {r.liveState === 'OUT' && (
                                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-semibold">
                                      Çıkış Yaptı {r.isEarlyLeave ? `(${r.earlyLeaveMinutes || ''}dk Erken)` : ''}
                                    </span>
                                  )}
                                  {r.liveState === 'ON_LEAVE' && (
                                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 font-semibold">
                                      Onaylı İzinli
                                    </span>
                                  )}
                                  {r.liveState === 'OFF_DAY' && (
                                    <span className="px-2.5 py-0.5 rounded-full bg-gray-800 text-gray-400 font-semibold">
                                      Vardiya Tatili (OFF)
                                    </span>
                                  )}
                                  {r.liveState === 'ABSENT' && (
                                    <span className="px-2.5 py-0.5 rounded-full bg-red-500/10 text-red-300">
                                      Giriş Yok
                                    </span>
                                  )}

                                  {/* GPS Verification or Flagged Warning Badge */}
                                  {r.gps?.verified && (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                                      📍 {r.gps.distanceMeters}m
                                    </span>
                                  )}
                                  {r.gps?.flagged && (
                                    <span className="px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/40 text-[10px] font-bold">
                                      ⚠️ {r.gps.flagReason}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono text-gray-300 whitespace-nowrap">
                                {r.firstCheckInTime
                                  ? new Date(r.firstCheckInTime).toLocaleTimeString('tr-TR', {
                                      hour: '2-digit',
                                      minute: '2-digit'
                                    })
                                  : '—'}
                              </td>
                              <td className="py-3 px-4 font-mono text-gray-300 whitespace-nowrap">
                                {r.lastCheckOutTime
                                  ? new Date(r.lastCheckOutTime).toLocaleTimeString('tr-TR', {
                                      hour: '2-digit',
                                      minute: '2-digit'
                                    })
                                  : '—'}
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  onClick={() => {
                                    setManualTimestamp(new Date().toISOString().slice(0, 16));
                                    setManualModal({
                                      employeeId: r._id,
                                      name: `${r.firstName} ${r.lastName}`,
                                      type: r.liveState === 'IN' ? 'CHECK_OUT' : 'CHECK_IN'
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-discord-card hover:bg-gray-700 text-gray-300 border border-gray-700 text-[11px] font-medium"
                                >
                                  + Manuel Kayıt
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* VIEW 2: PERSONEL YÖNETİMİ (Split-Pane + Shift Planner + Leave Request Approval) */}
            {activeNav === 'EMPLOYEES' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left Directory Pane */}
                <div
                  className={`${
                    selectedEmployee ? 'lg:col-span-5' : 'lg:col-span-12'
                  } bg-discord-sidebar border border-gray-800 rounded-2xl overflow-hidden`}
                >
                  <div className="p-3.5 sm:p-4 border-b border-gray-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 bg-discord-darkest p-1 rounded-xl border border-gray-800">
                        <button
                          onClick={() => {
                            setShowArchived(false);
                            setSelectedEmployee(null);
                          }}
                          className={`whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                            !showArchived
                              ? 'bg-discord-blurple text-white shadow'
                              : 'text-gray-400 hover:text-white'
                          }`}
                        >
                          Aktif Ekip ({empCounts.active})
                        </button>
                        <button
                          onClick={() => {
                            setShowArchived(true);
                            setSelectedEmployee(null);
                          }}
                          className={`whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                            showArchived
                              ? 'bg-amber-600 text-white shadow'
                              : 'text-gray-400 hover:text-white'
                          }`}
                        >
                          <Archive className="w-3.5 h-3.5 shrink-0" />
                          Arşiv ({empCounts.archived})
                        </button>
                      </div>

                      {!showArchived && (
                        <button
                          onClick={() => setShowAddEmployeeModal(true)}
                          className="whitespace-nowrap inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                        >
                          <UserPlus className="w-3.5 h-3.5 shrink-0" />
                          + Yeni Personel Ekle
                        </button>
                      )}
                    </div>

                    {/* Search Bar */}
                    <div className="relative">
                      <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-2.5" />
                      <input
                        type="text"
                        value={empSearch}
                        onChange={(e) => setEmpSearch(e.target.value)}
                        placeholder="Ad, soyad, kullanıcı adı, TC No veya unvan ile ara..."
                        className="w-full bg-discord-darkest border border-gray-700 rounded-xl pl-10 pr-4 py-2 text-xs text-white placeholder-gray-500 outline-none focus:border-discord-blurple"
                      />
                    </div>
                  </div>

                  {/* Employee Rows */}
                  <div className="divide-y divide-gray-800/60 max-h-[640px] overflow-y-auto">
                    {!employees.length ? (
                      <div className="p-8 text-center text-xs text-gray-500">
                        {showArchived
                          ? 'Arşivde (eski personellerde) kayıt bulunamadı.'
                          : 'Henüz aktif personel bulunmuyor. "+ Yeni Personel Ekle" butonuyla davet gönderebilirsiniz.'}
                      </div>
                    ) : (
                      employees.map((emp) => {
                        const isSelected = selectedEmployee?._id === emp._id;
                        return (
                          <div
                            key={emp._id}
                            onClick={() => {
                              setSelectedEmployee(emp);
                              if (emp.pendingVacationCount > 0) {
                                setDrawerTab('IZIN');
                              } else {
                                setDrawerTab('GENEL');
                              }
                            }}
                            className={`p-3.5 sm:p-4 flex items-start gap-3 cursor-pointer transition ${
                              isSelected ? 'bg-discord-active' : 'hover:bg-discord-hover/60'
                            }`}
                          >
                            <div className="w-10 h-10 rounded-xl bg-discord-blurple/20 border border-indigo-500/30 text-indigo-300 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                              {emp.firstName?.[0]}
                              {emp.lastName?.[0]}
                            </div>

                            <div className="flex-1 min-w-0 space-y-1.5">
                              {/* Line 1: Full Employee Name + Status Badge */}
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <span className="text-sm font-bold text-white truncate">
                                    {emp.firstName} {emp.lastName}
                                  </span>
                                  {emp.isBranchManager && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                      Şube Müdürü
                                    </span>
                                  )}
                                  {emp.isTransferredHere && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                                      🔄 Geçici Görevli ({emp.homeCompanyName || 'Diğer Şube'})
                                    </span>
                                  )}
                                </div>
                                {renderStatusBadge(emp)}
                              </div>

                              {/* Line 2: Role, WorkMode & Shift Tag */}
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-400">
                                <span className="truncate">{emp.role}</span>
                                <span>•</span>
                                <span>{emp.workMode}</span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-discord-card text-indigo-300 border border-gray-700 font-medium">
                                  {emp.scheduleType === 'DYNAMIC'
                                    ? 'Dinamik Vardiya'
                                    : `${emp.shiftStartTime || '09:00'}–${emp.shiftEndTime || '18:00'}`}
                                </span>
                              </div>

                              {/* Line 3: Pending Leave Request or Expired Invite Resend Action */}
                              {(emp.pendingVacationCount > 0 ||
                                emp.computedStatus === 'INVITE_EXPIRED') && (
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  {emp.pendingVacationCount > 0 && (
                                    <span className="whitespace-nowrap inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500 text-gray-950 animate-pulse">
                                      <Bell className="w-3 h-3" />
                                      İzin Talebi ({emp.pendingVacationCount})
                                    </span>
                                  )}
                                  {emp.computedStatus === 'INVITE_EXPIRED' && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleSendInviteLink(emp._id);
                                      }}
                                      disabled={sendingInviteId === emp._id}
                                      className="whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-discord-blurple hover:bg-discord-blurpleHover text-white text-[11px] font-semibold"
                                    >
                                      <Send className="w-3 h-3" />
                                      {sendingInviteId === emp._id
                                        ? 'Gönderiliyor...'
                                        : 'Yeni Bağlantı Gönder'}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right Split-Pane 4-Tab Employee Drawer (Full-Screen Sheet on Mobile, Right Split-Pane on Desktop) */}
                {selectedEmployee && (
                  <div className="fixed inset-0 z-40 bg-discord-sidebar overflow-y-auto lg:static lg:z-auto lg:col-span-7 lg:border lg:border-gray-800 lg:rounded-2xl lg:overflow-hidden shadow-2xl pb-24 lg:pb-0">
                    {/* Drawer Header */}
                    <div className="sticky top-0 z-10 p-4 sm:p-5 bg-discord-card border-b border-gray-800 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => setSelectedEmployee(null)}
                          className="lg:hidden p-2 rounded-xl bg-discord-sidebar border border-gray-700 text-gray-200 shrink-0"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-discord-blurple flex items-center justify-center font-bold text-white shrink-0">
                          {selectedEmployee.firstName?.[0]}
                          {selectedEmployee.lastName?.[0]}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-sm sm:text-base font-bold text-white truncate">
                              {selectedEmployee.firstName} {selectedEmployee.lastName}
                            </h3>
                            {renderStatusBadge(selectedEmployee)}
                          </div>
                          <p className="text-[11px] sm:text-xs text-gray-400 mt-0.5 truncate">
                            {selectedEmployee.email} • @{selectedEmployee.username}
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => setSelectedEmployee(null)}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 shrink-0"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>

                    {/* 4 Turkish Tabs (Scrollable on narrow screens) */}
                    <div className="grid grid-cols-4 border-b border-gray-800 bg-discord-rail/60 text-[11px] sm:text-xs font-semibold overflow-x-auto">
                      {[
                        { id: 'GENEL', label: 'Genel Bilgiler', icon: UserCheck },
                        { id: 'OZLUK', label: 'Özlük & Vardiya', icon: Briefcase },
                        {
                          id: 'IZIN',
                          label: 'İzin Yönetimi',
                          icon: Palmtree,
                          badge: selectedEmployee.pendingVacationCount
                        },
                        { id: 'GUVENLIK', label: 'Güvenlik', icon: Shield }
                      ].map((t) => {
                        const Icon = t.icon;
                        return (
                          <button
                            key={t.id}
                            onClick={() => setDrawerTab(t.id)}
                            className={`py-3 px-2 flex items-center justify-center gap-1.5 border-b-2 transition ${
                              drawerTab === t.id
                                ? 'border-discord-blurple text-white bg-discord-sidebar'
                                : 'border-transparent text-gray-400 hover:text-gray-200'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{t.label}</span>
                            {t.badge > 0 && (
                              <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-gray-950 text-[10px] font-extrabold">
                                {t.badge}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Tab Contents */}
                    <div className="p-5">
                      {drawerTab === 'GENEL' && (
                        <form onSubmit={handleUpdateEmployee} className="space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                Ad
                              </label>
                              <input
                                type="text"
                                value={selectedEmployee.firstName || ''}
                                onChange={(e) =>
                                  setSelectedEmployee({ ...selectedEmployee, firstName: e.target.value })
                                }
                                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                Soyad
                              </label>
                              <input
                                type="text"
                                value={selectedEmployee.lastName || ''}
                                onChange={(e) =>
                                  setSelectedEmployee({ ...selectedEmployee, lastName: e.target.value })
                                }
                                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                TC Kimlik No
                              </label>
                              <input
                                type="text"
                                maxLength={11}
                                value={selectedEmployee.tcNo || ''}
                                onChange={(e) =>
                                  setSelectedEmployee({ ...selectedEmployee, tcNo: e.target.value })
                                }
                                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                Telefon
                              </label>
                              <input
                                type="text"
                                value={selectedEmployee.phone || ''}
                                onChange={(e) =>
                                  setSelectedEmployee({ ...selectedEmployee, phone: e.target.value })
                                }
                                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                Kan Grubu
                              </label>
                              <input
                                type="text"
                                placeholder="Örn: A Rh+"
                                value={selectedEmployee.bloodGroup || ''}
                                onChange={(e) =>
                                  setSelectedEmployee({ ...selectedEmployee, bloodGroup: e.target.value })
                                }
                                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                Cinsiyet
                              </label>
                              <select
                                value={selectedEmployee.gender || 'Diğer'}
                                onChange={(e) =>
                                  setSelectedEmployee({ ...selectedEmployee, gender: e.target.value })
                                }
                                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                              >
                                <option value="Erkek">Erkek</option>
                                <option value="Kadın">Kadın</option>
                                <option value="Diğer">Diğer</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                Doğum Tarihi
                              </label>
                              <input
                                type="date"
                                value={
                                  selectedEmployee.birthDate
                                    ? new Date(selectedEmployee.birthDate).toISOString().slice(0, 10)
                                    : ''
                                }
                                onChange={(e) =>
                                  setSelectedEmployee({ ...selectedEmployee, birthDate: e.target.value })
                                }
                                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                E-posta Adresi
                              </label>
                              <input
                                type="email"
                                value={selectedEmployee.email || ''}
                                onChange={(e) =>
                                  setSelectedEmployee({ ...selectedEmployee, email: e.target.value })
                                }
                                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                              />
                            </div>
                          </div>
                          <div className="pt-2 flex justify-end">
                            <button
                              type="submit"
                              className="px-5 py-2 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
                            >
                              Değişiklikleri Kaydet
                            </button>
                          </div>
                        </form>
                      )}

                      {drawerTab === 'OZLUK' && (
                        <div className="space-y-5">
                          <form onSubmit={handleUpdateEmployee} className="space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="sm:col-span-2">
                                <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                  IBAN Numarası
                                </label>
                                <input
                                  type="text"
                                  placeholder="TR00 0000 0000 0000 0000 0000 00"
                                  value={selectedEmployee.iban || ''}
                                  onChange={(e) =>
                                    setSelectedEmployee({ ...selectedEmployee, iban: e.target.value })
                                  }
                                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs font-mono text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                  Görev / Unvan
                                </label>
                                <input
                                  type="text"
                                  value={selectedEmployee.role || ''}
                                  onChange={(e) =>
                                    setSelectedEmployee({ ...selectedEmployee, role: e.target.value })
                                  }
                                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                  Yıllık İzin Hakkı (Gün / Sözleşme)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={selectedEmployee.annualLeaveTotal ?? 14}
                                  onChange={(e) =>
                                    setSelectedEmployee({
                                      ...selectedEmployee,
                                      annualLeaveTotal: Number(e.target.value)
                                    })
                                  }
                                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                  Çalışma Tipi
                                </label>
                                <select
                                  value={selectedEmployee.employmentType || 'Tam Zamanlı'}
                                  onChange={(e) =>
                                    setSelectedEmployee({
                                      ...selectedEmployee,
                                      employmentType: e.target.value
                                    })
                                  }
                                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                                >
                                  <option value="Tam Zamanlı">Tam Zamanlı</option>
                                  <option value="Yarı Zamanlı">Yarı Zamanlı</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1">
                                  Çalışma Modeli
                                </label>
                                <select
                                  value={selectedEmployee.workMode || 'Ofis (Onsite)'}
                                  onChange={(e) =>
                                    setSelectedEmployee({ ...selectedEmployee, workMode: e.target.value })
                                  }
                                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                                >
                                  <option value="Ofis (Onsite)">Ofis (Onsite)</option>
                                  <option value="Online">Online</option>
                                </select>
                              </div>
                            </div>

                            {/* Schedule Mode Switcher: FIXED vs DYNAMIC */}
                            <div className="pt-2 border-t border-gray-800 space-y-3">
                              <label className="block text-[11px] font-semibold uppercase text-gray-400">
                                Çalışma & Vardiya Düzeni
                              </label>
                              <div className="grid grid-cols-2 gap-2.5 bg-discord-darkest p-1.5 rounded-xl border border-gray-800">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const updated = { ...selectedEmployee, scheduleType: 'FIXED' };
                                    setSelectedEmployee(updated);
                                    try {
                                      const { data } = await api.put(`/employees/${selectedEmployee._id}`, updated);
                                      setSelectedEmployee(data.employee);
                                      fetchEmployees(true);
                                    } catch (_) {}
                                  }}
                                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition ${
                                    (selectedEmployee.scheduleType || 'FIXED') === 'FIXED'
                                      ? 'bg-discord-blurple text-white shadow'
                                      : 'text-gray-400 hover:text-white'
                                  }`}
                                >
                                  Sabit Mesai (Standart Gün & Saat)
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const updated = { ...selectedEmployee, scheduleType: 'DYNAMIC' };
                                    setSelectedEmployee(updated);
                                    try {
                                      const { data } = await api.put(`/employees/${selectedEmployee._id}`, updated);
                                      setSelectedEmployee(data.employee);
                                      fetchEmployees(true);
                                    } catch (_) {}
                                  }}
                                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition ${
                                    selectedEmployee.scheduleType === 'DYNAMIC'
                                      ? 'bg-discord-blurple text-white shadow'
                                      : 'text-gray-400 hover:text-white'
                                  }`}
                                >
                                  Dinamik / Değişken Vardiya (Haftalık)
                                </button>
                              </div>

                              {(selectedEmployee.scheduleType || 'FIXED') === 'FIXED' && (
                                <div className="bg-discord-card p-4 rounded-xl border border-gray-800 space-y-4">
                                  <div className="grid grid-cols-2 gap-3">
                                    <div>
                                      <label className="block text-[11px] text-gray-400 mb-1">
                                        Sabit Mesai Başlangıç
                                      </label>
                                      <input
                                        type="time"
                                        value={selectedEmployee.shiftStartTime || '09:00'}
                                        onChange={(e) =>
                                          setSelectedEmployee({
                                            ...selectedEmployee,
                                            shiftStartTime: e.target.value
                                          })
                                        }
                                        className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[11px] text-gray-400 mb-1">
                                        Sabit Mesai Bitiş
                                      </label>
                                      <input
                                        type="time"
                                        value={selectedEmployee.shiftEndTime || '18:00'}
                                        onChange={(e) =>
                                          setSelectedEmployee({
                                            ...selectedEmployee,
                                            shiftEndTime: e.target.value
                                          })
                                        }
                                        className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                                      />
                                    </div>
                                  </div>

                                  <div>
                                    <label className="block text-[11px] text-gray-400 mb-1.5">
                                      Sabit Çalışma Günleri
                                    </label>
                                    <div className="flex flex-wrap gap-1.5">
                                      {WORK_DAYS_LIST.map((item) => {
                                        const empDays = selectedEmployee.workDays?.length
                                          ? selectedEmployee.workDays
                                          : [1, 2, 3, 4, 5];
                                        const active = empDays.includes(item.day);
                                        return (
                                          <button
                                            key={item.day}
                                            type="button"
                                            onClick={() => {
                                              const nextDays = active
                                                ? empDays.filter((d) => d !== item.day)
                                                : [...empDays, item.day];
                                              setSelectedEmployee({
                                                ...selectedEmployee,
                                                workDays: nextDays
                                              });
                                            }}
                                            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition ${
                                              active
                                                ? 'bg-discord-blurple border-indigo-400 text-white'
                                                : 'bg-discord-darkest border-gray-700 text-gray-400'
                                            }`}
                                          >
                                            {item.label}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="flex justify-end">
                              <button
                                type="submit"
                                className="px-5 py-2 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
                              >
                                Sözleşme & Sabit Bilgileri Kaydet
                              </button>
                            </div>
                          </form>

                          {/* Şubeler Arası Geçici Görevlendirme (Cross-Branch Temporary Assignment - Owner Only) */}
                          {isOwner && companies.length > 1 && !selectedEmployee.isTransferredHere && (
                            <div className="bg-discord-card p-4 rounded-2xl border border-indigo-500/30 space-y-3">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <ArrowRightLeft className="w-4 h-4 text-indigo-400" />
                                  <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                                    Şubeler Arası Geçici Görevlendirme
                                  </h4>
                                </div>
                                <span className="text-[10px] text-gray-400">
                                  Görev süresi boyunca hedef şube QR ve GPS&apos;i ile çalışır
                                </span>
                              </div>

                              <form onSubmit={handleCreateBranchTransfer} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                                <div>
                                  <label className="block text-[10px] text-gray-400 mb-1">Hedef Şube</label>
                                  <select
                                    value={transferForm.toCompanyId}
                                    onChange={(e) => setTransferForm({ ...transferForm, toCompanyId: e.target.value })}
                                    className="w-full bg-discord-darkest border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
                                  >
                                    <option value="">Şube Seçin...</option>
                                    {companies
                                      .filter((c) => String(c._id) !== String(selectedCompany?._id))
                                      .map((c) => (
                                        <option key={c._id} value={c._id}>
                                          {c.name}
                                        </option>
                                      ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] text-gray-400 mb-1">Başlangıç Tarihi</label>
                                  <input
                                    type="date"
                                    required
                                    value={transferForm.startDate}
                                    onChange={(e) => setTransferForm({ ...transferForm, startDate: e.target.value })}
                                    className="w-full bg-discord-darkest border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-gray-400 mb-1">Bitiş Tarihi</label>
                                  <input
                                    type="date"
                                    required
                                    value={transferForm.endDate}
                                    onChange={(e) => setTransferForm({ ...transferForm, endDate: e.target.value })}
                                    className="w-full bg-discord-darkest border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
                                  />
                                </div>
                                <div className="sm:col-span-2">
                                  <input
                                    type="text"
                                    placeholder="Görevlendirme notu (Örn: 1 haftalık destek personeli)"
                                    value={transferForm.note}
                                    onChange={(e) => setTransferForm({ ...transferForm, note: e.target.value })}
                                    className="w-full bg-discord-darkest border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
                                  />
                                </div>
                                <button
                                  type="submit"
                                  disabled={savingTransfer}
                                  className="py-1.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition"
                                >
                                  {savingTransfer ? 'Kaydediliyor...' : '+ Geçici Görevlendir'}
                                </button>
                              </form>

                              {selectedEmployee.branchTransfers?.length > 0 && (
                                <div className="space-y-1.5 pt-2 border-t border-gray-800">
                                  <span className="text-[10px] font-bold uppercase text-gray-400">
                                    Tanımlı Geçici Görevlendirmeler:
                                  </span>
                                  {selectedEmployee.branchTransfers.map((tr) => (
                                    <div
                                      key={tr._id}
                                      className="flex items-center justify-between bg-discord-darkest px-3 py-2 rounded-lg border border-gray-800 text-xs"
                                    >
                                      <div>
                                        <span className="font-bold text-indigo-300">
                                          🔄 {tr.toCompanyName}
                                        </span>
                                        <span className="text-gray-400 ml-2">
                                          {new Date(tr.startDate).toLocaleDateString('tr-TR')} –{' '}
                                          {new Date(tr.endDate).toLocaleDateString('tr-TR')}
                                        </span>
                                        {tr.note && (
                                          <span className="text-gray-500 ml-1.5">({tr.note})</span>
                                        )}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteBranchTransfer(tr._id)}
                                        className="text-gray-400 hover:text-red-400"
                                        title="Görevlendirmeyi İptal Et"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Shortcut to Master Haftalık Mesai Table + Single-Employee Mini Planner */}
                          {selectedEmployee.scheduleType === 'DYNAMIC' && (
                            <div className="bg-discord-card p-4 rounded-2xl border border-indigo-500/30 space-y-4">
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-800">
                                <span className="text-xs text-gray-300">
                                  Tüm ekibin vardiyalarını yan yana tabloda görmek ve atamak için:
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setActiveNav('WEEKLY_SHIFTS')}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
                                >
                                  <Calendar className="w-3.5 h-3.5" />
                                  Haftalık Mesai Tablosunu Aç →
                                </button>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                                    Haftalık Dinamik Vardiya Çizelgesi
                                  </h4>
                                  <p className="text-[11px] text-gray-400">
                                    Aşağıdan bir vardiya şablonu seçip haftanın günlerine tıklayarak atayın.
                                  </p>
                                </div>
                                <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                  {plannedWorkDaysCount} Gün / {plannedTotalHours} Saat Planlandı
                                </span>
                              </div>

                              {/* Quick Shift Preset Pills */}
                              <div className="flex flex-wrap gap-1.5">
                                {SHIFT_PRESETS.map((preset) => {
                                  const selected = activePreset.id === preset.id;
                                  return (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() => setActivePreset(preset)}
                                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition ${
                                        selected
                                          ? 'ring-2 ring-white ' + preset.color
                                          : 'opacity-75 hover:opacity-100 ' + preset.color
                                      }`}
                                    >
                                      {preset.label}{' '}
                                      {!preset.isOffDay && preset.id !== 'CUSTOM'
                                        ? `(${preset.startTime}–${preset.endTime})`
                                        : ''}
                                    </button>
                                  );
                                })}
                              </div>

                              {activePreset.id === 'CUSTOM' && (
                                <div className="flex items-center gap-2 bg-discord-darkest p-2.5 rounded-xl border border-gray-800 text-xs">
                                  <span className="text-gray-400">Özel Saat Aralığı:</span>
                                  <input
                                    type="time"
                                    value={customBrushStart}
                                    onChange={(e) => setCustomBrushStart(e.target.value)}
                                    className="bg-discord-sidebar border border-gray-700 rounded-lg px-2 py-1 text-white"
                                  />
                                  <span>—</span>
                                  <input
                                    type="time"
                                    value={customBrushEnd}
                                    onChange={(e) => setCustomBrushEnd(e.target.value)}
                                    className="bg-discord-sidebar border border-gray-700 rounded-lg px-2 py-1 text-white"
                                  />
                                </div>
                              )}

                              {/* Week Navigation & Copy Previous Week */}
                              <div className="flex items-center justify-between bg-discord-darkest px-3 py-2 rounded-xl border border-gray-800 text-xs">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const prev = new Date(weekMonday);
                                      prev.setDate(prev.getDate() - 7);
                                      setWeekMonday(prev);
                                    }}
                                    className="p-1 rounded hover:bg-gray-800 text-gray-300"
                                  >
                                    <ChevronLeft className="w-4 h-4" />
                                  </button>
                                  <span className="font-semibold text-white">
                                    {currentWeekDays[0].dayNum} — {currentWeekDays[6].dayNum}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = new Date(weekMonday);
                                      next.setDate(next.getDate() + 7);
                                      setWeekMonday(next);
                                    }}
                                    className="p-1 rounded hover:bg-gray-800 text-gray-300"
                                  >
                                    <ChevronRight className="w-4 h-4" />
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={handleCopyPreviousWeek}
                                  className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300"
                                >
                                  Geçen Haftayı Kopyala
                                </button>
                              </div>

                              {/* 7-Day Click-to-Paint Grid */}
                              <div className="grid grid-cols-7 gap-1.5">
                                {currentWeekDays.map((day) => (
                                  <button
                                    key={day.dateKey}
                                    type="button"
                                    onClick={() => handlePaintDayShift(day.dateKey)}
                                    className={`p-2 rounded-xl border text-center transition flex flex-col items-center justify-between min-h-[92px] ${
                                      day.isOffDay
                                        ? 'bg-discord-darkest/70 border-gray-800 text-gray-500 hover:border-gray-600'
                                        : 'bg-discord-sidebar border-indigo-500/40 text-white hover:border-indigo-400'
                                    }`}
                                  >
                                    <div className="text-[10px] font-bold uppercase">{day.dayShort}</div>
                                    <div className="text-[10px] text-gray-400">{day.dayNum}</div>
                                    {day.isOffDay ? (
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-800 text-gray-400 mt-1">
                                        OFF
                                      </span>
                                    ) : (
                                      <div className="mt-1">
                                        <div className="text-[10px] font-mono text-indigo-300 font-semibold">
                                          {day.startTime}
                                        </div>
                                        <div className="text-[10px] font-mono text-gray-400">
                                          {day.endTime}
                                        </div>
                                      </div>
                                    )}
                                  </button>
                                ))}
                              </div>

                              <button
                                type="button"
                                onClick={handleSaveWeekShifts}
                                disabled={savingShifts}
                                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                              >
                                {savingShifts
                                  ? 'Vardiya Çizelgesi Kaydediliyor...'
                                  : 'Haftalık Vardiya Çizelgesini Kaydet'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {drawerTab === 'IZIN' && (
                        <div className="space-y-5">
                          {/* Leave Balance Summary */}
                          <div className="grid grid-cols-3 gap-3">
                            <div className="bg-discord-card p-3 rounded-xl border border-gray-800">
                              <span className="text-[11px] text-gray-400">Yıllık İzin Hakkı</span>
                              <div className="text-base font-bold text-white mt-0.5">
                                {selectedEmployee.annualLeaveTotal ?? 14} Gün
                              </div>
                            </div>
                            <div className="bg-discord-card p-3 rounded-xl border border-gray-800">
                              <span className="text-[11px] text-gray-400">Kullanılan</span>
                              <div className="text-base font-bold text-amber-400 mt-0.5">
                                {selectedEmployee.annualLeaveUsed ?? 0} Gün
                              </div>
                            </div>
                            <div className="bg-discord-card p-3 rounded-xl border border-gray-800">
                              <span className="text-[11px] text-gray-400">Kalan Bakiye</span>
                              <div className="text-base font-bold text-emerald-400 mt-0.5">
                                {selectedEmployee.annualLeaveRemaining ?? 14} Gün
                              </div>
                            </div>
                          </div>

                          {/* Pending or Pre-Approved Employee Vacation Requests (Two-Step Approval) */}
                          {empVacations.some((v) => v.status === 'PENDING' || v.status === 'PRE_APPROVED') && (
                            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 space-y-3">
                              <div className="flex items-center gap-2 text-amber-300 text-xs font-bold uppercase tracking-wider">
                                <Bell className="w-4 h-4" />
                                <span>Onay Bekleyen İzin Talepleri (2 Aşamalı Onay)</span>
                              </div>
                              {empVacations
                                .filter((v) => v.status === 'PENDING' || v.status === 'PRE_APPROVED')
                                .map((v) => (
                                  <div
                                    key={v._id}
                                    className="bg-discord-card p-3.5 rounded-xl border border-gray-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                                  >
                                    <div>
                                      <div className="flex items-center gap-2">
                                        <span className="font-bold text-white">
                                          {v.type} İzin Talebi ({v.durationType} • {v.daysCount} Gün)
                                        </span>
                                        {v.status === 'PRE_APPROVED' && (
                                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                                            ✓ Şube Müdürü Ön Onayladı ({v.preApprovedBy || 'Şube Müdürü'})
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-gray-300 mt-0.5">
                                        {new Date(v.startDate).toLocaleDateString('tr-TR')} —{' '}
                                        {new Date(v.endDate).toLocaleDateString('tr-TR')}
                                      </div>
                                      {v.description && (
                                        <div className="text-gray-400 mt-1 italic">
                                          &ldquo;{v.description}&rdquo;
                                        </div>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                      {isOwner ? (
                                        <button
                                          type="button"
                                          onClick={() => handleVacationDecision(v._id, 'APPROVED')}
                                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                                        >
                                          <Check className="w-3.5 h-3.5" />
                                          Nihai Onay Ver
                                        </button>
                                      ) : v.status === 'PENDING' ? (
                                        <button
                                          type="button"
                                          onClick={() => handleVacationDecision(v._id, 'PRE_APPROVED')}
                                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
                                        >
                                          <Check className="w-3.5 h-3.5" />
                                          Şube Müdürü Ön Onayı Ver
                                        </button>
                                      ) : (
                                        <span className="text-[11px] text-amber-300 font-semibold">
                                          İşletme Sahibi Nihai Onayı Bekleniyor
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleVacationDecision(v._id, 'REJECTED')}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30 font-semibold"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                        Reddet
                                      </button>
                                    </div>
                                  </div>
                                ))}
                            </div>
                          )}

                          {/* Moderator Direct Leave Assignment Form */}
                          <form
                            onSubmit={handleAddVacation}
                            className="bg-discord-card p-4 rounded-xl border border-gray-800 space-y-3"
                          >
                            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                              + Yönetici Olarak Manuel İzin Tanımla
                            </h4>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-[11px] text-gray-400 mb-1">İzin Türü</label>
                                <select
                                  value={newVac.type}
                                  onChange={(e) => setNewVac({ ...newVac, type: e.target.value })}
                                  className="w-full bg-discord-darkest border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                >
                                  <option value="Ücretli">Ücretli (Yıllık İzinden Düşer)</option>
                                  <option value="Ücretsiz">Ücretsiz İzin</option>
                                  <option value="Mazeret">Mazeret İzni</option>
                                  <option value="Raporlu">Raporlu / İstirahat</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] text-gray-400 mb-1">Süre Tipi</label>
                                <select
                                  value={newVac.durationType}
                                  onChange={(e) => setNewVac({ ...newVac, durationType: e.target.value })}
                                  className="w-full bg-discord-darkest border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                >
                                  <option value="Tam Gün">Tam Gün</option>
                                  <option value="Saatlik">Saatlik</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] text-gray-400 mb-1">Başlangıç</label>
                                <input
                                  type="date"
                                  value={newVac.startDate}
                                  onChange={(e) => setNewVac({ ...newVac, startDate: e.target.value })}
                                  className="w-full bg-discord-darkest border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-gray-400 mb-1">Bitiş</label>
                                <input
                                  type="date"
                                  value={newVac.endDate}
                                  onChange={(e) => setNewVac({ ...newVac, endDate: e.target.value })}
                                  className="w-full bg-discord-darkest border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                />
                              </div>
                            </div>
                            <input
                              type="text"
                              placeholder="Açıklama / Mazeret notu..."
                              value={newVac.description}
                              onChange={(e) => setNewVac({ ...newVac, description: e.target.value })}
                              className="w-full bg-discord-darkest border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-white"
                            />
                            <button
                              type="submit"
                              className="w-full py-2 rounded-lg bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
                            >
                              İzni Doğrudan Onaylı Olarak Kaydet
                            </button>
                          </form>

                          {/* Vacation History */}
                          <div className="space-y-2">
                            <h4 className="text-xs font-bold uppercase text-gray-400">
                              Tüm İzin Kayıtları & Geçmiş
                            </h4>
                            {!empVacations.length ? (
                              <p className="text-xs text-gray-500">Kayıtlı izin bulunmuyor.</p>
                            ) : (
                              empVacations.map((v) => (
                                <div
                                  key={v._id}
                                  className="flex items-center justify-between bg-discord-card px-3.5 py-2.5 rounded-xl border border-gray-800 text-xs"
                                >
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="font-semibold text-white">
                                        {v.type} ({v.durationType} • {v.daysCount} gün)
                                      </span>
                                      <span
                                        className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                                          v.status === 'APPROVED'
                                            ? 'bg-emerald-500/15 text-emerald-400'
                                            : v.status === 'REJECTED'
                                            ? 'bg-red-500/15 text-red-400'
                                            : 'bg-amber-500/15 text-amber-300'
                                        }`}
                                      >
                                        {v.status === 'APPROVED'
                                          ? 'Onaylandı'
                                          : v.status === 'REJECTED'
                                          ? 'Reddedildi'
                                          : 'Onay Bekliyor'}
                                      </span>
                                      <span className="text-[10px] text-gray-500">
                                        ({v.createdBy === 'EMPLOYEE' ? 'Personel Talebi' : 'Yönetici'})
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-gray-400 mt-0.5">
                                      {new Date(v.startDate).toLocaleDateString('tr-TR')} —{' '}
                                      {new Date(v.endDate).toLocaleDateString('tr-TR')}
                                      {v.description ? ` • ${v.description}` : ''}
                                    </div>
                                  </div>
                                  <button
                                    onClick={() => handleDeleteVacation(v._id)}
                                    className="p-1.5 text-gray-400 hover:text-red-400"
                                    title="İzni Sil / İptal Et"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}

                      {drawerTab === 'GUVENLIK' && (
                        <div className="space-y-5">
                          {/* 1. Şube Müdürü Yetkisi (Owner Only) */}
                          {isOwner && selectedEmployee.isActive && (
                            <div className="bg-discord-card p-4 rounded-xl border border-amber-500/30 space-y-3">
                              <div className="flex items-center justify-between gap-3">
                                <div>
                                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                                    <Shield className="w-4 h-4" />
                                    Şube Müdürü Yetkisi (isBranchManager)
                                  </h4>
                                  <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                                    Aktif edildiğinde bu personel yalnızca <strong>{selectedCompany?.name}</strong> şubesinin yönetim paneline erişebilir, izin taleplerine ön onay verebilir ve haftalık vardiya planı hazırlayıp onayınıza gönderebilir.
                                  </p>
                                </div>
                                <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(selectedEmployee.isBranchManager)}
                                    onChange={(e) => handleToggleBranchManager(e.target.checked)}
                                    className="w-5 h-5 accent-amber-500 rounded cursor-pointer"
                                  />
                                  <span className="text-xs font-bold text-white">
                                    {selectedEmployee.isBranchManager ? 'Yetki Aktif' : 'Yetki Ver'}
                                  </span>
                                </label>
                              </div>
                            </div>
                          )}

                          {/* 2. Biometric Device Passkey Lock (FaceID / Fingerprint) & KVKK Status */}
                          <div className="bg-discord-card p-4 rounded-xl border border-gray-800 space-y-3">
                            <div className="flex items-center justify-between">
                              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
                                <Fingerprint className="w-4 h-4 text-indigo-400" />
                                Cihaz Kilidi (Parmak İzi / FaceID) & KVKK Durumu
                              </h4>
                              {selectedEmployee.passkey?.credentialId || selectedEmployee.hasPasskey ? (
                                <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                  ✓ Cihaz Eşleştirildi ({selectedEmployee.passkey?.deviceName || 'Telefon'})
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-gray-800 text-gray-400">
                                  Henüz Eşleştirilmedi
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-gray-400 leading-relaxed">
                              Personel telefonunu değiştirdiğinde veya cihaz kilidi nedeniyle giriş yapamadığında aşağıdaki butonla Parmak İzi / FaceID kilidini sıfırlayabilirsiniz.
                            </p>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <span className="text-[11px] text-gray-400">
                                KVKK Onayı:{' '}
                                <strong className={selectedEmployee.kvkkApprovedAt ? 'text-emerald-400' : 'text-amber-400'}>
                                  {selectedEmployee.kvkkApprovedAt
                                    ? `Onaylandı (${new Date(selectedEmployee.kvkkApprovedAt).toLocaleDateString('tr-TR')})`
                                    : 'Bekliyor'}
                                </strong>
                              </span>

                              {(selectedEmployee.passkey?.credentialId || selectedEmployee.hasPasskey) && (
                                <button
                                  type="button"
                                  disabled={resettingPasskey}
                                  onClick={handleResetEmployeePasskey}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold transition"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  {resettingPasskey
                                    ? 'Sıfırlanıyor...'
                                    : 'Cihaz / Parmak İzi Kilidini Sıfırla'}
                                </button>
                              )}
                            </div>
                          </div>

                          {selectedEmployee.computedStatus === 'INVITE_EXPIRED' && (
                            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 space-y-2">
                              <div className="flex items-center gap-2 text-red-400 font-bold text-xs">
                                <AlertTriangle className="w-4 h-4" />
                                <span>24 Saatlik Aktivasyon Bağlantısının Süresi Doldu!</span>
                              </div>
                              <p className="text-xs text-gray-300 leading-relaxed">
                                Bu personel ilk 24 saat içinde şifresini belirlemediği için davet bağlantısı geçersiz hale geldi. Aşağıdaki butona tıklayarak yeni bir 24 saatlik aktivasyon e-postası gönderebilirsiniz.
                              </p>
                            </div>
                          )}

                          {selectedEmployee.isActive && (
                            <div className="bg-discord-card p-4 rounded-xl border border-gray-800 space-y-3">
                              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                                E-posta İle Güvenli Şifre / Aktivasyon Bağlantısı
                              </h4>
                              <p className="text-xs text-gray-400 leading-relaxed">
                                Güvenlik politikası gereği personel şifreleri yönetici panelinde görüntülenmez. Personele kendi şifresini belirleyebileceği tek kullanımlık e-posta bağlantısı gönderebilirsiniz.
                              </p>
                              <button
                                type="button"
                                onClick={() => handleSendInviteLink(selectedEmployee._id)}
                                disabled={sendingInviteId === selectedEmployee._id}
                                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
                              >
                                <Send className="w-3.5 h-3.5" />
                                {sendingInviteId === selectedEmployee._id
                                  ? 'E-posta Gönderiliyor...'
                                  : selectedEmployee.accountStatus === 'ACTIVE'
                                  ? 'Şifre Sıfırlama Bağlantısı Gönder (Resend)'
                                  : 'Yeni 24 Saatlik Aktivasyon Bağlantısı Gönder'}
                              </button>
                            </div>
                          )}

                          <div className="bg-discord-card p-4 rounded-xl border border-gray-800 space-y-3">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                              Personel Durumu & Arşivleme
                            </h4>
                            {selectedEmployee.isActive ? (
                              <>
                                <p className="text-xs text-gray-400 leading-relaxed">
                                  İşten ayrılan personeli arşivlediğinizde bu şirketteki portal erişimi anında kapatılır (giriş denemelerinde hatalı şifre uyarısı alır), ancak geçmiş yoklama ve izin kayıtları şirket arşivinde korunur. Aynı kişi başka bir şirkette sorunsuzca işe başlayabilir.
                                </p>
                                <button
                                  type="button"
                                  onClick={() => handleArchiveEmployee(selectedEmployee._id)}
                                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30 text-xs font-semibold transition"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                  Personeli Ekipten Çıkar ve Arşive Taşı
                                </button>
                              </>
                            ) : (
                              <>
                                <p className="text-xs text-amber-300">
                                  Arşivlenme Tarihi:{' '}
                                  {selectedEmployee.archivedAt
                                    ? new Date(selectedEmployee.archivedAt).toLocaleDateString('tr-TR')
                                    : '—'}{' '}
                                  • Neden: {selectedEmployee.archiveReason || 'Belirtilmedi'}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => handleRestoreEmployee(selectedEmployee._id)}
                                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  Personeli Arşivden Aktif Ekibe Geri Yükle
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* VIEW 2.5: HAFTALIK MESAİ (Master Weekly Shift Table — PERSONEL x 7 GÜN) */}
            {activeNav === 'WEEKLY_SHIFTS' && (
              <WeeklyShiftTableView
                company={selectedCompany}
                employees={employees}
                isOwner={isOwner}
                onRefreshEmployees={fetchEmployees}
                onRefreshCompanies={fetchCompanies}
                showNotice={showNotice}
              />
            )}

            {/* VIEW 2.8: DUYURULAR (Company Announcements & Email Broadcasts) */}
            {activeNav === 'ANNOUNCEMENTS' && (
              <AnnouncementsView
                company={selectedCompany}
                employees={employees}
                showNotice={showNotice}
              />
            )}

            {/* VIEW 2.9: İŞLEM KAYITLARI (Owner-Only Audit Log) */}
            {activeNav === 'AUDIT_LOGS' && isOwner && (
              <AuditLogsView
                companies={companies}
                selectedCompany={selectedCompany}
              />
            )}

            {/* VIEW 3: AYLIK ÖZET (Monthly Attendance & Puantaj CSV + PDF Export) */}
            {activeNav === 'MONTHLY' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h1 className="text-xl font-bold text-white">Aylık Özet & Birleşik Puantaj Tablosu</h1>
                    <p className="text-xs text-gray-400 mt-0.5">
                      Erken giriş sabitleme, 60 dk fazla mesai barajı, günlük mola düşümü ({monthlyData?.settings?.breakMinutes ?? 60} dk), geç kalma telafisi ve şubeler arası birleşik puantaj
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      type="month"
                      value={selectedMonth}
                      onChange={(e) => setSelectedMonth(e.target.value)}
                      className="bg-discord-sidebar border border-gray-700 rounded-xl px-3.5 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={handlePrintMonthlyPdf}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-discord-sidebar hover:bg-discord-hover border border-gray-700 text-gray-200 text-xs font-semibold transition"
                    >
                      <Printer className="w-3.5 h-3.5 text-indigo-400" />
                      PDF Puantaj / Yazdır
                    </button>
                    <button
                      onClick={handleExportMonthlyCsv}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Excel / CSV İndir
                    </button>
                  </div>
                </div>

                <div className="bg-discord-sidebar border border-gray-800 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-gray-800 text-gray-400 bg-discord-card whitespace-nowrap">
                          <th className="py-3.5 px-4">Personel & Vardiya</th>
                          <th className="py-3.5 px-4">Çalışılan Gün</th>
                          <th className="py-3.5 px-4">Normal Mesai</th>
                          <th className="py-3.5 px-4">Fazla Mesai (&gt;1s)</th>
                          <th className="py-3.5 px-4">Eksik Süre</th>
                          <th className="py-3.5 px-4">Geç Kalma (Dk)</th>
                          <th className="py-3.5 px-4">Erken Çıkış (Dk)</th>
                          <th className="py-3.5 px-4">Tatil Mesaisi</th>
                          <th className="py-3.5 px-4">İzinler (Ücr / Ücs / Maz-Rap)</th>
                          <th className="py-3.5 px-4">Kalan Yıllık İzin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-800/60">
                        {!monthlyData?.rows?.length ? (
                          <tr>
                            <td colSpan={10} className="py-8 text-center text-gray-500">
                              Kayıt bulunamadı.
                            </td>
                          </tr>
                        ) : (
                          monthlyData.rows.map((r) => (
                            <tr
                              key={r.employee._id}
                              onClick={() =>
                                setSelectedMonthlyRow(
                                  selectedMonthlyRow?.employee?._id === r.employee._id ? null : r
                                )
                              }
                              className={`cursor-pointer transition ${
                                selectedMonthlyRow?.employee?._id === r.employee._id
                                  ? 'bg-discord-active'
                                  : 'hover:bg-discord-hover/40'
                              }`}
                            >
                              <td className="py-3 px-4 font-semibold text-white">
                                <div className="flex items-center gap-1.5">
                                  <span>
                                    {r.employee.firstName} {r.employee.lastName}
                                  </span>
                                  {r.employee.isTransferredHere && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                                      🔄 Geçici
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-gray-400 font-normal">
                                  {r.employee.role} •{' '}
                                  {r.employee.scheduleType === 'DYNAMIC'
                                    ? 'Dinamik Vardiya'
                                    : `${r.employee.shiftStartTime}–${r.employee.shiftEndTime}`}
                                </div>
                              </td>
                              <td className="py-3 px-4 font-bold text-emerald-400 whitespace-nowrap">
                                {r.stats.workedDays} Gün
                              </td>
                              <td className="py-3 px-4 font-mono text-gray-200 font-semibold whitespace-nowrap">
                                {r.stats.normalWorkedHours ?? r.stats.totalWorkedHours} sa
                              </td>
                              <td className="py-3 px-4 font-mono text-emerald-300 font-bold whitespace-nowrap">
                                +{r.stats.overtimeHours ?? 0} sa
                              </td>
                              <td className="py-3 px-4 font-mono text-amber-300 whitespace-nowrap">
                                {r.stats.missingHours ?? 0} sa
                              </td>
                              <td className="py-3 px-4 text-red-400 font-semibold whitespace-nowrap">
                                {r.stats.lateDays} kez ({r.stats.totalLateMinutes || 0} dk)
                              </td>
                              <td className="py-3 px-4 text-amber-400 whitespace-nowrap">
                                {r.stats.earlyLeaveDays} kez ({r.stats.totalEarlyLeaveMinutes || 0} dk)
                              </td>
                              <td className="py-3 px-4 text-purple-300 font-semibold whitespace-nowrap">
                                {r.stats.holidayWorkedDays || 0} Gün
                              </td>
                              <td className="py-3 px-4 text-indigo-300 font-semibold whitespace-nowrap">
                                {r.stats.paidLeaveDays}G / {r.stats.unpaidLeaveDays}G /{' '}
                                {(r.stats.mazeretLeaveDays || 0) + (r.stats.raporluDays || 0)}G
                              </td>
                              <td className="py-3 px-4 font-semibold text-white whitespace-nowrap">
                                {r.employee.annualLeaveRemaining} / {r.employee.annualLeaveTotal} Gün
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Daily Check-In / Check-Out & Shift Breakdown for Selected Employee */}
                {selectedMonthlyRow && (
                  <div className="bg-discord-sidebar border border-indigo-500/30 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-gray-800 pb-3">
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          {selectedMonthlyRow.employee.firstName} {selectedMonthlyRow.employee.lastName} — Günlük Giriş / Çıkış & Vardiya Detayı ({monthlyData?.month})
                        </h3>
                        <p className="text-xs text-gray-400">
                          Her günün planlanan vardiyası ile gerçekleşen tam giriş ve çıkış saatleri
                        </p>
                      </div>
                      <button
                        onClick={() => setSelectedMonthlyRow(null)}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                      {Object.entries(selectedMonthlyRow.dailyMap || {}).map(([dayKey, info]) => (
                        <div
                          key={dayKey}
                          className={`p-2.5 rounded-xl border text-xs flex flex-col justify-between ${
                            info.status === 'PRESENT'
                              ? 'bg-emerald-500/10 border-emerald-500/30'
                              : info.status === 'LATE'
                              ? 'bg-red-500/10 border-red-500/30'
                              : info.status === 'VACATION'
                              ? 'bg-indigo-500/15 border-indigo-500/30'
                              : 'bg-discord-card border-gray-800 opacity-75'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-white">{dayKey.slice(-2)}</span>
                            <span className="text-[10px] text-gray-400">{info.shift || ''}</span>
                          </div>
                          <div className="mt-2">
                            {info.status === 'VACATION' ? (
                              <span className="text-[10px] font-semibold text-indigo-300">
                                {info.vacationType} İzin
                              </span>
                            ) : info.status === 'OFF_DAY' ? (
                              <span className="text-[10px] text-gray-500">Hafta Tatili (OFF)</span>
                            ) : info.checkIn ? (
                              <div className="text-[10px] font-mono space-y-0.5">
                                <div className="text-emerald-300">
                                  G: {new Date(info.checkIn).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                                </div>
                                <div className="text-amber-300">
                                  Ç:{' '}
                                  {info.checkOut
                                    ? new Date(info.checkOut).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
                                    : 'Eksik'}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[10px] text-gray-500">Kayıt Yok</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* VIEW 4: KİOSK MODU */}
            {activeNav === 'KIOSK' && (
              <div className="max-w-3xl space-y-6">
                <div>
                  <h1 className="text-xl font-bold text-white">Kiosk Modu & Genel Ekran Bağlantısı</h1>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Ofis girişindeki veya kasadaki bilgisayarda yönetici şifresi girmeden tam ekran QR Kiosk modunu açabilirsiniz.
                  </p>
                </div>

                <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                  <div className="flex flex-col items-center bg-discord-card p-6 rounded-2xl border border-gray-800">
                    {kioskPreview?.qrToken ? (
                      <div className="bg-white p-4 rounded-2xl">
                        <QRCodeSVG
                          value={`${window.location.origin}/scan?token=${encodeURIComponent(
                            kioskPreview.qrToken
                          )}`}
                          size={190}
                        />
                      </div>
                    ) : (
                      <div className="w-48 h-48 flex items-center justify-center text-xs text-gray-500">
                        Yükleniyor...
                      </div>
                    )}
                    <span className="text-[11px] text-gray-400 mt-3">Canlı Kiosk QR Önizlemesi</span>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                        Kiosk Genel Bağlantısı (Kasa / Giriş PC İçin)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          readOnly
                          value={`${getDisplayOrigin()}/kiosk/${selectedCompany.kioskToken}`}
                          className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs font-mono text-gray-300"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(
                              `${getDisplayOrigin()}/kiosk/${selectedCompany.kioskToken}`
                            );
                            showNotice('Kiosk bağlantısı panoya kopyalandı!');
                          }}
                          className="px-3 py-2 rounded-xl bg-discord-card hover:bg-gray-700 border border-gray-700 text-gray-200"
                          title="Kopyala"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2.5 pt-2">
                      <a
                        href={`/kiosk/${selectedCompany.kioskToken}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
                      >
                        <ExternalLink className="w-4 h-4" />
                        Canlı Kiosk Ekranını Yeni Sekmede Aç
                      </a>
                      <button
                        type="button"
                        onClick={fetchKioskPreview}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-discord-card hover:bg-gray-800 border border-gray-700 text-xs text-gray-300"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        QR Yenile
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* VIEW 5: AYARLAR & ABONELİK (Switch-Ready PayTR) */}
            {activeNav === 'SETTINGS' && (
              <div className="max-w-3xl space-y-6">
                <div>
                  <h1 className="text-xl font-bold text-white">Şirket Varsayılan Ayarları & Abonelik</h1>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Yeni personel eklerken otomatik doldurulan varsayılan mesai saatleri, geç kalma toleransı ve abonelik durumu
                  </p>
                </div>

                <form
                  onSubmit={handleSaveSettings}
                  className="bg-discord-sidebar border border-gray-800 rounded-2xl p-6 space-y-5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                        Şirket Adı
                      </label>
                      <input
                        type="text"
                        value={settingsForm.name}
                        onChange={(e) => setSettingsForm({ ...settingsForm, name: e.target.value })}
                        className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3.5 py-2.5 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                        Varsayılan Mesai Başlangıç Saati
                      </label>
                      <input
                        type="time"
                        value={settingsForm.shiftStartTime}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, shiftStartTime: e.target.value })
                        }
                        className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3.5 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                        Varsayılan Mesai Bitiş Saati
                      </label>
                      <input
                        type="time"
                        value={settingsForm.shiftEndTime}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, shiftEndTime: e.target.value })
                        }
                        className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3.5 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                        Geç Kalma Toleransı (Dakika)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={settingsForm.lateThresholdMinutes}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, lateThresholdMinutes: e.target.value })
                        }
                        className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3.5 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                        QR Kod Yenilenme Süresi (Saniye)
                      </label>
                      <input
                        type="number"
                        min={10}
                        value={settingsForm.qrRotationSeconds}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, qrRotationSeconds: e.target.value })
                        }
                        className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3.5 py-2 text-sm text-white"
                      />
                    </div>
                  </div>

                  {/* Working Days Selector */}
                  <div>
                    <label className="block text-xs font-semibold uppercase text-gray-400 mb-2">
                      Varsayılan Haftalık Çalışma Günleri
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {WORK_DAYS_LIST.map((item) => {
                        const active = settingsForm.workDays.includes(item.day);
                        return (
                          <button
                            key={item.day}
                            type="button"
                            onClick={() => {
                              const exists = settingsForm.workDays.includes(item.day);
                              const nextDays = exists
                                ? settingsForm.workDays.filter((d) => d !== item.day)
                                : [...settingsForm.workDays, item.day];
                              setSettingsForm({ ...settingsForm, workDays: nextDays });
                            }}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition ${
                              active
                                ? 'bg-discord-blurple border-indigo-400 text-white'
                                : 'bg-discord-darkest border-gray-700 text-gray-400'
                            }`}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Phase 2: Custom Shift, Break, Overtime Threshold & Late Make-Up Rules */}
                  <div className="pt-4 border-t border-gray-800 space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                      Puantaj, Fazla Mesai Barajı & Geç Kalma Telafisi Kuralları
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                          Günlük Yemek / Mola Kesintisi (Dakika)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={180}
                          value={settingsForm.breakMinutes}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, breakMinutes: Number(e.target.value) })
                          }
                          className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3.5 py-2 text-sm text-white"
                        />
                        <span className="text-[11px] text-gray-500">
                          4 saatten uzun vardiyalarda günlük net çalışma süresinden düşülür (Varsayılan: 60 dk).
                        </span>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                          Fazla Mesai Sayılma Barajı (Dakika)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={240}
                          value={settingsForm.overtimeThresholdMinutes}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              overtimeThresholdMinutes: Number(e.target.value)
                            })
                          }
                          className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3.5 py-2 text-sm text-white"
                        />
                        <span className="text-[11px] text-gray-500">
                          Örn: 60 dk seçildiğinde, çıkış saatinden sonraki ilk 59 dk fazla mesai sayılmaz; 1 saati aşınca fazla mesai yazılır.
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="p-3.5 rounded-xl bg-discord-card border border-gray-800 flex items-start gap-2.5 cursor-pointer text-xs">
                        <input
                          type="checkbox"
                          checked={settingsForm.clampEarlyCheckIn}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, clampEarlyCheckIn: e.target.checked })
                          }
                          className="mt-0.5 w-4 h-4 accent-indigo-500 rounded"
                        />
                        <div>
                          <div className="font-bold text-white">
                            Erken Girişleri Vardiya Başlangıcına Sabitle
                          </div>
                          <p className="text-[11px] text-gray-400 mt-0.5">
                            Personel vardiyasından erken QR okutsa bile (Örn: 08:40) puantaj süresi vardiya başlangıcından (09:00) itibaren hesaplanır.
                          </p>
                        </div>
                      </label>

                      <label className="p-3.5 rounded-xl bg-discord-card border border-gray-800 flex items-start gap-2.5 cursor-pointer text-xs">
                        <input
                          type="checkbox"
                          checked={settingsForm.enforceLateMakeup}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, enforceLateMakeup: e.target.checked })
                          }
                          className="mt-0.5 w-4 h-4 accent-indigo-500 rounded"
                        />
                        <div>
                          <div className="font-bold text-white">
                            Geç Kalma Telafisi Zorunluluğu (Geç Kalınan Süre Kadar Geç Çıkış)
                          </div>
                          <p className="text-[11px] text-gray-400 mt-0.5">
                            Personel 25 dk geç kalırsa zorunlu çıkış saati otomatik +25 dk ileri kaydırılır ve erken çıkarsa uyarılır.
                          </p>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* Phase 2: GPS Location Verification Settings with (?) Tooltips */}
                  <div className="pt-4 border-t border-gray-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-emerald-400" />
                        <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                          İş Yeri GPS Konum Doğrulaması (Option B — Uyarı Modu)
                        </h3>
                      </div>

                      <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-white">
                        <input
                          type="checkbox"
                          checked={settingsForm.locationEnabled}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, locationEnabled: e.target.checked })
                          }
                          className="w-4 h-4 accent-emerald-500 rounded"
                        />
                        <span>GPS Konum Kontrolü Aktif</span>
                      </label>
                    </div>

                    <p className="text-xs text-gray-400 leading-relaxed">
                      Personel QR kodu okuttuğunda telefonunun GPS konumu şube koordinatlarıyla karşılaştırılır. Konumu kapalıysa veya belirlenen metre yarıçapının dışındaysa giriş engellenmez ancak <strong>Aktif Rapor</strong> ve <strong>Aylık Özet</strong> ekranında kırmızı uyarı rozetiyle işaretlenir.
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCaptureWorkplaceGps}
                        disabled={capturingGps}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition"
                      >
                        <MapPin className="w-4 h-4" />
                        {capturingGps
                          ? 'GPS Koordinatları Alınıyor...'
                          : '📍 Şu Anki Konumumu İş Yeri Olarak Kaydet'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="flex items-center gap-1 text-[11px] font-semibold uppercase text-gray-400 mb-1">
                          <span>Enlem (Latitude)</span>
                          <span
                            title="Şubenizin Google Haritalar üzerindeki kuzey-güney GPS koordinatıdır (Örn: 41.0082)."
                            className="text-gray-500 hover:text-indigo-300 cursor-help"
                          >
                            <HelpCircle className="w-3.5 h-3.5" />
                          </span>
                        </label>
                        <input
                          type="number"
                          step="any"
                          placeholder="41.0082"
                          value={settingsForm.latitude}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, latitude: e.target.value })
                          }
                          className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs font-mono text-white"
                        />
                      </div>

                      <div>
                        <label className="flex items-center gap-1 text-[11px] font-semibold uppercase text-gray-400 mb-1">
                          <span>Boylam (Longitude)</span>
                          <span
                            title="Şubenizin Google Haritalar üzerindeki doğu-batı GPS koordinatıdır (Örn: 28.9784)."
                            className="text-gray-500 hover:text-indigo-300 cursor-help"
                          >
                            <HelpCircle className="w-3.5 h-3.5" />
                          </span>
                        </label>
                        <input
                          type="number"
                          step="any"
                          placeholder="28.9784"
                          value={settingsForm.longitude}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, longitude: e.target.value })
                          }
                          className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs font-mono text-white"
                        />
                      </div>

                      <div>
                        <label className="flex items-center gap-1 text-[11px] font-semibold uppercase text-gray-400 mb-1">
                          <span>Mesafe Yarıçapı (Metre)</span>
                          <span
                            title="Bina içi beton duvarlar telefon GPS sinyalini 15-35 metre saptırabilir. Yanlış uyarıları önlemek için 50m ile 100m arası önerilir."
                            className="text-gray-500 hover:text-indigo-300 cursor-help"
                          >
                            <HelpCircle className="w-3.5 h-3.5" />
                          </span>
                        </label>
                        <input
                          type="number"
                          min={15}
                          max={1000}
                          value={settingsForm.radiusMeters}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, radiusMeters: Number(e.target.value) })
                          }
                          className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs font-mono text-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-2">
                    <button
                      type="submit"
                      className="px-6 py-2.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
                    >
                      Ayarları Kaydet
                    </button>
                  </div>
                </form>

                {/* Switch-Ready Subscription & PayTR Card */}
                <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <CreditCard className="w-5 h-5 text-indigo-400" />
                      <h3 className="text-sm font-bold text-white">Abonelik & Paket Durumu</h3>
                    </div>
                    <span className="text-xs font-semibold px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      {billingInfo?.billingEnabled ? 'Abonelik Modu Aktif' : 'Ücretsiz Erken Erişim Sürümü'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-400 leading-relaxed">
                    {billingInfo?.billingEnabled
                      ? 'İşletme aboneliğinizi PayTR güvencesiyle buradan yönetebilirsiniz.'
                      : 'Uygulamamız şu anda tüm işletmeler için ücretsizdir. İleride abonelik modeli aktif edildiğinde (BILLING_ENABLED=true) PayTR ödeme ekranı bu alanda otomatik olarak devreye girecektir.'}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* MOBILE BOTTOM NAVIGATION BAR (< lg) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-discord-sidebar/95 backdrop-blur-md border-t border-gray-800 grid grid-cols-5 h-16 px-1">
        {[
          { id: 'LIVE_REPORT', shortLabel: 'Rapor', icon: Activity },
          { id: 'EMPLOYEES', shortLabel: 'Personel', icon: Users, badge: totalAlertBadges },
          { id: 'WEEKLY_SHIFTS', shortLabel: 'Vardiya', icon: Calendar },
          { id: 'ANNOUNCEMENTS', shortLabel: 'Duyuru', icon: Megaphone },
          { id: 'MORE_MENU', shortLabel: 'Menü', icon: Menu }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive =
            tab.id === 'MORE_MENU'
              ? ['MONTHLY', 'KIOSK', 'SETTINGS'].includes(activeNav)
              : activeNav === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.id === 'MORE_MENU') {
                  setMobileMenuOpen(true);
                } else {
                  setActiveNav(tab.id);
                  setMobileMenuOpen(false);
                }
              }}
              className={`relative flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition ${
                isActive ? 'text-indigo-400' : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.shortLabel}</span>
              {tab.badge > 0 && (
                <span className="absolute top-1.5 right-3 px-1.5 py-0.2 rounded-full bg-red-500 text-white text-[9px] font-bold">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* MODAL: Add Company */}
      {showAddCompany && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateCompany}
            className="w-full max-w-md bg-discord-sidebar border border-gray-800 rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-white">Yeni Şirket Ekle</h3>
            <input
              type="text"
              required
              placeholder="Şirket Adı (Örn: Atlas Lojistik A.Ş.)"
              value={newCompanyName}
              onChange={(e) => setNewCompanyName(e.target.value)}
              className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3.5 py-2.5 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddCompany(false)}
                className="px-4 py-2 rounded-xl bg-gray-800 text-xs font-semibold text-gray-300"
              >
                İptal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-discord-blurple text-xs font-semibold text-white"
              >
                Oluştur
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Add Employee (With Custom Contract Shift & Annual Leave Quota) */}
      {showAddEmployeeModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateEmployee}
            className="w-full max-w-lg bg-discord-sidebar border border-gray-800 rounded-2xl p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white">Yeni Personel Ekle & Davet Gönder</h3>
                <p className="text-[11px] text-gray-400">
                  Personele kendi şifresini belirlemesi için 24 saat geçerli aktivasyon e-postası gönderilir.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddEmployeeModal(false)}
                className="text-gray-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Ad *</label>
                <input
                  type="text"
                  required
                  value={newEmp.firstName}
                  onChange={(e) => setNewEmp({ ...newEmp, firstName: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Soyad *</label>
                <input
                  type="text"
                  required
                  value={newEmp.lastName}
                  onChange={(e) => setNewEmp({ ...newEmp, lastName: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Kullanıcı Adı *</label>
                <input
                  type="text"
                  required
                  placeholder="emre.yilmaz"
                  value={newEmp.username}
                  onChange={(e) => setNewEmp({ ...newEmp, username: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">E-posta Adresi *</label>
                <input
                  type="email"
                  required
                  placeholder="personel@sirket.com"
                  value={newEmp.email}
                  onChange={(e) => setNewEmp({ ...newEmp, email: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Görev / Unvan</label>
                <input
                  type="text"
                  value={newEmp.role}
                  onChange={(e) => setNewEmp({ ...newEmp, role: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Çalışma Modeli</label>
                <select
                  value={newEmp.workMode}
                  onChange={(e) => setNewEmp({ ...newEmp, workMode: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="Ofis (Onsite)">Ofis (Onsite)</option>
                  <option value="Online">Online</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Çalışma Düzeni</label>
                <select
                  value={newEmp.scheduleType}
                  onChange={(e) => setNewEmp({ ...newEmp, scheduleType: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="FIXED">Sabit Mesai</option>
                  <option value="DYNAMIC">Dinamik / Değişken Vardiya</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Yıllık İzin Hakkı (Gün)</label>
                <input
                  type="number"
                  min={0}
                  value={newEmp.annualLeaveTotal}
                  onChange={(e) => setNewEmp({ ...newEmp, annualLeaveTotal: Number(e.target.value) })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Mesai Başlangıç</label>
                <input
                  type="time"
                  value={newEmp.shiftStartTime}
                  onChange={(e) => setNewEmp({ ...newEmp, shiftStartTime: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Mesai Bitiş</label>
                <input
                  type="time"
                  value={newEmp.shiftEndTime}
                  onChange={(e) => setNewEmp({ ...newEmp, shiftEndTime: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddEmployeeModal(false)}
                className="px-4 py-2 rounded-xl bg-gray-800 text-xs font-semibold text-gray-300"
              >
                İptal
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
              >
                Kaydet ve Aktivasyon E-postası Gönder
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Manual Attendance Entry */}
      {manualModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleManualLogSubmit}
            className="w-full max-w-md bg-discord-sidebar border border-gray-800 rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-white">
              Manuel Yoklama Kaydı — {manualModal.name}
            </h3>
            <div>
              <label className="block text-xs text-gray-400 mb-1">İşlem Türü</label>
              <select
                value={manualModal.type}
                onChange={(e) => setManualModal({ ...manualModal, type: e.target.value })}
                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="CHECK_IN">Mesai Girişi (CHECK_IN)</option>
                <option value="CHECK_OUT">Mesai Çıkışı (CHECK_OUT)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Tarih ve Saat</label>
              <input
                type="datetime-local"
                value={manualTimestamp}
                onChange={(e) => setManualTimestamp(e.target.value)}
                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualModal(null)}
                className="px-4 py-2 rounded-xl bg-gray-800 text-xs text-gray-300"
              >
                İptal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-discord-blurple text-xs font-semibold text-white"
              >
                Kaydet
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
