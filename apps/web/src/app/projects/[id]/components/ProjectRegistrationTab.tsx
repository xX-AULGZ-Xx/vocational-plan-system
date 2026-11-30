'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  Award,
  Settings,
  Plus,
  Search,
  Filter,
  CheckCircle,
  Clock,
  QrCode,
  Copy,
  ExternalLink,
  Download,
  Trash2,
  Edit2,
  FileSpreadsheet,
  Upload,
  RefreshCw,
  Sparkles,
  ChevronRight,
  Eye,
  CheckCheck,
  UserCheck,
  AlertCircle,
  X,
  Palette,
  Image as ImageIcon,
  Move,
  Type,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  Underline,
  RotateCcw,
  Sliders,
  Check,
  MousePointer,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { showAlert } from '@/lib/sweetalert';
import { parseJsonResponse } from '@/lib/api-client';
import CertificateRenderer, {
  CertificateConfig,
  CertificateAttendeeData,
  BlockStyle,
  FONT_FAMILIES,
  DEFAULT_NAME_BLOCK,
  DEFAULT_COURSE_BLOCK,
  DEFAULT_CERT_NO_BLOCK,
} from '@/components/certificate/CertificateRenderer';

interface ProjectRegistrationTabProps {
  project: any;
  token: string | null;
  onRefresh: () => void;
  currentUser: any;
}

