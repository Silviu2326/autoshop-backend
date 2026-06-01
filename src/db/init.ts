import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';

async function initDatabase() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgres://autoshop:autoshop_dev@localhost:5432/autoshop',
  });

  try {
    console.log('🔄 Initializing database...');

    // Create enums
    await pool.query(`
      DO $$ BEGIN
        CREATE TYPE user_role AS ENUM ('admin', 'owner', 'receptionist', 'service_advisor', 'mechanic', 'accountant');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;

      DO $$ BEGIN
        CREATE TYPE work_order_status AS ENUM ('draft', 'pending_approval', 'approved', 'in_progress', 'on_hold', 'quality_check', 'completed', 'invoiced', 'paid', 'cancelled');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;

      DO $$ BEGIN
        CREATE TYPE priority AS ENUM ('low', 'normal', 'high', 'urgent');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;

      DO $$ BEGIN
        CREATE TYPE vehicle_status AS ENUM ('active', 'in_shop', 'waiting_parts', 'completed', 'delivered');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);

    // Read and execute schema
    const schemaPath = path.join(__dirname, 'schema.sql');
    if (fs.existsSync(schemaPath)) {
      const schema = fs.readFileSync(schemaPath, 'utf8');
      await pool.query(schema);
    }

    // Enable RLS
    await pool.query(`
      ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
      ALTER TABLE users ENABLE ROW LEVEL SECURITY;
      ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
      ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
      ALTER TABLE work_orders ENABLE ROW LEVEL SECURITY;
      ALTER TABLE work_order_items ENABLE ROW LEVEL SECURITY;
      ALTER TABLE inspections ENABLE ROW LEVEL SECURITY;
      ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
      ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
      ALTER TABLE communications ENABLE ROW LEVEL SECURITY;
    `);

    // Create RLS policies
    await pool.query(`
      CREATE POLICY tenant_isolation ON tenants
        USING (id = current_setting('app.current_tenant', true)::uuid OR current_setting('app.current_tenant', true) = '');

      CREATE POLICY tenant_isolation_users ON users
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      CREATE POLICY tenant_isolation_customers ON customers
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      CREATE POLICY tenant_isolation_vehicles ON vehicles
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      CREATE POLICY tenant_isolation_work_orders ON work_orders
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      CREATE POLICY tenant_isolation_work_order_items ON work_order_items
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      CREATE POLICY tenant_isolation_inspections ON inspections
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      CREATE POLICY tenant_isolation_inventory ON inventory_items
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      CREATE POLICY tenant_isolation_appointments ON appointments
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      CREATE POLICY tenant_isolation_communications ON communications
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
    `);

    console.log('✅ Database initialized successfully');
  } catch (error) {
    console.error('❌ Database initialization failed:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

initDatabase().catch(console.error);
