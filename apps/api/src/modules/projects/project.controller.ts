import { Router, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { prisma, serializeBigInt } from '../../lib/prisma';
import { authenticate, optionalAuthenticate, AuthRequest } from '../../middlewares/auth';
import { ApprovalStatus, ProjectStatus, NotificationType } from '@prisma/client';
import { renderDynamicDocx, resolveTemplateFilePath } from '../../lib/docx-generator';
import { scanDocxTemplate } from '../../lib/docx-scanner';
import { notificationService } from '../notifications/notification.service';
import { sseManager } from '../notifications/sse.manager';
import { convertDocxToPdf } from '../../lib/pdf-converter';
import { logActivity } from '../audit-logs/audit-log.service';

const router = Router();

const STORAGE_DIR = path.resolve(process.env.STORAGE_DIR || './storage');
const DOCUMENTS_DIR = path.join(STORAGE_DIR, 'documents');
const EXPORTS_DIR = path.join(STORAGE_DIR, 'exports');

if (!fs.existsSync(DOCUMENTS_DIR)) {
  fs.mkdirSync(DOCUMENTS_DIR, { recursive: true });
}
if (!fs.existsSync(EXPORTS_DIR)) {
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
}

// Multer setup for scanned files & project documents (PDF, images, docx)
const docStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(DOCUMENTS_DIR)) {
      fs.mkdirSync(DOCUMENTS_DIR, { recursive: true });
    }
    cb(null, DOCUMENTS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '';
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `doc-${uniqueSuffix}${ext}`);
  },
});

const uploadDoc = multer({
  storage: docStorage,
  limits: { fileSize: 80 * 1024 * 1024 }, // 80MB limit for high-res scanned PDFs
});

const handleUploadDoc = (req: any, res: any, next: any) => {
  uploadDoc.single('file')(req, res, (err: any) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ success: false, message: 'ไฟล์มีขนาดใหญ่เกินไป (จำกัดสูงสุด 80MB)' });
        }
        return res.status(400).json({ success: false, message: `ข้อผิดพลาดในการอัปโหลดไฟล์: ${err.message}` });
      }
      return res.status(400).json({ success: false, message: err.message || 'เกิดข้อผิดพลาดในการอัปโหลดไฟล์' });
    }
    next();
  });
};

function fixThaiEncoding(str: string): string {
  try {
    const decoded = Buffer.from(str, 'latin1').toString('utf8');
    if (/[\u0E00-\u0E7F]/.test(decoded)) {
      return decoded;
    }
    return str;
  } catch {
    return str;
  }
}

// GET /api/v1/projects/templates (List available templates for project creation)
router.get('/templates', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const templates = await (prisma as any).documentTemplate.findMany({
      orderBy: [{ is_default: 'desc' }, { created_at: 'desc' }],
    });

    const fixedTemplates = templates.map((t: any) => {
      let parsedMappings = t.mappings;
      if (typeof parsedMappings === 'string') {
        try {
          parsedMappings = JSON.parse(parsedMappings);
        } catch {
          parsedMappings = {};
        }
      }
      return {
        id: t.id,
        name: fixThaiEncoding(t.name),
        description: t.description,
        file_name: fixThaiEncoding(t.file_name),
        is_default: t.is_default,
        mappings: parsedMappings || null,
      };
    });

    return res.json({ success: true, data: fixedTemplates });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Error', error: error.message });
  }
});


// GET /api/v1/projects/active-proposal-template
router.get('/active-proposal-template', authenticate, async (req: any, res: any) => {
  try {
    let template: any = null;
    try {
      const rows: any[] = await prisma.$queryRawUnsafe(`
        SELECT * FROM \`document_templates\` WHERE \`default_type\` = 'PROPOSAL' AND \`is_active\` = 1 LIMIT 1
      `);
      if (rows && rows.length > 0) {
        template = rows[0];
        const tags: any[] = await prisma.$queryRawUnsafe(`
          SELECT * FROM \`template_tags\` WHERE \`template_id\` = ? ORDER BY \`sort_order\` ASC
        `, template.id);
        template.tags = tags.map((t: any) => {
          let opts = t.options;
          if (typeof opts === 'string') {
            try { opts = JSON.parse(opts); } catch { opts = null; }
          }
          return {
            ...t,
            is_required: Boolean(t.is_required),
            options: opts
          };
        });
      }
    } catch {
      template = await (prisma as any).documentTemplate.findFirst({
        where: { default_type: 'PROPOSAL', is_active: true },
        include: {
          tags: {
            orderBy: { sort_order: 'asc' }
          }
        }
      });
    }

    if (!template) {
      return res.status(404).json({ success: false, message: 'ไม่พบแม่แบบเริ่มต้นสำหรับการเขียนโครงการ' });
    }

    // Fix Thai encoding for tags if needed, but Prisma usually handles DB strings fine.
    // Return the template directly
    return res.json({ success: true, data: template });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการดึงข้อมูลแม่แบบ', error: error.message });
  }
});

router.post('/render-docx-preview', async (req: any, res: any) => {
  try {
    const { template_id, formData } = req.body;
    const { resolveTemplateFilePath, renderDynamicDocx } = require('../../lib/docx-generator');
    
    let template = null;
    if (template_id) {
      template = await (prisma as any).documentTemplate.findUnique({
        where: { id: parseInt(String(template_id)) },
        include: { tags: true },
      });
    }
    if (!template) {
      template = await (prisma as any).documentTemplate.findFirst({
        where: { default_type: 'PROPOSAL', is_active: true },
        include: { tags: true },
      });
    }
    if (!template) {
      template = await (prisma as any).documentTemplate.findFirst({
        where: { is_active: true },
        include: { tags: true },
      });
    }
    
    if (!template) {
       return res.status(404).json({ success: false, message: 'Template not found' });
    }
    
    const templatePath = resolveTemplateFilePath(template.file_path);
    const { buffer: docxBuffer } = await renderDynamicDocx(templatePath, formData || {}, template.tags || []);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', 'attachment; filename="preview.docx"');
    return res.send(docxBuffer);
  } catch (error: any) {
    console.error('Render preview error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการสร้างตัวอย่าง', error: error.message });
  }
});

// GET /api/v1/projects
router.get('/', optionalAuthenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { fiscal_year, status, division_code, department_id, search, my_projects, scope } = req.query;

    const where: any = {};
    const andConditions: any[] = [];

    if (fiscal_year) {
      where.fiscal_year = parseInt(fiscal_year as string);
    }
    if (status) {
      where.status = status as ProjectStatus;
    }
    if (department_id) {
      where.department_id = parseInt(department_id as string);
    }
    if (division_code) {
      where.department = {
        division: {
          code: (division_code as string).toUpperCase(),
        },
      };
    }
    if (my_projects === 'true' && req.user) {
      const userRole = String(req.user.role || '');
      const userId = BigInt(req.user.id);

      if (userRole === 'HEAD_DEPT' && scope !== 'MINE') {
        // Include projects of subordinates in the same department as well as own projects
        let userDeptId = req.user.department_id;
        if (!userDeptId) {
          const dbUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { department_id: true },
          });
          userDeptId = dbUser?.department_id ?? null;
        }

        if (userDeptId) {
          andConditions.push({
            OR: [
              { leader_id: userId },
              { department_id: userDeptId },
            ],
          });
        } else {
          andConditions.push({ leader_id: userId });
        }
      } else {
        andConditions.push({ leader_id: userId });
      }
    }
    if (search) {
      andConditions.push({
        OR: [
          { title: { contains: search as string } },
          { project_code: { contains: search as string } },
        ],
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const projects = await prisma.project.findMany({
      where,
      include: {
        department: {
          include: {
            division: true,
          },
        },
        leader: {
          select: {
            id: true,
            full_name: true,
            position: true,
          },
        },
        budget_items: true,
        timelines: true,
        alignments: {
          include: {
            indicator: true,
          },
        },
        approvals: {
          include: {
            approver: {
              select: {
                id: true,
                full_name: true,
                role: true,
                position: true,
              },
            },
          },
          orderBy: { step_order: 'asc' },
        },
      },
      orderBy: { id: 'desc' },
    });

    return res.json({ success: true, data: serializeBigInt(projects) });
  } catch (error: any) {
    console.error('Fetch projects error:', error);  return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการดึงข้อมูลโครงการ', error: error.message });
  }
});

// GET /api/v1/projects/execution/tracking (List projects for post-approval tracking)
router.get('/execution/tracking', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { fiscal_year, search, division_id } = req.query;

    const where: any = {
      status: {
        in: [ProjectStatus.approved, ProjectStatus.in_progress, ProjectStatus.completed],
      },
    };

    if (fiscal_year) {
      where.fiscal_year = parseInt(fiscal_year as string);
    }

    if (division_id) {
      where.department = { division_id: parseInt(division_id as string) };
    }

    if (search) {
      const q = String(search).trim();
      where.OR = [
        { title: { contains: q } },
        { project_code: { contains: q } },
        { leader: { full_name: { contains: q } } },
        { department: { name: { contains: q } } },
      ];
    }

    const projects = await prisma.project.findMany({
      where,
      select: {
        id: true,
        project_code: true,
        fiscal_year: true,
        title: true,
        department_id: true,
        leader_id: true,
        status: true,
        total_budget: true,
        actual_spent: true,
        created_at: true,
        updated_at: true,
        dynamic_data: true,
        department: {
          include: {
            division: true,
          },
        },
        leader: {
          select: {
            id: true,
            full_name: true,
            position: true,
          },
        },
        budget_items: true,
        timelines: true,
      },
      orderBy: { id: 'desc' },
    });

    return res.json({
      success: true,
      data: serializeBigInt(projects),
    });
  } catch (error: any) {
    console.error('Execution tracking list error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการดึงข้อมูลการติดตามโครงการ', error: error.message });
  }
});

