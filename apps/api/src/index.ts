import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

import authRouter from './modules/auth/auth.controller';
import projectRouter from './modules/projects/project.controller';
import approvalRouter from './modules/approvals/approval.controller';
import budgetRouter from './modules/budgets/budget.controller';
import divisionRouter from './modules/divisions/division.controller';
import strategicRouter from './modules/strategics/strategic.controller';
import documentRouter from './modules/documents/document.controller';
import adminRouter from './modules/admin/admin.controller';
import evaluationRouter from './modules/evaluation/evaluation.controller';
import notificationsRouter from './modules/notifications/notifications.controller';
import setupRouter from './modules/setup/setup.controller';
import systemUpdateRouter from './modules/system-update/update.controller';
import registrationRouter from './modules/projects/registration.controller';
import auditLogRouter from './modules/audit-logs/audit-log.controller';
import chatRouter from './modules/chat/chat.controller';
import { wsManager } from './modules/notifications/socket.manager';
import { optionalAuthenticate } from './middlewares/auth';
import { auditMiddleware } from './middlewares/audit.middleware';

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;

// Initialize WebSocket (Socket.IO)
wsManager.initialize(server);

// Middlewares
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(optionalAuthenticate);
app.use(auditMiddleware);

// Static files for document downloads and uploads
const storageDir = path.resolve(process.env.STORAGE_DIR || './storage');
app.use('/storage', express.static(storageDir));

// Root endpoint info
app.get('/', (req: Request, res: Response) => {
  res.json({
    message: 'ระบบบริหารจัดการงานแผนงานและโครงการ (วก.เชียงราย) - Backend API',
    status: 'running',
    frontend_url: 'http://localhost:3005',
    api_docs: {
      health: '/health',
      auth: '/api/v1/auth',
      projects: '/api/v1/projects',
      approvals: '/api/v1/approvals',
      budgets: '/api/v1/budgets',
      divisions: '/api/v1/divisions',
      strategics: '/api/v1/strategics',
      evaluation: '/api/v1/projects/:id/evaluation',
      chat: '/api/v1/chat',
      system_update: '/api/v1/system-update'
    }
  });
});

// Health check
app.get('/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// API Routes
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/projects', registrationRouter);
app.use('/api/v1/projects', projectRouter);
app.use('/api/v1/approvals', approvalRouter);
app.use('/api/v1/budgets', budgetRouter);
app.use('/api/v1/divisions', divisionRouter);
app.use('/api/v1/strategics', strategicRouter);
app.use('/api/v1/documents', documentRouter);
app.use('/api/v1/admin/audit-logs', auditLogRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/setup', setupRouter);
app.use('/api/v1/notifications', notificationsRouter);
app.use('/api/v1/chat', chatRouter);
app.use('/api/v1/system-update', systemUpdateRouter);
app.use('/api/v1', evaluationRouter);

// Global 404 handler
app.use((req: Request, res: Response) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

// Global Error handler (Guarantees all unhandled API errors return JSON, never HTML)
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('Unhandled API Error:', err);
  if (res.headersSent) {
    return next(err);
  }
  const status = typeof err.status === 'number' ? err.status : typeof err.statusCode === 'number' ? err.statusCode : 500;
  return res.status(status).json({
    success: false,
    message: err.message || 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์',
  });
});

import { exec } from 'child_process';
import { prisma } from './lib/prisma';

// Auto-sync database tables and column types on startup safely
async function autoSyncDatabase() {
  try {
    if (!process.env.DATABASE_URL) {
      console.log('ℹ️ DATABASE_URL not set yet. Skipping initial autoSyncDatabase.');
      return;
    }
    await prisma.$executeRawUnsafe(`ALTER TABLE users MODIFY COLUMN avatar_url LONGTEXT NULL;`);
    await prisma.$executeRawUnsafe(`ALTER TABLE users MODIFY COLUMN signature_img LONGTEXT NULL;`);
    console.log('✅ Users table columns (avatar_url, signature_img) verified as LONGTEXT.');
  } catch (sqlErr: any) {
    console.warn('⚠️ Column alter notice:', sqlErr?.message || sqlErr);
  }

  try {
    exec('npx prisma db push --skip-generate', { cwd: path.resolve(__dirname, '..') }, (err, stdout, stderr) => {
      if (err) {
        console.warn('⚠️ Auto-db schema sync notice:', stderr || err.message);
      } else {
        console.log('✅ Database schema verified & synchronized.');
      }
    });
  } catch (execErr: any) {
    console.warn('⚠️ Prisma db push launch error:', execErr?.message || execErr);
  }
}

server.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`  วก.เชียงราย - ระบบบริหารจัดการงานแผนงานและโครงการ API`);
  console.log(`  Server & WebSocket running on http://localhost:${PORT}`);
  console.log(`=======================================================`);
  autoSyncDatabase();
});
