import { Router } from 'express';
import { db } from '../db';
import { taxRecords, workOrders, invoices, inventoryItems, tenants } from '../db/schema';
import { eq, and, gte, lte, sql, desc } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/accounting/tax-records — list tax records
router.get('/tax-records', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { year, type, limit = '50', offset = '0' } = req.query;

    let conditions = eq(taxRecords.tenantId, tenantId);

    if (year) {
      const yearNum = Number(year);
      const yearStart = new Date(yearNum, 0, 1);
      const yearEnd = new Date(yearNum, 11, 31, 23, 59, 59);
      conditions = and(conditions, gte(taxRecords.periodStart, yearStart), lte(taxRecords.periodEnd, yearEnd)) as any;
    }
    if (type) {
      conditions = and(conditions, eq(taxRecords.recordType, String(type))) as any;
    }

    const records = await db.select()
      .from(taxRecords)
      .where(conditions)
      .orderBy(desc(taxRecords.periodEnd))
      .limit(Number(limit))
      .offset(Number(offset));

    res.json({ records, total: records.length });
  } catch (err) {
    logger.error('Error fetching tax records', err);
    res.status(500).json({ error: 'Failed to fetch tax records' });
  }
});

// POST /api/accounting/tax-records — generate tax record for a period
router.post('/tax-records', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { periodStart, periodEnd, recordType = 'vat', jurisdiction, taxRate } = req.body;

    if (!periodStart || !periodEnd) {
      return res.status(400).json({ error: 'periodStart and periodEnd are required' });
    }

    const startDate = new Date(periodStart);
    const endDate = new Date(periodEnd);

    // Get tenant for default currency
    const tenantList = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    const currency = tenantList[0]?.currency || 'USD';
    const defaultRate = taxRate || (jurisdiction === 'MX' ? '16.00' : '19.00');

    // Revenue from invoices
    const invoiceList = await db.select()
      .from(invoices)
      .where(
        and(
          eq(invoices.tenantId, tenantId),
          gte(invoices.createdAt, startDate),
          lte(invoices.createdAt, endDate)
        )
      );

    const totalRevenue = invoiceList.reduce((sum, inv) => sum + Number(inv.total || 0), 0);
    const totalTax = invoiceList.reduce((sum, inv) => sum + Number(inv.taxAmount || 0), 0);

    // Calculate taxable and exempt amounts
    const totalTaxable = totalRevenue * (Number(defaultRate) / 100) > 0
      ? totalRevenue
      : 0;
    const totalExempt = totalRevenue - totalTaxable;

    const record = await db.insert(taxRecords)
      .values({
        tenantId,
        periodStart: startDate,
        periodEnd: endDate,
        recordType,
        totalRevenue: String(totalRevenue.toFixed(2)),
        totalTaxable: String(totalTaxable.toFixed(2)),
        totalTax: String(totalTax.toFixed(2)),
        totalExempt: String(totalExempt.toFixed(2)),
        currency,
        jurisdiction: jurisdiction || null,
        taxRate: defaultRate,
        status: 'draft',
      })
      .returning();

    res.json({ record: record[0] });
  } catch (err) {
    logger.error('Error generating tax record', err);
    res.status(500).json({ error: 'Failed to generate tax record' });
  }
});

// GET /api/accounting/summary — accounting summary for period
router.get('/summary', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const start = new Date(String(startDate));
    const end = new Date(String(endDate));

    // Revenue from invoices
    const invoiceList = await db.select()
      .from(invoices)
      .where(
        and(
          eq(invoices.tenantId, tenantId),
          gte(invoices.createdAt, start),
          lte(invoices.createdAt, end)
        )
      );

    const revenue = invoiceList.reduce((sum, inv) => sum + Number(inv.total || 0), 0);
    const taxCollected = invoiceList.reduce((sum, inv) => sum + Number(inv.taxAmount || 0), 0);

    // Labor costs from work orders
    const woList = await db.select()
      .from(workOrders)
      .where(
        and(
          eq(workOrders.tenantId, tenantId),
          gte(workOrders.createdAt, start),
          lte(workOrders.createdAt, end),
          sql`${workOrders.status} IN ('completed', 'invoiced', 'paid')`
        )
      );

    const laborCost = woList.reduce((sum, wo) => sum + Number(wo.laborTotal || 0), 0);
    const partsCost = woList.reduce((sum, wo) => sum + Number(wo.partsTotal || 0), 0);

    // Gross profit (no purchase orders available, just labor + parts)
    const grossProfit = revenue - (laborCost + partsCost);
    const grossMargin = revenue > 0 ? (grossProfit / revenue) * 100 : 0;

    // Counts
    const invoiceCount = invoiceList.length;
    const woCount = woList.length;

    res.json({
      period: { start: start.toISOString(), end: end.toISOString() },
      revenue,
      taxCollected,
      laborCost,
      partsCost,
      grossProfit,
      grossMargin,
      invoiceCount,
      workOrderCount: woCount,
    });
  } catch (err) {
    logger.error('Error generating accounting summary', err);
    res.status(500).json({ error: 'Failed to generate summary' });
  }
});

// GET /api/accounting/export/:format — export accounting data
router.get('/export/:format', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { format } = req.params;
    const { startDate, endDate, type = 'invoices' } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const start = new Date(String(startDate));
    const end = new Date(String(endDate));

    if (format === 'csv') {
      let data: any[] = [];
      let headers: string[] = [];

      if (type === 'invoices') {
        data = await db.select()
          .from(invoices)
          .where(
            and(
              eq(invoices.tenantId, tenantId),
              gte(invoices.createdAt, start),
              lte(invoices.createdAt, end)
            )
          );
        headers = ['ID', 'Invoice Number', 'Customer ID', 'Subtotal', 'Tax', 'Total', 'Status', 'Date'];
      } else if (type === 'work-orders') {
        data = await db.select()
          .from(workOrders)
          .where(
            and(
              eq(workOrders.tenantId, tenantId),
              gte(workOrders.createdAt, start),
              lte(workOrders.createdAt, end)
            )
          );
        headers = ['ID', 'WO Number', 'Title', 'Status', 'Labor Total', 'Parts Total', 'Total', 'Date'];
      }

      // Convert to CSV
      const csvRows = [headers.join(',')];
      for (const row of data) {
        if (type === 'invoices') {
          csvRows.push([
            row.id,
            row.invoiceNumber || '',
            row.customerId || '',
            row.subtotal || '',
            row.taxAmount || '',
            row.total || '',
            row.status || '',
            row.createdAt ? new Date(row.createdAt).toISOString() : '',
          ].join(','));
        } else if (type === 'work-orders') {
          csvRows.push([
            row.id,
            row.woNumber || '',
            row.title || '',
            row.status || '',
            row.laborTotal || '',
            row.partsTotal || '',
            row.total || '',
            row.createdAt ? new Date(row.createdAt).toISOString() : '',
          ].join(','));
        }
      }

      const csv = csvRows.join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${type}-${String(startDate)}-${String(endDate)}.csv"`);
      res.send(csv);
    } else {
      res.status(400).json({ error: 'Only CSV format is supported' });
    }
  } catch (err) {
    logger.error('Error exporting accounting data', err);
    res.status(500).json({ error: 'Failed to export data' });
  }
});

export { router as accountingRouter };