// GET /api/v1/projects/export-csv
router.get('/export-csv', optionalAuthenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { fiscal_year, format = 'strategic', division_code, department_id, search, status } = req.query;

    const where: any = {};
    const andConditions: any[] = [];

    if (fiscal_year) {
      where.fiscal_year = parseInt(fiscal_year as string);
    }
    if (status) {
      where.status = status as ProjectStatus;
    }
    if (department_id) {
      where.department_id = parseInt(department_id as string);
    }
    if (division_code) {
      where.department = {
        division: {
          code: (division_code as string).toUpperCase(),
        },
      };
    }
    if (search) {
      const q = String(search).trim();
      andConditions.push({
        OR: [
          { title: { contains: q } },
          { project_code: { contains: q } },
          { leader: { full_name: { contains: q } } },
          { department: { name: { contains: q } } },
        ],
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const projects = await prisma.project.findMany({
      where,
      include: {
        department: {
          include: {
            division: true,
          },
        },
        leader: {
          select: {
            id: true,
            full_name: true,
            position: true,
          },
        },
        alignments: {
          include: {
            indicator: true,
          },
        },
        approvals: {
          include: {
            approver: {
              select: {
                id: true,
                full_name: true,
                role: true,
                position: true,
              },
            },
          },
          orderBy: { step_order: 'asc' },
        },
      },
      orderBy: { id: 'asc' },
    });

    const escapeCsv = (str: any) => {
      if (str === null || str === undefined) return '""';
      const s = String(str).replace(/"/g, '""');
      return `"${s}"`;
    };

    let csvContent = '';
    const dateStr = new Date().toISOString().split('T')[0];
    const fy = fiscal_year || new Date().getFullYear() + 543;

    if (format === 'status') {
      // 14 columns status tracking format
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

      const rows = projects.map((p, idx) => {
        const pStatus = String(p.status);
        let statusLabel = pStatus;
        if (pStatus === 'approved' || pStatus === 'in_progress' || pStatus === 'completed') statusLabel = 'อนุมัติแล้ว (ครบ 4 ขั้นตอน)';
        else if (pStatus === 'rejected') statusLabel = 'ไม่อนุมัติ';
        else if (pStatus === 'revision_requested') statusLabel = 'ขอให้แก้ไข';
        else if (pStatus === 'submitted') statusLabel = 'รอหัวหน้าแผนกพิจารณา';
        else if (pStatus === 'dept_approved') statusLabel = 'รอรอง ผอ. พิจารณา';
        else if (pStatus === 'deputy_approved') statusLabel = 'รองานแผนออกรหัส';
        else if (pStatus === 'planning_approved') statusLabel = 'รอ ผอ. อนุมัติ';

        const formatAppStep = (stepOrder: number) => {
          const app = p.approvals?.find((a: any) => a.step_order === stepOrder);
          if (app) {
            if (app.status === 'APPROVED') return `อนุมัติแล้ว (${app.approver?.full_name || ''})`;
            if (app.status === 'REJECTED') return `ไม่อนุมัติ (${app.comment || ''})`;
            if (app.status === 'REVISION_REQUESTED') return `ขอแก้ไข (${app.comment || ''})`;
            if (app.status === 'PENDING') return 'รอพิจารณา';
          }
          if (p.status === 'approved' || p.status === 'in_progress' || p.status === 'completed') return 'อนุมัติแล้ว';
          return '-';
        };

        return [
          idx + 1,
          escapeCsv(p.project_code || 'รอออกรหัส'),
          escapeCsv(p.title),
          escapeCsv(p.fiscal_year),
          escapeCsv(p.department?.division?.name || ''),
          escapeCsv(p.department?.name || ''),
          escapeCsv(p.leader?.full_name || ''),
          escapeCsv(Number(p.total_budget || 0)),
          escapeCsv(statusLabel),
          escapeCsv(formatAppStep(1)),
          escapeCsv(formatAppStep(2)),
          escapeCsv(formatAppStep(3)),
          escapeCsv(formatAppStep(4)),
          escapeCsv(p.created_at ? new Date(p.created_at).toLocaleDateString('th-TH') : '-'),
        ].join(',');
      });

      csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="project_status_${fy}_${dateStr}.csv"; filename*=UTF-8''${encodeURIComponent(`รายงานสถานะโครงการ_${fy}_${dateStr}.csv`)}`);
      return res.send(csvContent);
    }

    // 19 columns strategic / standard format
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

    const rows = projects.map((p, idx) => {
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
        escapeCsv(p.title),
        escapeCsv(p.fiscal_year),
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

    csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="project_summary_${fy}_${dateStr}.csv"; filename*=UTF-8''${encodeURIComponent(`รายงานสรุปโครงการ_${fy}_${dateStr}.csv`)}`);
    return res.send(csvContent);
  } catch (error: any) {
    console.error('Export CSV error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการส่งออกไฟล์ CSV', error: error.message });
  }
});

// GET /api/v1/projects/:id

router.get('/:id', optionalAuthenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const project = await prisma.project.findUnique({
      where: { id: BigInt(id) },
      include: {
        department: {
          include: {
            division: true,
          },
        },
        leader: {
          select: {
            id: true,
            username: true,
            full_name: true,
            position: true,
            signature_img: true,
          },
        },
        alignments: {
          include: {
            indicator: {
              include: {
                plan: true,
              },
            },
          },
        },
        budget_items: {
          include: {
            category: true,
          },
        },
        timelines: {
          orderBy: { start_date: 'asc' },
        },
        approvals: {
          include: {
            approver: {
              select: {
                id: true,
                full_name: true,
                role: true,
                position: true,
                signature_img: true,
              },
            },
          },
          orderBy: { step_order: 'asc' },
        },
        documents: {
          orderBy: { created_at: 'desc' },
        },
      },
    });

    if (!project) {
      return res.status(404).json({ success: false, message: '??????????????????' });
    }

    let templateInfo = null;
    let tpl = null;
    
    if (project.template_id) {
      tpl = await (prisma as any).documentTemplate.findUnique({
        where: { id: project.template_id },
        include: { tags: { orderBy: { sort_order: 'asc' } } },
      });
    }
    
    if (!tpl) {
      tpl = await (prisma as any).documentTemplate.findFirst({
        where: { default_type: 'PROPOSAL', is_active: true },
        include: { tags: { orderBy: { sort_order: 'asc' } } },
      });
    }

    if (tpl) {
      let parsedMappings = tpl.mappings;
      if (typeof parsedMappings === 'string') {
        try {
          parsedMappings = JSON.parse(parsedMappings);
        } catch {
          parsedMappings = {};
        }
      }
      templateInfo = {
        id: tpl.id,
        name: tpl.name,
        file_name: tpl.file_name,
        mappings: parsedMappings || {},
        tags: tpl.tags || [],
      };
    }

    return res.json({
      success: true,
      data: serializeBigInt({
        ...project,
        template: templateInfo,
      }),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: '???????????????????????????????????', error: error.message });
  }
});


function extractFiscalYearFromDynamicData(dynamicData: any, fallbackYear?: number): number {
  if (!dynamicData) return fallbackYear || 2568;
  try {
    const parsed = typeof dynamicData === 'string' ? JSON.parse(dynamicData) : dynamicData;
    // 1. Check DATERANGE or objects with start
    for (const [_, val] of Object.entries(parsed)) {
      if (val && typeof val === 'object' && !Array.isArray(val) && (val as any).start) {
        const match = String((val as any).start).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
        if (match) {
          let y = parseInt(match[1], 10);
          const m = parseInt(match[2], 10);
          if (y < 2400) y += 543;
          return m >= 10 ? y + 1 : y;
        }
      }
    }
    // 2. Check DATE fields or start_date keywords
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'string' && val) {
        const lk = key.toLowerCase();
        if (lk.includes('start') || lk.includes('begin') || lk.includes('period') || lk.includes('duration') || lk.includes('date')) {
          const match = val.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
          if (match) {
            let y = parseInt(match[1], 10);
            const m = parseInt(match[2], 10);
            if (y < 2400) y += 543;
            return m >= 10 ? y + 1 : y;
          }
        }
      }
    }
    // 3. If explicit fiscal_year inside dynamic_data
    if (parsed.fiscal_year) {
      const parsedFY = parseInt(String(parsed.fiscal_year), 10);
      if (!isNaN(parsedFY) && parsedFY > 2500) return parsedFY;
    }
  } catch {}
  return fallbackYear || 2568;
}

async function getBudgetCategoryResolver(dbClient: any) {
  let allCats = await dbClient.budgetCategory.findMany();
  
  // Ensure all 4 standard categories exist in DB (especially 'อื่น ๆ')
  const standardDefs = [
    { key: 'วัสดุ', name: 'ค่าวัสดุ (เอกสาร / อุปกรณ์อบรม / วัสดุฝึก)' },
    { key: 'ใช้สอย', name: 'ค่าใช้สอย (ค่าอาหารกลางวันและเครื่องดื่ม / ค่าสถานที่ / ค่าจ้างเหมา)' },
    { key: 'ตอบแทน', name: 'ค่าตอบแทน (วิทยากร / คณะกรรมการ)' },
    { key: 'อื่น', name: 'อื่น ๆ' },
  ];
  for (const def of standardDefs) {
    if (!allCats.some((c: any) => c.name.includes(def.key))) {
      try {
        const created = await dbClient.budgetCategory.create({
          data: { name: def.name, source_type: 'SUBSIDY' as const },
        });
        allCats.push(created);
      } catch (e) {
        allCats = await dbClient.budgetCategory.findMany();
      }
    }
  }

  const validIds = new Set(allCats.map((c: any) => c.id));
  const findId = (keyword: string) => {
    const found = allCats.find((c: any) => c.name.includes(keyword));
    return found ? found.id : allCats[0]?.id;
  };

  return (rawCatId: any, itemDescription?: string): number => {
    const catId = parseInt(String(rawCatId));
    if (validIds.has(catId)) {
      return catId;
    }
    // Hardcoded 1..4 mapping to real DB categories
    if (catId === 1) return findId('ตอบแทน');
    if (catId === 2) return findId('ใช้สอย');
    if (catId === 3) return findId('วัสดุ');
    if (catId === 4) return findId('อื่น');

    const desc = String(itemDescription || '');
    if (desc.includes('วิทยากร') || desc.includes('ตอบแทน')) return findId('ตอบแทน');
    if (desc.includes('อาหาร') || desc.includes('เครื่องดื่ม') || desc.includes('สถานที่') || desc.includes('จ้างเหมา') || desc.includes('ใช้สอย')) return findId('ใช้สอย');
    if (desc.includes('อื่น')) return findId('อื่น');
    if (desc.includes('วัสดุ') || desc.includes('เอกสาร') || desc.includes('กระดาษ') || desc.includes('อุปกรณ์')) return findId('วัสดุ');

    return findId('อื่น') || allCats[0]?.id || 1;
  };
}

