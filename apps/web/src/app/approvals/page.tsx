'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useSettings } from '@/lib/settings-context';
import { useNotifications } from '@/lib/notification-context';
import AccessDenied from '@/components/common/AccessDenied';
import ProjectQuickPreviewModal from '@/components/approvals/ProjectQuickPreviewModal';
import SummarySubmittedBadge, { isSummarySubmitted } from '@/components/projects/SummarySubmittedBadge';
import { parseJsonResponse } from '@/lib/api-client';
import ModalPortal from '@/components/ui/ModalPortal';
import {
  CheckSquare,
  Clock,
  CheckCircle2,
  RotateCcw,
  X,
  Eye,
  FileText,
  AlertCircle,
  Sparkles,
  Search,
  Filter,
  Shield,
  Layers,
  Building,
  UserCheck,
  ChevronRight,
  History,
  GitBranch,
  ListChecks,
  Check,
  Send,
  AlertTriangle,
  ArrowRight,
  PlayCircle,
  Compass,
  CheckCircle,
  Calendar,
  ExternalLink,
  Plus,
  Trash2,
  FileCheck2,
} from 'lucide-react';

export default function ApprovalsPage() {
  const { user, token } = useAuth();
  const { collegeName } = useSettings();
  const { subscribeDataUpdate } = useNotifications();

  // Protect route (Only for roles with approval authority)
  const isApprover = user && ['HEAD_DEPT', 'DEPUTY_DIRECTOR', 'PLANNING_OFFICER', 'DIRECTOR', 'ADMIN'].includes(user.role);
  if (user && !isApprover) {
    return <AccessDenied allowedRoles={['หัวหน้าแผนก/งาน', 'รอง ผอ.', 'งานแผนงาน', 'ผอ.วิทยาลัย', 'ผู้ดูแลระบบ']} />;
  }

  // Active top tab
  const [currentTab, setCurrentTab] = useState<'inbox' | 'history' | 'tracking' | 'routing'>('inbox');

  // Inbox state
  const [inbox, setInbox] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStep, setFilterStep] = useState<number | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // History state
  const [historyList, setHistoryList] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Post-Approval Execution Tracking state
  const [trackingList, setTrackingList] = useState<any[]>([]);
  const [loadingTracking, setLoadingTracking] = useState(false);
  const [trackingFilterStatus, setTrackingFilterStatus] = useState<string>('ALL');
  const [summarySubmittedFilter, setSummarySubmittedFilter] = useState<'ALL' | 'SUBMITTED' | 'NOT_SUBMITTED'>('ALL');
  const [updatingTrackingId, setUpdatingTrackingId] = useState<number | null>(null);

  // Routing flow state
  const [routingData, setRoutingData] = useState<{ divisions: any[]; approvers: any[] }>({ divisions: [], approvers: [] });
  const [loadingRouting, setLoadingRouting] = useState(false);

  // Pipeline stats
  const [pipelineStats, setPipelineStats] = useState<any>(null);

  // Multi-select for Batch Actions
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Single / Batch Action modal
  const [selectedApproval, setSelectedApproval] = useState<any>(null);
  const [batchActionType, setBatchActionType] = useState<'APPROVE' | 'REJECT' | null>(null);
  const [actionType, setActionType] = useState<'APPROVE' | 'REVISE' | 'REJECT' | null>(null);
  const [comment, setComment] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Quick preview drawer modal
  const [previewProject, setPreviewProject] = useState<{ project: any; step?: number; approvalId?: number; readOnly?: boolean } | null>(null);

  // Post-Approval Execution Dates Modal State (in Tracking tab)
  const [showExecutionModal, setShowExecutionModal] = useState(false);
  const [executionModalProject, setExecutionModalProject] = useState<any | null>(null);
  const [pendingTargetStatus, setPendingTargetStatus] = useState<string>('permitted');
  const [executionDateItems, setExecutionDateItems] = useState<Array<{ start_date: string; end_date: string; title: string; location: string }>>([
    { start_date: new Date().toISOString().split('T')[0], end_date: new Date().toISOString().split('T')[0], title: 'ดำเนินโครงการ', location: '' },
  ]);
  const [executionNote, setExecutionNote] = useState('');
  const [savingExecution, setSavingExecution] = useState(false);
  const [modalProjectType, setModalProjectType] = useState<string>('GENERAL');
  const [modalRegStartAt, setModalRegStartAt] = useState<string>('');
  const [modalRegEndAt, setModalRegEndAt] = useState<string>('');
  const [modalMaxParticipants, setModalMaxParticipants] = useState<string>('');

  useEffect(() => {
    fetchInbox();
    fetchStats();
    fetchHistory();
    fetchTracking();
  }, [token]);

  useEffect(() => {
    if (currentTab === 'history') {
      fetchHistory();
    } else if (currentTab === 'tracking') {
      fetchTracking();
    } else if (currentTab === 'routing') {
      fetchRouting();
    }
  }, [currentTab, token]);

  // Real-time Data Update Listener: Automatically refresh inbox/stats/history/tracking when data changes
  useEffect(() => {
    const unsubscribe = subscribeDataUpdate((event) => {
      if (event.scope === 'PROJECTS' || event.scope === 'APPROVALS') {
        fetchInbox();
        fetchStats();
        fetchHistory();
        fetchTracking();
      }
    });
    return () => unsubscribe();
  }, [subscribeDataUpdate, token]);

  const getAuthToken = () => {
    return token || (typeof window !== 'undefined' ? (localStorage.getItem('vps_token') || localStorage.getItem('token') || localStorage.getItem('access_token')) : null);
  };

  const fetchInbox = async () => {
    setLoading(true);
    try {
      const authToken = getAuthToken();
      const headers: any = {};
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

      const res = await fetch('/api/v1/approvals/inbox', { headers });
      const data = await res.json();
      if (data.success) {
        setInbox(data.data);
      }
    } catch (e) {
      console.error('Failed to load approvals inbox', e);
    } finally {
      setLoading(false);
    }
  };

  const fetchHistory = async () => {
    setLoadingHistory(true);
    try {
      const authToken = getAuthToken();
      const headers: any = {};
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

      const res = await fetch('/api/v1/approvals/history', { headers });
      const data = await res.json();
      if (data.success) {
        setHistoryList(data.data);
      }
    } catch (e) {
      console.error('Failed to load approvals history', e);
    } finally {
      setLoadingHistory(false);
    }
  };

  const fetchTracking = async () => {
    setLoadingTracking(true);
    try {
      const authToken = getAuthToken();
      const headers: any = {};
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

      const res = await fetch('/api/v1/projects/execution/tracking', { headers });
      const data = await res.json();
      if (data.success) {
        setTrackingList(data.data);
      }
    } catch (e) {
      console.error('Failed to load execution tracking projects', e);
    } finally {
      setLoadingTracking(false);
    }
  };

  const handleUpdateExecutionStatus = async (projectId: number, newExecutionStatus: string) => {
    setUpdatingTrackingId(projectId);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/execution-status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          execution_status: newExecutionStatus,
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);

      setMsg({ type: 'success', text: data.message });
      fetchTracking();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message || 'เกิดข้อผิดพลาดในการปรับสถานะ' });
    } finally {
      setUpdatingTrackingId(null);
    }
  };

  const handleToggleSummarySubmitted = async (projectId: number, nextSubmitted: boolean) => {
    setUpdatingTrackingId(projectId);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/summary-submitted`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          summary_submitted: nextSubmitted,
        }),
      });
      const data = await parseJsonResponse(res, 'เกิดข้อผิดพลาดในการปรับสถานะส่งสรุปโครงการ');
      if (!data.success) throw new Error(data.message);

      setMsg({ type: 'success', text: data.message });
      fetchTracking();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message || 'เกิดข้อผิดพลาดในการปรับสถานะส่งสรุปโครงการ' });
    } finally {
      setUpdatingTrackingId(null);
    }
  };

  const fetchStats = async () => {
    try {
      const authToken = getAuthToken();
      const headers: any = {};
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

      const res = await fetch('/api/v1/approvals/pipeline-stats', { headers });
      const data = await res.json();
      if (data.success) {
        setPipelineStats(data.data);
      }
    } catch (e) {
      console.error('Failed to load pipeline stats', e);
    }
  };

  const fetchRouting = async () => {
    setLoadingRouting(true);
    try {
      const authToken = getAuthToken();
      const headers: any = {};
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

      const res = await fetch('/api/v1/approvals/routing-flow', { headers });
      const data = await res.json();
      if (data.success) {
        setRoutingData(data.data);
      }
    } catch (e) {
      console.error('Failed to load routing flow', e);
    } finally {
      setLoadingRouting(false);
    }
  };

  const handleAction = async () => {
    if (!selectedApproval || !actionType) return;
    setIsProcessing(true);

    try {
      const authToken = getAuthToken();
      const res = await fetch(`/api/v1/approvals/${selectedApproval.id}/action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          action: actionType,
          comment,
        }),
      });

      const data = await res.json();
      if (!data.success) throw new Error(data.message);

      setMsg({ type: 'success', text: data.message });
      setSelectedApproval(null);
      setActionType(null);
      setComment('');
      setSelectedIds(prev => prev.filter(id => id !== Number(selectedApproval.id)));
      fetchInbox();
      fetchStats();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message || 'เกิดข้อผิดพลาด' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleBatchAction = async () => {
    if (selectedIds.length === 0 || !batchActionType) return;
    setIsProcessing(true);

    try {
      const res = await fetch('/api/v1/approvals/batch-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          approval_ids: selectedIds,
          action: batchActionType,
          comment,
        }),
      });

      const data = await res.json();
      if (!data.success) throw new Error(data.message);

      setMsg({ type: 'success', text: data.message });
      setBatchActionType(null);
      setSelectedIds([]);
      setComment('');
      fetchInbox();
      fetchStats();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message || 'เกิดข้อผิดพลาดในการประมวลผลกลุ่ม' });
    } finally {
      setIsProcessing(false);
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredInbox.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredInbox.map(item => Number(item.id)));
    }
  };

  const toggleSelectItem = (id: number) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const getQuickComments = (step: number, action: 'APPROVE' | 'REVISE' | 'REJECT') => {
    if (action === 'APPROVE') {
      switch (step) {
        case 1:
          return ['เห็นชอบตามเสนอ สมควรดำเนินการ', 'สอดคล้องกับแผนปฏิบัติงานของแผนกวิชา/งาน', 'ตรวจสอบรายละเอียดครบถ้วน'];
        case 2:
          return ['เห็นชอบตามเสนอ เพื่อโปรดพิจารณาอนุมัติ', 'สอดคล้องกับยุทธศาสตร์ประจำฝ่าย', 'เห็นควรส่งต่องานวางแผนและงบประมาณ'];
        case 3:
          return ['ตรวจสอบงบประมาณถูกต้อง ตามแผนปฏิบัติราชการ ออกรหัสโครงการเรียบร้อย', 'อยู่ในกรอบงบประมาณที่จัดสรร', 'ตรวจสอบรายการค่าใช้จ่ายถูกต้องตามระเบียบ'];
        case 4:
          return ['อนุมัติให้ดำเนินโครงการตามที่เสนอ', 'อนุมัติ และมอบหมายผู้รับผิดชอบดำเนินการตามแผน', 'อนุมัติ'];
        default:
          return ['อนุมัติเห็นชอบ'];
      }
    } else if (action === 'REVISE') {
      return [
        'ขอให้ปรับปรุงรายละเอียดค่าใช้จ่ายในตารางงบประมาณเพิ่มเติม',
        'ขอให้ระบุเป้าหมายเชิงปริมาณและคุณภาพให้ชัดเจนยิ่งขึ้น',
        'ขอให้ปรับแก้กำหนดการและกิจกรรมตามกระบวนการ PDCA',
      ];
    } else {
      return [
        'ไม่อนุมัติ เนื่องจากงบประมาณไม่เพียงพอ',
        'ไม่อนุมัติ เนื่องจากกิจกรรมไม่สอดคล้องกับยุทธศาสตร์หลัก',
        'ไม่อนุมัติโครงการ',
      ];
    }
  };

  const getStepTitle = (step: number) => {
    switch (step) {
      case 1:
        return 'ขั้นที่ ๑: หัวหน้าแผนกวิชา/งานเห็นชอบ';
      case 2:
        return 'ขั้นที่ ๒: รองผู้อำนวยการประจำฝ่ายพิจารณา';
      case 3:
        return 'ขั้นที่ ๓: งานวางแผนและงบประมาณตรวจสอบ & ออกรหัสโครงการ';
      case 4:
        return 'ขั้นที่ ๔: ผู้อำนวยการสถานศึกษาอนุมัติ';
      default:
        return `ขั้นที่ ${step}`;
    }
  };

  const formatThaiDate = (dateStr: string | Date | null) => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear() + 543} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')} น.`;
  };

  const filteredInbox = inbox.filter((item) => {
    if (filterStep !== 'ALL' && item.step_order !== filterStep) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const title = item.project?.title?.toLowerCase() || '';
      const leader = item.project?.leader?.full_name?.toLowerCase() || '';
      const dept = item.project?.department?.name?.toLowerCase() || '';
      const div = item.project?.department?.division?.name?.toLowerCase() || '';
      if (!title.includes(q) && !leader.includes(q) && !dept.includes(q) && !div.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-theme bg-theme-primary text-white flex items-center justify-center shadow-sm shrink-0">
              <CheckSquare className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">ศูนย์พิจารณาและอนุมัติโครงการ</h1>
              <p className="text-xs sm:text-sm text-slate-500">
                ระบบสายการอนุมัติ ๔ ขั้นตอนตามระเบียบสารบรรณ {collegeName}
              </p>
            </div>
          </div>
        </div>

        {user && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="px-3 py-1.5 rounded-theme bg-theme-primary-light border border-theme-primary/20 text-xs font-semibold text-theme-primary flex items-center gap-1.5 flex-1 sm:flex-initial min-w-0">
              <Shield className="w-3.5 h-3.5 text-theme-primary shrink-0" />
              <span className="truncate">บทบาท: {user.position || user.role} ({user.full_name})</span>
            </div>
            <span className="px-2.5 py-1.5 rounded-theme bg-theme-primary text-white text-xs font-bold shadow-xs whitespace-nowrap shrink-0">
              รอพิจารณา {inbox.length} รายการ
            </span>
          </div>
        )}
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-theme border text-xs font-medium flex items-center justify-between animate-in fade-in ${
            msg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {msg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-rose-600" />}
            <span>{msg.text}</span>
          </div>
          <button onClick={() => setMsg(null)} className="text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Mode Tabs Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2 border-b border-slate-200 pb-0.5 overflow-x-auto no-scrollbar flex-nowrap whitespace-nowrap -mx-4 px-4 sm:mx-0 sm:px-0">
        <button
          onClick={() => setCurrentTab('inbox')}
          className={`flex items-center gap-2 px-3.5 sm:px-4 py-2.5 border-b-2 text-xs sm:text-sm font-bold transition rounded-t-theme shrink-0 ${
            currentTab === 'inbox'
              ? 'border-theme-primary text-theme-primary bg-theme-primary-light'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <ListChecks className="w-4 h-4 shrink-0" />
          <span>รายการรอพิจารณา</span>
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${currentTab === 'inbox' ? 'bg-theme-primary text-white' : 'bg-slate-200 text-slate-700'}`}>
            {inbox.length}
          </span>
        </button>

        <button
          onClick={() => setCurrentTab('history')}
          className={`flex items-center gap-2 px-3.5 sm:px-4 py-2.5 border-b-2 text-xs sm:text-sm font-bold transition rounded-t-theme shrink-0 ${
            currentTab === 'history'
              ? 'border-theme-primary text-theme-primary bg-theme-primary-light'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <History className="w-4 h-4 shrink-0" />
          <span>ประวัติที่พิจารณาแล้ว</span>
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${currentTab === 'history' ? 'bg-theme-primary text-white' : 'bg-slate-200 text-slate-700'}`}>
            {historyList.length}
          </span>
        </button>

        <button
          onClick={() => setCurrentTab('tracking')}
          className={`flex items-center gap-2 px-3.5 sm:px-4 py-2.5 border-b-2 text-xs sm:text-sm font-bold transition rounded-t-theme shrink-0 ${
            currentTab === 'tracking'
              ? 'border-theme-primary text-theme-primary bg-theme-primary-light'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <PlayCircle className="w-4 h-4 shrink-0" />
          <span>ติดตามการดำเนินโครงการ</span>
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${currentTab === 'tracking' ? 'bg-theme-primary text-white' : 'bg-slate-200 text-slate-700'}`}>
            {trackingList.length}
          </span>
        </button>

        <button
          onClick={() => setCurrentTab('routing')}
          className={`flex items-center gap-2 px-3.5 sm:px-4 py-2.5 border-b-2 text-xs sm:text-sm font-bold transition rounded-t-theme shrink-0 ${
            currentTab === 'routing'
              ? 'border-theme-primary text-theme-primary bg-theme-primary-light'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <GitBranch className="w-4 h-4 shrink-0" />
          <span>สายการอนุมัติ & สิทธิ์</span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: INBOX */}
      {/* ======================================================== */}
      {currentTab === 'inbox' && (
        <div className="space-y-4">
          {/* 4-Step Overview Bar */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
            {[
              { step: 1, label: '๑. หัวหน้าแผนก/งาน', desc: 'เห็นชอบขั้นต้น', count: pipelineStats?.step1Count },
              { step: 2, label: '๒. รอง ผอ. ประจำฝ่าย', desc: 'พิจารณากลั่นกรอง', count: pipelineStats?.step2Count },
              { step: 3, label: '๓. งานแผนงานฯ', desc: 'ตรวจงบ & ออกรหัส', count: pipelineStats?.step3Count },
              { step: 4, label: '๔. ผู้อำนวยการ', desc: 'อนุมัติโครงการ', count: pipelineStats?.step4Count },
            ].map((s) => {
              const count = inbox.filter((i) => i.step_order === s.step).length;
              const isActive = filterStep === s.step;
              return (
                <button
                  key={s.step}
                  onClick={() => setFilterStep(isActive ? 'ALL' : s.step)}
                  className={`p-2.5 sm:p-3.5 rounded-theme border text-left transition shadow-2xs relative ${
                    isActive
                      ? 'bg-theme-primary text-white border-theme-primary shadow-sm'
                      : 'bg-white text-slate-800 border-slate-200 hover:border-theme-primary'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1 gap-1">
                    <span className={`text-[11px] sm:text-xs font-bold truncate ${isActive ? 'text-white/90' : 'text-slate-600'}`}>
                      {s.label}
                    </span>
                    <span
                      className={`text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full shrink-0 ${
                        count > 0
                          ? isActive
                            ? 'bg-amber-400 text-blue-950 font-black'
                            : 'bg-amber-100 text-amber-900'
                          : isActive
                          ? 'bg-blue-800 text-blue-200'
                          : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      {count} รายการ
                    </span>
                  </div>
                  <p className={`text-[10px] sm:text-[11px] truncate ${isActive ? 'text-blue-100' : 'text-slate-500'}`}>{s.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Search & Batch Toolbar */}
          <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 min-w-0">
              {filteredInbox.length > 0 && (
                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700 pb-2 sm:pb-0 sm:pr-2 border-b sm:border-b-0 sm:border-r border-slate-200 shrink-0">
                  <input
                    type="checkbox"
                    checked={selectedIds.length === filteredInbox.length && filteredInbox.length > 0}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 rounded text-blue-900 focus:ring-blue-900"
                  />
                  <span>เลือกทั้งหมด ({filteredInbox.length})</span>
                </label>
              )}

              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อโครงการ, ผู้เสนอ, แผนกวิชา, ฝ่าย..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
                />
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              {filterStep !== 'ALL' && (
                <button
                  onClick={() => setFilterStep('ALL')}
                  className="text-xs text-blue-900 font-semibold hover:underline flex items-center gap-1"
                >
                  <X className="w-3 h-3" /> ล้างตัวกรอง
                </button>
              )}
              <span className="text-xs text-slate-500">
                แสดง {filteredInbox.length} จาก {inbox.length} รายการ
              </span>
            </div>
          </div>

          {/* Inbox List */}
          {loading ? (
            <div className="p-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
              <div className="animate-spin inline-block w-8 h-8 border-4 border-blue-900 border-t-transparent rounded-full mb-2"></div>
              <p className="text-xs">กำลังโหลดคิวงานพิจารณา...</p>
            </div>
          ) : filteredInbox.length === 0 ? (
            <div className="bg-white p-12 text-center rounded-xl border border-slate-200 space-y-2">
              <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
              <h3 className="font-bold text-slate-800 text-base">ไม่มีรายการที่รอการพิจารณาในขณะนี้</h3>
              <p className="text-xs text-slate-500">
                โครงการทั้งหมดได้รับการพิจารณาเรียบร้อยแล้ว หรือยังไม่มีโครงการใหม่ที่ส่งถึงขั้นตอนนี้
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredInbox.map((item) => {
                const prj = item.project;
                const isChecked = selectedIds.includes(Number(item.id));
                return (
                  <div
                    key={item.id}
                    className={`bg-white p-4 sm:p-5 rounded-xl border transition space-y-3 ${
                      isChecked
                        ? 'border-blue-500 ring-2 ring-blue-500/20 shadow-md bg-blue-50/20'
                        : 'border-slate-200 shadow-sm hover:border-slate-300 hover:shadow-md'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                      <div className="flex items-start gap-3 flex-1">
                        {/* Checkbox */}
                        <div className="pt-1">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectItem(Number(item.id))}
                            className="w-4 h-4 rounded text-blue-900 focus:ring-blue-900"
                          />
                        </div>

                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-blue-100 text-blue-900 border border-blue-200">
                              {getStepTitle(item.step_order)}
                            </span>
                            <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                              {prj?.department?.name} ({prj?.department?.division?.name})
                            </span>
                            {prj?.project_code && (
                              <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                {prj.project_code}
                              </span>
                            )}
                          </div>

                          <h3 className="text-base font-bold text-slate-900 hover:text-blue-900">
                            <Link href={`/projects/${prj?.id}`}>{prj?.title}</Link>
                          </h3>

                          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 pt-0.5">
                            <div>
                              <span className="text-slate-400">ผู้เสนอ:</span>{' '}
                              <span className="font-medium text-slate-800">{prj?.leader?.full_name} ({prj?.leader?.position || 'ครู'})</span>
                            </div>
                            <div>
                              <span className="text-slate-400">งบประมาณ:</span>{' '}
                              <span className="font-bold text-blue-900">
                                {Number(prj?.total_budget).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400">ปีงบประมาณ:</span>{' '}
                              <span className="font-medium">{prj?.fiscal_year}</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 pt-3 md:pt-0 border-t border-slate-100 md:border-t-0 w-full md:w-auto">
                        <button
                          onClick={() => setPreviewProject({ project: prj, step: item.step_order, approvalId: Number(item.id) })}
                          className="px-3 py-2 text-xs font-bold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition flex items-center justify-center gap-1.5 w-full sm:w-auto"
                          title="ดูสรุปโครงการแบบเร่งด่วน"
                        >
                          <Eye className="w-3.5 h-3.5 text-slate-500" />
                          <span>ดูสรุป</span>
                        </button>

                        <button
                          onClick={() => {
                            setSelectedApproval(item);
                            setActionType('APPROVE');
                            setComment(getQuickComments(item.step_order, 'APPROVE')[0]);
                          }}
                          className="px-3.5 py-2 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs transition flex items-center justify-center gap-1.5 w-full sm:w-auto"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>อนุมัติ / เห็นชอบ</span>
                        </button>

                        <button
                          onClick={() => {
                            setSelectedApproval(item);
                            setActionType('REVISE');
                            setComment(getQuickComments(item.step_order, 'REVISE')[0]);
                          }}
                          className="px-3 py-2 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-500 text-white shadow-xs transition flex items-center justify-center gap-1.5 w-full sm:w-auto"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>ขอแก้ไข</span>
                        </button>

                        <button
                          onClick={() => {
                            setSelectedApproval(item);
                            setActionType('REJECT');
                            setComment(getQuickComments(item.step_order, 'REJECT')[0]);
                          }}
                          className="px-3 py-2 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-500 text-white shadow-xs transition flex items-center justify-center gap-1.5 w-full sm:w-auto"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>ไม่อนุมัติ</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: APPROVAL HISTORY */}
      {/* ======================================================== */}
      {currentTab === 'history' && (
        <div className="space-y-4">
          <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="w-5 h-5 text-blue-900 shrink-0" />
              <div>
                <h3 className="font-bold text-slate-900 text-sm">ประวัติการพิจารณาและลงนาม</h3>
                <p className="text-[11px] text-slate-500">บันทึกผลการพิจารณา คำสั่งการ และข้อคิดเห็นย้อนหลัง</p>
              </div>
            </div>
            <button
              onClick={fetchHistory}
              className="text-xs font-semibold text-blue-900 hover:underline shrink-0"
            >
              รีเฟรชข้อมูล
            </button>
          </div>

          {loadingHistory ? (
            <div className="p-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
              <div className="animate-spin inline-block w-8 h-8 border-4 border-blue-900 border-t-transparent rounded-full mb-2"></div>
              <p className="text-xs">กำลังโหลดประวัติการพิจารณา...</p>
            </div>
          ) : historyList.length === 0 ? (
            <div className="bg-white p-12 text-center rounded-xl border border-slate-200 text-slate-500">
              <p className="text-sm">ยังไม่มีประวัติการพิจารณาที่บันทึกไว้</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {historyList.map((h, idx) => {
                const prj = h.project;
                const isApproved = h.status === 'APPROVED';
                const isRevision = h.status === 'REVISION_REQUESTED';
                const isRejected = h.status === 'REJECTED';

                return (
                  <div
                    key={h.id}
                    className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-sm hover:border-slate-300 hover:shadow-md transition space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-blue-100 text-blue-900 border border-blue-200">
                          {getStepTitle(h.step_order)}
                        </span>
                        <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                          {prj?.department?.name} ({prj?.department?.division?.name})
                        </span>
                        {prj?.project_code && (
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                            {prj.project_code}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isApproved && (
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> อนุมัติเห็นชอบ
                          </span>
                        )}
                        {isRevision && (
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200 inline-flex items-center gap-1">
                            <RotateCcw className="w-3.5 h-3.5 text-amber-600" /> ส่งคำขอแก้ไข
                          </span>
                        )}
                        {isRejected && (
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200 inline-flex items-center gap-1">
                            <X className="w-3.5 h-3.5 text-rose-600" /> ไม่อนุมัติ
                          </span>
                        )}
                        <button
                          onClick={() => setPreviewProject({ project: prj, step: h.step_order, readOnly: true })}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1"
                          title="ดูสรุปโครงการ"
                        >
                          <Eye className="w-3.5 h-3.5 text-slate-500" />
                          <span>ดูสรุป</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <h3 className="text-base font-bold text-slate-900 hover:text-blue-900 transition">
                        <Link href={`/projects/${prj?.id}`}>{prj?.title}</Link>
                      </h3>
                      <div className="flex flex-wrap items-center gap-3 sm:gap-5 text-xs text-slate-600 pt-0.5">
                        <div>
                          <span className="text-slate-400">ผู้เสนอ:</span>{' '}
                          <span className="font-medium text-slate-800">{prj?.leader?.full_name} ({prj?.leader?.position || 'ครู'})</span>
                        </div>
                        <div>
                          <span className="text-slate-400">งบประมาณ:</span>{' '}
                          <span className="font-bold text-blue-900">
                            {Number(prj?.total_budget || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">วันที่ลงนาม:</span>{' '}
                          <span className="font-medium text-slate-800">{formatThaiDate(h.signed_at || h.updated_at)}</span>
                        </div>
                      </div>
                    </div>

                    {h.comment && (
                      <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 text-xs text-slate-700 italic">
                        <span className="font-bold not-italic text-slate-500 mr-1">ข้อคิดเห็น/คำสั่งการ:</span>
                        "{h.comment}"
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB: POST-APPROVAL EXECUTION TRACKING (งานแผนงาน) */}
      {/* ======================================================== */}
      {currentTab === 'tracking' && (
        <div className="space-y-4">
          {/* Sub-status filter / metric chips */}
          {(() => {
            const countApproved = trackingList.filter(p => {
              let dyn = p.dynamic_data;
              if (typeof dyn === 'string') { try { dyn = JSON.parse(dyn); } catch(e){} }
              const sub = dyn?.execution_sub_status;
              return (!sub || sub === 'approved') && p.status !== 'completed';
            }).length;

            const countPermitted = trackingList.filter(p => {
              let dyn = p.dynamic_data;
              if (typeof dyn === 'string') { try { dyn = JSON.parse(dyn); } catch(e){} }
              return dyn?.execution_sub_status === 'permitted';
            }).length;

            const countOperating = trackingList.filter(p => {
              let dyn = p.dynamic_data;
              if (typeof dyn === 'string') { try { dyn = JSON.parse(dyn); } catch(e){} }
              return dyn?.execution_sub_status === 'in_progress' || (p.status === 'in_progress' && dyn?.execution_sub_status !== 'permitted');
            }).length;

            const countCompleted = trackingList.filter(p => {
              let dyn = p.dynamic_data;
              if (typeof dyn === 'string') { try { dyn = JSON.parse(dyn); } catch(e){} }
              return dyn?.execution_sub_status === 'completed' || p.status === 'completed';
            }).length;

            const stages = [
              { key: 'ALL', label: 'ทั้งหมด', count: trackingList.length, color: 'border-slate-300 text-slate-700 bg-white' },
              { key: 'approved', label: '๑. อนุมัติโครงการ', desc: 'ผอ. ลงนามอนุมัติแล้ว', count: countApproved, badgeColor: 'bg-emerald-100 text-emerald-800' },
              { key: 'permitted', label: '๒. อนุญาตดำเนินโครงการ', desc: 'ออกใบอนุญาต/เริ่มกิจกรรม', count: countPermitted, badgeColor: 'bg-indigo-100 text-indigo-800' },
              { key: 'in_progress', label: '๓. ดำเนินโครงการ', desc: 'อยู่ระหว่างจัดกิจกรรม', count: countOperating, badgeColor: 'bg-amber-100 text-amber-800' },
              { key: 'completed', label: '๔. สรุปผลโครงการ', desc: 'จัดทำสรุปผลโครงการ', count: countCompleted, badgeColor: 'bg-teal-100 text-teal-800' },
            ];

            const countSummarySubmitted = trackingList.filter((p) => isSummarySubmitted(p)).length;
            const countSummaryNotSubmitted = trackingList.length - countSummarySubmitted;

            const filteredTracking = trackingList.filter(p => {
              let dyn = p.dynamic_data;
              if (typeof dyn === 'string') { try { dyn = JSON.parse(dyn); } catch(e){} }
              const sub = dyn?.execution_sub_status || (p.status === 'completed' ? 'completed' : p.status === 'in_progress' ? 'in_progress' : 'approved');

              let matchStage = true;
              if (trackingFilterStatus === 'approved') {
                matchStage = (sub === 'approved' || !dyn?.execution_sub_status) && p.status !== 'completed';
              } else if (trackingFilterStatus === 'permitted') {
                matchStage = sub === 'permitted';
              } else if (trackingFilterStatus === 'in_progress') {
                matchStage = sub === 'in_progress' || (p.status === 'in_progress' && sub !== 'permitted');
              } else if (trackingFilterStatus === 'completed') {
                matchStage = sub === 'completed' || p.status === 'completed';
              }

              if (!matchStage) return false;

              if (summarySubmittedFilter === 'SUBMITTED') return isSummarySubmitted(p);
              if (summarySubmittedFilter === 'NOT_SUBMITTED') return !isSummarySubmitted(p);
              return true;
            });

            return (
              <div className="space-y-4">
                {/* 4 Execution Stages Pipeline */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5">
                  {stages.map((st) => {
                    const isActive = trackingFilterStatus === st.key;
                    return (
                      <button
                        key={st.key}
                        onClick={() => setTrackingFilterStatus(st.key)}
                        className={`p-2.5 sm:p-3 rounded-theme border text-left transition relative ${
                          isActive
                            ? 'bg-theme-primary text-white border-theme-primary shadow-sm'
                            : 'bg-white text-slate-800 border-slate-200 hover:border-theme-primary'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1 gap-1">
                          <span className={`text-[11px] sm:text-xs font-bold truncate ${isActive ? 'text-white' : 'text-slate-800'}`}>
                            {st.label}
                          </span>
                          <span
                            className={`text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full shrink-0 ${
                              isActive
                                ? 'bg-white text-blue-900'
                                : st.badgeColor || 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {st.count}
                          </span>
                        </div>
                        {st.desc && (
                          <p className={`text-[10px] truncate ${isActive ? 'text-blue-100' : 'text-slate-500'}`}>
                            {st.desc}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Secondary Filter: Summary Submission Status */}
                <div className="flex flex-wrap items-center gap-2 bg-white p-2.5 sm:px-3.5 rounded-theme border border-slate-200 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mr-1">
                    <FileCheck2 className="w-3.5 h-3.5 text-violet-600" />
                    <span>สถานะส่งสรุปโครงการ:</span>
                  </span>
                  {[
                    { key: 'ALL', label: 'ทั้งหมด', count: trackingList.length, activeClass: 'bg-slate-800 text-white border-slate-800', idleClass: 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100' },
                    { key: 'SUBMITTED', label: 'สรุปโครงการส่งแล้ว', count: countSummarySubmitted, activeClass: 'bg-violet-600 text-white border-violet-600', idleClass: 'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100' },
                    { key: 'NOT_SUBMITTED', label: 'ยังไม่ส่งสรุป', count: countSummaryNotSubmitted, activeClass: 'bg-amber-600 text-white border-amber-600', idleClass: 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100' },
                  ].map((chip) => {
                    const isActive = summarySubmittedFilter === chip.key;
                    return (
                      <button
                        key={chip.key}
                        onClick={() => setSummarySubmittedFilter(chip.key as any)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition inline-flex items-center gap-1.5 ${
                          isActive ? chip.activeClass : chip.idleClass
                        }`}
                      >
                        <span>{chip.label}</span>
                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-700'}`}>
                          {chip.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Tracking Header Toolbar */}
                <div className="bg-white p-3.5 sm:p-4 rounded-theme border border-slate-200 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <PlayCircle className="w-5 h-5 text-theme-primary shrink-0" />
                    <div>
                      <h3 className="font-bold text-slate-900 text-xs sm:text-sm">
                        ติดตามความก้าวหน้าและการดำเนินโครงการ (เจ้าหน้าที่งานแผนงาน)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        บริหารจัดการ ๔ สถานะการดำเนินงานหลัง ผอ. ลงนามอนุมัติ เพื่อควบคุมความก้าวหน้าและรายงานผล
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={fetchTracking}
                    className="text-xs font-semibold text-theme-primary hover:underline flex items-center gap-1 shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> รีเฟรชข้อมูล
                  </button>
                </div>

                {/* Cards of Tracking Projects */}
                {loadingTracking ? (
                  <div className="p-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
                    <div className="animate-spin inline-block w-8 h-8 border-4 border-theme-primary border-t-transparent rounded-full mb-2"></div>
                    <p className="text-xs">กำลังโหลดข้อมูลการดำเนินโครงการ...</p>
                  </div>
                ) : filteredTracking.length === 0 ? (
                  <div className="bg-white p-12 text-center rounded-xl border border-slate-200 text-slate-500 space-y-2">
                    <CheckCircle className="w-10 h-10 text-slate-300 mx-auto" />
                    <p className="text-sm font-semibold text-slate-700">ไม่พบโครงการในหมวดสถานะนี้</p>
                    <p className="text-xs text-slate-400">ยังไม่มีโครงการที่ตรงกับเงื่อนไขตัวกรองการดำเนินงานที่เลือก</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3">
                    {filteredTracking.map((p, idx) => {
                      let dyn = p.dynamic_data;
                      if (typeof dyn === 'string') { try { dyn = JSON.parse(dyn); } catch(e){} }
                      const currentSub = dyn?.execution_sub_status || (p.status === 'completed' ? 'completed' : p.status === 'in_progress' ? 'in_progress' : 'approved');
                      const isUpdating = updatingTrackingId === Number(p.id);

                      return (
                        <div
                          key={p.id}
                          className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-sm hover:border-slate-300 hover:shadow-md transition space-y-3"
                        >
                          {/* Top row: Badges, Department, Budget */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {p.project_code ? (
                                <span className="font-mono text-[11px] font-bold px-2 py-0.5 bg-blue-50 text-blue-900 border border-blue-200 rounded">
                                  {p.project_code}
                                </span>
                              ) : (
                                <span className="text-[11px] font-bold px-2 py-0.5 bg-slate-100 text-slate-600 rounded">
                                  ปี {p.fiscal_year}
                                </span>
                              )}
                              <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                                {p.department?.name} ({p.department?.division?.name})
                              </span>
                            </div>

                            <div className="text-right">
                              <span className="text-xs font-bold text-blue-900 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-100 inline-block">
                                งบ {Number(p.total_budget || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท
                              </span>
                            </div>
                          </div>

                          {/* Title & Leader */}
                          <div className="space-y-1">
                            <h3 className="text-base font-bold text-slate-900 hover:text-theme-primary transition">
                              <Link href={`/projects/${p.id}`}>{p.title}</Link>
                            </h3>
                            <p className="text-xs text-slate-500">
                              ผู้รับผิดชอบ: <span className="font-medium text-slate-800">{p.leader?.full_name} ({p.leader?.position || 'ครู'})</span>
                            </p>
                          </div>

                          {/* Status & Change Buttons */}
                          <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                            {/* Current Status Badge */}
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs text-slate-400 font-medium">สถานะ:</span>
                              {currentSub === 'approved' && (
                                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                  ๑. อนุมัติโครงการ
                                </span>
                              )}
                              {currentSub === 'permitted' && (
                                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800 border border-indigo-200 inline-flex items-center gap-1">
                                  <PlayCircle className="w-3.5 h-3.5 text-indigo-600" />
                                  ๒. อนุญาตดำเนินโครงการ
                                </span>
                              )}
                              {currentSub === 'in_progress' && (
                                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200 inline-flex items-center gap-1 animate-pulse">
                                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                                  ๓. ดำเนินโครงการ
                                </span>
                              )}
                              {currentSub === 'completed' && (
                                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-teal-100 text-teal-800 border border-teal-200 inline-flex items-center gap-1">
                                  <CheckSquare className="w-3.5 h-3.5 text-teal-600" />
                                  ๔. สรุปผลโครงการ
                                </span>
                              )}
                              <SummarySubmittedBadge project={p} />
                              {dyn?.execution_status_updated_at && (
                                <span className="text-[10px] text-slate-400">
                                  (อัปเดต {formatThaiDate(dyn.execution_status_updated_at)})
                                </span>
                              )}
                            </div>

                            {/* Status Changer Toolbar & Open Project */}
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                              <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                                <button
                                  onClick={() => handleUpdateExecutionStatus(Number(p.id), 'approved')}
                                  disabled={isUpdating || currentSub === 'approved'}
                                  className={`px-2.5 py-1.5 rounded text-[11px] font-bold transition text-center ${
                                    currentSub === 'approved'
                                      ? 'bg-emerald-600 text-white shadow-2xs'
                                      : 'text-slate-600 hover:bg-white hover:text-emerald-700'
                                  }`}
                                  title="เปลี่ยนเป็น: ๑. อนุมัติโครงการ"
                                >
                                  อนุมัติ
                                </button>
                                <button
                                  onClick={() => {
                                    setExecutionModalProject(p);
                                    setPendingTargetStatus('permitted');
                                    let initialDates: Array<{ start_date: string; end_date: string; title: string; location: string }> = [];
                                    if (Array.isArray(dyn?.execution_dates) && dyn.execution_dates.length > 0) {
                                      initialDates = dyn.execution_dates.map((d: any) => ({
                                        start_date: d.start_date || d.startDate || new Date().toISOString().split('T')[0],
                                        end_date: d.end_date || d.endDate || d.start_date || new Date().toISOString().split('T')[0],
                                        title: d.title || 'ดำเนินโครงการ',
                                        location: d.location || '',
                                      }));
                                    } else {
                                      initialDates = [{ start_date: new Date().toISOString().split('T')[0], end_date: new Date().toISOString().split('T')[0], title: 'ดำเนินโครงการ', location: '' }];
                                    }
                                    setExecutionDateItems(initialDates);
                                    setExecutionNote(dyn?.execution_status_note || '');
                                    const regConf = dyn?.registration_config || {};
                                    setModalProjectType(dyn?.project_type || 'GENERAL');
                                    setModalRegStartAt(regConf.start_at || '');
                                    setModalRegEndAt(regConf.end_at || '');
                                    setModalMaxParticipants(regConf.max_participants ? String(regConf.max_participants) : '');
                                    setShowExecutionModal(true);
                                  }}
                                  disabled={isUpdating || currentSub === 'permitted'}
                                  className={`px-2.5 py-1.5 rounded text-[11px] font-bold transition text-center ${
                                    currentSub === 'permitted'
                                      ? 'bg-indigo-600 text-white shadow-2xs'
                                      : 'text-slate-600 hover:bg-white hover:text-indigo-700 font-bold'
                                  }`}
                                  title="เปลี่ยนเป็น: ๒. อนุญาตดำเนินโครงการ (กำหนดวันดำเนินงาน)"
                                >
                                  อนุญาต
                                </button>
                                <button
                                  onClick={() => handleUpdateExecutionStatus(Number(p.id), 'in_progress')}
                                  disabled={isUpdating || currentSub === 'in_progress'}
                                  className={`px-2.5 py-1.5 rounded text-[11px] font-bold transition text-center ${
                                    currentSub === 'in_progress'
                                      ? 'bg-amber-600 text-white shadow-2xs'
                                      : 'text-slate-600 hover:bg-white hover:text-amber-700'
                                  }`}
                                  title="เปลี่ยนเป็น: ๓. ดำเนินโครงการ"
                                >
                                  ดำเนินงาน
                                </button>
                                <button
                                  onClick={() => handleUpdateExecutionStatus(Number(p.id), 'completed')}
                                  disabled={isUpdating || currentSub === 'completed'}
                                  className={`px-2.5 py-1.5 rounded text-[11px] font-bold transition text-center ${
                                    currentSub === 'completed'
                                      ? 'bg-teal-600 text-white shadow-2xs'
                                      : 'text-slate-600 hover:bg-white hover:text-teal-700'
                                  }`}
                                  title="เปลี่ยนเป็น: ๔. สรุปผลโครงการ"
                                >
                                  สรุปผล
                                </button>
                              </div>

                              {/* Independent Summary Submitted Toggle */}
                              {(() => {
                                const submitted = isSummarySubmitted(p);
                                return (
                                  <button
                                    onClick={() => handleToggleSummarySubmitted(Number(p.id), !submitted)}
                                    disabled={isUpdating}
                                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 border transition shrink-0 ${
                                      submitted
                                        ? 'bg-violet-600 hover:bg-violet-700 text-white border-violet-600 shadow-2xs'
                                        : 'bg-violet-50 hover:bg-violet-100 text-violet-700 border-violet-200'
                                    } ${isUpdating ? 'opacity-50 cursor-not-allowed' : ''}`}
                                    title={submitted ? 'คลิกเพื่อยกเลิกสถานะ "สรุปโครงการส่งแล้ว"' : 'คลิกเพื่อยืนยันว่า "สรุปโครงการส่งแล้ว"'}
                                  >
                                    <FileCheck2 className="w-3.5 h-3.5" />
                                    <span>{submitted ? 'สรุปโครงการส่งแล้ว ✓' : 'สรุปโครงการส่งแล้ว'}</span>
                                  </button>
                                );
                              })()}

                              <button
                                onClick={() => setPreviewProject({ project: p, readOnly: true })}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1 shadow-2xs transition shrink-0"
                                title="ดูสรุปโครงการ"
                              >
                                <Eye className="w-3.5 h-3.5 text-slate-500" />
                                <span>ดูสรุป</span>
                              </button>

                              <Link
                                href={`/projects/${p.id}`}
                                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1 shadow-2xs transition shrink-0"
                              >
                                <span>เปิดดู</span>
                                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                              </Link>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 4: ROUTING & FLOW OVERVIEW */}
      {/* ======================================================== */}
      {currentTab === 'routing' && (
        <div className="space-y-6">
          {/* Visual Pipeline Diagram */}
          <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                <GitBranch className="w-5 h-5 text-blue-900 shrink-0" />
                ผังกระบวนการสายการอนุมัติ ๔ ขั้นตอน (Approval Workflow)
              </h3>
              <p className="text-xs text-slate-500">
                ระบบจัดการเส้นทางเอกสารและการแจ้งเตือนตามบทบาทหน้าที่ราชการ
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-2">
              {[
                {
                  step: 1,
                  role: 'หัวหน้าแผนกวิชา / หัวหน้างาน',
                  desc: 'ตรวจสอบความถูกต้อง ความสอดคล้องกับแผนกวิชา และเห็นชอบเบื้องต้น',
                  color: 'from-blue-600 to-indigo-700',
                },
                {
                  step: 2,
                  role: 'รองผู้อำนวยการประจำฝ่าย',
                  desc: 'พิจารณากลั่นกรองตามยุทธศาสตร์ของแต่ละฝ่าย (วิชาการ, พัฒนากิจการฯ, บริหารฯ, แผนงานฯ)',
                  color: 'from-indigo-600 to-violet-700',
                },
                {
                  step: 3,
                  role: 'งานวางแผนและงบประมาณ',
                  desc: 'ตรวจสอบกรอบวงเงินงบประมาณ ความสอดคล้องกับแผนปฏิบัติราชการ และออกรหัสโครงการ',
                  color: 'from-amber-600 to-orange-700',
                },
                {
                  step: 4,
                  role: 'ผู้อำนวยการสถานศึกษา',
                  desc: 'ลงนามอนุมัติโครงการขั้นสุดท้ายเพื่อจัดสรรงบและเริ่มดำเนินกิจกรรม',
                  color: 'from-emerald-600 to-teal-700',
                },
              ].map((s, idx) => (
                <div key={s.step} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2 relative">
                  <div className={`w-8 h-8 rounded-lg bg-gradient-to-r ${s.color} text-white flex items-center justify-center font-bold text-xs shadow-xs`}>
                    {s.step}
                  </div>
                  <h4 className="font-bold text-slate-900 text-xs">{s.role}</h4>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Division & Deputy Routing Table */}
          <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Building className="w-5 h-5 text-blue-900 shrink-0" />
              การจัดสายการอนุมัติตามฝ่ายสังกัด (Division Routing Matrix)
            </h3>

            {loadingRouting ? (
              <div className="p-8 text-center text-slate-400">
                <div className="animate-spin inline-block w-6 h-6 border-2 border-blue-900 border-t-transparent rounded-full mb-1"></div>
                <p className="text-xs">กำลังโหลดข้อมูลฝ่ายและสิทธิ์...</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {routingData.divisions.map((div: any) => {
                  const deputy = routingData.approvers.find(
                    (a: any) => a.role === 'DEPUTY_DIRECTOR' && a.department_id === div.id
                  );
                  return (
                    <div key={div.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                        <div>
                          <h4 className="font-bold text-slate-900 text-sm">{div.name}</h4>
                          <p className="text-[11px] text-slate-500">รหัสฝ่าย: {div.code}</p>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-900 text-[11px] font-bold">
                          {div.departments?.length || 0} แผนก/งาน
                        </span>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[11px] font-bold text-slate-500">แผนกวิชา / งานในสังกัด:</span>
                        <div className="flex flex-wrap gap-1">
                          {(div.departments || []).map((dept: any) => (
                            <span key={dept.id} className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] text-slate-700 font-medium">
                              {dept.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* FLOATING BATCH ACTIONS BAR */}
      {/* ======================================================== */}
      {selectedIds.length > 0 && currentTab === 'inbox' && (
        <div className="fixed bottom-4 sm:bottom-6 inset-x-0 z-30 flex justify-center px-3 sm:px-4 animate-in slide-in-from-bottom-5">
          <div className="bg-slate-900 text-white p-3.5 sm:px-6 sm:py-3.5 rounded-xl sm:rounded-2xl shadow-2xl border border-slate-700 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 max-w-2xl w-full justify-between">
            <div className="flex items-center gap-3">
              <span className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-xs shrink-0">
                {selectedIds.length}
              </span>
              <div>
                <p className="text-xs font-bold">เลือก {selectedIds.length} โครงการ</p>
                <p className="text-[10px] sm:text-[11px] text-slate-400">อนุมัติหรือปฏิเสธพร้อมกัน</p>
              </div>
            </div>

            <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
              <button
                onClick={() => setSelectedIds([])}
                className="px-2 sm:px-3 py-1.5 rounded-lg sm:rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition text-center"
              >
                ยกเลิก
              </button>

              <button
                onClick={() => {
                  setBatchActionType('REJECT');
                  setComment('ไม่อนุมัติโครงการ');
                }}
                className="px-2.5 sm:px-3.5 py-1.5 rounded-lg sm:rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition flex items-center justify-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                <span>ไม่อนุมัติ</span>
              </button>

              <button
                onClick={() => {
                  setBatchActionType('APPROVE');
                  setComment('อนุมัติเห็นชอบตามเสนอ');
                }}
                className="px-3 sm:px-4 py-1.5 rounded-lg sm:rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md transition flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span className="truncate">อนุมัติ ({selectedIds.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* QUICK PREVIEW DRAWER MODAL */}
      {/* ======================================================== */}
      {previewProject && (
        <ProjectQuickPreviewModal
          project={previewProject.project}
          approvalStep={previewProject.step}
          readOnly={previewProject.readOnly}
          onClose={() => setPreviewProject(null)}
          onActionClick={
            previewProject.approvalId
              ? (act) => {
                  const item = inbox.find((i) => i.id === previewProject.approvalId);
                  if (item) {
                    setSelectedApproval(item);
                    setActionType(act);
                    setComment(getQuickComments(item.step_order, act)[0]);
                  }
                  setPreviewProject(null);
                }
              : undefined
          }
        />
      )}

      {/* ======================================================== */}
      {/* SINGLE ACTION MODAL */}
      {/* ======================================================== */}
      {actionType && selectedApproval && (
        <ModalPortal>
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[60] flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95">
              <div className="p-5 sm:p-6 pb-3 border-b border-slate-100 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                      actionType === 'APPROVE'
                        ? 'bg-emerald-100 text-emerald-700'
                        : actionType === 'REVISE'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {actionType === 'APPROVE' && <CheckCircle2 className="w-5 h-5" />}
                    {actionType === 'REVISE' && <RotateCcw className="w-5 h-5" />}
                    {actionType === 'REJECT' && <X className="w-5 h-5" />}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    {actionType === 'APPROVE' && 'ยืนยันการอนุมัติ / เห็นชอบโครงการ'}
                    {actionType === 'REVISE' && 'ส่งคำขอแก้ไขโครงการกลับผู้เสนอ'}
                    {actionType === 'REJECT' && 'ปฏิเสธ / ไม่อนุมัติโครงการ'}
                  </h3>
                </div>
                <button
                  onClick={() => {
                    setActionType(null);
                    setSelectedApproval(null);
                  }}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-4 flex-1 overflow-y-auto">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                  <p className="text-xs font-bold text-slate-800 truncate">
                    {selectedApproval.project?.title}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {getStepTitle(selectedApproval.step_order)} • งบประมาณ {Number(selectedApproval.project?.total_budget).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    ข้อคิดเห็น / คำสั่งการพิจารณา:
                  </label>

                  {/* Quick Preset Comment Chips */}
                  <div className="space-y-1 mb-2">
                    <span className="text-[11px] text-slate-500 font-semibold flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" /> ข้อความมาตรฐานด่วน (คลิกเลือก):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {getQuickComments(selectedApproval.step_order, actionType).map((text, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setComment(text)}
                          className={`text-[11px] px-2.5 py-1 rounded-full border transition text-left ${
                            comment === text
                              ? 'bg-blue-900 text-white border-blue-900'
                              : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                  </div>

                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="ระบุข้อคิดเห็นหรือคำสั่งการ..."
                    rows={3}
                    className="w-full text-xs p-3 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
                  />
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 p-4 sm:p-5 pt-3 border-t border-slate-100 bg-slate-50/80 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActionType(null);
                    setSelectedApproval(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-lg text-slate-600 hover:bg-slate-100 transition text-center"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleAction}
                  disabled={isProcessing}
                  className={`px-4 py-2 text-xs font-bold rounded-lg text-white shadow-xs transition disabled:opacity-50 flex items-center justify-center gap-1.5 ${
                    actionType === 'APPROVE'
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : actionType === 'REVISE'
                      ? 'bg-amber-600 hover:bg-amber-500'
                      : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {isProcessing ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>กำลังบันทึก...</span>
                    </>
                  ) : (
                    <span>ยืนยันบันทึกผล</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* ======================================================== */}
      {/* BATCH ACTION CONFIRMATION MODAL */}
      {/* ======================================================== */}
      {batchActionType && selectedIds.length > 0 && (
        <ModalPortal>
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[60] flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95">
              <div className="p-4 sm:p-6 pb-3 border-b border-slate-100 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    batchActionType === 'APPROVE' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                  }`}>
                    {batchActionType === 'APPROVE' ? <CheckCircle2 className="w-5 h-5" /> : <X className="w-5 h-5" />}
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                    {batchActionType === 'APPROVE' ? 'ยืนยันอนุมัติโครงการพร้อมกัน' : 'ยืนยันปฏิเสธโครงการพร้อมกัน'} ({selectedIds.length} รายการ)
                  </h3>
                </div>
                <button
                  onClick={() => setBatchActionType(null)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 sm:p-6 space-y-4 flex-1 overflow-y-auto">
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
                  <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>ท่านกำลังจะ{batchActionType === 'APPROVE' ? 'อนุมัติ' : 'ปฏิเสธ'}โครงการจำนวน {selectedIds.length} รายการพร้อมกัน</span>
                  </p>
                  <p className="text-[11px] text-amber-800">
                    ระบบจะส่งผลการพิจารณาและแจ้งเตือนไปยังผู้รับผิดชอบโครงการทุกรายโดยอัตโนมัติ
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    ข้อคิดเห็นร่วมสำหรับการดำเนินการกลุ่ม:
                  </label>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="ระบุข้อคิดเห็น..."
                    rows={2}
                    className="w-full text-xs p-3 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
                  />
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 p-4 sm:p-5 pt-3 border-t border-slate-100 bg-slate-50/80 shrink-0">
                <button
                  type="button"
                  onClick={() => setBatchActionType(null)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg text-slate-600 hover:bg-slate-100 transition text-center"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleBatchAction}
                  disabled={isProcessing}
                  className={`px-5 py-2 text-xs font-bold rounded-lg text-white shadow-xs transition disabled:opacity-50 flex items-center justify-center gap-1.5 ${
                    batchActionType === 'APPROVE'
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {isProcessing ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>กำลังดำเนินการ...</span>
                    </>
                  ) : (
                    <span>ยืนยันดำเนินการ ({selectedIds.length} รายการ)</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Post-Approval Execution Dates (Multiple Dates / Ranges) Modal in Tracking Tab */}
      {showExecutionModal && executionModalProject && (
        <ModalPortal>
          <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150">
              {/* Modal Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-gradient-to-r from-indigo-900 to-blue-900 text-white shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-white/10 text-white shrink-0">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold">
                      ๒. อนุญาตดำเนินโครงการ - กำหนดวันดำเนินงาน
                    </h3>
                    <p className="text-xs text-blue-100/90">
                      ระบุวันที่สำหรับการดำเนินโครงการ (รองรับหลายวัน/หลายช่วง) ข้อมูลจะถูกนำไปเพิ่มลงในปฏิทินของระบบโดยอัตโนมัติ
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowExecutionModal(false)}
                  className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-lg transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-4 flex-1 overflow-y-auto">
                <div className="bg-blue-50 border border-blue-200 p-3.5 rounded-xl flex items-start gap-2.5 text-xs text-blue-950">
                  <PlayCircle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">โครงการ: </span>
                    <span>{executionModalProject.title}</span>
                    {executionModalProject.project_code && (
                      <span className="ml-2 font-mono font-bold text-blue-900 bg-white px-2 py-0.5 rounded border border-blue-200">
                        {executionModalProject.project_code}
                      </span>
                    )}
                  </div>
                </div>

                {/* Project Type Dropdown */}
                <div className="p-3.5 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-xl space-y-2">
                  <label className="block text-xs font-bold text-blue-950">
                    ประเภทโครงการ / กิจกรรม (Project & Activity Type):
                  </label>
                  <select
                    value={modalProjectType}
                    onChange={(e) => setModalProjectType(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-bold bg-white border border-blue-300 rounded-lg outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 text-slate-800"
                  >
                    <option value="GENERAL">📌 โครงการ/กิจกรรมทั่วไปภายใน (ไม่ต้องลงทะเบียน)</option>
                    <option value="REGISTRATION_AND_CERTIFICATE">🏅 กิจกรรม/อบรม/สัมมนา ที่ต้องลงทะเบียนและรับใบประกาศนียบัตร</option>
                    <option value="REGISTRATION_ONLY">📝 กิจกรรมที่เปิดลงทะเบียนเข้าร่วมอย่างเดียว</option>
                  </select>
                  <p className="text-[11px] text-blue-800/80">
                    {modalProjectType === 'REGISTRATION_AND_CERTIFICATE'
                      ? 'ระบบจะสร้างลิงก์รับสมัคร + QR Code และเปิดระบบออกแบบและออกเกียรติบัตร (Studio) ให้ในหน้ารายละเอียดโครงการ'
                      : modalProjectType === 'REGISTRATION_ONLY'
                      ? 'ระบบจะเปิดฟอร์มลงทะเบียนเข้าร่วมโครงการ พร้อม QR Code ให้นับจำนวนและเช็คอินผู้เข้าร่วม'
                      : 'โครงการทั่วไป ดำเนินการตามปกติโดยไม่ต้องเปิดระบบลงทะเบียนบุคคลภายนอก'}
                  </p>
                </div>

                {/* Conditional Registration Dates & Capacity (If Registration is selected) */}
                {modalProjectType !== 'GENERAL' && (
                  <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                      <Clock className="w-4 h-4 text-amber-600" />
                      <span>กำหนดระยะเวลาเปิด-ปิดรับลงทะเบียน & จำนวนผู้เข้าร่วม</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          วัน-เวลา เริ่มเปิดรับลงทะเบียน:
                        </label>
                        <input
                          type="datetime-local"
                          value={modalRegStartAt}
                          onChange={(e) => setModalRegStartAt(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-amber-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          วัน-เวลา ปิดรับลงทะเบียน:
                        </label>
                        <input
                          type="datetime-local"
                          value={modalRegEndAt}
                          onChange={(e) => setModalRegEndAt(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-amber-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        จำนวนผู้เข้าร่วมสูงสุด (คน) (เว้นว่างหากไม่จำกัด):
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="เช่น 100"
                        value={modalMaxParticipants}
                        onChange={(e) => setModalMaxParticipants(e.target.value)}
                        className="w-full max-w-xs px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-amber-600"
                      />
                    </div>
                  </div>
                )}

                {/* Multiple Execution Dates Input List */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-indigo-600" />
                      <span>วันที่ดำเนินโครงการ (Execution Dates):</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setExecutionDateItems((prev) => [
                          ...prev,
                          {
                            start_date: new Date().toISOString().split('T')[0],
                            end_date: new Date().toISOString().split('T')[0],
                            title: `ดำเนินโครงการ (ช่วงที่ ${prev.length + 1})`,
                            location: '',
                          },
                        ]);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-lg border border-indigo-200 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>เพิ่มช่วงวันดำเนินงาน</span>
                    </button>
                  </div>

                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {executionDateItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5 relative group hover:border-indigo-300 transition"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-indigo-900 flex items-center gap-1">
                            <span>ช่วงที่ {idx + 1}</span>
                          </span>
                          {executionDateItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setExecutionDateItems((prev) => prev.filter((_, i) => i !== idx));
                              }}
                              className="text-slate-400 hover:text-rose-600 p-1 rounded hover:bg-rose-50 transition"
                              title="ลบช่วงนี้"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              วันเริ่มต้น: <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="date"
                              required
                              value={item.start_date}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExecutionDateItems((prev) =>
                                  prev.map((d, i) =>
                                    i === idx
                                      ? {
                                          ...d,
                                          start_date: val,
                                          end_date: d.end_date < val ? val : d.end_date,
                                        }
                                      : d
                                  )
                                );
                              }}
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              วันสิ้นสุด: <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="date"
                              required
                              min={item.start_date}
                              value={item.end_date}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExecutionDateItems((prev) =>
                                  prev.map((d, i) => (i === idx ? { ...d, end_date: val } : d))
                                );
                              }}
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              ชื่อกิจกรรม / รายละเอียดช่วงนี้ (แสดงในปฏิทิน):
                            </label>
                            <input
                              type="text"
                              value={item.title}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExecutionDateItems((prev) =>
                                  prev.map((d, i) => (i === idx ? { ...d, title: val } : d))
                                );
                              }}
                              placeholder="เช่น จัดอบรมเชิงปฏิบัติการ, จัดกิจกรรมภาคสนาม"
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              สถานที่ดำเนินงาน:
                            </label>
                            <input
                              type="text"
                              value={item.location}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExecutionDateItems((prev) =>
                                  prev.map((d, i) => (i === idx ? { ...d, location: val } : d))
                                );
                              }}
                              placeholder="เช่น หอประชุมวิทยาลัย, ห้องประชุม 1"
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Additional Notes */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    หมายเหตุ / ข้อความเพิ่มเติมจากงานแผนงาน:
                  </label>
                  <textarea
                    rows={2}
                    value={executionNote}
                    onChange={(e) => setExecutionNote(e.target.value)}
                    placeholder="ระบุข้อกำหนด เงื่อนไข หรือข้อความแจ้งเตือนถึงผู้รับผิดชอบโครงการ..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowExecutionModal(false)}
                  disabled={savingExecution}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setSavingExecution(true);
                    try {
                      const res = await fetch(`/api/v1/projects/${executionModalProject.id}/execution-status`, {
                        method: 'PATCH',
                        headers: {
                          'Content-Type': 'application/json',
                          Authorization: `Bearer ${token}`,
                        },
                        body: JSON.stringify({
                          execution_status: pendingTargetStatus,
                          execution_dates: executionDateItems,
                          note: executionNote.trim() || undefined,
                          project_type: modalProjectType,
                          registration_config: {
                            start_at: modalRegStartAt || null,
                            end_at: modalRegEndAt || null,
                            max_participants: modalMaxParticipants ? Number(modalMaxParticipants) : null,
                            is_active: true,
                          },
                        }),
                      });

                      const data = await res.json();
                      if (!data.success) throw new Error(data.message);

                      setShowExecutionModal(false);
                      setMsg({ type: 'success', text: data.message || 'บันทึกวันดำเนินโครงการและซิงค์เข้าปฏิทินเรียบร้อยแล้ว' });
                      fetchTracking();
                    } catch (err: any) {
                      setMsg({ type: 'error', text: err.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล' });
                    } finally {
                      setSavingExecution(false);
                    }
                  }}
                  disabled={savingExecution}
                  className="px-5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
                >
                  <Calendar className="w-4 h-4" />
                  <span>{savingExecution ? 'กำลังบันทึกและนำเข้าปฏิทิน...' : 'บันทึกสถานะ & เพิ่มลงปฏิทิน'}</span>
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
