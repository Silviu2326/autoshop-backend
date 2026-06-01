import { Pool } from 'pg';

async function addNewTables() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgres://autoshop:autoshop_dev@localhost:5432/autoshop',
  });

  try {
    console.log('🔄 Adding new tables...');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS invoices (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        work_order_id UUID REFERENCES work_orders(id),
        customer_id UUID NOT NULL REFERENCES customers(id),
        invoice_number VARCHAR(50) NOT NULL,
        status VARCHAR(30) DEFAULT 'draft' NOT NULL,
        subtotal DECIMAL(12,2) DEFAULT 0,
        tax_amount DECIMAL(12,2) DEFAULT 0,
        discount_amount DECIMAL(12,2) DEFAULT 0,
        total DECIMAL(12,2) DEFAULT 0,
        amount_paid DECIMAL(12,2) DEFAULT 0,
        due_date TIMESTAMP WITH TIME ZONE,
        paid_at TIMESTAMP WITH TIME ZONE,
        notes TEXT,
        terms TEXT,
        payment_method VARCHAR(50),
        sent_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        UNIQUE(tenant_id, invoice_number)
      );

      CREATE TABLE IF NOT EXISTS invoice_items (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        invoice_id UUID NOT NULL REFERENCES invoices(id),
        description TEXT NOT NULL,
        quantity DECIMAL(10,3) DEFAULT 1 NOT NULL,
        unit_price DECIMAL(12,2) DEFAULT 0 NOT NULL,
        total_price DECIMAL(12,2) DEFAULT 0 NOT NULL,
        tax_percent DECIMAL(5,2) DEFAULT 0,
        tax_amount DECIMAL(12,2) DEFAULT 0,
        sort_order INTEGER DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      CREATE TABLE IF NOT EXISTS inspection_photos (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        inspection_id UUID NOT NULL REFERENCES inspections(id),
        work_order_id UUID REFERENCES work_orders(id),
        photo_url TEXT NOT NULL,
        thumbnail_url TEXT,
        area VARCHAR(100),
        condition VARCHAR(20),
        notes TEXT,
        ai_detected BOOLEAN DEFAULT FALSE,
        ai_notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      CREATE TABLE IF NOT EXISTS work_order_photos (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        work_order_id UUID NOT NULL REFERENCES work_orders(id),
        photo_url TEXT NOT NULL,
        thumbnail_url TEXT,
        caption TEXT,
        uploaded_by UUID REFERENCES users(id),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
      ALTER TABLE invoice_items ENABLE ROW LEVEL SECURITY;
      ALTER TABLE inspection_photos ENABLE ROW LEVEL SECURITY;
      ALTER TABLE work_order_photos ENABLE ROW LEVEL SECURITY;

      CREATE POLICY IF NOT EXISTS tenant_isolation_invoices ON invoices
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_invoice_items ON invoice_items
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_inspection_photos ON inspection_photos
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_work_order_photos ON work_order_photos
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
    `);

    console.log('✅ New tables added successfully');
  } catch (error) {
    console.error('❌ Failed:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

addNewTables().catch(console.error);