// POST /api/v1/projects (Create project)
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const {
      title,
      fiscal_year,
      department_id,
      template_id,
      background,
      objectives,
      target_groups,
      expected_results,
      status = 'draft',
      dynamic_data,
      alignments = [],
      timelines = [],
      budget_items = [],
    } = req.body;

    const leaderId = BigInt(req.user!.id);
    let deptId = department_id ? parseInt(department_id) : null;

    if (!deptId && dynamic_data) {
      try {
        const parsed = typeof dynamic_data === 'string' ? JSON.parse(dynamic_data) : dynamic_data;
        if (parsed.leader_department_id) {
          deptId = parseInt(parsed.leader_department_id);
        } else if (parsed.leader_department_name) {
          const d = await prisma.department.findFirst({ where: { name: parsed.leader_department_name } });
          if (d) deptId = d.id;
        } else if (parsed.leader_position) {
          const posStr = String(parsed.leader_position);
          const allDepts = await prisma.department.findMany();
          const matched = allDepts.find((d: any) => posStr.includes(d.name));
          if (matched) deptId = matched.id;
        } else if (parsed.approver_division_id) {
          const d = await prisma.department.findFirst({ where: { division_id: parseInt(parsed.approver_division_id) } });
          if (d) deptId = d.id;
        }
      } catch {
        // ignore parse error
      }
    }

    if (!deptId) {
      const firstDept = await prisma.department.findFirst();
      deptId = firstDept ? firstDept.id : 1;
    }

    // Determine final fiscal year from start date / dynamic_data or payload
    let finalFiscalYear = fiscal_year ? parseInt(fiscal_year) : null;
    if (dynamic_data) {
      finalFiscalYear = extractFiscalYearFromDynamicData(dynamic_data, finalFiscalYear || undefined);
    }
    if (!finalFiscalYear || isNaN(finalFiscalYear)) {
      finalFiscalYear = 2568;
    }

    const resolveCatId = await getBudgetCategoryResolver(prisma);

    // Calculate total budget
    const totalBudget = Array.isArray(budget_items) && budget_items.length > 0
      ? budget_items.reduce((sum: number, item: any) => {
          const q = parseFloat(item.quantity) || 0;
          const p = parseFloat(item.unit_price) || 0;
          return sum + q * p;
        }, 0)
      : (req.body.total_budget !== undefined ? (Number(req.body.total_budget) || 0) : 0);

    const project = await prisma.project.create({
      data: {
        title,
        fiscal_year: finalFiscalYear,
        department_id: deptId,
        leader_id: leaderId,
        template_id: template_id ? parseInt(template_id) : null,
        background,
        objectives,
        target_groups,
        expected_results,
        dynamic_data: dynamic_data !== undefined ? (typeof dynamic_data === 'string' ? dynamic_data : JSON.stringify(dynamic_data)) : undefined,
        status: status === 'submitted' ? ProjectStatus.submitted : ProjectStatus.draft,
        total_budget: totalBudget,
        alignments: {
          create: (alignments || [])
            .map((id: any) => parseInt(String(id)))
            .filter((id: number) => !isNaN(id) && id > 0)
            .map((indicatorId: number) => ({
              indicator_id: indicatorId,
            })),
        },
        timelines: {
          create: (timelines || [])
            .filter((t: any) => t && t.activity_name)
            .map((t: any) => {
              const sDate = t.start_date ? new Date(t.start_date) : new Date();
              const eDate = t.end_date ? new Date(t.end_date) : sDate;
              const validSDate = !isNaN(sDate.getTime()) ? sDate : new Date();
              const validEDate = !isNaN(eDate.getTime()) ? eDate : validSDate;
              return {
                activity_name: String(t.activity_name || ''),
                start_date: validSDate,
                end_date: validEDate,
                location: String(t.location || ''),
                is_milestone: Boolean(t.is_milestone),
              };
            }),
        },
        budget_items: {
          create: (budget_items || [])
            .filter((b: any) => b && (b.description || b.total_amount || b.unit_price || b.quantity))
            .map((b: any) => {
              const q = parseFloat(b.quantity) || 0;
              const p = parseFloat(b.unit_price) || 0;
              return {
                category_id: resolveCatId(b.category_id, b.description),
                description: String(b.description || '-'),
                quantity: q,
                unit: String(b.unit || 'ชิ้น'),
                unit_price: p,
                total_amount: Math.round(q * p * 100) / 100,
              };
            }),
        },
      },
    });

    // If submitted, create Step 1 approval queue (Head of Dept)
    if (status === 'submitted') {
      const headOfDept =
        (await prisma.user.findFirst({
          where: {
            department_id: deptId,
            role: 'HEAD_DEPT',
          },
        })) ||
        (await prisma.user.findFirst({

          where: { role: 'HEAD_DEPT' },
        })) ||
        (await prisma.user.findFirst({
          where: { role: 'ADMIN' },
        }));

      if (headOfDept) {
        await prisma.projectApproval.create({
          data: {
            project_id: project.id,
            step_order: 1,
            approver_id: headOfDept.id,
            status: ApprovalStatus.PENDING,
            comment: 'เสนอขออนุมัติโครงการ รอหัวหน้าแผนก/งานพิจารณา',
          },
        });

        // Send notification to Head of Department
        notificationService.createNotification({
          userId: headOfDept.id,
          title: 'มีโครงการใหม่รอพิจารณาอนุมัติ (ขั้นที่ 1)',
          message: `โครงการ "${project.title}" ถูกเสนอโดย ${req.user!.full_name} รอการพิจารณาเห็นชอบจากท่าน`,
          type: NotificationType.PROJECT_SUBMITTED,
          linkUrl: `/approvals`,
        }).catch(err => console.error('Notification dispatch error:', err));
      }
    }

    // Broadcast Realtime Data Update to all connected clients
    try {
      sseManager.broadcast('data_update', {
        scope: 'PROJECTS',
        action: 'CREATED',
        projectId: project.id.toString(),
        status: project.status,
        leaderId: project.leader_id.toString(),
        departmentId: project.department_id,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {}

    logActivity({
      userId: req.user?.id,
      action: status === 'submitted' ? 'PROJECT_SUBMIT' : 'PROJECT_CREATE',
      module: 'PROJECT',
      targetId: project.id,
      targetType: 'Project',
      description: `สร้างโครงการใหม่ "${project.title}" (${project.project_code || 'ไม่มีรหัส'}, งบประมาณ: ${Number(project.total_budget).toLocaleString()} บาท, สถานะ: ${project.status})`,
      newData: project,
      req,
    });

    return res.status(201).json({
      success: true,
      message: 'สร้างโครงการเรียบร้อยแล้ว',
      data: serializeBigInt(project),
    });
  } catch (error: any) {
    console.error('Create project error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการสร้างโครงการ', error: error.message });
  }
});

// PUT /api/v1/projects/:id (Update project)

router.put('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const projectId = BigInt(id);

    const existingProject = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!existingProject) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    // Permission check: leader, head dept, deputy, planner, admin can edit/save summary
    const isLeader = existingProject.leader_id === BigInt(req.user!.id);
    const userRole = String(req.user?.role || '');
    const isAdmin = userRole === 'ADMIN' || userRole === 'PLANNING_OFFICER' || userRole === 'DIRECTOR';
    if (!isLeader && !isAdmin && userRole !== 'HEAD_DEPT' && userRole !== 'DEPUTY_DIRECTOR') {
      return res.status(403).json({ success: false, message: 'คุณไม่มีสิทธิ์แก้ไขข้อมูลโครงการนี้' });
    }

    const {
      title,
      fiscal_year,
      department_id,
      leader_id,
      template_id,
      background,
      objectives,
      target_groups,
      expected_results,
      status,
      dynamic_data,
      actual_spent,
      alignments,
      timelines,
      budget_items,
    } = req.body;

    // Resolve leader_id if explicitly provided or dynamically changed via leader_name
    let finalLeaderId: bigint | undefined = leader_id ? BigInt(leader_id) : undefined;
    if (!finalLeaderId && dynamic_data) {
      try {
        let parsed = dynamic_data;
        while (typeof parsed === 'string') {
          parsed = JSON.parse(parsed);
        }
        if (parsed && typeof parsed === 'object') {
          const lName = parsed.leader_name || parsed.responsible_person || parsed.proposer_name;
          if (lName && typeof lName === 'string' && lName.trim()) {
            const matchedUser = await prisma.user.findFirst({
              where: {
                full_name: lName.trim(),
              },
              select: { id: true },
            });
            if (matchedUser) {
              finalLeaderId = matchedUser.id;
            }
          }
        }
      } catch (e) {}
    }

    const hasBudgetItems = Array.isArray(budget_items);
    const hasTimelines = Array.isArray(timelines);
    const hasAlignments = Array.isArray(alignments);

    const totalBudget = hasBudgetItems && budget_items.length > 0
      ? budget_items.reduce((sum: number, item: any) => {
          const q = parseFloat(item.quantity) || 0;
          const p = parseFloat(item.unit_price) || 0;
          return sum + q * p;
        }, 0)
      : (req.body.total_budget !== undefined
          ? (Number(req.body.total_budget) || 0)
          : existingProject.total_budget);

    // Wrap in transaction to prevent partial updates
    const updatedProject = await prisma.$transaction(async (tx) => {
      const resolveCatId = await getBudgetCategoryResolver(tx);

      // Only delete and recreate relations if they were explicitly provided in request
      if (hasAlignments) {
        await tx.projectAlignment.deleteMany({ where: { project_id: projectId } });
      }
      if (hasTimelines) {
        await tx.projectTimeline.deleteMany({ where: { project_id: projectId } });
      }
      if (hasBudgetItems) {
        await tx.projectBudgetItem.deleteMany({ where: { project_id: projectId } });
      }

      // Prepare leader connection if changed
      const leaderConnect = finalLeaderId
        ? { leader: { connect: { id: finalLeaderId } } }
        : {};

      // Prepare department connection if provided
      let deptConnect = {};
      if (department_id !== undefined) {
        const parsedDeptId = parseInt(String(department_id));
        if (!isNaN(parsedDeptId) && parsedDeptId > 0) {
          deptConnect = { department: { connect: { id: parsedDeptId } } };
        }
      }

      // Parse fiscal year safely
      let parsedFiscalYear = existingProject.fiscal_year;
      if (dynamic_data !== undefined) {
        parsedFiscalYear = extractFiscalYearFromDynamicData(
          dynamic_data,
          fiscal_year !== undefined && !isNaN(parseInt(String(fiscal_year)))
            ? parseInt(String(fiscal_year))
            : existingProject.fiscal_year
        );
      } else if (fiscal_year !== undefined && !isNaN(parseInt(String(fiscal_year)))) {
        parsedFiscalYear = parseInt(String(fiscal_year));
      }

      // Parse template_id safely
      const parsedTemplateId = template_id !== undefined
        ? (template_id && !isNaN(parseInt(String(template_id))) ? parseInt(String(template_id)) : null)
        : existingProject.template_id;

      return await tx.project.update({
        where: { id: projectId },
        data: {
          title: title !== undefined ? title : existingProject.title,
          fiscal_year: parsedFiscalYear,
          template_id: parsedTemplateId,
          ...leaderConnect,
          ...deptConnect,
          background: background !== undefined ? background : existingProject.background,
          objectives: objectives !== undefined ? objectives : existingProject.objectives,
          target_groups: target_groups !== undefined ? target_groups : existingProject.target_groups,
          expected_results: expected_results !== undefined ? expected_results : existingProject.expected_results,
          status: status ? (status as ProjectStatus) : existingProject.status,
          dynamic_data: (dynamic_data !== undefined ? (typeof dynamic_data === 'string' ? dynamic_data : JSON.stringify(dynamic_data)) : existingProject.dynamic_data) as any,
          total_budget: totalBudget,
          actual_spent: actual_spent !== undefined ? Number(actual_spent) : existingProject.actual_spent,
          ...(hasAlignments
            ? {
                alignments: {
                  create: alignments
                    .map((id: any) => parseInt(String(id)))
                    .filter((id: number) => !isNaN(id) && id > 0)
                    .map((indicatorId: number) => ({
                      indicator_id: indicatorId,
                    })),
                },
              }
            : {}),
          ...(hasTimelines
            ? {
                timelines: {
                  create: timelines
                    .filter((t: any) => t && t.activity_name)
                    .map((t: any) => {
                      const sDate = t.start_date ? new Date(t.start_date) : new Date();
                      const eDate = t.end_date ? new Date(t.end_date) : sDate;
                      const validSDate = !isNaN(sDate.getTime()) ? sDate : new Date();
                      const validEDate = !isNaN(eDate.getTime()) ? eDate : validSDate;
                      return {
                        activity_name: String(t.activity_name || ''),
                        start_date: validSDate,
                        end_date: validEDate,
                        location: String(t.location || ''),
                        is_milestone: Boolean(t.is_milestone),
                      };
                    }),
                },
              }
            : {}),
          ...(hasBudgetItems
            ? {
                budget_items: {
                  create: budget_items
                    .filter((b: any) => b && (b.description || b.total_amount || b.unit_price || b.quantity))
                    .map((b: any) => {
                      const q = parseFloat(b.quantity) || 0;
                      const p = parseFloat(b.unit_price) || 0;
                      return {
                        category_id: resolveCatId(b.category_id, b.description),
                        description: String(b.description || '-'),
                        quantity: q,
                        unit: String(b.unit || 'ชิ้น'),
                        unit_price: p,
                        total_amount: Math.round(q * p * 100) / 100,
                      };
                    }),
                },
              }
            : {}),
        },
      });
    });

    // If submitted via PUT (e.g. from edit page or resubmission), ensure Step 1 approval is created/pending
    if (status === 'submitted') {
      const deptId = updatedProject.department_id;
      const headOfDept =
        (await prisma.user.findFirst({
          where: {
            department_id: deptId,
            role: 'HEAD_DEPT',
          },
        })) ||
        (await prisma.user.findFirst({
          where: { role: 'HEAD_DEPT' },
        })) ||
        (await prisma.user.findFirst({
          where: { role: 'ADMIN' },
        }));

      if (headOfDept) {
        // Clean up any subsequent steps (step 2, 3, 4) from previous approval cycles to reset flow cleanly
        await prisma.projectApproval.deleteMany({
          where: {
            project_id: projectId,
            step_order: { gt: 1 },
          },
        });

        // Find if there is an existing Step 1 approval
        const existingStep1 = await prisma.projectApproval.findFirst({
          where: { project_id: projectId, step_order: 1 },
        });

        if (existingStep1) {
          await prisma.projectApproval.update({
            where: { id: existingStep1.id },
            data: {
              status: ApprovalStatus.PENDING,
              approver_id: headOfDept.id,
              comment: 'ยื่นเสนอโครงการใหม่หลังการแก้ไข รอหัวหน้าแผนก/งานพิจารณา',
              signed_at: null,
            },
          });
        } else {
          await prisma.projectApproval.create({
            data: {
              project_id: projectId,
              step_order: 1,
              approver_id: headOfDept.id,
              status: ApprovalStatus.PENDING,
              comment: 'เสนอขออนุมัติโครงการ รอหัวหน้าแผนก/งานพิจารณา',
            },
          });
        }

        // Send notification to Head of Department
        notificationService.createNotification({
          userId: headOfDept.id,
          title: 'มีโครงการใหม่รอพิจารณาอนุมัติ (ขั้นที่ 1)',
          message: `โครงการ "${updatedProject.title}" ถูกเสนอโดย ${req.user!.full_name} รอการพิจารณาเห็นชอบจากท่าน`,
          type: NotificationType.PROJECT_SUBMITTED,
          linkUrl: `/approvals`,
        }).catch(err => console.error('Notification dispatch error:', err));
      }
    }

    // Broadcast Realtime Data Update to all connected clients
    try {
      sseManager.broadcast('data_update', {
        scope: 'PROJECTS',
        action: 'UPDATED',
        projectId: updatedProject.id.toString(),
        status: updatedProject.status,
        leaderId: updatedProject.leader_id.toString(),
        departmentId: updatedProject.department_id,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {}

    logActivity({
      userId: req.user?.id,
      action: 'PROJECT_UPDATE',
      module: 'PROJECT',
      targetId: updatedProject.id,
      targetType: 'Project',
      description: `แก้ไขข้อมูลโครงการ "${updatedProject.title}" (${updatedProject.project_code || 'ไม่มีรหัส'})`,
      oldData: existingProject,
      newData: updatedProject,
      req,
    });

    return res.json({
      success: true,
      message: 'บันทึกการแก้ไขเรียบร้อยแล้ว',
      data: serializeBigInt(updatedProject),
    });
  } catch (error: any) {
    console.error('Update project error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการแก้ไขโครงการ', error: error.message });
  }
});

