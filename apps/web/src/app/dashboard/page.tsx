'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import ProjectQuickPreviewModal from '@/components/approvals/ProjectQuickPreviewModal';
import SummarySubmittedBadge from '@/components/projects/SummarySubmittedBadge';
import { useAuth } from '@/lib/auth-context';
import { useSettings } from '@/lib/settings-context';
import { useNotifications } from '@/lib/notification-context';
import {
  Wallet,
  CheckCircle,
  Clock,
  FileText,
  TrendingUp,
  Filter,
  Eye,
  Download,
  Building,
  PlusCircle,
  AlertCircle,
  BarChart3,
  PieChart,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronDown,
  FileSpreadsheet,
} from 'lucide-react';

export default function DashboardPage() {
  const { user, token } = useAuth();
  const { collegeName, currentFiscalYear } = useSettings();
  const { subscribeDataUpdate } = useNotifications();

  const [fiscalYear, setFiscalYear] = useState<number>(() => {
    return parseInt(currentFiscalYear) || 2569;
  });
  const [stats, setStats] = useState<any>(null);
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false);

  // Filters
  const [selectedStatus, setSelectedStatus] = useState<string>('');
  const [selectedDivision, setSelectedDivision] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Quick Preview Modal state
  const [previewProject, setPreviewProject] = useState<any | null>(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Logout Toast state
  const [showLogoutToast, setShowLogoutToast] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('logout') === '1') {
        setShowLogoutToast(true);
        const newUrl = window.location.pathname;
        window.history.replaceState(null, '', newUrl);
        const timer = setTimeout(() => {
          setShowLogoutToast(false);
        }, 3500);
        return () => clearTimeout(timer);
      }
    }
  }, []);

  // Sync fiscal year with settings when settings load
  useEffect(() => {
    if (currentFiscalYear) {
      setFiscalYear(parseInt(currentFiscalYear) || 2570);
    }
  }, [currentFiscalYear]);

  // Load authoritative fiscal years from settings / admin endpoint
  useEffect(() => {
    const fetchYears = async () => {
      try {
        const headers: any = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch('/api/v1/admin/fiscal-years', { headers });
        const data = await res.json();
        if (data.success && Array.isArray(data.data) && data.data.length > 0) {
          const list = data.data.map((item: any) => item.fiscal_year).filter((y: number) => !isNaN(y) && y > 2500);
          setAvailableYears(list);
        }
      } catch (e) { }
    };
    fetchYears();
  }, [token, currentFiscalYear]);

  // Reset pagination to page 1 on filter or search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedStatus, selectedDivision, searchQuery, fiscalYear, pageSize]);

  useEffect(() => {
    fetchData();
  }, [fiscalYear, token]);

  // Real-time Data Update Listener: Automatically refresh dashboard stats and project charts
  useEffect(() => {
    const unsubscribe = subscribeDataUpdate((event) => {
      if (event.scope === 'PROJECTS' || event.scope === 'APPROVALS') {
        fetchData();
      }
    });
    return () => unsubscribe();
  }, [subscribeDataUpdate, fiscalYear, token]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const headers: any = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const statsRes = await fetch(`/api/v1/budgets/dashboard-stats?fiscal_year=${fiscalYear}`, { headers });
      const statsData = await statsRes.json();
      if (statsData.success) {
        setStats(statsData.data);
        if (statsData.data?.available_years && availableYears.length === 0) {
          setAvailableYears(statsData.data.available_years);
        }
      }

      const projectsRes = await fetch(`/api/v1/projects?fiscal_year=${fiscalYear}`, { headers });
      const projectsData = await projectsRes.json();
      if (projectsData.success) {
        setProjects(projectsData.data);
      }
    } catch (error) {
      console.error('Failed to load dashboard data', error);
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (p: any) => {
    const status = p.status;
    const isApproved =
      status === 'approved' ||
      status === 'in_progress' ||
      status === 'completed' ||
      p.approvals?.some((a: any) => a.step_order === 4 && a.status === 'APPROVED');

    if (isApproved) {
      return (
        <div className="inline-flex flex-wrap items-center justify-center gap-1">
          <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
            อนุมัติแล้ว
          </span>
          <SummarySubmittedBadge project={p} size="xs" />
        </div>
      );
    }
    if (status === 'rejected' || p.approvals?.some((a: any) => a.status === 'REJECTED')) {
      return (
        <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-rose-100 text-rose-800 border border-rose-200">
          ไม่อนุมัติ
        </span>
      );
    }
    if (status === 'revision_requested' || p.approvals?.some((a: any) => a.status === 'REVISION_REQUESTED')) {
      return (
        <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-amber-100 text-amber-800 border border-amber-200">
          ขอให้แก้ไข
        </span>
      );
    }

    const pendingApp = p.approvals?.find((a: any) => a.status === 'PENDING');
    if (pendingApp) {
      if (pendingApp.step_order === 1) return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-blue-100 text-blue-800 border border-blue-200">รอหัวหน้าแผนกพิจารณา</span>;
      if (pendingApp.step_order === 2) return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">รอรอง ผอ. พิจารณา</span>;
      if (pendingApp.step_order === 3) return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-amber-100 text-amber-800 border border-amber-200">รองานแผนออกรหัส</span>;
      if (pendingApp.step_order === 4) return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-purple-100 text-purple-800 border border-purple-200">รอ ผอ. อนุมัติ</span>;
    }

    if (status === 'submitted') return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-blue-100 text-blue-800 border border-blue-200">รอหัวหน้าแผนกพิจารณา</span>;
    if (status === 'dept_approved') return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">รอรอง ผอ. พิจารณา</span>;
    if (status === 'deputy_approved') return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-amber-100 text-amber-800 border border-amber-200">รองานแผนออกรหัส</span>;
    if (status === 'planning_approved') return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-purple-100 text-purple-800 border border-purple-200">รอ ผอ. อนุมัติ</span>;

    return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-slate-100 text-slate-700 border border-slate-200">แบบร่าง (Draft)</span>;
  };

  const filteredProjects = projects.filter((p) => {
    // Exclude draft projects from dashboard
    if (p.status === 'draft') return false;
    if (selectedStatus) {
      if (selectedStatus === 'approved') {
        const isApproved =
          p.status === 'approved' ||
          p.status === 'in_progress' ||
          p.status === 'completed' ||
          p.approvals?.some((a: any) => a.step_order === 4 && a.status === 'APPROVED');
        if (!isApproved) return false;
      } else if (selectedStatus === 'rejected') {
        const isRejected = p.status === 'rejected' || p.approvals?.some((a: any) => a.status === 'REJECTED');
        if (!isRejected) return false;
      } else if (p.status !== selectedStatus) {
        return false;
      }
    }
    if (selectedDivision && p.department?.division?.code?.toLowerCase() !== selectedDivision.toLowerCase()) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchTitle = p.title?.toLowerCase().includes(q);
      const matchCode = p.project_code?.toLowerCase().includes(q);
      const matchLeader = p.leader?.full_name?.toLowerCase().includes(q);
      if (!matchTitle && !matchCode && !matchLeader) return false;
    }
    return true;
  });

  // Pagination Calculations
  const totalItems = filteredProjects.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);
  const paginatedProjects = filteredProjects.slice(startIndex, endIndex);

  // Helper to build page numbers with ellipsis
  const getPageNumbers = () => {
    const delta = 1;
    const pages: (number | string)[] = [];
    for (let i = Math.max(2, safePage - delta); i <= Math.min(totalPages - 1, safePage + delta); i++) {
      pages.push(i);
    }
    if (safePage - delta > 2) {
      pages.unshift('ellipsis-prev');
    }
    if (safePage + delta < totalPages - 1) {
      pages.push('ellipsis-next');
    }
    pages.unshift(1);
    if (totalPages > 1) {
      pages.push(totalPages);
    }
    return pages;
  };

  const escapeCsv = (str: any) => {
    if (str === null || str === undefined) return '""';
    const s = String(str).replace(/"/g, '""');
    return `"${s}"`;
  };

  const handleExportStrategicReport = () => {
    setExportDropdownOpen(false);
    if (filteredProjects.length === 0) {
      alert('ไม่มีข้อมูลโครงการสำหรับส่งออก');
      return;
    }

    const headers = [
      'ลำดับ',
      'รหัสโครงการ',
      'ชื่อโครงการ',
      'ปีงบประมาณ',
      'ฝ่ายบริหาร',
      'แผนกวิชา/งาน',
      'ผู้รับผิดชอบโครงการ',
      'งบประมาณรวม (บาท)',
      'โครงการตาม พ.ร.บ. งบประมาณ',
      'โครงการตามภาระงานปกติ',
      'โครงการตามนโยบาย สอศ.',
      'โครงการพิเศษ',
      'มาตรฐานที่ 1',
      'มาตรฐานที่ 2',
      'มาตรฐานที่ 3',
      'E-MVS',
      'ITA',
      'OVEC-SmartPlan',
      'แผนพัฒนา',
    ];

    const rows = filteredProjects.map((p, idx) => {
      let dyn: Record<string, any> = {};
      if (p.dynamic_data) {
        if (typeof p.dynamic_data === 'string') {
          try { dyn = JSON.parse(p.dynamic_data); } catch {}
        } else if (typeof p.dynamic_data === 'object') {
          dyn = p.dynamic_data;
        }
      }

      const natureStr = `${dyn.project_nature || ''} ${(p as any).nature || ''} ${dyn.nature || ''}`;
      const isActBudget = !!(dyn.is_act_budget_chk || dyn.is_act_budget || natureStr.includes('พ.ร.บ.') || natureStr.includes('พรบ'));
      const isRoutine = !!(dyn.is_routine_job_chk || dyn.is_routine_job || natureStr.includes('ภาระงาน') || natureStr.includes('งานประจำ') || natureStr.includes('งานพื้นฐาน'));
      const isOvec = !!(dyn.is_ovec_policy_chk || dyn.is_ovec_policy || natureStr.includes('สอศ'));
      const isSpecial = !!(dyn.is_special_no_budget_chk || dyn.is_special_no_budget || natureStr.includes('พิเศษ'));

      const chkObj = dyn.alignment_policy_chk_list || {};
      const activeChkKeys = new Set<string>();
      if (chkObj && typeof chkObj === 'object') {
        if (Array.isArray(chkObj)) {
          chkObj.forEach((k: any) => typeof k === 'string' && activeChkKeys.add(k));
        } else {
          Object.entries(chkObj).forEach(([k, v]) => {
            if (v === true || v === 'true' || v === 1) activeChkKeys.add(k);
          });
        }
      }

      const alignmentText = (Array.isArray(p.alignments) ? p.alignments : [])
        .map((a: any) => `${a.indicator?.code || ''} ${a.indicator?.description || ''}`)
        .join(' ');
      const combinedText = `${alignmentText} ${dyn.qa_standard || ''} ${dyn.standards || ''} ${dyn.strategic_alignment || ''}`;

      const isStd1 = activeChkKeys.has('chk_1787541772072') || activeChkKeys.has('chk_1787541772473') || activeChkKeys.has('chk_1787543529191') || activeChkKeys.has('chk_1787543544788') || activeChkKeys.has('chk_1787543666699') || /มาตรฐานที่\s*[1๑]/i.test(combinedText) || /ประเด็นการประเมิน\s*1\./i.test(combinedText);
      const isStd2 = activeChkKeys.has('chk_1787543614217') || activeChkKeys.has('chk_1787543629779') || activeChkKeys.has('chk_1787543637163') || activeChkKeys.has('chk_1787543637614') || activeChkKeys.has('chk_1787543639992') || activeChkKeys.has('chk_1787543689408') || /มาตรฐานที่\s*[2๒]/i.test(combinedText) || /ประเด็นการประเมิน\s*2\./i.test(combinedText);
      const isStd3 = activeChkKeys.has('chk_1787543693769') || activeChkKeys.has('chk_1787543707232') || activeChkKeys.has('chk_1787543707572') || activeChkKeys.has('chk_1787543707231') || /มาตรฐานที่\s*[3๓]/i.test(combinedText) || /ประเด็นการประเมิน\s*3\./i.test(combinedText);
      const isEmvs = activeChkKeys.has('chk_1787543742514') || /E-MVS|EMVS/i.test(combinedText);
      const isIta = activeChkKeys.has('chk_1787543743016') || /\bITA\b/i.test(combinedText);
      const isSmartPlan = activeChkKeys.has('chk_1787543743539') || /SmartPlan|OVEC-SmartPlan/i.test(combinedText);
      const isSchoolPlan = activeChkKeys.has('chk_1787543743969') || /แผนพัฒนาการจัดการศึกษา|แผนพัฒนาสถานศึกษา|แผนพัฒนา/i.test(combinedText);

      return [
        idx + 1,
        escapeCsv(p.project_code || 'รอออกรหัส'),
        escapeCsv(p.title || p.name_th || ''),
        escapeCsv(p.fiscal_year || ''),
        escapeCsv(p.department?.division?.name || ''),
        escapeCsv(p.department?.name || ''),
        escapeCsv(p.leader?.full_name || ''),
        escapeCsv(Number(p.total_budget || 0)),
        escapeCsv(isActBudget ? '/' : ''),
        escapeCsv(isRoutine ? '/' : ''),
        escapeCsv(isOvec ? '/' : ''),
        escapeCsv(isSpecial ? '/' : ''),
        escapeCsv(isStd1 ? '/' : ''),
        escapeCsv(isStd2 ? '/' : ''),
        escapeCsv(isStd3 ? '/' : ''),
        escapeCsv(isEmvs ? '/' : ''),
        escapeCsv(isIta ? '/' : ''),
        escapeCsv(isSmartPlan ? '/' : ''),
        escapeCsv(isSchoolPlan ? '/' : ''),
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStr = new Date().toISOString().split('T')[0];
    link.setAttribute('href', url);
    link.setAttribute('download', `รายงานสรุปโครงการ_${fiscalYear}_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportStatusReport = () => {
    setExportDropdownOpen(false);
    if (filteredProjects.length === 0) {
      alert('ไม่มีข้อมูลโครงการสำหรับส่งออก');
      return;
    }

    const headers = [
      'ลำดับ',
      'รหัสโครงการ',
      'ชื่อโครงการ',
      'ปีงบประมาณ',
      'ฝ่ายบริหาร',
      'แผนกวิชา/งาน',
      'ผู้รับผิดชอบโครงการ',
      'งบประมาณรวม (บาท)',
      'สถานะการอนุมัติ',
      'ขั้นตอนที่ 1 (หน.แผนก/งาน)',
      'ขั้นตอนที่ 2 (รอง ผอ. ประจำฝ่าย)',
      'ขั้นตอนที่ 3 (งานแผนงานฯ)',
      'ขั้นตอนที่ 4 (ผอ.วิทยาลัย)',
      'วันที่เสนอ',
    ];

    const formatAppStep = (p: any, stepOrder: number) => {
      const app = p.approvals?.find((a: any) => a.step_order === stepOrder);
      if (app) {
        if (app.status === 'APPROVED') return `อนุมัติแล้ว (${app.approver?.full_name || ''})`;
        if (app.status === 'REJECTED') return `ไม่อนุมัติ (${app.comment || ''})`;
        if (app.status === 'REVISION_REQUESTED') return `ขอแก้ไข (${app.comment || ''})`;
        if (app.status === 'PENDING') return 'รอพิจารณา';
      }
      if (p.status === 'approved' || p.status === 'in_progress' || p.status === 'completed') {
        return 'อนุมัติแล้ว';
      }
      return '-';
    };

    const rows = filteredProjects.map((p, idx) => {
      let statusLabel = p.status;
      if (p.status === 'approved' || p.status === 'in_progress' || p.status === 'completed') statusLabel = 'อนุมัติแล้ว (ครบ 4 ขั้นตอน)';
      else if (p.status === 'rejected') statusLabel = 'ไม่อนุมัติ';
      else if (p.status === 'revision_requested') statusLabel = 'ขอให้แก้ไข';
      else if (p.status === 'submitted') statusLabel = 'รอหัวหน้าแผนกพิจารณา';
      else if (p.status === 'dept_approved') statusLabel = 'รอรอง ผอ. พิจารณา';
      else if (p.status === 'deputy_approved') statusLabel = 'รองานแผนออกรหัส';
      else if (p.status === 'planning_approved') statusLabel = 'รอ ผอ. อนุมัติ';

      return [
        idx + 1,
        escapeCsv(p.project_code || 'รอออกรหัส'),
        escapeCsv(p.title || p.name_th || ''),
        escapeCsv(p.fiscal_year || ''),
        escapeCsv(p.department?.division?.name || ''),
        escapeCsv(p.department?.name || ''),
        escapeCsv(p.leader?.full_name || ''),
        escapeCsv(Number(p.total_budget || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })),
        escapeCsv(statusLabel),
        escapeCsv(formatAppStep(p, 1)),
        escapeCsv(formatAppStep(p, 2)),
        escapeCsv(formatAppStep(p, 3)),
        escapeCsv(formatAppStep(p, 4)),
        escapeCsv(p.created_at ? new Date(p.created_at).toLocaleDateString('th-TH') : '-'),
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStr = new Date().toISOString().split('T')[0];
    link.setAttribute('href', url);
    link.setAttribute('download', `รายงานแผนและสถานะโครงการ_${fiscalYear}_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-theme-gradient text-white p-6 sm:p-7 rounded-theme shadow-lg transition-all duration-300">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-medium backdrop-blur-sm">
            <span>{collegeName}</span>
            <span>•</span>
            <span>ปีงบประมาณ พ.ศ. {fiscalYear}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">ระบบติดตามแผนปฏิบัติราชการและงบประมาณ</h1>
          <p className="text-xs sm:text-sm text-white/80">
            ควบคุมสายงานอนุมัติดิจิทัล ตรวจสอบงบประมาณ 4 ฝ่ายบริหาร
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="เลือกปีงบประมาณ"
            value={fiscalYear}
            onChange={(e) => setFiscalYear(parseInt(e.target.value))}
            className="px-3 py-2 text-xs sm:text-sm bg-white/15 hover:bg-white/25 border border-white/20 rounded-theme text-white font-medium outline-none backdrop-blur-sm cursor-pointer"
          >
            {(() => {
              const settingYear = parseInt(currentFiscalYear) || 2570;
              const sourceYears = availableYears.length > 0 ? availableYears : (stats?.available_years || [settingYear]);
              const yearSet = new Set<number>([settingYear, ...sourceYears]);
              const sortedYears = Array.from(yearSet).filter((y) => !isNaN(y) && y > 2500).sort((a, b) => b - a);

              return sortedYears.map((y) => (
                <option key={y} value={y} className="text-slate-900">
                  ปีงบประมาณ {y} {y === settingYear ? '(ปัจจุบัน)' : ''}
                </option>
              ));
            })()}
          </select>

          {user ? (
            <Link
              href="/projects/new"
              className="flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-bold rounded-theme bg-theme-accent hover:brightness-110 text-white shadow-md transition"
            >
              <PlusCircle className="w-4 h-4" />
              <span>เสนอโครงการใหม่</span>
            </Link>
          ) : (
            <Link
              href="/login"
              className="flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-bold rounded-theme bg-white text-slate-900 hover:bg-slate-100 shadow-md transition"
            >
              <span>เข้าสู่ระบบสถานศึกษา</span>
            </Link>
          )}
        </div>
      </div>

      {/* Metric Cards (4 Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Allocated */}
        <div className="bg-white p-5 rounded-theme border border-slate-200 shadow-sm flex items-start justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">งบประมาณรวมตามแผน (อนุมัติแล้ว)</p>
            <h2 className="text-2xl font-bold text-slate-900 font-mono">
              {stats?.metrics?.total_allocated?.toLocaleString('th-TH', { minimumFractionDigits: 2 }) || '0.00'}
            </h2>
            <p className="text-xs text-slate-400">
              บาท (เฉพาะโครงการที่ ผอ. อนุมัติแล้ว) • {stats?.status_counts?.approved || 0} โครงการ
            </p>
          </div>
          <div className="p-3 bg-theme-primary-light text-theme-primary rounded-theme">
            <Wallet className="w-6 h-6" />
          </div>
        </div>

        {/* Actual Spent */}
        <div className="bg-white p-5 rounded-theme border border-slate-200 shadow-sm flex items-start justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">งบประมาณที่ใช้จริง</p>
            <h2 className="text-2xl font-bold text-emerald-600 font-mono">
              {stats?.metrics?.actual_spent?.toLocaleString('th-TH', { minimumFractionDigits: 2 }) || '0.00'}
            </h2>
            <p className="text-xs text-emerald-700/80">เบิกจ่ายตามรายงานสรุป</p>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-theme">
            <TrendingUp className="w-6 h-6" />
          </div>
        </div>

        {/* Remaining Budget */}
        <div className="bg-white p-5 rounded-theme border border-slate-200 shadow-sm flex items-start justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">งบประมาณคงเหลือ</p>
            <h2 className="text-2xl font-bold text-indigo-600 font-mono">
              {stats?.metrics?.remaining_budget?.toLocaleString('th-TH', { minimumFractionDigits: 2 }) || '0.00'}
            </h2>
            <p className="text-xs text-slate-400">พร้อมดำเนินการ</p>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-theme">
            <FileText className="w-6 h-6" />
          </div>
        </div>

        {/* Spending Rate */}
        <div className="bg-white p-5 rounded-theme border border-slate-200 shadow-sm flex items-start justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">อัตราการเบิกจ่าย</p>
            <h2 className="text-2xl font-bold text-amber-600 font-mono">
              {stats?.metrics?.spending_percentage || 0}%
            </h2>
            <div className="w-28 bg-slate-100 rounded-full h-2 mt-1">
              <div
                className="bg-amber-500 h-2 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, stats?.metrics?.spending_percentage || 0)}%` }}
              ></div>
            </div>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-theme">
            <CheckCircle className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* 4 Divisions Breakdown & Strategic Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 4 Divisions Bar/List Card (7 cols) */}
        <div className="lg:col-span-7 bg-white p-5 rounded-theme border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-theme-primary" />
              <h2 className="font-bold text-slate-900 text-base">การจัดสรรงบประมาณจำแนกตาม 4 ฝ่ายบริหาร</h2>
            </div>
            <span className="text-xs text-emerald-600 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">เฉพาะที่ ผอ. อนุมัติแล้ว</span>
          </div>

          <div className="space-y-4">
            {stats?.division_summary?.map((div: any) => {
              const totalBud = stats?.metrics?.total_allocated || 1;
              const pct = totalBud > 0 ? ((div.totalBudget / totalBud) * 100).toFixed(1) : '0';
              return (
                <div key={div.code} className="p-3.5 bg-slate-50 rounded-theme border border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-theme-primary"></span>
                      <span className="font-bold text-slate-800">{div.name} ({div.code})</span>
                    </div>
                    <span className="font-bold text-slate-900">
                      {div.totalBudget.toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท ({pct}%)
                    </span>
                  </div>

                  <div className="w-full bg-slate-200 rounded-full h-2.5">
                    <div
                      className="bg-theme-primary h-2.5 rounded-full transition-all duration-500"
                      style={{ width: `${Math.min(100, parseFloat(pct))}%` }}
                    ></div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>จำนวน {div.projectCount} โครงการ</span>
                    <Link
                      href={`/divisions/${div.code.toLowerCase()}`}
                      className="text-theme-primary hover:underline font-medium"
                    >
                      ดูรายละเอียดฝ่าย →
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Strategic Indicators (5 cols) */}
        <div className="lg:col-span-5 bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <PieChart className="w-5 h-5 text-teal-600" />
              <h2 className="font-bold text-slate-900 text-base">สัดส่วนตามยุทธศาสตร์สถานศึกษา</h2>
            </div>
          </div>

          <div className="space-y-3">
            {stats?.strategic_summary?.length > 0 ? (
              stats.strategic_summary.map((st: any) => (
                <div key={st.code} className="p-3 bg-teal-50/40 rounded-lg border border-teal-100 text-xs space-y-1">
                  <div className="flex items-center justify-between font-bold text-teal-950">
                    <span>[{st.code}]</span>
                    <span>{st.count} โครงการ</span>
                  </div>
                  <p className="text-slate-600 text-[11px] line-clamp-2">{st.description}</p>
                  <div className="text-right text-teal-800 font-semibold text-[11px]">
                    งบประมาณ: {st.budget.toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท
                  </div>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-slate-400 text-xs">
                ยังไม่มีข้อมูลความสอดคล้องยุทธศาสตร์
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Projects Data Table with Filters */}
      <div className="bg-white rounded-theme border border-slate-200 shadow-sm overflow-hidden space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-theme-primary" />
            <h2 className="font-bold text-slate-900 text-base">รายการโครงการทั้งหมด</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold">
              {filteredProjects.length} รายการ
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              aria-label="ค้นหาโครงการ"
              placeholder="ค้นหาชื่อโครงการ, รหัส, ผู้รับผิดชอบ..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-theme outline-none w-60 focus:border-theme-primary transition"
            />

            <select
              aria-label="เลือกฝ่ายบริหาร"
              value={selectedDivision}
              onChange={(e) => setSelectedDivision(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-theme outline-none cursor-pointer focus:border-theme-primary transition"
            >
              <option value="">ทุกฝ่ายบริหาร</option>
              <option value="acad">ฝ่ายวิชาการ</option>
              <option value="res">ฝ่ายบริหารทรัพยากร</option>
              <option value="dev">ฝ่ายพัฒนากิจการฯ</option>
              <option value="strat">ฝ่ายแผนงานฯ</option>
            </select>

            <select
              aria-label="เลือกสถานะโครงการ"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-theme outline-none cursor-pointer focus:border-theme-primary transition"
            >
              <option value="">ทุกสถานะ</option>
              <option value="submitted">ยื่นเสนอแล้ว</option>
              <option value="dept_approved">ผ่านหัวหน้าแผนก</option>
              <option value="deputy_approved">ผ่านรอง ผอ.</option>
              <option value="planning_approved">ผ่านงานแผน</option>
              <option value="approved">อนุมัติแล้ว</option>
              <option value="rejected">ไม่อนุมัติ</option>
            </select>

            {(user?.role === 'ADMIN' || user?.role === 'PLANNING_OFFICER' || user?.role === 'DIRECTOR' || user?.role === 'DEPUTY_DIRECTOR') && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setExportDropdownOpen((prev) => !prev)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-theme text-xs font-bold shadow-xs transition active:scale-95 cursor-pointer"
                  title="ส่งออกรายงานโครงการเป็นไฟล์ CSV / Excel"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ส่งออกไฟล์ (CSV)</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${exportDropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                {exportDropdownOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setExportDropdownOpen(false)}
                    />
                    <div className="absolute right-0 mt-1.5 w-72 bg-white rounded-theme shadow-xl border border-slate-200 py-1.5 z-50 text-xs">
                      <div className="px-3 py-1 text-[11px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 mb-1">
                        เลือกรูปแบบรายงาน CSV
                      </div>
                      <button
                        type="button"
                        onClick={handleExportStrategicReport}
                        className="w-full text-left px-3 py-2 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 flex items-start gap-2.5 transition cursor-pointer"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold text-slate-900">สรุปโครงการตามมาตรฐาน/ยุทธศาสตร์</div>
                          <div className="text-[11px] text-slate-500">รูปแบบใหม่ 19 คอลัมน์ (พ.ร.บ., ภาระงาน, มาตรฐาน 1-3, E-MVS, ITA)</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportStatusReport}
                        className="w-full text-left px-3 py-2 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 flex items-start gap-2.5 transition border-t border-slate-100 cursor-pointer"
                      >
                        <FileText className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold text-slate-900">สรุปสถานะการอนุมัติโครงการ</div>
                          <div className="text-[11px] text-slate-500">รูปแบบเดิม 14 คอลัมน์ (ติดตามขั้นตอนการพิจารณา 4 ระดับ)</div>
                        </div>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mobile View: Cards Layout (< md) */}
        <div className="block md:hidden space-y-3">
          {paginatedProjects.length > 0 ? (
            paginatedProjects.map((p) => (
              <div
                key={p.id}
                className="bg-white p-4 rounded-theme border border-slate-200 shadow-xs hover:border-theme-primary transition space-y-3"
              >
                {/* Top Row: Code & Status */}
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-theme-primary bg-theme-primary-light px-2 py-0.5 rounded border border-theme-primary/20">
                    {p.project_code || 'ยังไม่ออกรหัส'}
                  </span>
                  <div>{getStatusBadge(p)}</div>
                </div>

                {/* Project Title */}
                <div>
                  <button
                    type="button"
                    onClick={() => setPreviewProject(p)}
                    className="text-left font-bold text-sm text-slate-900 hover:text-theme-primary line-clamp-2 leading-snug transition-colors cursor-pointer"
                  >
                    {p.title}
                  </button>
                </div>

                {/* Division & Department */}
                <div className="text-xs text-slate-500 space-y-0.5 bg-slate-50 p-2.5 rounded-theme border border-slate-100">
                  <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                    <Building className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{p.department?.division?.name}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 pl-5 truncate">
                    {p.department?.name}
                  </div>
                  {p.leader?.full_name && (
                    <div className="text-[11px] text-slate-600 pl-5 pt-0.5">
                      ผู้รับผิดชอบ:{' '}
                      {p.leader.id ? (
                        <Link
                          href={`/profile/${p.leader.id}`}
                          className="font-semibold text-slate-800 hover:text-theme-primary hover:underline"
                          onClick={(e) => e.stopPropagation()}
                          title="ดูโปรไฟล์ผู้รับผิดชอบ"
                        >
                          {p.leader.full_name}
                        </Link>
                      ) : (
                        <span className="font-semibold text-slate-800">{p.leader.full_name}</span>
                      )}
                    </div>
                  )}
                </div>

                {/* Bottom Row: Budget & Action */}
                <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                  <div>
                    <span className="text-[10px] text-slate-400 block">งบประมาณ</span>
                    <span className="text-sm font-bold text-slate-900">
                      {Number(p.total_budget).toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewProject(p)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-theme-primary hover:bg-theme-primary-hover text-white text-xs font-bold rounded-theme shadow-xs transition cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>ดูสรุป</span>
                  </button>
                </div>
              </div>
            ))
          ) : (
            <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-theme">
              ไม่พบรายการโครงการที่ตรงกับเงื่อนไข
            </div>
          )}
        </div>

        {/* Desktop View: Table Layout (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="p-3">รหัสโครงการ</th>
                <th className="p-3">ชื่อโครงการ</th>
                <th className="p-3">ฝ่าย / แผนกวิชา</th>
                <th className="p-3">ผู้รับผิดชอบ</th>
                <th className="p-3 text-right">งบประมาณ (บาท)</th>
                <th className="p-3 text-center">สถานะ</th>
                <th className="p-3 text-center">การจัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {paginatedProjects.length > 0 ? (
                paginatedProjects.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/80 transition">
                    <td className="p-3 font-mono font-bold text-theme-primary">
                      {p.project_code || <span className="text-slate-400 font-normal">ยังไม่ออกรหัส</span>}
                    </td>
                    <td className="p-3 font-medium text-slate-900 max-w-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewProject(p)}
                        className="text-left hover:text-theme-primary hover:underline transition-colors font-medium cursor-pointer"
                      >
                        {p.title}
                      </button>
                    </td>
                    <td className="p-3 text-slate-600">
                      <div>{p.department?.division?.name}</div>
                      <div className="text-[11px] text-slate-400">{p.department?.name}</div>
                    </td>
                    <td className="p-3 text-slate-700">
                      {p.leader?.id ? (
                        <Link
                          href={`/profile/${p.leader.id}`}
                          className="hover:text-theme-primary hover:underline font-medium"
                          title="ดูโปรไฟล์ผู้รับผิดชอบ"
                        >
                          {p.leader.full_name}
                        </Link>
                      ) : (
                        p.leader?.full_name || '-'
                      )}
                    </td>
                    <td className="p-3 text-right font-bold text-slate-900">
                      {Number(p.total_budget).toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="p-3 text-center">{getStatusBadge(p)}</td>
                    <td className="p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewProject(p)}
                          className="p-1.5 text-slate-600 hover:text-theme-primary hover:bg-theme-primary-light rounded-theme transition-colors cursor-pointer"
                          title="ดูสรุปโครงการ"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400 text-xs">
                    ไม่พบรายการโครงการที่ตรงกับเงื่อนไข
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Toolbar */}
        {totalItems > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-slate-500">
              <span>
                แสดง <span className="font-semibold text-slate-800">{startIndex + 1}</span> - <span className="font-semibold text-slate-800">{endIndex}</span> จากทั้งหมด <span className="font-semibold text-slate-800">{totalItems}</span> รายการ
              </span>

              <div className="flex items-center gap-1.5 pl-2 border-l border-slate-200">
                <span className="text-[11px]">ต่อหน้า:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2 py-1 text-xs border border-slate-300 rounded bg-white outline-none cursor-pointer focus:border-theme-primary"
                >
                  <option value={10}>10 รายการ</option>
                  <option value={20}>20 รายการ</option>
                  <option value={50}>50 รายการ</option>
                  <option value={100}>100 รายการ</option>
                </select>
              </div>
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center gap-1">
                {/* First Page */}
                <button
                  type="button"
                  onClick={() => setCurrentPage(1)}
                  disabled={safePage <= 1}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
                  title="หน้าแรก"
                >
                  <ChevronsLeft className="w-4 h-4" />
                </button>

                {/* Previous Page */}
                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  disabled={safePage <= 1}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1 font-medium"
                  title="หน้าก่อนหน้า"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">ก่อนหน้า</span>
                </button>

                {/* Page Number Buttons */}
                <div className="flex items-center gap-1 px-1">
                  {getPageNumbers().map((pg, idx) => {
                    if (typeof pg === 'string') {
                      return (
                        <span key={idx} className="px-1 text-slate-400 select-none">
                          ...
                        </span>
                      );
                    }
                    const isActive = pg === safePage;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setCurrentPage(pg)}
                        className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-bold transition ${
                          isActive
                            ? 'bg-theme-primary text-white shadow-2xs'
                            : 'text-slate-700 hover:bg-slate-100 border border-slate-200'
                        }`}
                      >
                        {pg}
                      </button>
                    );
                  })}
                </div>

                {/* Next Page */}
                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                  disabled={safePage >= totalPages}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1 font-medium"
                  title="หน้าถัดไป"
                >
                  <span className="hidden sm:inline">ถัดไป</span>
                  <ChevronRight className="w-4 h-4" />
                </button>

                {/* Last Page */}
                <button
                  type="button"
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={safePage >= totalPages}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
                  title="หน้าสุดท้าย"
                >
                  <ChevronsRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Logout Toast Notification */}
      {showLogoutToast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 bg-slate-900/95 text-white text-xs sm:text-sm font-semibold rounded-2xl shadow-2xl border border-slate-700/60 backdrop-blur-md animate-in fade-in slide-in-from-bottom-3 duration-200">
          <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>ออกจากระบบเรียบร้อยแล้ว</span>
        </div>
      )}

      {/* Project Quick Preview Modal */}
      {previewProject && (
        <ProjectQuickPreviewModal
          project={previewProject}
          readOnly={true}
          onClose={() => setPreviewProject(null)}
        />
      )}
    </div>
  );
}
