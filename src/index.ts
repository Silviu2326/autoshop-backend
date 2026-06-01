import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { db } from './db';
import { authRouter } from './routes/auth';
import { workOrdersRouter } from './routes/workOrders';
import { customersRouter } from './routes/customers';
import { vehiclesRouter } from './routes/vehicles';
import { dashboardRouter } from './routes/dashboard';
import { appointmentsRouter } from './routes/appointments';
import { inventoryRouter } from './routes/inventory';
import { notificationsRouter } from './routes/notifications';
import { settingsRouter } from './routes/settings';
import { reportsRouter } from './routes/reports';
import { invoicesRouter } from './routes/invoices';
import { inspectionsRouter } from './routes/inspections';
import { communicationsRouter } from './routes/communications';
import { customerPortalRouter } from './routes/customerPortal';
import { uploadRouter } from './routes/upload';
import { searchRouter } from './routes/search';
import { exportRouter } from './routes/export';
import { backupRouter } from './routes/backup';
import { aiCopilotRouter } from './routes/aiCopilot';
import { marketingRouter } from './routes/marketing';
import { photoEstimateRouter } from './routes/photoEstimate';
import { approvalsRouter } from './routes/approvals';
import { mechanicsRouter } from './routes/mechanics';
import { predictiveMaintenanceRouter } from './routes/predictiveMaintenance';
import { analyticsRouter } from './routes/analytics';
import { servicePatternsRouter } from './routes/servicePatterns';
import { whatsappRouter } from './routes/whatsapp';
import { accountingRouter } from './routes/accounting';
import { errorHandler } from './middleware/errorHandler';
import { verifyTenantOwnership } from './middleware/tenant';
import { logger } from './utils/logger';

const app = express();
const PORT = process.env.PORT || 4000;

// Security middleware
app.use(helmet());
app.use(cors({
  origin: (origin, callback) => {
    const allowed = process.env.CORS_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:4173'];
    if (!origin || allowed.includes(origin) || allowed.includes('*')) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
}));

app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, res, next) => {
  logger.info(`${req.method} ${req.path}`, {
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });
  next();
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Apply tenant verification to all API routes (except auth and portal)
app.use('/api/work-orders', verifyTenantOwnership, workOrdersRouter);
app.use('/api/customers', verifyTenantOwnership, customersRouter);
app.use('/api/vehicles', verifyTenantOwnership, vehiclesRouter);
app.use('/api/dashboard', verifyTenantOwnership, dashboardRouter);
app.use('/api/appointments', verifyTenantOwnership, appointmentsRouter);
app.use('/api/inventory', verifyTenantOwnership, inventoryRouter);
app.use('/api/notifications', verifyTenantOwnership, notificationsRouter);
app.use('/api/settings', verifyTenantOwnership, settingsRouter);
app.use('/api/reports', verifyTenantOwnership, reportsRouter);
app.use('/api/invoices', verifyTenantOwnership, invoicesRouter);
app.use('/api/inspections', verifyTenantOwnership, inspectionsRouter);
app.use('/api/communications', verifyTenantOwnership, communicationsRouter);
app.use('/api/upload', verifyTenantOwnership, uploadRouter);
app.use('/api/search', verifyTenantOwnership, searchRouter);
app.use('/api/export', verifyTenantOwnership, exportRouter);
app.use('/api/backup', verifyTenantOwnership, backupRouter);
app.use('/api/ai-copilot', verifyTenantOwnership, aiCopilotRouter);
app.use('/api/marketing', verifyTenantOwnership, marketingRouter);
app.use('/api/photo-estimate', verifyTenantOwnership, photoEstimateRouter);
app.use('/api/approvals', verifyTenantOwnership, approvalsRouter);
app.use('/api/mechanics', verifyTenantOwnership, mechanicsRouter);
app.use('/api/predictive-maintenance', verifyTenantOwnership, predictiveMaintenanceRouter);
app.use('/api/predictive-maintenance/patterns', verifyTenantOwnership, servicePatternsRouter);
app.use('/api/analytics', verifyTenantOwnership, analyticsRouter);
app.use('/api/whatsapp', verifyTenantOwnership, whatsappRouter);
app.use('/api/accounting', verifyTenantOwnership, accountingRouter);

// Auth and portal routes (no tenant ownership check needed on router level)
app.use('/api/auth', authRouter);
app.use('/api/portal', customerPortalRouter);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Error handler
app.use(errorHandler);

// Start server
app.listen(PORT, () => {
  logger.info(`🚀 AutoShop SaaS API running on port ${PORT}`);
  logger.info(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
});

export default app;