// PATCH /api/v1/projects/:id/summary (Direct save for summary data)
router.patch('/:id/summary', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const projectId = BigInt(id);

    const existingProject = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!existingProject) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    const { dynamic_data, actual_spent } = req.body;

    const updated = await prisma.project.update({
      where: { id: projectId },
      data: {
        dynamic_data: (dynamic_data !== undefined ? (typeof dynamic_data === 'string' ? dynamic_data : JSON.stringify(dynamic_data)) : existingProject.dynamic_data) as any,
        actual_spent: actual_spent !== undefined ? Number(actual_spent) : existingProject.actual_spent,
      },
    });

    return res.json({
      success: true,
      message: 'บันทึกข้อมูลสรุปโครงการเรียบร้อยแล้ว',
      data: serializeBigInt(updated),
    });
  } catch (error: any) {
    console.error('Save summary error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการบันทึกข้อมูลสรุป', error: error.message });
  }
});

// DELETE /api/v1/projects/:id (Delete draft project)
router.delete('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const projectId = BigInt(id);

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        documents: true,
        approvals: {
          orderBy: { step_order: 'asc' },
        },
      },
    });

    if (!project) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    // Check if project has reached or passed Director stage (step 4 / planning_approved or later)
    const isAtOrPastDirectorStage =
      project.status === 'planning_approved' ||
      project.status === 'approved' ||
      project.status === 'in_progress' ||
      project.status === 'completed' ||
      project.approvals?.some((a: any) => a.step_order === 4 && (a.status === 'APPROVED' || a.status === 'PENDING'));

    if (isAtOrPastDirectorStage) {
      return res.status(400).json({
        success: false,
        message: 'ไม่สามารถลบโครงการที่อยู่ในหรือผ่านขั้นตอนการพิจารณาของผู้อำนวยการแล้วได้',
      });
    }

    // Permission check: only leader or admin can delete
    const isAdmin = req.user!.role === 'ADMIN';
    if (project.leader_id !== BigInt(req.user!.id) && !isAdmin) {
      return res.status(403).json({ success: false, message: 'ไม่มีสิทธิ์ในการลบโครงการนี้' });
    }

    // Status check: non-admin can only delete draft and rejected status; admin can delete any status (except Director stage and beyond, blocked above)
    if (!isAdmin && project.status !== 'draft' && project.status !== 'rejected') {
      return res.status(400).json({
        success: false,
        message: 'สามารถลบได้เฉพาะโครงการที่เป็นแบบร่าง (Draft) หรือไม่ได้รับการอนุมัติ (Rejected) เท่านั้น',
      });
    }

    // Clean up uploaded documents files on disk
    if (project.documents && project.documents.length > 0) {
      for (const doc of project.documents) {
        if (doc.file_path && fs.existsSync(doc.file_path)) {
          try {
            fs.unlinkSync(doc.file_path);
          } catch (err) {
            console.warn('Cannot delete document file from disk:', err);
          }
        }
      }
    }

    // Delete project (cascades to alignments, timelines, budget_items, approvals, documents)
    await prisma.project.delete({
      where: { id: projectId },
    });

    // Broadcast Realtime Data Update to all connected clients
    try {
      sseManager.broadcast('data_update', {
        scope: 'PROJECTS',
        action: 'DELETED',
        projectId: projectId.toString(),
        leaderId: project.leader_id.toString(),
        departmentId: project.department_id,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {}

    logActivity({
      userId: req.user?.id,
      action: 'PROJECT_DELETE',
      module: 'PROJECT',
      targetId: projectId,
      targetType: 'Project',
      description: `ลบโครงการ "${project.title}" (${project.project_code || 'ไม่มีรหัส'})`,
      oldData: project,
      req,
    });

    return res.json({
      success: true,
      message: 'ลบโครงการเรียบร้อยแล้ว',
    });
  } catch (error: any) {
    console.error('Delete project error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการลบโครงการ', error: error.message });
  }
});

