import { Pool } from 'pg';

async function addBatch1Tables() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgres://autoshop:autoshop_dev@localhost:5432/autoshop',
  });

  try {
    console.log('🔄 Adding Batch 1 tables (Approvals + Mechanics)...');

    await pool.query(`
      -- Approval Workflows
      CREATE TABLE IF NOT EXISTS approval_workflows (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        name VARCHAR(100) NOT NULL,
        description TEXT,
        trigger approval_trigger NOT NULL,
        amount_threshold DECIMAL(12,2),
        discount_threshold DECIMAL(5,2),
        required_role user_role NOT NULL DEFAULT 'service_advisor',
        allowed_roles JSONB DEFAULT '[]',
        requires_multiple_approvals BOOLEAN DEFAULT FALSE,
        required_approval_count INTEGER DEFAULT 1,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      CREATE TABLE IF NOT EXISTS approval_requests (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        workflow_id UUID REFERENCES approval_workflows(id),
        request_type VARCHAR(50) NOT NULL,
        request_id UUID NOT NULL,
        requester_id UUID NOT NULL REFERENCES users(id),
        requested_amount DECIMAL(12,2),
        description TEXT,
        status approval_status NOT NULL DEFAULT 'pending',
        approver_id UUID REFERENCES users(id),
        approved_at TIMESTAMP WITH TIME ZONE,
        rejected_at TIMESTAMP WITH TIME ZONE,
        rejection_reason TEXT,
        expires_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mechanic_skills (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        user_id UUID NOT NULL REFERENCES users(id),
        skill_name VARCHAR(100) NOT NULL,
        level skill_level NOT NULL DEFAULT 'intermediate',
        certification_number VARCHAR(100),
        certified_by VARCHAR(100),
        certified_at TIMESTAMP WITH TIME ZONE,
        expires_at TIMESTAMP WITH TIME ZONE,
        is_verified BOOLEAN DEFAULT FALSE,
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mechanic_time_logs (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        user_id UUID NOT NULL REFERENCES users(id),
        work_order_id UUID NOT NULL REFERENCES work_orders(id),
        work_order_item_id UUID REFERENCES work_order_items(id),
        start_time TIMESTAMP WITH TIME ZONE NOT NULL,
        end_time TIMESTAMP WITH TIME ZONE,
        duration INTEGER,
        is_paused BOOLEAN DEFAULT FALSE,
        pause_reason VARCHAR(100),
        is_billable BOOLEAN DEFAULT TRUE,
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mechanic_achievements (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        user_id UUID NOT NULL REFERENCES users(id),
        achievement_type VARCHAR(50) NOT NULL,
        achievement_name VARCHAR(100) NOT NULL,
        description TEXT,
        badge VARCHAR(50),
        points INTEGER DEFAULT 0,
        period VARCHAR(20),
        period_value INTEGER,
        metric_value DECIMAL(12,2),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      -- Enable RLS
      ALTER TABLE approval_workflows ENABLE ROW LEVEL SECURITY;
      ALTER TABLE approval_requests ENABLE ROW LEVEL SECURITY;
      ALTER TABLE mechanic_skills ENABLE ROW LEVEL SECURITY;
      ALTER TABLE mechanic_time_logs ENABLE ROW LEVEL SECURITY;
      ALTER TABLE mechanic_achievements ENABLE ROW LEVEL SECURITY;

      CREATE POLICY IF NOT EXISTS tenant_isolation_approval_workflows ON approval_workflows
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_approval_requests ON approval_requests
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_mechanic_skills ON mechanic_skills
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_mechanic_time_logs ON mechanic_time_logs
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_mechanic_achievements ON mechanic_achievements
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      -- Indexes
      CREATE INDEX IF NOT EXISTS approval_workflows_tenant_idx ON approval_workflows(tenant_id);
      CREATE INDEX IF NOT EXISTS approval_requests_tenant_idx ON approval_requests(tenant_id);
      CREATE INDEX IF NOT EXISTS approval_requests_status_idx ON approval_requests(status);
      CREATE INDEX IF NOT EXISTS mechanic_skills_tenant_idx ON mechanic_skills(tenant_id);
      CREATE INDEX IF NOT EXISTS mechanic_skills_user_idx ON mechanic_skills(user_id);
      CREATE INDEX IF NOT EXISTS mechanic_time_logs_tenant_idx ON mechanic_time_logs(tenant_id);
      CREATE INDEX IF NOT EXISTS mechanic_time_logs_user_idx ON mechanic_time_logs(user_id);
      CREATE INDEX IF NOT EXISTS mechanic_time_logs_work_order_idx ON mechanic_time_logs(work_order_id);
      CREATE INDEX IF NOT EXISTS mechanic_achievements_tenant_idx ON mechanic_achievements(tenant_id);
      CREATE INDEX IF NOT EXISTS mechanic_achievements_user_idx ON mechanic_achievements(user_id);
    `);

    console.log('✅ Batch 1 tables added successfully');
  } catch (error) {
    console.error('❌ Failed:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

addBatch1Tables().catch(console.error);