export default function ProjectRegistrationTab({
  project,
  token,
  onRefresh,
  currentUser,
}: ProjectRegistrationTabProps) {
  const [subTab, setSubTab] = useState<'attendees' | 'certificate' | 'settings'>('attendees');

  // Parse Dynamic Data
  const dynamicData = (() => {
    if (!project?.dynamic_data) return {};
    if (typeof project.dynamic_data === 'object') return project.dynamic_data;
    try {
      return JSON.parse(project.dynamic_data);
    } catch {
      return {};
    }
  })();

  const projectType = dynamicData.project_type || 'GENERAL';
  const regConfig = dynamicData.registration_config || {};
  const certConfig = dynamicData.certificate_config || {};

  // Attendees list state
  const [attendees, setAttendees] = useState<any[]>([]);
  const [stats, setStats] = useState({ total: 0, registered: 0, checked_in: 0, passed: 0 });
  const [loadingAttendees, setLoadingAttendees] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // QR Modal
  const [showQrModal, setShowQrModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Add/Edit Attendee Modal
  const [showAttendeeModal, setShowAttendeeModal] = useState(false);
  const [editingAttendee, setEditingAttendee] = useState<any>(null);
  const [attendeeForm, setAttendeeForm] = useState({
    title_name: '',
    full_name: '',
    position: '',
    organization: '',
    email: '',
    phone: '',
    citizen_id: '',
    status: 'registered',
    certificate_no: '',
  });
  const [savingAttendee, setSavingAttendee] = useState(false);

  // Batch Import Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);

  // Preview Certificate Modal
  const [previewAttendee, setPreviewAttendee] = useState<any>(null);

  // Certificate Studio State
  const [selectedStudioBlock, setSelectedStudioBlock] = useState<'name' | 'course' | 'cert_no'>('name');
  const [studioConfig, setStudioConfig] = useState<CertificateConfig>({
    background_image: certConfig.background_image || null,
    course_name: certConfig.course_name || project?.title || '',
    certificate_no_prefix: certConfig.certificate_no_prefix || `CERT-${project?.fiscal_year || 2569}-${project?.id || ''}`,
    name_block: certConfig.name_block || DEFAULT_NAME_BLOCK,
    course_block: certConfig.course_block || DEFAULT_COURSE_BLOCK,
    cert_no_block: certConfig.cert_no_block || DEFAULT_CERT_NO_BLOCK,
  });
  const [savingCertConfig, setSavingCertConfig] = useState(false);
  const [uploadingBg, setUploadingBg] = useState(false);
  const bgFileInputRef = useRef<HTMLInputElement>(null);

  // Sync studioConfig when project dynamic_data updates
  useEffect(() => {
    if (project?.dynamic_data) {
      const parsed = typeof project.dynamic_data === 'object' ? project.dynamic_data : JSON.parse(project.dynamic_data || '{}');
      const cfg = parsed.certificate_config || {};
      setStudioConfig((prev) => ({
        ...prev,
        background_image: cfg.background_image !== undefined ? cfg.background_image : prev.background_image,
        course_name: cfg.course_name || project?.title || prev.course_name,
        certificate_no_prefix: cfg.certificate_no_prefix || prev.certificate_no_prefix,
        name_block: cfg.name_block || prev.name_block || DEFAULT_NAME_BLOCK,
        course_block: cfg.course_block || prev.course_block || DEFAULT_COURSE_BLOCK,
        cert_no_block: cfg.cert_no_block || prev.cert_no_block || DEFAULT_CERT_NO_BLOCK,
      }));
    }
  }, [project?.id, project?.dynamic_data]);

  // Settings tab form state
  const [settingsForm, setSettingsForm] = useState({
    project_type: projectType,
    is_active: regConfig.is_active !== false,
    start_at: regConfig.start_at || '',
    end_at: regConfig.end_at || '',
    max_participants: regConfig.max_participants || '',
    require_phone: regConfig.require_phone ?? true,
    require_org: regConfig.require_org ?? true,
    require_email: regConfig.require_email ?? false,
  });
  const [savingSettings, setSavingSettings] = useState(false);

  // Public URL
  const publicBaseUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const publicRegUrl = `${publicBaseUrl}/projects/${project?.id}/register`;
  const publicCertUrl = `${publicBaseUrl}/projects/${project?.id}/certificates`;

  useEffect(() => {
    fetchAttendees();
  }, [project?.id, statusFilter]);

  const fetchAttendees = async () => {
    if (!project?.id) return;
    setLoadingAttendees(true);
    try {
      const q = searchQuery ? `&search=${encodeURIComponent(searchQuery)}` : '';
      const st = statusFilter !== 'all' ? `&status=${statusFilter}` : '';
      const res = await fetch(`/api/v1/projects/${project.id}/attendees?page=1&limit=200${q}${st}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (data.success) {
        setAttendees(data.data.attendees || []);
        if (data.data.stats) {
          setStats(data.data.stats);
        }
      }
    } catch (e) {
      console.error('Fetch attendees error:', e);
    } finally {
      setLoadingAttendees(false);
    }
  };

  const regQrRef = useRef<SVGSVGElement | null>(null);

  const handleCopyLink = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleDownloadRegQR = () => {
    if (!regQrRef.current) return;
    const svgElement = regQrRef.current;
    const svgString = new XMLSerializer().serializeToString(svgElement);
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const URL = window.URL || window.webkitURL || window;
    const blobURL = URL.createObjectURL(svgBlob);

    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 1200;
      const context = canvas.getContext('2d');
      if (context) {
        context.fillStyle = '#FFFFFF';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 100, 100, 1000, 1000);
        const png = canvas.toDataURL('image/png');
        const downloadLink = document.createElement('a');
        downloadLink.download = `QRCode-Register-${project?.project_code || project?.id || 'Project'}.png`;
        downloadLink.href = png;
        downloadLink.click();
        URL.revokeObjectURL(blobURL);
        showAlert.success('ดาวน์โหลดสำเร็จ', 'บันทึกรูปภาพ QR Code สำหรับลงทะเบียนเรียบร้อยแล้ว');
      }
    };
    image.src = blobURL;
  };

  // Check-in toggle
  const handleToggleCheckIn = async (attendee: any) => {
    const nextStatus = attendee.status === 'checked_in' ? 'registered' : 'checked_in';
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/attendees/${attendee.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (data.success) {
        fetchAttendees();
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Pass / Certificate toggle
  const handleTogglePass = async (attendee: any) => {
    const nextStatus = attendee.status === 'passed' ? 'checked_in' : 'passed';
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/attendees/${attendee.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (data.success) {
        fetchAttendees();
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Batch Status Update
  const handleBatchStatus = async (status: 'checked_in' | 'passed' | 'registered') => {
    if (selectedIds.length === 0) return;
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/attendees/batch-status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          attendee_ids: selectedIds,
          status,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSelectedIds([]);
        fetchAttendees();
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Save single attendee
  const handleSaveAttendee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attendeeForm.full_name.trim()) return;
    setSavingAttendee(true);
    try {
      if (editingAttendee) {
        // update
        const res = await fetch(`/api/v1/projects/${project.id}/attendees/${editingAttendee.id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(attendeeForm),
        });
        const data = await res.json();
        if (data.success) {
          setShowAttendeeModal(false);
          fetchAttendees();
        }
      } else {
        // create
        const res = await fetch(`/api/v1/projects/${project.id}/attendees`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ attendee: attendeeForm }),
        });
        const data = await res.json();
        if (data.success) {
          setShowAttendeeModal(false);
          fetchAttendees();
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setSavingAttendee(false);
    }
  };

  // Delete single attendee
  const handleDeleteAttendee = async (id: string) => {
    const confirmed = await showAlert.confirm('ต้องการลบข้อมูลผู้เข้าร่วมท่านนี้ใช่หรือไม่?');
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/attendees/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (data.success) {
        fetchAttendees();
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Batch Import parse
  const handleBatchImport = async () => {
    if (!importText.trim()) return;
    setImporting(true);
    try {
      const lines = importText.split('\n').map((l) => l.trim()).filter(Boolean);
      const parsedAttendees: any[] = [];

      lines.forEach((line) => {
        // Support Tab separated or Comma separated
        const parts = line.includes('\t') ? line.split('\t') : line.split(',');
        if (parts.length > 0 && parts[0].trim()) {
          parsedAttendees.push({
            full_name: parts[0].trim(),
            position: parts[1]?.trim() || '',
            organization: parts[2]?.trim() || '',
            phone: parts[3]?.trim() || '',
            email: parts[4]?.trim() || '',
            status: 'registered',
          });
        }
      });

      if (parsedAttendees.length > 0) {
        const res = await fetch(`/api/v1/projects/${project.id}/attendees`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ attendees: parsedAttendees }),
        });
        const data = await res.json();
        if (data.success) {
          setShowImportModal(false);
          setImportText('');
          fetchAttendees();
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setImporting(false);
    }
  };

  // Export CSV
  const handleExportCSV = () => {
    if (attendees.length === 0) return;
    const headers = ['ลำดับ', 'คำนำหน้า', 'ชื่อ-นามสกุล', 'ตำแหน่ง', 'หน่วยงาน/สถานศึกษา', 'เบอร์โทรศัพท์', 'อีเมล', 'สถานะ', 'เวลาเช็คอิน', 'เลขที่เกียรติบัตร'];
    const escapeCsv = (str: any) => {
      if (str === null || str === undefined) return '""';
      const s = String(str).replace(/"/g, '""');
      return `"${s}"`;
    };

    const rows = attendees.map((a, i) => [
      i + 1,
      escapeCsv(a.title_name || ''),
      escapeCsv(a.full_name || ''),
      escapeCsv(a.position || ''),
      escapeCsv(a.organization || ''),
      escapeCsv(a.phone || ''),
      escapeCsv(a.email || ''),
      escapeCsv(a.status === 'passed' ? 'ผ่าน/ได้รับเกียรติบัตร' : a.status === 'checked_in' ? 'เช็คอินแล้ว' : 'ลงทะเบียนแล้ว'),
      escapeCsv(a.checked_in_at ? new Date(a.checked_in_at).toLocaleString('th-TH') : '-'),
      escapeCsv(a.certificate_no || '-'),
    ]);

    const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `รายชื่อผู้ลงทะเบียน_${project?.title || 'โครงการ'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Upload Custom Background Image
  const handleUploadBg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingBg(true);
    try {
      const formData = new FormData();
      formData.append('background_file', file);

      const res = await fetch(`/api/v1/projects/${project.id}/certificate/upload-bg`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      const data = await parseJsonResponse(res, 'เกิดข้อผิดพลาดในการอัปโหลดภาพพื้นหลัง');
      if (data.success && data.data?.background_image) {
        setStudioConfig((prev) => ({
          ...prev,
          background_image: data.data.background_image,
        }));
        onRefresh();
        showAlert.success('สำเร็จ', 'อัปโหลดภาพพื้นหลังเกียรติบัตรเรียบร้อยแล้ว');
      } else {
        showAlert.error('อัปโหลดไม่สำเร็จ', data.message || 'ไม่สามารถอัปโหลดภาพพื้นหลังได้');
      }
    } catch (err: any) {
      console.error(err);
      showAlert.error('เกิดข้อผิดพลาด', err.message || 'เกิดข้อผิดพลาดในการอัปโหลดภาพพื้นหลัง');
    } finally {
      setUploadingBg(false);
    }
  };

  // Update block config
  const handleBlockChange = (
    blockKey: 'name' | 'course' | 'cert_no',
    updated: BlockStyle
  ) => {
    setStudioConfig((prev) => ({
      ...prev,
      [`${blockKey}_block`]: updated,
    }));
  };

  const handleResetBlock = (blockKey: 'name' | 'course' | 'cert_no') => {
    const defaultBlock =
      blockKey === 'name'
        ? DEFAULT_NAME_BLOCK
        : blockKey === 'course'
        ? DEFAULT_COURSE_BLOCK
        : DEFAULT_CERT_NO_BLOCK;
    setStudioConfig((prev) => ({
      ...prev,
      [`${blockKey}_block`]: defaultBlock,
    }));
  };

  // Save Certificate Studio Config
  const handleSaveCertConfig = async () => {
    setSavingCertConfig(true);
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/registration-settings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          certificate_config: studioConfig,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showAlert.toast('บันทึกรูปแบบเกียรติบัตรเรียบร้อยแล้ว', 'success');
        onRefresh();
      } else {
        showAlert.toast(data.message || 'บันทึกการตั้งค่าไม่สำเร็จ', 'error');
      }
    } catch (e) {
      console.error(e);
      showAlert.toast('เกิดข้อผิดพลาดในการบันทึก', 'error');
    } finally {
      setSavingCertConfig(false);
    }
  };

  // Save Registration Settings
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/registration-settings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          project_type: settingsForm.project_type,
          registration_config: {
            is_active: settingsForm.is_active,
            start_at: settingsForm.start_at || null,
            end_at: settingsForm.end_at || null,
            max_participants: settingsForm.max_participants ? Number(settingsForm.max_participants) : null,
            require_phone: settingsForm.require_phone,
            require_org: settingsForm.require_org,
            require_email: settingsForm.require_email,
          },
        }),
      });
      const data = await res.json();
      if (data.success) {
        showAlert.toast('บันทึกการตั้งค่าโครงการเรียบร้อยแล้ว', 'success');
        onRefresh();
      } else {
        showAlert.toast(data.message || 'บันทึกการตั้งค่าไม่สำเร็จ', 'error');
      }
    } catch (e) {
      console.error(e);
      showAlert.toast('เกิดข้อผิดพลาดในการบันทึก', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Quick Links */}
      <div className="bg-theme-gradient rounded-theme p-5 sm:p-6 text-white shadow-lg relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-10 -translate-y-10 w-64 h-64 bg-white/10 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-0.5 rounded-full text-xs font-bold bg-amber-400 text-amber-950">
                {projectType === 'REGISTRATION_AND_CERTIFICATE'
                  ? '🏅 มีระบบลงทะเบียน & ออกเกียรติบัตร'
                  : projectType === 'REGISTRATION_ONLY'
                  ? '📝 มีระบบลงทะเบียนเข้าร่วม'
                  : '📌 โครงการทั่วไป'}
              </span>
              {regConfig.is_active !== false ? (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  เปิดรับลงทะเบียน
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                  ปิดรับลงทะเบียน
                </span>
              )}
            </div>

            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              ระบบจัดการการลงทะเบียน & ออกเกียรติบัตร
            </h2>
            <p className="text-xs sm:text-sm text-white/80 max-w-2xl">
              โครงการ: &ldquo;{project?.title}&rdquo;
            </p>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={() => setShowQrModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-white/20 border border-white/20 text-white rounded-theme text-xs font-bold transition shadow-xs"
            >
              <QrCode className="w-4 h-4 text-amber-300" />
              <span>QR Code รับสมัคร</span>
            </button>

            <button
              onClick={() => handleCopyLink(publicRegUrl)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-white/20 border border-white/20 text-white rounded-theme text-xs font-bold transition shadow-xs"
            >
              <Copy className="w-4 h-4 text-blue-200" />
              <span>{copiedLink ? 'คัดลอกแล้ว!' : 'คัดลอกลิงก์รับสมัคร'}</span>
            </button>

            <a
              href={publicRegUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-theme text-xs font-extrabold transition shadow-md"
            >
              <ExternalLink className="w-4 h-4" />
              <span>เปิดหน้ารับสมัครจริง</span>
            </a>
          </div>
        </div>

        {/* Metrics Counter Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-white/10">
          <div className="bg-white/10 backdrop-blur-xs rounded-theme p-3 border border-white/15">
            <div className="text-[11px] text-white/80">ผู้ลงทะเบียนทั้งหมด</div>
            <div className="text-2xl font-black text-white mt-0.5">{stats.total} <span className="text-xs font-normal text-white/80">คน</span></div>
            {regConfig.max_participants && (
              <div className="text-[10px] text-white/70 mt-0.5">จำกัด {regConfig.max_participants} คน</div>
            )}
          </div>

          <div className="bg-white/10 backdrop-blur-xs rounded-theme p-3 border border-white/15">
            <div className="text-[11px] text-emerald-200">เช็คอินหน้างานแล้ว</div>
            <div className="text-2xl font-black text-emerald-300 mt-0.5">{stats.checked_in} <span className="text-xs font-normal text-emerald-200/80">คน</span></div>
            <div className="text-[10px] text-emerald-300 mt-0.5">
              {stats.total > 0 ? `${Math.round((stats.checked_in / stats.total) * 100)}% ของผู้ลงทะเบียน` : '-'}
            </div>
          </div>

          <div className="bg-white/10 backdrop-blur-xs rounded-theme p-3 border border-white/15">
            <div className="text-[11px] text-amber-200">ผ่าน/รับเกียรติบัตรแล้ว</div>
            <div className="text-2xl font-black text-amber-300 mt-0.5">{stats.passed} <span className="text-xs font-normal text-amber-200/80">คน</span></div>
            <div className="text-[10px] text-amber-300 mt-0.5">พร้อมดาวน์โหลดเกียรติบัตร</div>
          </div>

          <div className="bg-white/10 backdrop-blur-xs rounded-theme p-3 border border-white/15">
            <div className="text-[11px] text-sky-200">ที่นั่งว่างคงเหลือ</div>
            <div className="text-2xl font-black text-sky-300 mt-0.5">
              {regConfig.max_participants
                ? Math.max(0, Number(regConfig.max_participants) - stats.total)
                : '∞'} <span className="text-xs font-normal text-sky-200/80">ที่นั่ง</span>
            </div>
            <div className="text-[10px] text-sky-300 mt-0.5">
              {regConfig.max_participants ? 'ตามจำนวนรับสมัคร' : 'ไม่จำกัดจำนวน'}
            </div>
          </div>
        </div>
      </div>

      {/* Sub-Tabs Nav */}
      <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto pb-px">
        <button
          onClick={() => setSubTab('attendees')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap rounded-t-theme transition ${
            subTab === 'attendees'
              ? 'border-theme-primary text-theme-primary bg-theme-primary-light'
              : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>รายชื่อผู้ลงทะเบียน ({stats.total})</span>
        </button>

        <button
          onClick={() => setSubTab('certificate')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap rounded-t-theme transition ${
            subTab === 'certificate'
              ? 'border-theme-primary text-theme-primary bg-theme-primary-light'
              : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Award className="w-4 h-4 text-amber-600" />
          <span>ออกแบบใบประกาศนียบัตร (Studio)</span>
        </button>

        <button
          onClick={() => setSubTab('settings')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap rounded-t-theme transition ${
            subTab === 'settings'
              ? 'border-theme-primary text-theme-primary bg-theme-primary-light'
              : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span>ตั้งค่าการลงทะเบียน & เงื่อนไข</span>
        </button>
      </div>

      {/* ========================================================
          SUB-TAB 1: ATTENDEE MANAGEMENT
      ======================================================== */}
      {subTab === 'attendees' && (
        <div className="space-y-4">
          {/* Action Toolbar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-4 rounded-theme border border-slate-200 shadow-xs">
            {/* Search & Filter */}
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchAttendees()}
                  placeholder="ค้นหาชื่อ, เบอร์โทร, สังกัด, เลขที่เกียรติบัตร..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-theme outline-none focus:border-theme-primary focus:bg-white transition"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-theme outline-none font-medium text-slate-700 focus:border-theme-primary"
              >
                <option value="all">ทุกสถานะ ({stats.total})</option>
                <option value="registered">ลงทะเบียนแล้ว ({stats.registered})</option>
                <option value="checked_in">เช็คอินแล้ว ({stats.checked_in})</option>
                <option value="passed">ผ่านการอบรม/ได้เกียรติบัตร ({stats.passed})</option>
              </select>

              <button
                onClick={fetchAttendees}
                disabled={loadingAttendees}
                className="p-2 text-slate-600 hover:text-theme-primary hover:bg-theme-primary-light rounded-theme transition"
                title="รีเฟรชข้อมูล"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingAttendees ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Buttons */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  setEditingAttendee(null);
                  setAttendeeForm({
                    title_name: '',
                    full_name: '',
                    position: '',
                    organization: '',
                    email: '',
                    phone: '',
                    citizen_id: '',
                    status: 'registered',
                    certificate_no: '',
                  });
                  setShowAttendeeModal(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-theme-primary hover:bg-theme-primary-hover text-white rounded-theme text-xs font-bold shadow-xs transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>เพิ่มผู้เข้าร่วม</span>
              </button>

              <button
                onClick={() => setShowImportModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-theme text-xs font-bold border border-slate-200 transition"
              >
                <Upload className="w-3.5 h-3.5 text-slate-500" />
                <span>นำเข้ารายชื่อ</span>
              </button>

              <button
                onClick={handleExportCSV}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-theme text-xs font-bold border border-emerald-200 transition"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>ส่งออก CSV</span>
              </button>
            </div>
          </div>

          {/* Batch Actions Bar (When items selected) */}
          {selectedIds.length > 0 && (
            <div className="flex items-center justify-between p-3 bg-theme-primary-light border border-theme-primary/30 rounded-theme text-xs text-theme-primary">
              <div className="flex items-center gap-2">
                <span className="font-bold">เลือกแล้ว {selectedIds.length} รายการ:</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleBatchStatus('checked_in')}
                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-theme font-bold transition flex items-center gap-1 shadow-2xs"
                >
                  <CheckCircle className="w-3 h-3" />
                  <span>เช็คอินที่เลือก</span>
                </button>
                <button
                  onClick={() => handleBatchStatus('passed')}
                  className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-theme font-bold transition flex items-center gap-1 shadow-2xs"
                >
                  <Award className="w-3 h-3" />
                  <span>ออกเกียรติบัตรที่เลือก</span>
                </button>
                <button
                  onClick={() => setSelectedIds([])}
                  className="px-2.5 py-1 bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-theme transition"
                >
                  ยกเลิก
                </button>
              </div>
            </div>
          )}

          {/* Attendees Table */}
          <div className="bg-white rounded-theme border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="p-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={attendees.length > 0 && selectedIds.length === attendees.length}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(attendees.map((a) => a.id));
                          } else {
                            setSelectedIds([]);
                          }
                        }}
                        className="rounded"
                      />
                    </th>
                    <th className="p-3 w-12 text-center">ลำดับ</th>
                    <th className="p-3">ชื่อ-นามสกุล</th>
                    <th className="p-3">ตำแหน่ง / สังกัด</th>
                    <th className="p-3">เบอร์โทรศัพท์</th>
                    <th className="p-3 text-center">การเช็คอิน</th>
                    <th className="p-3 text-center">เกียรติบัตร</th>
                    <th className="p-3 text-center">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attendees.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400">
                        {loadingAttendees ? 'กำลังโหลดข้อมูล...' : 'ยังไม่มีรายชื่อผู้ลงทะเบียน'}
                      </td>
                    </tr>
                  ) : (
                    attendees.map((att, idx) => {
                      const isChecked = selectedIds.includes(att.id);
                      const isPassed = att.status === 'passed';
                      const isCheckedIn = att.status === 'checked_in' || isPassed;

                      return (
                        <tr
                          key={att.id}
                          className={`hover:bg-slate-50/80 transition ${
                            isChecked ? 'bg-theme-primary-light' : ''
                          }`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedIds((prev) => [...prev, att.id]);
                                } else {
                                  setSelectedIds((prev) => prev.filter((i) => i !== att.id));
                                }
                              }}
                              className="rounded text-theme-primary"
                            />
                          </td>
                          <td className="p-3 text-center font-mono text-slate-400">{idx + 1}</td>
                          <td className="p-3">
                            <div className="font-bold text-slate-900">
                              {att.title_name} {att.full_name}
                            </div>
                            {att.email && <div className="text-[11px] text-slate-400">{att.email}</div>}
                          </td>
                          <td className="p-3">
                            <div className="text-slate-800">{att.organization || '-'}</div>
                            {att.position && (
                              <div className="text-[11px] text-slate-500">{att.position}</div>
                            )}
                          </td>
                          <td className="p-3 font-mono text-slate-600">{att.phone || '-'}</td>
                          <td className="p-3 text-center">
                            <button
                              onClick={() => handleToggleCheckIn(att)}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition inline-flex items-center gap-1 ${
                                isCheckedIn
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              <CheckCircle className="w-3 h-3" />
                              <span>{isCheckedIn ? 'เช็คอินแล้ว' : 'ยังไม่เช็คอิน'}</span>
                            </button>
                          </td>
                          <td className="p-3 text-center">
                            {isPassed ? (
                              <div className="flex flex-col items-center gap-1">
                                <button
                                  onClick={() => handleTogglePass(att)}
                                  className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 hover:bg-amber-200 transition inline-flex items-center gap-1"
                                >
                                  <Award className="w-3 h-3 text-amber-700" />
                                  <span>ผ่านการอบรม</span>
                                </button>
                                {att.certificate_no && (
                                  <span className="text-[10px] font-mono text-slate-500">
                                    {att.certificate_no}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <button
                                onClick={() => handleTogglePass(att)}
                                className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500 hover:bg-amber-50 hover:text-amber-800 transition"
                              >
                                กดให้ออกเกียรติบัตร
                              </button>
                            )}
                          </td>
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              {isPassed && (
                                <button
                                  onClick={() => setPreviewAttendee(att)}
                                  className="p-1.5 text-theme-primary hover:bg-theme-primary-light rounded-theme transition"
                                  title="ดูและพิมพ์เกียรติบัตร"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  setEditingAttendee(att);
                                  setAttendeeForm({
                                    title_name: att.title_name || '',
                                    full_name: att.full_name || '',
                                    position: att.position || '',
                                    organization: att.organization || '',
                                    email: att.email || '',
                                    phone: att.phone || '',
                                    citizen_id: att.citizen_id || '',
                                    status: att.status || 'registered',
                                    certificate_no: att.certificate_no || '',
                                  });
                                  setShowAttendeeModal(true);
                                }}
                                className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-theme transition"
                                title="แก้ไข"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteAttendee(att.id)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-theme transition"
                                title="ลบ"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB 2: CERTIFICATE STUDIO & DESIGNER (DRAGGABLE BLOCKS)
      ======================================================== */}
      {subTab === 'certificate' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Controls & Customizer Panel (Left 5 cols) */}
          <div className="lg:col-span-5 space-y-4 bg-white p-5 rounded-theme border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-theme bg-theme-primary-light text-theme-primary flex items-center justify-center">
                  <Palette className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    สตูดิโอออกแบบใบประกาศนียบัตร
                  </h3>
                  <p className="text-[10px] text-slate-500">
                    ปรับแต่งและลากวางตำแหน่งบล็อกข้อความได้อย่างอิสระ
                  </p>
                </div>
              </div>
              <button
                onClick={handleSaveCertConfig}
                disabled={savingCertConfig}
                className="px-4 py-2 bg-theme-primary hover:bg-theme-primary-hover text-white text-xs font-bold rounded-theme shadow-xs transition active:scale-95 flex items-center gap-1.5"
              >
                {savingCertConfig ? 'กำลังบันทึก...' : '💾 บันทึกรูปแบบ'}
              </button>
            </div>

            {/* Block Selector Tabs */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                เลือกบล็อกข้อความที่ต้องการปรับแต่ง:
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-theme">
                <button
                  type="button"
                  onClick={() => setSelectedStudioBlock('name')}
                  className={`py-2 px-2 rounded-theme text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                    selectedStudioBlock === 'name'
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span>ชื่อ-นามสกุล</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedStudioBlock('course')}
                  className={`py-2 px-2 rounded-theme text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                    selectedStudioBlock === 'course'
                      ? 'bg-theme-primary text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>ชื่อโครงการ</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedStudioBlock('cert_no')}
                  className={`py-2 px-2 rounded-theme text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                    selectedStudioBlock === 'cert_no'
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Move className="w-3.5 h-3.5" />
                  <span>เลขที่เกียรติบัตร</span>
                </button>
              </div>
            </div>

            {/* Interactive Drag Tip Box */}
            <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-theme flex items-start gap-2.5 text-xs text-amber-950">
              <MousePointer className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 animate-bounce" />
              <div className="text-[11px] leading-relaxed">
                <strong>ลากวางตำแหน่งอิสระ:</strong> คลิกและลากบล็อกข้อความบนผืนผ้าใบจำลองด้านขวาได้โดยตรง หรือใช้แถบเลื่อนด้านล่างเพื่อปรับพิกัด X, Y และขนาดตัวอักษร
              </div>
            </div>

            {/* SELECTED BLOCK CONTROLS */}
            {selectedStudioBlock === 'name' && (() => {
              const blk = studioConfig.name_block || DEFAULT_NAME_BLOCK;
              const formalFonts = Object.entries(FONT_FAMILIES).filter(([_, f]) => f.category === 'formal');
              const modernFonts = Object.entries(FONT_FAMILIES).filter(([_, f]) => f.category === 'modern');
              const artisticFonts = Object.entries(FONT_FAMILIES).filter(([_, f]) => f.category === 'artistic');

              return (
                <div className="space-y-4 p-4 bg-slate-50 border border-slate-200 rounded-theme">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                      <span>บล็อกชื่อ-นามสกุล (Recipient Name)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResetBlock('name')}
                      className="text-[11px] text-slate-500 hover:text-rose-600 flex items-center gap-1 font-semibold transition"
                      title="รีเซ็ตตำแหน่งเริ่มต้น"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>รีเซ็ต</span>
                    </button>
                  </div>

                  {/* Coordinates: X & Y */}
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ตำแหน่งแนวนอน (X): {blk.x}%</span>
                        <button
                          type="button"
                          onClick={() => handleBlockChange('name', { ...blk, x: 50 })}
                          className="text-[10px] px-2 py-0.5 bg-amber-100 text-amber-900 rounded font-bold hover:bg-amber-200 transition"
                        >
                          จัดกึ่งกลาง (50%)
                        </button>
                      </div>
                      <input
                        type="range"
                        min="2"
                        max="98"
                        step="0.5"
                        value={blk.x}
                        onChange={(e) =>
                          handleBlockChange('name', { ...blk, x: parseFloat(e.target.value) })
                        }
                        className="w-full accent-amber-600 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ตำแหน่งแนวตั้ง (Y): {blk.y}%</span>
                      </div>
                      <input
                        type="range"
                        min="2"
                        max="98"
                        step="0.5"
                        value={blk.y}
                        onChange={(e) =>
                          handleBlockChange('name', { ...blk, y: parseFloat(e.target.value) })
                        }
                        className="w-full accent-amber-600 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Font Family Selector with Categories */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      แบบอักษร (Font Family):
                    </label>
                    <select
                      value={blk.fontFamily || 'charm'}
                      onChange={(e) =>
                        handleBlockChange('name', { ...blk, fontFamily: e.target.value })
                      }
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-xl outline-none font-semibold text-slate-800 focus:border-amber-500 shadow-2xs"
                    >
                      <optgroup label="🏛️ เกียรติบัตรทางการ & อาลักษณ์ (Formal & Calligraphy)">
                        {formalFonts.map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.thaiName}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="💎 โมเดิร์น & ทันสมัย (Modern & Minimal)">
                        {modernFonts.map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.thaiName}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="✍️ ลายมือ & ศิลปะ & วินเทจ (Artistic & Script)">
                        {artisticFonts.map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.thaiName}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  {/* Font Size & Weight */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ขนาดตัวอักษร:</span>
                        <span className="font-mono text-amber-700">{blk.fontSize || 34}px</span>
                      </div>
                      <input
                        type="range"
                        min="16"
                        max="68"
                        step="1"
                        value={blk.fontSize || 34}
                        onChange={(e) =>
                          handleBlockChange('name', { ...blk, fontSize: parseInt(e.target.value) })
                        }
                        className="w-full accent-amber-600 cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        ความหนาตัวอักษร:
                      </label>
                      <div className="flex gap-1">
                        {[
                          { id: 'normal', label: 'ปกติ' },
                          { id: 'semibold', label: 'กึ่งหนา' },
                          { id: 'bold', label: 'หนา' },
                          { id: '800', label: 'หนาพิเศษ' },
                        ].map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() =>
                              handleBlockChange('name', { ...blk, fontWeight: w.id as any })
                            }
                            className={`flex-1 py-1 text-[10px] font-bold rounded-lg border transition ${
                              (blk.fontWeight || 'bold') === w.id
                                ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-2xs'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Font Style, Underline & Alignment */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        สไตล์ & ตกแต่ง:
                      </label>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleBlockChange('name', {
                              ...blk,
                              fontStyle: blk.fontStyle === 'italic' ? 'normal' : 'italic',
                            })
                          }
                          className={`flex-1 py-1 flex items-center justify-center gap-1 text-[10px] font-bold rounded-lg border transition ${
                            blk.fontStyle === 'italic'
                              ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                          title="ตัวเอียง (Italic)"
                        >
                          <Italic className="w-3.5 h-3.5" />
                          <span>เอียง</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleBlockChange('name', {
                              ...blk,
                              textDecoration: blk.textDecoration === 'underline' ? 'none' : 'underline',
                            })
                          }
                          className={`flex-1 py-1 flex items-center justify-center gap-1 text-[10px] font-bold rounded-lg border transition ${
                            blk.textDecoration === 'underline'
                              ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                          title="ขีดเส้นใต้ (Underline)"
                        >
                          <Underline className="w-3.5 h-3.5" />
                          <span>ขีดเส้น</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        การจัดชิดข้อความ:
                      </label>
                      <div className="flex gap-1">
                        {[
                          { id: 'left', icon: AlignLeft },
                          { id: 'center', icon: AlignCenter },
                          { id: 'right', icon: AlignRight },
                        ].map((align) => {
                          const Icon = align.icon;
                          const isSel = (blk.textAlign || 'center') === align.id;
                          return (
                            <button
                              key={align.id}
                              type="button"
                              onClick={() =>
                                handleBlockChange('name', { ...blk, textAlign: align.id as any })
                              }
                              className={`flex-1 py-1 flex items-center justify-center rounded-lg border transition ${
                                isSel
                                  ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-2xs'
                                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Letter Spacing & Text Shadow / Glow */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ช่องไฟ (Spacing):</span>
                        <span className="font-mono text-amber-700">{blk.letterSpacing || 0}px</span>
                      </div>
                      <input
                        type="range"
                        min="-1"
                        max="8"
                        step="0.5"
                        value={blk.letterSpacing || 0}
                        onChange={(e) =>
                          handleBlockChange('name', {
                            ...blk,
                            letterSpacing: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-amber-600 cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        มิติเงา & เรืองแสง:
                      </label>
                      <select
                        value={blk.textShadow || 'none'}
                        onChange={(e) =>
                          handleBlockChange('name', { ...blk, textShadow: e.target.value as any })
                        }
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none font-medium text-slate-800"
                      >
                        <option value="none">ไม่มีเงา (None)</option>
                        <option value="soft">เงาดำนุ่มนวล (Soft)</option>
                        <option value="strong">เงาเข้มคมชัด (Strong 3D)</option>
                        <option value="glow">เรืองแสงขาว (White Glow)</option>
                        <option value="gold">เรืองแสงทอง (Gold Glow)</option>
                        <option value="outline">ขอบขาวตัด (Outline)</option>
                      </select>
                    </div>
                  </div>

                  {/* Color Picker & Preset chips */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                      สีตัวอักษร:
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={blk.color || '#0f172a'}
                        onChange={(e) => handleBlockChange('name', { ...blk, color: e.target.value })}
                        className="w-8 h-8 rounded-lg cursor-pointer border border-slate-300 p-0.5 bg-white"
                      />
                      <input
                        type="text"
                        value={blk.color || '#0f172a'}
                        onChange={(e) => handleBlockChange('name', { ...blk, color: e.target.value })}
                        className="w-24 px-2 py-1 text-xs font-mono border border-slate-300 rounded-lg outline-none uppercase"
                      />
                      <div className="flex items-center gap-1 ml-auto">
                        {['#000000', '#0f172a', '#1e3a8a', '#881337', '#b45309', '#047857'].map(
                          (c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => handleBlockChange('name', { ...blk, color: c })}
                              className="w-5 h-5 rounded-full border border-slate-300 shadow-2xs hover:scale-110 transition"
                              style={{ backgroundColor: c }}
                              title={c}
                            />
                          )
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Show Org Option */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={blk.showOrg || false}
                        onChange={(e) =>
                          handleBlockChange('name', { ...blk, showOrg: e.target.checked })
                        }
                        className="rounded text-amber-600 focus:ring-amber-500"
                      />
                      <span className="text-xs text-slate-700 font-semibold">
                        แสดงข้อมูลตำแหน่ง / หน่วยงาน ต่อท้ายชื่อ
                      </span>
                    </label>
                  </div>
                </div>
              );
            })()}

            {selectedStudioBlock === 'course' && (() => {
              const blk = studioConfig.course_block || DEFAULT_COURSE_BLOCK;
              const formalFonts = Object.entries(FONT_FAMILIES).filter(([_, f]) => f.category === 'formal');
              const modernFonts = Object.entries(FONT_FAMILIES).filter(([_, f]) => f.category === 'modern');
              const artisticFonts = Object.entries(FONT_FAMILIES).filter(([_, f]) => f.category === 'artistic');

              return (
                <div className="space-y-4 p-4 bg-slate-50 border border-slate-200 rounded-theme">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <span className="w-2.5 h-2.5 rounded-full bg-theme-primary" />
                      <span>บล็อกชื่อโครงการ (Project / Course Name)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResetBlock('course')}
                      className="text-[11px] text-slate-500 hover:text-rose-600 flex items-center gap-1 font-semibold transition"
                      title="รีเซ็ตตำแหน่งเริ่มต้น"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>รีเซ็ต</span>
                    </button>
                  </div>

                  {/* Course Title Override Text */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      ข้อความชื่อโครงการ / กิจกรรม:
                    </label>
                    <input
                      type="text"
                      value={studioConfig.course_name || ''}
                      onChange={(e) =>
                        setStudioConfig((prev) => ({ ...prev, course_name: e.target.value }))
                      }
                      placeholder={project?.title || 'ชื่อโครงการ...'}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-theme outline-none focus:border-theme-primary font-semibold text-slate-900"
                    />
                  </div>

                  {/* Coordinates: X & Y */}
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ตำแหน่งแนวนอน (X): {blk.x}%</span>
                        <button
                          type="button"
                          onClick={() => handleBlockChange('course', { ...blk, x: 50 })}
                          className="text-[10px] px-2 py-0.5 bg-theme-primary-light text-theme-primary rounded-theme font-bold hover:bg-theme-primary hover:text-white transition"
                        >
                          จัดกึ่งกลาง (50%)
                        </button>
                      </div>
                      <input
                        type="range"
                        min="2"
                        max="98"
                        step="0.5"
                        value={blk.x}
                        onChange={(e) =>
                          handleBlockChange('course', { ...blk, x: parseFloat(e.target.value) })
                        }
                        className="w-full accent-blue-900 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ตำแหน่งแนวตั้ง (Y): {blk.y}%</span>
                      </div>
                      <input
                        type="range"
                        min="2"
                        max="98"
                        step="0.5"
                        value={blk.y}
                        onChange={(e) =>
                          handleBlockChange('course', { ...blk, y: parseFloat(e.target.value) })
                        }
                        className="w-full accent-blue-900 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Font Family Selector with Categories */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      แบบอักษร (Font Family):
                    </label>
                    <select
                      value={blk.fontFamily || 'sarabun'}
                      onChange={(e) =>
                        handleBlockChange('course', { ...blk, fontFamily: e.target.value })
                      }
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-theme outline-none font-semibold text-slate-800 focus:border-theme-primary shadow-2xs"
                    >
                      <optgroup label="🏛️ เกียรติบัตรทางการ & อาลักษณ์ (Formal & Calligraphy)">
                        {formalFonts.map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.thaiName}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="💎 โมเดิร์น & ทันสมัย (Modern & Minimal)">
                        {modernFonts.map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.thaiName}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="✍️ ลายมือ & ศิลปะ & วินเทจ (Artistic & Script)">
                        {artisticFonts.map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.thaiName}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  {/* Font Size & Weight */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ขนาดตัวอักษร:</span>
                        <span className="font-mono text-theme-primary font-bold">{blk.fontSize || 22}px</span>
                      </div>
                      <input
                        type="range"
                        min="14"
                        max="52"
                        step="1"
                        value={blk.fontSize || 22}
                        onChange={(e) =>
                          handleBlockChange('course', { ...blk, fontSize: parseInt(e.target.value) })
                        }
                        className="w-full accent-blue-900 cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        ความหนาตัวอักษร:
                      </label>
                      <div className="flex gap-1">
                        {[
                          { id: 'normal', label: 'ปกติ' },
                          { id: 'semibold', label: 'กึ่งหนา' },
                          { id: 'bold', label: 'หนา' },
                          { id: '800', label: 'หนาพิเศษ' },
                        ].map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() =>
                              handleBlockChange('course', { ...blk, fontWeight: w.id as any })
                            }
                            className={`flex-1 py-1 text-[10px] font-bold rounded-theme border transition ${
                              (blk.fontWeight || 'bold') === w.id
                                ? 'bg-theme-primary text-white border-theme-primary shadow-2xs'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Font Style, Underline & Alignment */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        สไตล์ & ตกแต่ง:
                      </label>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleBlockChange('course', {
                              ...blk,
                              fontStyle: blk.fontStyle === 'italic' ? 'normal' : 'italic',
                            })
                          }
                          className={`flex-1 py-1 flex items-center justify-center gap-1 text-[10px] font-bold rounded-theme border transition ${
                            blk.fontStyle === 'italic'
                              ? 'bg-theme-primary text-white border-theme-primary shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                          title="ตัวเอียง (Italic)"
                        >
                          <Italic className="w-3.5 h-3.5" />
                          <span>เอียง</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleBlockChange('course', {
                              ...blk,
                              textDecoration: blk.textDecoration === 'underline' ? 'none' : 'underline',
                            })
                          }
                          className={`flex-1 py-1 flex items-center justify-center gap-1 text-[10px] font-bold rounded-theme border transition ${
                            blk.textDecoration === 'underline'
                              ? 'bg-theme-primary text-white border-theme-primary shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                          title="ขีดเส้นใต้ (Underline)"
                        >
                          <Underline className="w-3.5 h-3.5" />
                          <span>ขีดเส้น</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        การจัดชิดข้อความ:
                      </label>
                      <div className="flex gap-1">
                        {[
                          { id: 'left', icon: AlignLeft },
                          { id: 'center', icon: AlignCenter },
                          { id: 'right', icon: AlignRight },
                        ].map((align) => {
                          const Icon = align.icon;
                          const isSel = (blk.textAlign || 'center') === align.id;
                          return (
                            <button
                              key={align.id}
                              type="button"
                              onClick={() =>
                                handleBlockChange('course', { ...blk, textAlign: align.id as any })
                              }
                              className={`flex-1 py-1 flex items-center justify-center rounded-theme border transition ${
                                isSel
                                  ? 'bg-theme-primary text-white border-theme-primary shadow-2xs'
                                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Letter Spacing & Text Shadow / Glow */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ช่องไฟ (Spacing):</span>
                        <span className="font-mono text-theme-primary font-bold">{blk.letterSpacing || 0}px</span>
                      </div>
                      <input
                        type="range"
                        min="-1"
                        max="8"
                        step="0.5"
                        value={blk.letterSpacing || 0}
                        onChange={(e) =>
                          handleBlockChange('course', {
                            ...blk,
                            letterSpacing: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-blue-900 cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        มิติเงา & เรืองแสง:
                      </label>
                      <select
                        value={blk.textShadow || 'none'}
                        onChange={(e) =>
                          handleBlockChange('course', { ...blk, textShadow: e.target.value as any })
                        }
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-theme outline-none font-medium text-slate-800 focus:border-theme-primary"
                      >
                        <option value="none">ไม่มีเงา (None)</option>
                        <option value="soft">เงาดำนุ่มนวล (Soft)</option>
                        <option value="strong">เงาเข้มคมชัด (Strong 3D)</option>
                        <option value="glow">เรืองแสงขาว (White Glow)</option>
                        <option value="gold">เรืองแสงทอง (Gold Glow)</option>
                        <option value="outline">ขอบขาวตัด (Outline)</option>
                      </select>
                    </div>
                  </div>

                  {/* Color Picker & Preset chips */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                      สีตัวอักษร:
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={blk.color || '#1e293b'}
                        onChange={(e) =>
                          handleBlockChange('course', { ...blk, color: e.target.value })
                        }
                        className="w-8 h-8 rounded-lg cursor-pointer border border-slate-300 p-0.5 bg-white"
                      />
                      <input
                        type="text"
                        value={blk.color || '#1e293b'}
                        onChange={(e) =>
                          handleBlockChange('course', { ...blk, color: e.target.value })
                        }
                        className="w-24 px-2 py-1 text-xs font-mono border border-slate-300 rounded-theme outline-none uppercase focus:border-theme-primary"
                      />
                      <div className="flex items-center gap-1 ml-auto">
                        {['#000000', '#0f172a', '#1e3a8a', '#881337', '#b45309', '#047857'].map(
                          (c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => handleBlockChange('course', { ...blk, color: c })}
                              className="w-5 h-5 rounded-full border border-slate-300 shadow-2xs hover:scale-110 transition"
                              style={{ backgroundColor: c }}
                              title={c}
                            />
                          )
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Enable/Disable Course Block */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={blk.enabled !== false}
                        onChange={(e) =>
                          handleBlockChange('course', { ...blk, enabled: e.target.checked })
                        }
                        className="rounded text-theme-primary focus:ring-theme-primary"
                      />
                      <span className="text-xs text-slate-700 font-semibold">
                        แสดงบล็อกชื่อโครงการบนเกียรติบัตร
                      </span>
                    </label>
                  </div>
                </div>
              );
            })()}

            {selectedStudioBlock === 'cert_no' && (() => {
              const blk = studioConfig.cert_no_block || DEFAULT_CERT_NO_BLOCK;
              const formalFonts = Object.entries(FONT_FAMILIES).filter(([_, f]) => f.category === 'formal');
              const modernFonts = Object.entries(FONT_FAMILIES).filter(([_, f]) => f.category === 'modern');
              const artisticFonts = Object.entries(FONT_FAMILIES).filter(([_, f]) => f.category === 'artistic');

              return (
                <div className="space-y-4 p-4 bg-slate-50 border border-slate-200 rounded-theme">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <span className="w-2.5 h-2.5 rounded-full bg-slate-700" />
                      <span>บล็อกเลขที่เกียรติบัตร & QR Code</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResetBlock('cert_no')}
                      className="text-[11px] text-slate-500 hover:text-rose-600 flex items-center gap-1 font-semibold transition"
                      title="รีเซ็ตตำแหน่งเริ่มต้น"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>รีเซ็ต</span>
                    </button>
                  </div>

                  {/* QR Code Controls Section */}
                  <div className="p-3 bg-slate-100/70 border border-slate-200 rounded-theme space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <QrCode className="w-4 h-4 text-theme-primary" />
                        <span>ตั้งค่า QR Code ตรวจสอบเกียรติบัตร</span>
                      </div>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={blk.showQr !== false}
                          onChange={(e) =>
                            handleBlockChange('cert_no', { ...blk, showQr: e.target.checked })
                          }
                          className="rounded text-theme-primary focus:ring-theme-primary"
                        />
                        <span className="text-[11px] font-bold text-slate-800">เปิดแสดง QR</span>
                      </label>
                    </div>

                    {blk.showQr !== false && (
                      <div className="space-y-2 pt-1 border-t border-slate-200">
                        <div>
                          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-800 mb-1">
                            <span>ขนาด QR Code: {blk.qrSize || 52}px</span>
                          </div>
                          <input
                            type="range"
                            min="32"
                            max="96"
                            step="2"
                            value={blk.qrSize || 52}
                            onChange={(e) =>
                              handleBlockChange('cert_no', {
                                ...blk,
                                qrSize: parseInt(e.target.value),
                              })
                            }
                            className="w-full accent-slate-700 cursor-pointer"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={blk.qrBg !== 'transparent'}
                              onChange={(e) =>
                                handleBlockChange('cert_no', {
                                  ...blk,
                                  qrBg: e.target.checked ? 'white' : 'transparent',
                                })
                              }
                              className="rounded text-theme-primary"
                            />
                            <span className="text-[11px] text-slate-700 font-medium">
                              กล่องสีขาวรองหลัง QR
                            </span>
                          </label>

                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={blk.showScanLabel !== false}
                              onChange={(e) =>
                                handleBlockChange('cert_no', {
                                  ...blk,
                                  showScanLabel: e.target.checked,
                                })
                              }
                              className="rounded text-theme-primary"
                            />
                            <span className="text-[11px] text-slate-700 font-medium">
                              แสดงคำว่า &ldquo;สแกนเพื่อตรวจสอบ&rdquo;
                            </span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Prefix Text */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      รหัสขึ้นต้นเลขที่เกียรติบัตร (Prefix):
                    </label>
                    <input
                      type="text"
                      value={studioConfig.certificate_no_prefix || ''}
                      onChange={(e) =>
                        setStudioConfig((prev) => ({
                          ...prev,
                          certificate_no_prefix: e.target.value,
                        }))
                      }
                      placeholder="เช่น CERT-2569-PRJ01"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-theme outline-none font-mono focus:border-theme-primary"
                    />
                  </div>

                  {/* Coordinates: X & Y */}
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ตำแหน่งแนวนอน (X): {blk.x}%</span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => handleBlockChange('cert_no', { ...blk, x: 10 })}
                            className="text-[10px] px-1.5 py-0.5 bg-slate-200 text-slate-800 rounded font-semibold hover:bg-slate-300 transition"
                          >
                            มุมซ้าย (10%)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBlockChange('cert_no', { ...blk, x: 90 })}
                            className="text-[10px] px-1.5 py-0.5 bg-theme-primary-light text-theme-primary rounded font-semibold hover:bg-theme-primary hover:text-white transition"
                          >
                            มุมขวา (90%)
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min="2"
                        max="98"
                        step="0.5"
                        value={blk.x}
                        onChange={(e) =>
                          handleBlockChange('cert_no', { ...blk, x: parseFloat(e.target.value) })
                        }
                        className="w-full accent-slate-700 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ตำแหน่งแนวตั้ง (Y): {blk.y}%</span>
                      </div>
                      <input
                        type="range"
                        min="2"
                        max="98"
                        step="0.5"
                        value={blk.y}
                        onChange={(e) =>
                          handleBlockChange('cert_no', { ...blk, y: parseFloat(e.target.value) })
                        }
                        className="w-full accent-slate-700 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Font Family Selector for Cert No */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      แบบอักษรเลขที่เกียรติบัตร:
                    </label>
                    <select
                      value={blk.fontFamily || 'sarabun'}
                      onChange={(e) =>
                        handleBlockChange('cert_no', { ...blk, fontFamily: e.target.value })
                      }
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-theme outline-none font-semibold text-slate-800 focus:border-theme-primary shadow-2xs"
                    >
                      <optgroup label="🏛️ เกียรติบัตรทางการ & อาลักษณ์ (Formal & Calligraphy)">
                        {formalFonts.map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.thaiName}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="💎 โมเดิร์น & ทันสมัย (Modern & Minimal)">
                        {modernFonts.map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.thaiName}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="✍️ ลายมือ & ศิลปะ & วินเทจ (Artistic & Script)">
                        {artisticFonts.map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.thaiName}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  {/* Font Size & Weight */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                        <span>ขนาดตัวอักษร:</span>
                        <span className="font-mono text-slate-800 font-bold">{blk.fontSize || 11}px</span>
                      </div>
                      <input
                        type="range"
                        min="9"
                        max="28"
                        step="1"
                        value={blk.fontSize || 11}
                        onChange={(e) =>
                          handleBlockChange('cert_no', {
                            ...blk,
                            fontSize: parseInt(e.target.value),
                          })
                        }
                        className="w-full accent-slate-700 cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        ความหนาตัวอักษร:
                      </label>
                      <div className="flex gap-1">
                        {[
                          { id: 'normal', label: 'ปกติ' },
                          { id: 'bold', label: 'หนา' },
                        ].map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() =>
                              handleBlockChange('cert_no', { ...blk, fontWeight: w.id as any })
                            }
                            className={`flex-1 py-1 text-[10px] font-bold rounded-theme border transition ${
                              (blk.fontWeight || 'normal') === w.id
                                ? 'bg-slate-800 text-white border-slate-800 shadow-2xs'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Font Style & Shadow */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        สไตล์ & ตกแต่ง:
                      </label>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleBlockChange('cert_no', {
                              ...blk,
                              fontStyle: blk.fontStyle === 'italic' ? 'normal' : 'italic',
                            })
                          }
                          className={`flex-1 py-1 flex items-center justify-center gap-1 text-[10px] font-bold rounded-theme border transition ${
                            blk.fontStyle === 'italic'
                              ? 'bg-slate-800 text-white border-slate-800 shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                          title="ตัวเอียง (Italic)"
                        >
                          <Italic className="w-3.5 h-3.5" />
                          <span>เอียง</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleBlockChange('cert_no', {
                              ...blk,
                              textDecoration: blk.textDecoration === 'underline' ? 'none' : 'underline',
                            })
                          }
                          className={`flex-1 py-1 flex items-center justify-center gap-1 text-[10px] font-bold rounded-theme border transition ${
                            blk.textDecoration === 'underline'
                              ? 'bg-slate-800 text-white border-slate-800 shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                          title="ขีดเส้นใต้ (Underline)"
                        >
                          <Underline className="w-3.5 h-3.5" />
                          <span>ขีดเส้น</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        มิติเงาข้อความ:
                      </label>
                      <select
                        value={blk.textShadow || 'none'}
                        onChange={(e) =>
                          handleBlockChange('cert_no', { ...blk, textShadow: e.target.value as any })
                        }
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-theme outline-none font-medium text-slate-800 focus:border-theme-primary"
                      >
                        <option value="none">ไม่มีเงา (None)</option>
                        <option value="soft">เงาดำนุ่มนวล (Soft)</option>
                        <option value="strong">เงาเข้ม (Strong)</option>
                        <option value="glow">เรืองแสงขาว (Glow)</option>
                      </select>
                    </div>
                  </div>

                  {/* Color Picker & Preset chips */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      สีข้อความ / QR:
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={blk.color || '#475569'}
                        onChange={(e) =>
                          handleBlockChange('cert_no', { ...blk, color: e.target.value })
                        }
                        className="w-8 h-8 rounded-lg cursor-pointer border border-slate-300 p-0.5 bg-white"
                      />
                      <input
                        type="text"
                        value={blk.color || '#475569'}
                        onChange={(e) =>
                          handleBlockChange('cert_no', { ...blk, color: e.target.value })
                        }
                        className="w-24 px-2 py-1 text-xs font-mono border border-slate-300 rounded-theme outline-none uppercase focus:border-theme-primary"
                      />
                      <div className="flex items-center gap-1 ml-auto">
                        {['#000000', '#0f172a', '#1e3a8a', '#475569', '#881337', '#047857'].map(
                          (c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => handleBlockChange('cert_no', { ...blk, color: c })}
                              className="w-5 h-5 rounded-full border border-slate-300 shadow-2xs hover:scale-110 transition"
                              style={{ backgroundColor: c }}
                              title={c}
                            />
                          )
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Enable/Disable Toggles */}
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={blk.showText !== false}
                        onChange={(e) =>
                          handleBlockChange('cert_no', { ...blk, showText: e.target.checked })
                        }
                        className="rounded text-theme-primary focus:ring-theme-primary"
                      />
                      <span className="text-xs text-slate-700 font-semibold">
                        แสดงตัวหนังสือเลขที่เกียรติบัตร (Text)
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={blk.enabled !== false}
                        onChange={(e) =>
                          handleBlockChange('cert_no', { ...blk, enabled: e.target.checked })
                        }
                        className="rounded text-theme-primary focus:ring-theme-primary"
                      />
                      <span className="text-xs text-slate-700 font-semibold">
                        เปิดใช้งานบล็อกนี้ทั้งหมด
                      </span>
                    </label>
                  </div>
                </div>
              );
            })()}

            {/* SECTION: BACKGROUND IMAGE UPLOADER */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-theme-primary" />
                  <span>ภาพพื้นหลังเกียรติบัตร (Custom A4 Background)</span>
                </h4>
                {studioConfig.background_image ? (
                  <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 flex items-center gap-1">
                    <Check className="w-3 h-3" /> มีภาพพื้นหลังแล้ว
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-400 font-medium">
                    (พื้นหลังสีขาวเรียบ)
                  </span>
                )}
              </div>

              {/* Custom Upload Area */}
              <div className="p-3.5 bg-theme-primary-light/50 border border-theme-primary/20 rounded-theme space-y-2.5">
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  อัปโหลดภาพเกียรติบัตรที่ออกแบบไว้ (เช่น ออกแบบจาก <strong>Canva / Photoshop</strong> โดยใช้ขนาดมาตรฐาน A4 แนวนอน แนะนำขนาด <strong>2970 x 2100 px</strong>)
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    ref={bgFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadBg}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => bgFileInputRef.current?.click()}
                    disabled={uploadingBg}
                    className="px-3.5 py-1.5 bg-theme-primary hover:bg-theme-primary-hover text-white rounded-theme text-xs font-bold transition flex items-center gap-1.5 shadow-xs active:scale-95"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingBg ? 'กำลังอัปโหลด...' : 'เลือกไฟล์ภาพพื้นหลัง (JPG, PNG)'}</span>
                  </button>

                  {studioConfig.background_image && (
                    <button
                      type="button"
                      onClick={() =>
                        setStudioConfig((prev) => ({
                          ...prev,
                          background_image: null,
                        }))
                      }
                      className="px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-theme text-xs font-semibold border border-rose-200 transition"
                    >
                      ลบภาพพื้นหลัง
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Live Studio Preview (Right 7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-slate-900 text-white p-3.5 rounded-theme flex items-center justify-between shadow-md">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400 animate-pulse" />
                <span className="text-xs font-bold">ผืนผ้าใบจำลองเกียรติบัตร (Live Interactive Studio)</span>
              </div>
              <span className="text-[11px] text-amber-300 font-medium">✥ คลิกหรือลากบล็อกเพื่อย้าย</span>
            </div>

            <CertificateRenderer
              attendee={{
                project_id: project?.id,
                full_name: 'นายตัวอย่าง นามสมมุติ',
                organization: 'วิทยาลัยอาชีวศึกษาเชียงราย',
                position: 'ผู้เข้ารับการอบรม',
                certificate_no: `${studioConfig.certificate_no_prefix || 'CERT-2569'}-0001`,
                project_title: studioConfig.course_name || project?.title,
              }}
              config={studioConfig}
              showActions={true}
              isEditable={true}
              selectedBlock={selectedStudioBlock}
              onSelectBlock={(blockKey) => setSelectedStudioBlock(blockKey)}
              onBlockChange={handleBlockChange}
            />
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB 3: REGISTRATION SETTINGS
      ======================================================== */}
      {subTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="max-w-3xl bg-white p-6 rounded-theme border border-slate-200 shadow-xs space-y-6">
          <div className="border-b border-slate-100 pb-4">
            <h3 className="text-base font-black text-slate-900">
              ตั้งค่าประเภทโครงการและระยะเวลารับลงทะเบียน
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              กำหนดประเภทโครงการ ช่วงเวลาเปิด-ปิดรับสมัคร และเงื่อนไขการรับข้อมูล
            </p>
          </div>

          {/* Project Type Select */}
          <div>
            <label className="block text-xs font-bold text-slate-800 mb-2">
              ประเภทโครงการ (Project & Activity Type):
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  id: 'GENERAL',
                  title: 'โครงการทั่วไป',
                  desc: 'โครงการ/กิจกรรมภายใน ไม่ต้องมีระบบลงทะเบียน',
                  icon: '📌',
                },
                {
                  id: 'REGISTRATION_AND_CERTIFICATE',
                  title: 'ลงทะเบียน & เกียรติบัตร',
                  desc: 'เปิดรับสมัคร และออกใบประกาศนียบัตรเมื่อเสร็จสิ้น',
                  icon: '🏅',
                },
                {
                  id: 'REGISTRATION_ONLY',
                  title: 'ลงทะเบียนเข้าร่วมอย่างเดียว',
                  desc: 'เปิดรับลงทะเบียนนับจำนวนผู้เข้าร่วม (ไม่มีเกียรติบัตร)',
                  icon: '📝',
                },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSettingsForm((prev) => ({ ...prev, project_type: t.id }))}
                  className={`p-4 rounded-theme border text-left transition flex flex-col gap-1.5 ${
                    settingsForm.project_type === t.id
                      ? 'border-theme-primary bg-theme-primary-light ring-2 ring-theme-primary/20'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-xl">{t.icon}</span>
                  <span className="text-xs font-bold text-slate-900">{t.title}</span>
                  <span className="text-[11px] text-slate-500 leading-tight">{t.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Registration Timing & Seats */}
          <div className="p-4 bg-slate-50 rounded-theme border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">กำหนดเวลาและโควตารับสมัคร</span>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.is_active}
                  onChange={(e) => setSettingsForm((prev) => ({ ...prev, is_active: e.target.checked }))}
                  className="rounded text-theme-primary focus:ring-theme-primary"
                />
                <span className="text-xs font-bold text-slate-700">เปิดรับสมัคร (Active)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  วัน-เวลา เริ่มเปิดรับลงทะเบียน:
                </label>
                <input
                  type="datetime-local"
                  value={settingsForm.start_at}
                  onChange={(e) => setSettingsForm((prev) => ({ ...prev, start_at: e.target.value }))}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  วัน-เวลา ปิดรับลงทะเบียน:
                </label>
                <input
                  type="datetime-local"
                  value={settingsForm.end_at}
                  onChange={(e) => setSettingsForm((prev) => ({ ...prev, end_at: e.target.value }))}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                จำนวนผู้เข้าร่วมสูงสุด (คน) (เว้นว่างหากไม่จำกัด):
              </label>
              <input
                type="number"
                min="0"
                value={settingsForm.max_participants}
                onChange={(e) => setSettingsForm((prev) => ({ ...prev, max_participants: e.target.value }))}
                placeholder="เช่น 100"
                className="w-full max-w-xs px-3 py-2 text-xs bg-white border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <button
              type="submit"
              disabled={savingSettings}
              className="px-6 py-2.5 bg-theme-primary hover:bg-theme-primary-hover text-white text-xs font-bold rounded-theme shadow-md transition"
            >
              {savingSettings ? 'กำลังบันทึก...' : '💾 บันทึกการตั้งค่า'}
            </button>
          </div>
        </form>
      )}

      {/* ========================================================
          MODAL: QR CODE & PUBLIC URL SHARING
      ======================================================== */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-theme max-w-sm w-full p-6 text-center space-y-4 shadow-2xl relative">
            <button
              onClick={() => setShowQrModal(false)}
              className="absolute top-4 right-4 p-1 text-slate-400 hover:text-slate-600 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="w-12 h-12 rounded-full bg-theme-primary-light text-theme-primary mx-auto flex items-center justify-center">
              <QrCode className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-base font-bold text-slate-900">QR Code ลงทะเบียนเข้าร่วม</h3>
              <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{project?.title}</p>
            </div>

            {/* QR Visual */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-theme inline-block mx-auto shadow-inner">
              <QRCodeSVG ref={regQrRef} value={publicRegUrl} size={180} level="H" includeMargin />
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={handleDownloadRegQR}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-theme text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Download className="w-4 h-4" />
                <span>ดาวน์โหลดรูปภาพ QR Code (PNG)</span>
              </button>

              <button
                type="button"
                onClick={() => handleCopyLink(publicRegUrl)}
                className="w-full py-2.5 bg-theme-primary hover:bg-theme-primary-hover text-white rounded-theme text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-xs"
              >
                <Copy className="w-4 h-4" />
                <span>{copiedLink ? 'คัดลอกลิงก์สำเร็จแล้ว!' : 'คัดลอกลิงก์รับสมัคร'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleCopyLink(publicCertUrl)}
                className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-theme text-xs font-bold transition flex items-center justify-center gap-1.5"
              >
                <Award className="w-4 h-4 text-amber-600" />
                <span>คัดลอกลิงก์ตรวจสอบเกียรติบัตร</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: ADD / EDIT ATTENDEE
      ======================================================== */}
      {showAttendeeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-theme max-w-lg w-full p-6 space-y-4 shadow-2xl relative">
            <button
              onClick={() => setShowAttendeeModal(false)}
              className="absolute top-4 right-4 p-1 text-slate-400 hover:text-slate-600 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 border-b pb-3">
              {editingAttendee ? 'แก้ไขข้อมูลผู้เข้าร่วม' : 'เพิ่มผู้เข้าร่วมโครงการ'}
            </h3>

            <form onSubmit={handleSaveAttendee} className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">คำนำหน้า:</label>
                  <input
                    type="text"
                    placeholder="เช่น นาย, นาง, นางสาว"
                    value={attendeeForm.title_name}
                    onChange={(e) => setAttendeeForm((p) => ({ ...p, title_name: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">ชื่อ-นามสกุล (*):</label>
                  <input
                    type="text"
                    required
                    placeholder="ระบุชื่อและนามสกุล"
                    value={attendeeForm.full_name}
                    onChange={(e) => setAttendeeForm((p) => ({ ...p, full_name: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ตำแหน่ง:</label>
                  <input
                    type="text"
                    placeholder="เช่น ครู, นักศึกษา, เจ้าหน้าที่"
                    value={attendeeForm.position}
                    onChange={(e) => setAttendeeForm((p) => ({ ...p, position: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">หน่วยงาน / สังกัด:</label>
                  <input
                    type="text"
                    placeholder="เช่น วก.เชียงราย, แผนกวิชา..."
                    value={attendeeForm.organization}
                    onChange={(e) => setAttendeeForm((p) => ({ ...p, organization: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">เบอร์โทรศัพท์:</label>
                  <input
                    type="text"
                    placeholder="08X-XXX-XXXX"
                    value={attendeeForm.phone}
                    onChange={(e) => setAttendeeForm((p) => ({ ...p, phone: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">อีเมล:</label>
                  <input
                    type="email"
                    placeholder="example@email.com"
                    value={attendeeForm.email}
                    onChange={(e) => setAttendeeForm((p) => ({ ...p, email: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">สถานะผู้เข้าร่วม:</label>
                  <select
                    value={attendeeForm.status}
                    onChange={(e) => setAttendeeForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-theme outline-none font-bold focus:border-theme-primary"
                  >
                    <option value="registered">ลงทะเบียนแล้ว</option>
                    <option value="checked_in">เช็คอินแล้ว</option>
                    <option value="passed">ผ่านการอบรม (ออกเกียรติบัตร)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">เลขที่เกียรติบัตร (ถ้ามี):</label>
                  <input
                    type="text"
                    placeholder="เว้นว่างเพื่อให้ระบบกำหนดอัตโนมัติ"
                    value={attendeeForm.certificate_no}
                    onChange={(e) => setAttendeeForm((p) => ({ ...p, certificate_no: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-theme outline-none font-mono focus:border-theme-primary"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAttendeeModal(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-600 rounded-theme font-bold hover:bg-slate-50 transition"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={savingAttendee}
                  className="px-5 py-2 bg-theme-primary hover:bg-theme-primary-hover text-white rounded-theme font-bold shadow-xs transition"
                >
                  {savingAttendee ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: BATCH IMPORT ATTENDEES (CSV / TEXT)
      ======================================================== */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-theme max-w-xl w-full p-6 space-y-4 shadow-2xl relative">
            <button
              onClick={() => setShowImportModal(false)}
              className="absolute top-4 right-4 p-1 text-slate-400 hover:text-slate-600 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <h3 className="text-base font-bold text-slate-900">
                นำเข้ารายชื่อผู้เข้าร่วมแบบกลุ่ม (Batch Import)
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                คัดลอกรายชื่อจากตาราง Excel หรือข้อความวางลงในช่องนี้ 1 บรรทัดต่อ 1 คน
                <br />
                รูปแบบคอลัมน์: <span className="font-mono text-theme-primary font-bold">ชื่อ-นามสกุล, ตำแหน่ง, หน่วยงาน, เบอร์โทร, อีเมล</span>
              </p>
            </div>

            <textarea
              rows={8}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="ตัวอย่าง:&#10;นายสมชาย ใจดี, ครูชำนาญการ, วิทยาลัยอาชีวศึกษาเชียงราย, 0812345678, somchai@mail.com&#10;นางสาวสมหญิง รักเรียน, นักเรียน, แผนกวิชาการบัญชี, 0898765432"
              className="w-full p-3 text-xs font-mono border border-slate-300 rounded-theme outline-none focus:border-theme-primary"
            />

            <div className="flex items-center justify-between gap-3 pt-2">
              <span className="text-xs text-slate-500">
                จำนวนบรรทัด: {importText.split('\n').filter((l) => l.trim()).length} รายการ
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-600 rounded-theme text-xs font-bold hover:bg-slate-50 transition"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleBatchImport}
                  disabled={importing || !importText.trim()}
                  className="px-5 py-2 bg-theme-primary hover:bg-theme-primary-hover text-white rounded-theme text-xs font-bold shadow-xs transition"
                >
                  {importing ? 'กำลังนำเข้า...' : 'นำเข้ารายชื่อ'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: PREVIEW ATTENDEE CERTIFICATE
      ======================================================== */}
      {previewAttendee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
          <div className="bg-slate-900 text-white rounded-theme max-w-4xl w-full p-6 space-y-4 shadow-2xl relative my-8">
            <button
              onClick={() => setPreviewAttendee(null)}
              className="absolute top-4 right-4 p-1 text-slate-400 hover:text-white rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-amber-400" />
                <h3 className="text-sm font-bold">
                  เกียรติบัตร: {previewAttendee.title_name} {previewAttendee.full_name}
                </h3>
              </div>
            </div>

            <CertificateRenderer
              attendee={{
                id: previewAttendee.id,
                project_id: project?.id,
                full_name: previewAttendee.full_name,
                title_name: previewAttendee.title_name,
                organization: previewAttendee.organization,
                position: previewAttendee.position,
                certificate_no: previewAttendee.certificate_no || `${studioConfig.certificate_no_prefix || 'CERT-2569'}-${String(previewAttendee.id).padStart(4, '0')}`,
                project_title: studioConfig.course_name || project?.title,
                issue_date: previewAttendee.checked_in_at || new Date().toISOString(),
              }}
              config={studioConfig}
              showActions={true}
            />
          </div>
        </div>
      )}
    </div>
  );
}