// POST /api/v1/projects/:id/submit
router.post('/:id/submit', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const projectId = BigInt(id);

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: { department: true },
    });

    if (!project) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    // Check if there was an approval step that requested revision
    const revisionStep = await prisma.projectApproval.findFirst({
      where: {
        project_id: projectId,
        status: ApprovalStatus.REVISION_REQUESTED,
      },
      orderBy: { step_order: 'desc' },
      include: { approver: true },
    });

    let targetStepOrder = 1;
    let targetApproverId: bigint | null = null;
    let targetApproverName = '';
    let targetNotificationTitle = '';
    let newProjectStatus: ProjectStatus = ProjectStatus.submitted;

    if (revisionStep) {
      // If revision was requested by a specific step, route back to that step!
      targetStepOrder = revisionStep.step_order;
      targetApproverId = revisionStep.approver_id;
      targetApproverName = revisionStep.approver?.full_name || '';

      if (targetStepOrder === 1) {
        newProjectStatus = ProjectStatus.submitted;
        targetNotificationTitle = 'โครงการได้รับการแก้ไขแล้ว รอพิจารณาเห็นชอบ (ขั้นที่ 1 - หัวหน้าแผนก)';
      } else if (targetStepOrder === 2) {
        newProjectStatus = ProjectStatus.dept_approved;
        targetNotificationTitle = 'โครงการได้รับการแก้ไขแล้ว รอพิจารณาเห็นชอบ (ขั้นที่ 2 - รอง ผอ.)';
      } else if (targetStepOrder === 3) {
        newProjectStatus = ProjectStatus.deputy_approved;
        targetNotificationTitle = 'โครงการได้รับการแก้ไขแล้ว รอตรวจสอบงบประมาณ (ขั้นที่ 3 - งานแผนงาน)';
      } else if (targetStepOrder === 4) {
        newProjectStatus = ProjectStatus.planning_approved;
        targetNotificationTitle = 'โครงการได้รับการแก้ไขแล้ว รอผู้อำนวยการอนุมัติ (ขั้นที่ 4 - ผู้อำนวยการ)';
      }
    } else {
      // First-time submission: find Head of Department (Step 1)
      const head =
        (await prisma.user.findFirst({
          where: {
            department_id: project.department_id,
            role: 'HEAD_DEPT',
          },
        })) ||
        (await prisma.user.findFirst({
          where: { role: 'HEAD_DEPT' },
        })) ||
        (await prisma.user.findFirst({
          where: { role: 'ADMIN' },
        }));

      if (head) {
        targetApproverId = head.id;
        targetApproverName = head.full_name;
      }
      targetNotificationTitle = 'มีโครงการใหม่รอพิจารณาอนุมัติ (ขั้นที่ 1 - หัวหน้าแผนก)';
    }

    if (!targetApproverId) {
      const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
      targetApproverId = admin ? admin.id : project.leader_id;
    }

    // Update project status
    await prisma.project.update({
      where: { id: projectId },
      data: { status: newProjectStatus },
    });

    // Reset target step approval to PENDING
    const existingTargetStep = await prisma.projectApproval.findFirst({
      where: { project_id: projectId, step_order: targetStepOrder },
    });

    if (existingTargetStep) {
      await prisma.projectApproval.update({
        where: { id: existingTargetStep.id },
        data: {
          status: ApprovalStatus.PENDING,
          approver_id: targetApproverId,
          comment: revisionStep
            ? `ผู้เสนอโครงการได้แก้ไขและส่งกลับมาให้พิจารณาอีกครั้ง (รอบแก้ไข)`
            : `ยื่นเสนอขออนุมัติโครงการใหม่ รอการพิจารณาเห็นชอบ`,
          signed_at: null,
        },
      });
    } else {
      await prisma.projectApproval.create({
        data: {
          project_id: projectId,
          step_order: targetStepOrder,
          approver_id: targetApproverId,
          status: ApprovalStatus.PENDING,
          comment: `เสนอขออนุมัติโครงการตามสายการบังคับบัญชา`,
        },
      });
    }

    // Delete any subsequent steps beyond targetStepOrder if any exist in broken state
    await prisma.projectApproval.deleteMany({
      where: {
        project_id: projectId,
        step_order: { gt: targetStepOrder },
      },
    });

    // Send Notification to target approver
    notificationService.createNotification({
      userId: targetApproverId,
      title: targetNotificationTitle,
      message: revisionStep
        ? `โครงการ "${project.title}" ได้รับการปรับปรุงแก้ไขตามข้อเสนอแนะแล้ว และส่งกลับมาให้ท่านพิจารณาอีกครั้ง`
        : `โครงการ "${project.title}" ถูกเสนอโดย ${req.user!.full_name} รอการพิจารณาเห็นชอบจากท่าน`,
      type: NotificationType.APPROVAL_REQUIRED,
      linkUrl: `/approvals`,
    }).catch((err) => console.error('Notification dispatch error:', err));

    // Broadcast Realtime Data Update to all connected clients
    try {
      sseManager.broadcast('data_update', {
        scope: 'PROJECTS',
        action: 'SUBMITTED',
        projectId: projectId.toString(),
        leaderId: project.leader_id.toString(),
        departmentId: project.department_id,
        targetStepOrder,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {}

    const stepLabel = targetStepOrder === 4 ? 'ผู้อำนวยการ' : targetStepOrder === 3 ? 'งานแผนงาน' : targetStepOrder === 2 ? 'รองผู้อำนวยการ' : 'หัวหน้าแผนก';

    logActivity({
      userId: req.user?.id,
      action: 'PROJECT_SUBMIT',
      module: 'PROJECT',
      targetId: projectId,
      targetType: 'Project',
      description: revisionStep
        ? `ส่งโครงการ "${project.title}" ที่แก้ไขแล้วกลับไปยัง "${stepLabel}"`
        : `ส่งเสนอโครงการ "${project.title}" เข้าสู่สายการอนุมัติขั้นที่ 1 (${stepLabel})`,
      req,
    });

    return res.json({
      success: true,
      message: revisionStep
        ? `ส่งโครงการที่แก้ไขแล้วกลับไปยัง "${stepLabel}" เรียบร้อยแล้ว`
        : `ส่งเสนอโครงการเข้าสู่สายการอนุมัติเรียบร้อยแล้ว`,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด', error: error.message });
  }
});

// =========================================================================
// Scanned Files / Attached Documents Management
// =========================================================================

// POST /api/v1/projects/:id/documents (Upload scanned document or attachment)
router.post('/:id/documents', authenticate, handleUploadDoc, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const projectId = BigInt(id);

    const project = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    // Check permissions to attach documents
    const isOwner = project.leader_id === BigInt(req.user!.id);
    const userRole = String(req.user?.role || '');
    const isAdminOrPlanner = userRole === 'ADMIN' || userRole === 'PLANNING_OFFICER' || userRole === 'DIRECTOR';
    const isApprover = userRole === 'HEAD_DEPT' || userRole === 'DEPUTY_DIRECTOR';

    if (!isOwner && !isAdminOrPlanner && !isApprover) {
      return res.status(403).json({ success: false, message: 'คุณไม่มีสิทธิ์แนบไฟล์ในโครงการนี้' });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'กรุณาเลือกไฟล์ที่ต้องการอัปโหลด' });
    }

    const originalName = fixThaiEncoding(req.file.originalname);
    const filePath = req.file.path;
    const fileType = path.extname(originalName).replace('.', '').toLowerCase();

    const doc = await prisma.projectDocument.create({
      data: {
        project_id: projectId,
        file_name: originalName,
        file_path: filePath,
        file_type: fileType,
        is_generated: false,
      },
    });

    return res.status(201).json({
      success: true,
      message: 'อัปโหลดไฟล์เอกสารแนบเรียบร้อยแล้ว',
      data: serializeBigInt(doc),
    });
  } catch (error: any) {
    console.error('Upload document error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการอัปโหลดไฟล์', error: error.message });
  }
});

// POST /api/v1/projects/:id/cover-image (Upload project summary cover image)
router.post('/:id/cover-image', authenticate, handleUploadDoc, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const projectId = BigInt(id);

    const project = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'กรุณาเลือกไฟล์ภาพที่ต้องการอัปโหลด' });
    }

    const filename = req.file.filename;
    const relativeUrl = `/storage/documents/${filename}`;

    // Update dynamic_data with cover_image
    let dynamicData: any = {};
    if (project.dynamic_data) {
      try {
        dynamicData = typeof project.dynamic_data === 'string' ? JSON.parse(project.dynamic_data) : project.dynamic_data;
      } catch {
        dynamicData = {};
      }
    }

    dynamicData.cover_image = relativeUrl;

    await prisma.project.update({
      where: { id: projectId },
      data: {
        dynamic_data: JSON.stringify(dynamicData),
      },
    });

    return res.status(200).json({
      success: true,
      message: 'อัปโหลดรูปภาพหน้าปกสำเร็จ',
      data: {
        imageUrl: relativeUrl,
        filename: req.file.filename,
      },
    });
  } catch (error: any) {
    console.error('Upload cover image error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการอัปโหลดรูปภาพหน้าปก', error: error.message });
  }
});

// GET /api/v1/projects/:id/documents (List all documents of project)
router.get('/:id/documents', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const docs = await prisma.projectDocument.findMany({
      where: { project_id: BigInt(id) },
      orderBy: { created_at: 'desc' },
    });

    return res.json({ success: true, data: serializeBigInt(docs) });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการดึงรายการเอกสาร', error: error.message });
  }
});

// DELETE /api/v1/projects/:id/documents/:docId (Delete document)
router.delete('/:id/documents/:docId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { docId } = req.params;
    const doc = await prisma.projectDocument.findUnique({
      where: { id: BigInt(docId) },
    });

    if (!doc) {
      return res.status(404).json({ success: false, message: 'ไม่พบไฟล์เอกสาร' });
    }

    if (fs.existsSync(doc.file_path)) {
      try {
        fs.unlinkSync(doc.file_path);
      } catch (err) {
        console.warn('Cannot delete file from disk:', err);
      }
    }

    await prisma.projectDocument.delete({
      where: { id: BigInt(docId) },
    });

    return res.json({ success: true, message: 'ลบไฟล์เอกสารเรียบร้อยแล้ว' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการลบเอกสาร', error: error.message });
  }
});

// GET /api/v1/projects/documents/:docId/download
router.get('/documents/:docId/download', optionalAuthenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { docId } = req.params;
    const doc = await prisma.projectDocument.findUnique({
      where: { id: BigInt(docId) },
    });

    if (!doc || !fs.existsSync(doc.file_path)) {
      return res.status(404).json({ success: false, message: 'ไม่พบไฟล์เอกสารบนระบบ' });
    }

    return res.download(doc.file_path, doc.file_name);
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการดาวน์โหลดเอกสาร', error: error.message });
  }
});

// GET /api/v1/projects/documents/:docId/view (Inline preview for PDF and images)
router.get('/documents/:docId/view', optionalAuthenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { docId } = req.params;
    const doc = await prisma.projectDocument.findUnique({
      where: { id: BigInt(docId) },
    });

    if (!doc || !fs.existsSync(doc.file_path)) {
      return res.status(404).json({ success: false, message: 'ไม่พบไฟล์เอกสารบนระบบ' });
    }

    const ext = path.extname(doc.file_path).toLowerCase();
    let contentType = 'application/octet-stream';
    if (ext === '.pdf') contentType = 'application/pdf';
    else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
    else if (ext === '.png') contentType = 'image/png';
    else if (ext === '.gif') contentType = 'image/gif';
    else if (ext === '.webp') contentType = 'image/webp';
    else if (ext === '.docx') contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (ext === '.doc') contentType = 'application/msword';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.file_name)}"`);
    const stream = fs.createReadStream(doc.file_path);
    return stream.pipe(res);
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการเปิดดูเอกสาร', error: error.message });
  }
});

// =========================================================================
// Print Summary / Export DOCX from approved project template
// =========================================================================

// GET /api/v1/projects/:id/summary-template-scan (Scan docx template and return AST)
router.get('/:id/summary-template-scan', async (req: any, res: Response) => {
  try {
    const { id } = req.params;
    const project = await prisma.project.findUnique({
      where: { id: BigInt(id) },
      include: {
        department: { include: { division: true } },
        leader: true,
        timelines: { orderBy: { start_date: 'asc' } },
        budget_items: true,
      },
    });

    if (!project) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    const templates = await (prisma as any).documentTemplate.findMany({
      where: { is_active: true },
      include: { tags: true },
      orderBy: [{ is_default: 'desc' }, { created_at: 'desc' }],
    });

    let summaryTpl = templates.find((t: any) =>
      t.default_type === 'FULL_SUMMARY' ||
      t.default_type === 'SUMMARY' ||
      (t.name && (t.name.includes('สรุป') || t.name.includes('เล่ม'))) ||
      (t.file_name && (t.file_name.includes('สรุป') || t.file_name.includes('เล่ม')))
    );

    if (!summaryTpl && templates.length > 0) {
      summaryTpl = templates[0];
    }

    if (!summaryTpl || !fs.existsSync(summaryTpl.file_path)) {
      return res.status(404).json({ success: false, message: 'ไม่พบไฟล์แม่แบบเล่มสรุปโครงการบนระบบ' });
    }

    const buf = fs.readFileSync(summaryTpl.file_path);
    const scanResult = scanDocxTemplate(buf);

    return res.json({
      success: true,
      data: {
        templateId: summaryTpl.id.toString(),
        templateName: summaryTpl.name,
        scanResult,
      },
    });
  } catch (error: any) {
    console.error('Scan summary template error:', error);
    return res.status(500).json({ success: false, message: error.message || 'เกิดข้อผิดพลาดในการสแกนแม่แบบ' });
  }
});

// PATCH /api/v1/projects/:id/summary (Update project summary notes, actual spent, and dynamic_data)
router.patch('/:id/summary', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const projectId = BigInt(id);

    const existingProject = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!existingProject) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    const { dynamic_data, actual_spent } = req.body;

    let updatedDynamicData: any = {};
    if (dynamic_data !== undefined) {
      if (typeof dynamic_data === 'string') {
        try {
          updatedDynamicData = JSON.parse(dynamic_data);
        } catch {
          updatedDynamicData = dynamic_data;
        }
      } else {
        updatedDynamicData = dynamic_data;
      }
    }

    const updated = await prisma.project.update({
      where: { id: projectId },
      data: {
        ...(dynamic_data !== undefined ? { dynamic_data: typeof dynamic_data === 'string' ? dynamic_data : JSON.stringify(dynamic_data) } : {}),
        ...(actual_spent !== undefined ? { actual_spent: Number(actual_spent) || 0 } : {}),
      },
    });

    return res.json({
      success: true,
      message: 'บันทึกข้อมูลสรุปผลโครงการเรียบร้อยแล้ว',
      data: serializeBigInt(updated),
    });
  } catch (error: any) {
    console.error('Update summary error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการบันทึกสรุปโครงการ', error: error.message });
  }
});

async function generateProjectSummaryDocx(id: string | bigint, options?: { templateType?: string; templateId?: number | string; dynamicDataOverride?: any }) {
  const projectId = BigInt(id);

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      department: { include: { division: true } },
      leader: true,
      timelines: { orderBy: { start_date: 'asc' } },
      budget_items: { include: { category: true } },
      alignments: { include: { indicator: { include: { plan: true } } } },
      approvals: { include: { approver: true }, orderBy: { step_order: 'asc' } },
    },
  });

  if (!project) {
    throw new Error('ไม่พบข้อมูลโครงการ');
  }

  // Parse dynamic_data
  let dynamicData: any = {};
  if (project.dynamic_data) {
    let temp = project.dynamic_data;
    while (typeof temp === 'string') {
      try { temp = JSON.parse(temp); } catch { break; }
    }
    dynamicData = temp || {};
  }

  // Merge override dynamic data if provided
  if (options?.dynamicDataOverride && typeof options.dynamicDataOverride === 'object') {
    dynamicData = {
      ...dynamicData,
      ...options.dynamicDataOverride,
    };
  }

  // Find summary template
  const templates = await (prisma as any).documentTemplate.findMany({
    where: { is_active: true },
    include: { tags: true },
    orderBy: [{ created_at: 'desc' }],
  });

  let summaryTpl: any = null;

  if (options?.templateId) {
    summaryTpl = templates.find((t: any) => String(t.id) === String(options.templateId));
  }

  if (!summaryTpl && options?.templateType === 'SHORT_SUMMARY') {
    summaryTpl = templates.find((t: any) =>
      t.default_type === 'SHORT_SUMMARY' ||
      (t.name && (t.name.includes('แผ่นเดียว') || t.name.toLowerCase().includes('one-page') || t.name.toLowerCase().includes('short_summary'))) ||
      (t.file_name && (t.file_name.includes('แผ่นเดียว') || t.file_name.toLowerCase().includes('one-page') || t.file_name.toLowerCase().includes('short_summary')))
    );
  }

  if (!summaryTpl && options?.templateType === 'FULL_SUMMARY') {
    summaryTpl = templates.find((t: any) =>
      t.default_type === 'FULL_SUMMARY' ||
      (t.name && (t.name.includes('เล่ม') || t.name.includes('รายงานผล') || t.name.toLowerCase().includes('full_summary'))) ||
      (t.file_name && (t.file_name.includes('เล่ม') || t.file_name.includes('รายงานผล') || t.file_name.toLowerCase().includes('full_summary')))
    );
  }

  if (!summaryTpl) {
    summaryTpl = templates.find((t: any) =>
      t.default_type === 'FULL_SUMMARY' ||
      t.default_type === 'SHORT_SUMMARY' ||
      t.default_type === 'SUMMARY' ||
      (t.name && (t.name.includes('สรุป') || t.name.includes('แผ่นเดียว') || t.name.includes('เล่ม'))) ||
      (t.file_name && (t.file_name.includes('สรุป') || t.file_name.includes('แผ่นเดียว') || t.file_name.includes('เล่ม')))
    );
  }

  if (!summaryTpl && templates.length > 0) {
    summaryTpl = templates[0];
  }

  if (!summaryTpl) {
    throw new Error('ไม่พบไฟล์แม่แบบสรุปโครงการบนระบบ');
  }

  const resolvedPath = resolveTemplateFilePath(summaryTpl.file_path);
  if (!resolvedPath || !fs.existsSync(resolvedPath)) {
    throw new Error(`ไม่พบไฟล์แม่แบบเอกสารที่ตำแหน่ง ${summaryTpl.file_path}`);
  }

  // Format helper
  const formatThai = (d: any) => {
    if (!d) return '-';
    const dateObj = new Date(d);
    if (isNaN(dateObj.getTime())) {
      return String(d).replace(/พ\.ศ\.\s*/g, '');
    }
    const months = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
    return `${dateObj.getDate()} ${months[dateObj.getMonth()]} ${dateObj.getFullYear() + 543}`;
  };

  // Format objectives list
  let rawObjectives: any[] = [];
  if (Array.isArray(dynamicData.objectives) && dynamicData.objectives.length > 0) {
    rawObjectives = dynamicData.objectives;
  } else if (Array.isArray(project.objectives) && project.objectives.length > 0) {
    rawObjectives = project.objectives;
  }
  const extractText = (val: any): string => {
    if (val === null || val === undefined) return '';
    let target = val;
    if (typeof target === 'string' && (target.startsWith('{') || target.startsWith('['))) {
      try { target = JSON.parse(target); } catch {}
    }
    if (typeof target === 'object' && target !== null) {
      return target.description || target.title || target.name || target.item || target.text || Object.values(target)[0] || '';
    }
    return String(target);
  };

  const formattedObjectives = rawObjectives.map((obj: any, idx: number) => {
    const text = extractText(obj);
    return {
      _index: idx + 1,
      index: idx + 1,
      item: text,
      name: text,
      title: text,
      description: text,
    };
  });

  // Determine start / end dates
  let rawStartDate: any = '';
  let rawEndDate: any = '';

  for (const [_, v] of Object.entries(dynamicData)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const obj = v as any;
      if (obj.start && !rawStartDate) rawStartDate = obj.start;
      if (obj.end && !rawEndDate) rawEndDate = obj.end;
      if (obj.startDate && !rawStartDate) rawStartDate = obj.startDate;
      if (obj.endDate && !rawEndDate) rawEndDate = obj.endDate;
    }
  }

  if (Array.isArray(project.timelines) && project.timelines.length > 0) {
    if (!rawStartDate && project.timelines[0].start_date) {
      rawStartDate = project.timelines[0].start_date;
    }
    const lastTimeline = project.timelines[project.timelines.length - 1];
    if (!rawEndDate && (lastTimeline.end_date || lastTimeline.start_date)) {
      rawEndDate = lastTimeline.end_date || lastTimeline.start_date;
    }
  }

  if (!rawStartDate || !rawEndDate) {
    for (const [_, v] of Object.entries(dynamicData)) {
      if (typeof v === 'string' && (v.includes('ถึง') || v.includes(' – ') || v.includes(' - '))) {
        const parts = v.split(/\s+(?:ถึง|–|-)\s+/);
        if (parts.length >= 2) {
          if (!rawStartDate) rawStartDate = parts[0].trim();
          if (!rawEndDate) rawEndDate = parts[1].trim();
          break;
        }
      }
    }
  }

  if (!rawStartDate) {
    rawStartDate = dynamicData.start_date || dynamicData.real_date_start || dynamicData.project_start_date || (project as any).start_date || '';
  }
  if (!rawEndDate) {
    rawEndDate = dynamicData.end_date || dynamicData.real_date_end || dynamicData.project_end_date || (project as any).end_date || rawStartDate;
  }

  const formattedStartDate = formatThai(rawStartDate);
  const formattedEndDate = formatThai(rawEndDate || rawStartDate);

  const totalBudgetNum = Number(project.total_budget || 0);
  const allocatedBudgetNum = Number(dynamicData.allocated_budget || totalBudgetNum);
  const spentBudgetNum = Number(dynamicData.actual_spent || dynamicData.expenditure_performance || project.actual_spent || totalBudgetNum);

  let calculatedDurationText = '';
  if (formattedStartDate && formattedEndDate && formattedStartDate !== '-' && formattedEndDate !== '-') {
    calculatedDurationText = formattedStartDate === formattedEndDate ? formattedStartDate : `${formattedStartDate} ถึง ${formattedEndDate}`;
  } else {
    calculatedDurationText = (formattedStartDate !== '-' ? formattedStartDate : '') || (formattedEndDate !== '-' ? formattedEndDate : '') || formatThai(new Date());
  }

  const finalDurationText = calculatedDurationText || dynamicData.duration_text || '';

  // Resolve System Settings for Deputies & Director
  let settingsMap = new Map<string, string>();
  try {
    const allSettings = await (prisma as any).systemSetting.findMany();
    settingsMap = new Map<string, string>(allSettings.map((s: any) => [s.key, s.value]));
  } catch {}

  const divCode = (project.department?.division?.code || '').toLowerCase();
  const divName = project.department?.division?.name || 'ฝ่ายวิชาการ';
  
  // Resolve Deputy of project's division
  let resolvedDeputyName = dynamicData.deputy_name || settingsMap.get(`deputy_name_${divCode}`) || settingsMap.get(`deputy_${divCode}_name`) || '';
  let resolvedDeputyPosition = dynamicData.deputy_position || settingsMap.get(`deputy_position_${divCode}`) || settingsMap.get(`deputy_${divCode}_position`) || `รองผู้อำนวยการ${divName}`;
  
  // Resolve Deputy of Strategic/Planning
  let resolvedDeputyStratName = dynamicData.deputy_strat_name || dynamicData.deputy_planning_name || dynamicData.deputy_director_name || settingsMap.get('deputy_name_strat') || settingsMap.get('deputy_strat_name') || '';
  let resolvedDeputyStratPosition = dynamicData.deputy_strat_position || dynamicData.deputy_planning_position || dynamicData.deputy_director_position || settingsMap.get('deputy_position_strat') || settingsMap.get('deputy_strat_position') || 'รองผู้อำนวยการฝ่ายแผนงานและความร่วมมือ';
  let resolvedDirectorName = dynamicData.director_name || settingsMap.get('director_name') || 'นางปิยะพร พูลเพิ่ม';

  if (!resolvedDeputyName && project.department?.division_id) {
    const deputyUser = await prisma.user.findFirst({
      where: {
        role: 'DEPUTY_DIRECTOR',
        department: { division_id: project.department.division_id },
      },
    });
    if (deputyUser) {
      resolvedDeputyName = deputyUser.full_name;
      if (deputyUser.position) resolvedDeputyPosition = deputyUser.position;
    }
  }

  if (!resolvedDeputyStratName) {
    const stratDiv = await prisma.division.findFirst({
      where: {
        OR: [
          { code: 'STRAT' },
          { name: { contains: 'แผนงาน' } },
          { name: { contains: 'ยุทธศาสตร์' } }
        ]
      }
    });
    if (stratDiv) {
      const deputyStratUser = await prisma.user.findFirst({
        where: {
          role: 'DEPUTY_DIRECTOR',
          department: { division_id: stratDiv.id },
        },
      });
      if (deputyStratUser) {
        resolvedDeputyStratName = deputyStratUser.full_name;
        if (deputyStratUser.position) resolvedDeputyStratPosition = deputyStratUser.position;
      } else if ((stratDiv as any).deputy_name) {
        resolvedDeputyStratName = (stratDiv as any).deputy_name;
        if ((stratDiv as any).deputy_position) resolvedDeputyStratPosition = (stratDiv as any).deputy_position;
      }
    }
  }

  if (!resolvedDeputyStratName) {
    resolvedDeputyStratName = 'นายประเสริฐ กาสมุทร';
  }

  const formDataForDocx: Record<string, any> = {
    ...dynamicData,
    title: project.title,
    project_name: project.title,
    fiscal_year: project.fiscal_year,
    project_code: project.project_code || 'ยังไม่ออกรหัส',
    department_name: dynamicData.department_name || project.department?.name || '',
    division_name: dynamicData.division_name || project.department?.division?.name || 'ฝ่ายวิชาการ',
    leader_name: project.leader?.full_name || '',
    leader_position: project.leader?.position || 'ครู',
    reporter_name: dynamicData.reporter_name || project.leader?.full_name || '',
    reporter_position: dynamicData.reporter_position || project.leader?.position || 'ครู',
    doc_date: formatThai(dynamicData.doc_date || new Date()),
    doc_date_full: formatThai(dynamicData.doc_date || new Date()),
    report_date: formatThai(dynamicData.doc_date || new Date()),
    date: formatThai(dynamicData.doc_date || new Date()),
    today: formatThai(dynamicData.doc_date || new Date()),
    start_date: formattedStartDate,
    end_date: formattedEndDate,
    start_date_thai: formattedStartDate,
    end_date_thai: formattedEndDate,
    duration_text: finalDurationText,
    duration: finalDurationText,
    project_duration: finalDurationText,
    duration_thai: finalDurationText,
    subject: dynamicData.subject || (`รายงานผลการดำเนินงานโครงการ ${project.title}`),
    report_subject: dynamicData.report_subject || (`รายงานผลการดำเนินงานการปฏิบัติการ/${project.title}`),
    memo_dept: dynamicData.memo_dept || project.department?.name || '',
    memo_paragraph1: dynamicData.memo_paragraph1 || (`ตามที่ แผนก/งาน ได้รับอนุมัติให้ดำเนินโครงการ ${project.title} ประจำปีงบประมาณ พ.ศ. ${project.fiscal_year} นั้น`),
    memo_paragraph2: dynamicData.memo_paragraph2 || 'บัดนี้ การดำเนินงานตามโครงการดังกล่าวได้เสร็จสิ้นเป็นที่เรียบร้อยแล้ว จึงขอรายงานผลการดำเนินงานตามเอกสารที่แนบมาพร้อมนี้',
    intro_paragraph: dynamicData.intro_paragraph || project.background || '',
    qa_standard: dynamicData.qa_standard || 'มาตรฐานที่ ๑ คุณลักษณะของผู้สำเร็จการศึกษาอาชีวศึกษาที่พึงประสงค์',
    qa_issue: dynamicData.qa_issue || '๑.๑ ด้านความรู้ ความสามารถ และทักษะการปฏิบัติงาน',
    qa_aspect: dynamicData.qa_aspect || 'ด้านสมรรถนะวิชาชีพและเทคโนโลยี',
    real_date_start: formatThai(dynamicData.real_date_start || rawStartDate),
    real_date_end: formatThai(dynamicData.real_date_end || rawEndDate || rawStartDate),
    target_quantitative: dynamicData.target_quantitative || (project.target_groups as any)?.quantitative || '',
    target_qualitative: dynamicData.target_qualitative || (project.target_groups as any)?.qualitative || '',
    activities_summary: dynamicData.activities_summary || dynamicData.key_achievements || '-',
    actual_results: dynamicData.actual_results || dynamicData.key_achievements || dynamicData.actual_result_quantitative || '-',
    actual_result_quantitative: dynamicData.actual_result_quantitative || '-',
    actual_result_qualitative: dynamicData.actual_result_qualitative || '-',
    operation_status: dynamicData.operation_status || 'ดำเนินงานแล้ว',
    total_budget: totalBudgetNum.toLocaleString('th-TH', { minimumFractionDigits: 2 }),
    allocated_budget: allocatedBudgetNum.toLocaleString('th-TH', { minimumFractionDigits: 2 }),
    actual_spent: spentBudgetNum.toLocaleString('th-TH', { minimumFractionDigits: 2 }),
    expenditure_performance: spentBudgetNum.toLocaleString('th-TH', { minimumFractionDigits: 2 }),
    budget_fund_type: dynamicData.budget_fund_type || '-',
    spending_status: dynamicData.spending_status || '-',
    spending_diff_amount: dynamicData.spending_diff_amount || '-',
    evaluation_rating: dynamicData.evaluation_rating || '-',
    project_strengths: dynamicData.project_strengths || '-',
    project_weaknesses: dynamicData.project_weaknesses || '-',
    problems_obstacles: dynamicData.problems_obstacles_text || dynamicData.obstacles_and_solutions || (Array.isArray(dynamicData.problems_obstacles) ? dynamicData.problems_obstacles.join(', ') : (dynamicData.problems_obstacles || '-')),
    project_suggestions: dynamicData.project_suggestions || dynamicData.summary_notes || '-',
    dissemination_channel: dynamicData.dissemination_channel || 'เว็บไซต์',
    dissemination_other: dynamicData.dissemination_other || '',
    head_dept_name: dynamicData.head_dept_name || '',
    deputy_name: resolvedDeputyName,
    deputy_position: resolvedDeputyPosition,
    deputy_strat_name: resolvedDeputyStratName,
    deputy_strat_position: resolvedDeputyStratPosition,
    deputy_planning_name: resolvedDeputyStratName,
    deputy_planning_position: resolvedDeputyStratPosition,
    deputy_director_name: resolvedDeputyStratName,
    deputy_director_position: resolvedDeputyStratPosition,
    director_name: resolvedDirectorName,
    objectives: formattedObjectives,
    timelines: (project.timelines || []).map((t: any, idx: number) => ({
      _index: idx + 1,
      index: idx + 1,
      activity_name: t.activity_name,
      start_date: formatThai(t.start_date),
      end_date: formatThai(t.end_date),
      location: t.location || '',
    })),
    budget_items: (project.budget_items || []).map((b: any, idx: number) => ({
      _index: idx + 1,
      no: idx + 1,
      description: b.description,
      category: b.category?.name || '',
      category_name: b.category?.name || '',
      category_id: b.category_id,
      quantity: Number(b.quantity),
      unit: b.unit,
      unit_price: Number(b.unit_price).toLocaleString('th-TH', { minimumFractionDigits: 2 }),
      total_amount: Number(b.total_amount).toLocaleString('th-TH', { minimumFractionDigits: 2 }),
    })),
    // Activity images fallbacks
    activity_image_1: dynamicData.activity_image_1 || '',
    activity_image_2: dynamicData.activity_image_2 || '',
    activity_image_3: dynamicData.activity_image_3 || '',
    activity_image_4: dynamicData.activity_image_4 || '',
  };

  const renderResult = await renderDynamicDocx(resolvedPath, formDataForDocx, summaryTpl.tags || []);
  const safeTitle = (project.title || 'summary').replace(/[/\\:*?"<>|]/g, '_').slice(0, 40);

  return {
    project,
    summaryTpl,
    formDataForDocx,
    renderResult,
    safeTitle,
  };
}

// Handler helper for export summary docx
const handleExportSummaryDocx = async (req: any, res: Response) => {
  try {
    const { id } = req.params;
    const templateType = (req.query.type as string) || req.body?.type;
    const templateId = req.query.templateId || req.body?.templateId;
    const dynamicDataOverride = req.body?.dynamicData || req.body?.dynamic_data;

    const { project, summaryTpl, renderResult, safeTitle } = await generateProjectSummaryDocx(id, {
      templateType,
      templateId,
      dynamicDataOverride,
    });

    let prefix = 'สรุปผลโครงการ_';
    if (templateType === 'SHORT_SUMMARY' || summaryTpl?.default_type === 'SHORT_SUMMARY') {
      prefix = 'สรุปโครงการ_แผ่นเดียว_';
    } else if (templateType === 'FULL_SUMMARY' || summaryTpl?.default_type === 'FULL_SUMMARY') {
      prefix = 'เล่มสรุปผลโครงการ_';
    }

    const downloadFileName = prefix + safeTitle + '.docx';
    const encodedFileName = encodeURIComponent(downloadFileName);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="project_summary_${project.id}.docx"; filename*=UTF-8''${encodedFileName}`);
    return res.send(renderResult.buffer);
  } catch (error: any) {
    console.error('Export summary docx error:', error);
    let detailedMsg = error.message || 'เกิดข้อผิดพลาดในการสร้างไฟล์ Word สรุปโครงการ';
    if (error.properties && error.properties.errors && Array.isArray(error.properties.errors)) {
      const subErrors = error.properties.errors.map((e: any) => e.message || e.id || JSON.stringify(e)).join('; ');
      detailedMsg += ` (${subErrors})`;
    }
    return res.status(500).json({ success: false, message: detailedMsg, error: detailedMsg });
  }
};

// Handler helper for export summary pdf
const handleExportSummaryPdf = async (req: any, res: Response) => {
  try {
    const { id } = req.params;
    const templateType = (req.query.type as string) || req.body?.type;
    const templateId = req.query.templateId || req.body?.templateId;
    const dynamicDataOverride = req.body?.dynamicData || req.body?.dynamic_data;

    const { project, summaryTpl, renderResult, safeTitle } = await generateProjectSummaryDocx(id, {
      templateType,
      templateId,
      dynamicDataOverride,
    });

    const docxPath = renderResult.filePath;
    const pdfName = renderResult.fileName.replace(/\.docx$/i, '.pdf');
    const pdfPath = path.join(EXPORTS_DIR, pdfName);

    await convertDocxToPdf(docxPath, pdfPath);

    if (!fs.existsSync(pdfPath)) {
      throw new Error('ไม่สามารถแปลงไฟล์เอกสารเป็น PDF ได้');
    }

    let prefix = 'สรุปผลโครงการ_';
    if (templateType === 'SHORT_SUMMARY' || summaryTpl?.default_type === 'SHORT_SUMMARY') {
      prefix = 'สรุปโครงการ_แผ่นเดียว_';
    } else if (templateType === 'FULL_SUMMARY' || summaryTpl?.default_type === 'FULL_SUMMARY') {
      prefix = 'เล่มสรุปผลโครงการ_';
    }

    const downloadFileName = prefix + safeTitle + '.pdf';
    const encodedFileName = encodeURIComponent(downloadFileName);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="project_summary_${project.id}.pdf"; filename*=UTF-8''${encodedFileName}`);
    
    const fileStream = fs.createReadStream(pdfPath);
    fileStream.pipe(res);
  } catch (error: any) {
    console.error('Export summary pdf error:', error);
    let detailedMsg = error.message || 'เกิดข้อผิดพลาดในการสร้างไฟล์ PDF สรุปโครงการ';
    return res.status(500).json({ success: false, message: detailedMsg, error: detailedMsg });
  }
};

router.get('/:id/export-summary-docx', handleExportSummaryDocx);
router.post('/:id/export-summary-docx', handleExportSummaryDocx);

router.get('/:id/export-summary-pdf', handleExportSummaryPdf);
router.post('/:id/export-summary-pdf', handleExportSummaryPdf);

// PATCH /api/v1/projects/:id/execution-status (Update post-approval execution sub-status)
router.patch('/:id/execution-status', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { execution_status, note, execution_dates, location, project_type, registration_config, certificate_config } = req.body;
    const projectId = BigInt(id);

    const userRole = String(req.user?.role || '');
    const isPlannerOrAdmin = userRole === 'PLANNING_OFFICER' || userRole === 'ADMIN' || userRole === 'DIRECTOR';

    if (!isPlannerOrAdmin) {
      return res.status(403).json({ success: false, message: 'เฉพาะเจ้าหน้าที่งานแผนงานหรือผู้ดูแลระบบเท่านั้นที่สามารถปรับสถานะการดำเนินโครงการได้' });
    }

    const validStatuses = ['approved', 'permitted', 'in_progress', 'completed'];
    if (!validStatuses.includes(execution_status)) {
      return res.status(400).json({ success: false, message: 'สถานะไม่ถูกต้อง (ต้องเป็น approved, permitted, in_progress หรือ completed)' });
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: { leader: true, timelines: true },
    });

    if (!project) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    // Map execution sub-status to Prisma ProjectStatus
    let dbStatus: ProjectStatus = ProjectStatus.approved;
    if (execution_status === 'completed') {
      dbStatus = ProjectStatus.completed;
    } else if (execution_status === 'in_progress' || execution_status === 'permitted') {
      dbStatus = ProjectStatus.in_progress;
    } else {
      dbStatus = ProjectStatus.approved;
    }

    // Parse and update dynamic_data to store execution_sub_status, execution_dates & timestamps
    let dynamicDataObj: any = {};
    if (project.dynamic_data) {
      try {
        dynamicDataObj = typeof project.dynamic_data === 'string' ? JSON.parse(project.dynamic_data) : project.dynamic_data;
      } catch (e) {
        dynamicDataObj = {};
      }
    }

    dynamicDataObj.execution_sub_status = execution_status;
    dynamicDataObj.execution_status_updated_at = new Date().toISOString();
    dynamicDataObj.execution_status_updated_by = req.user?.full_name || userRole;
    if (note !== undefined) {
      dynamicDataObj.execution_status_note = note;
    }
    if (project_type !== undefined) {
      dynamicDataObj.project_type = project_type;
    }
    if (registration_config !== undefined) {
      dynamicDataObj.registration_config = {
        ...(dynamicDataObj.registration_config || {}),
        ...registration_config,
      };
    }
    if (certificate_config !== undefined) {
      dynamicDataObj.certificate_config = {
        ...(dynamicDataObj.certificate_config || {}),
        ...certificate_config,
      };
    }

    // Handle execution_dates (support multiple dates or ranges)
    if (Array.isArray(execution_dates)) {
      const cleanedDates = execution_dates
        .map((d: any) => {
          if (typeof d === 'string' && d.trim()) {
            return { start_date: d.trim(), end_date: d.trim(), title: 'ช่วงดำเนินโครงการ' };
          }
          if (d && typeof d === 'object' && (d.start_date || d.startDate)) {
            const s = (d.start_date || d.startDate || '').trim();
            const e = (d.end_date || d.endDate || s).trim();
            const title = (d.title || d.activity_name || 'ช่วงดำเนินโครงการ').trim();
            const loc = (d.location || location || '').trim();
            return s ? { start_date: s, end_date: e, title, location: loc } : null;
          }
          return null;
        })
        .filter(Boolean);

      dynamicDataObj.execution_dates = cleanedDates;

      // Synchronize with ProjectTimeline database records
      if (cleanedDates.length > 0) {
        // Delete previous system-generated execution timeline entries
        await prisma.projectTimeline.deleteMany({
          where: {
            project_id: projectId,
            activity_name: { startsWith: '📍 การดำเนินโครงการ' },
          },
        });

        // Insert new timeline entries for calendar
        await prisma.projectTimeline.createMany({
          data: cleanedDates.map((item: any, idx: number) => {
            const startD = new Date(item.start_date);
            const endD = new Date(item.end_date || item.start_date);
            return {
              project_id: projectId,
              activity_name: `📍 การดำเนินโครงการ${cleanedDates.length > 1 ? ` (ช่วงที่ ${idx + 1})` : ''}: ${item.title || project.title}`,
              start_date: isNaN(startD.getTime()) ? new Date() : startD,
              end_date: isNaN(endD.getTime()) ? (isNaN(startD.getTime()) ? new Date() : startD) : endD,
            };
          }),
        });
      }
    }

    const updated = await prisma.project.update({
      where: { id: projectId },
      data: {
        status: dbStatus,
        dynamic_data: JSON.stringify(dynamicDataObj) as any,
      },
      include: {
        department: { include: { division: true } },
        leader: true,
        timelines: true,
      },
    });

    // Notify Project Leader about status update
    const statusTitles: Record<string, string> = {
      approved: 'อนุมัติโครงการ',
      permitted: 'อนุญาตดำเนินโครงการ',
      in_progress: 'ดำเนินโครงการ',
      completed: 'สรุปผลโครงการแล้ว',
    };

    try {
      await notificationService.createNotification({
        userId: project.leader_id,
        title: `📢 อัปเดตสถานะโครงการ: "${project.title}"`,
        message: `สถานะการดำเนินงานถูกปรับเป็น: "${statusTitles[execution_status] || execution_status}" โดย ${req.user?.full_name || 'งานแผนงาน'}`,
        type: NotificationType.PROJECT_APPROVED,
        linkUrl: `/projects/${project.id}`,
      });
    } catch (err) {
      console.error('Execution status notification error:', err);
    }

    // Broadcast SSE
    try {
      sseManager.broadcast('data_update', {
        scope: 'PROJECTS',
        action: 'EXECUTION_STATUS_UPDATED',
        projectId: project.id.toString(),
        execution_status,
        status: dbStatus,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {}

    return res.json({
      success: true,
      message: `ปรับสถานะเป็น "${statusTitles[execution_status] || execution_status}" เรียบร้อยแล้ว`,
      data: serializeBigInt(updated),
    });
  } catch (error: any) {
    console.error('Update execution status error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการปรับสถานะโครงการ', error: error.message });
  }
});

// PATCH /api/v1/projects/:id/summary-submitted (Toggle independent "สรุปโครงการส่งแล้ว" status)
router.patch('/:id/summary-submitted', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { summary_submitted } = req.body;
    const projectId = BigInt(id);

    const userRole = String(req.user?.role || '');
    const isPlannerOrAdmin = userRole === 'PLANNING_OFFICER' || userRole === 'ADMIN' || userRole === 'DIRECTOR';

    if (!isPlannerOrAdmin) {
      return res.status(403).json({
        success: false,
        message: 'เฉพาะเจ้าหน้าที่งานแผนงาน ผู้อำนวยการ หรือผู้ดูแลระบบเท่านั้นที่สามารถปรับสถานะการส่งสรุปโครงการได้',
      });
    }

    if (typeof summary_submitted !== 'boolean') {
      return res.status(400).json({ success: false, message: 'ค่า summary_submitted ต้องเป็น boolean (true/false)' });
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: { leader: true },
    });

    if (!project) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลโครงการ' });
    }

    if (!['approved', 'in_progress', 'completed'].includes(project.status)) {
      return res.status(400).json({
        success: false,
        message: 'สามารถระบุสถานะสรุปโครงการส่งแล้วได้เฉพาะโครงการที่ได้รับการอนุมัติแล้วเท่านั้น',
      });
    }

    let dynamicDataObj: any = {};
    if (project.dynamic_data) {
      try {
        dynamicDataObj = typeof project.dynamic_data === 'string' ? JSON.parse(project.dynamic_data) : project.dynamic_data;
      } catch {
        dynamicDataObj = {};
      }
    }

    dynamicDataObj.summary_submitted = summary_submitted;
    dynamicDataObj.summary_submitted_at = summary_submitted ? new Date().toISOString() : null;
    dynamicDataObj.summary_submitted_by = summary_submitted ? (req.user?.full_name || userRole) : null;

    const updated = await prisma.project.update({
      where: { id: projectId },
      data: {
        dynamic_data: JSON.stringify(dynamicDataObj) as any,
      },
      include: {
        department: { include: { division: true } },
        leader: true,
        timelines: true,
      },
    });

    if (summary_submitted) {
      try {
        await notificationService.createNotification({
          userId: project.leader_id,
          title: `📄 ยืนยันรับสรุปโครงการ: "${project.title}"`,
          message: `สถานะถูกบันทึกเป็น "สรุปโครงการส่งแล้ว" โดย ${req.user?.full_name || 'งานแผนงาน'}`,
          type: NotificationType.PROJECT_APPROVED,
          linkUrl: `/projects/${project.id}`,
        });
      } catch (err) {
        console.error('Summary submitted notification error:', err);
      }
    }

    try {
      sseManager.broadcast('data_update', {
        scope: 'PROJECTS',
        action: 'SUMMARY_SUBMITTED_UPDATED',
        projectId: project.id.toString(),
        summary_submitted,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {}

    return res.json({
      success: true,
      message: summary_submitted
        ? 'บันทึกสถานะ "สรุปโครงการส่งแล้ว" เรียบร้อยแล้ว'
        : 'ยกเลิกสถานะ "สรุปโครงการส่งแล้ว" เรียบร้อยแล้ว',
      data: serializeBigInt(updated),
    });
  } catch (error: any) {
    console.error('Update summary_submitted error:', error);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการปรับสถานะสรุปโครงการส่งแล้ว', error: error.message });
  }
});

export default router;

