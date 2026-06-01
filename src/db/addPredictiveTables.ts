import { Pool } from 'pg';

async function addPredictiveTables() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgres://autoshop:autoshop_dev@localhost:5432/autoshop',
  });

  try {
    console.log('🔄 Adding Predictive Analytics tables...');

    await pool.query(`
      -- Maintenance Intervals (OEM-style recommendations per make/model/year)
      CREATE TABLE IF NOT EXISTS maintenance_intervals (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        make VARCHAR(100) NOT NULL,
        model VARCHAR(100) NOT NULL,
        year_start INTEGER,
        year_end INTEGER,
        service_type VARCHAR(100) NOT NULL, -- 'oil_change', 'brake_pads', 'tire_rotation', 'transmission_flush', etc.
        interval_miles INTEGER, -- e.g. 5000
        interval_months INTEGER, -- e.g. 6
        description TEXT,
        priority VARCHAR(20) DEFAULT 'normal', -- 'low', 'normal', 'high', 'critical'
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      -- Predictive Alerts (computed alerts per vehicle)
      CREATE TABLE IF NOT EXISTS predictive_alerts (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        vehicle_id UUID NOT NULL REFERENCES vehicles(id),
        customer_id UUID NOT NULL REFERENCES customers(id),
        alert_type VARCHAR(50) NOT NULL, -- 'maintenance_due', 'mileage_threshold', 'time_based', 'pattern_based'
        service_type VARCHAR(100) NOT NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        predicted_due_date TIMESTAMP WITH TIME ZONE,
        predicted_due_mileage INTEGER,
        current_mileage INTEGER,
        last_service_mileage INTEGER,
        last_service_date TIMESTAMP WITH TIME ZONE,
        days_until_due INTEGER,
        miles_until_due INTEGER,
        urgency_score INTEGER DEFAULT 0, -- 0-100, higher = more urgent
        recommendation TEXT,
        status VARCHAR(30) DEFAULT 'open', -- 'open', 'dismissed', 'converted_to_wo', 'contacted', 'scheduled'
        converted_work_order_id UUID REFERENCES work_orders(id),
        contacted_at TIMESTAMP WITH TIME ZONE,
        contacted_via VARCHAR(20), -- 'whatsapp', 'sms', 'email', 'phone', 'in_app'
        dismissed_at TIMESTAMP WITH TIME ZONE,
        dismissed_reason TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      -- Revenue Forecast Snapshots (computed monthly/weekly projections)
      CREATE TABLE IF NOT EXISTS revenue_forecasts (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        forecast_period VARCHAR(20) NOT NULL, -- 'daily', 'weekly', 'monthly'
        period_start DATE NOT NULL,
        period_end DATE NOT NULL,
        projected_revenue DECIMAL(12,2) DEFAULT 0,
        projected_profit DECIMAL(12,2) DEFAULT 0,
        confidence_low DECIMAL(12,2) DEFAULT 0,
        confidence_high DECIMAL(12,2) DEFAULT 0,
        projected_wo_count INTEGER DEFAULT 0,
        projected_appointment_count INTEGER DEFAULT 0,
        historical_avg_revenue DECIMAL(12,2) DEFAULT 0,
        seasonality_factor DECIMAL(5,2) DEFAULT 1.0, -- multiplier
        conversion_rate_used DECIMAL(5,2) DEFAULT 0.85,
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      -- Workload Capacity Snapshots (computed daily capacity predictions)
      CREATE TABLE IF NOT EXISTS workload_forecasts (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        forecast_date DATE NOT NULL,
        total_bay_hours INTEGER DEFAULT 0, -- total mechanic hours available
        scheduled_hours INTEGER DEFAULT 0, -- hours already booked
        projected_wo_hours INTEGER DEFAULT 0, -- hours from confirmed WOs
        available_hours INTEGER DEFAULT 0, -- total - scheduled
        utilization_pct DECIMAL(5,2) DEFAULT 0,
        mechanic_count INTEGER DEFAULT 0,
        bay_count INTEGER DEFAULT 0,
        overload_flag BOOLEAN DEFAULT FALSE,
        underload_flag BOOLEAN DEFAULT FALSE,
        recommendation TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      -- Vehicle Service History Patterns (aggregated per make/model for local pattern learning)
      CREATE TABLE IF NOT EXISTS vehicle_service_patterns (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES tenants(id),
        make VARCHAR(100) NOT NULL,
        model VARCHAR(100) NOT NULL,
        year_start INTEGER,
        year_end INTEGER,
        service_type VARCHAR(100) NOT NULL,
        avg_interval_miles INTEGER,
        avg_interval_days INTEGER,
        sample_size INTEGER DEFAULT 0,
        min_interval_miles INTEGER,
        max_interval_miles INTEGER,
        stddev_interval_miles DECIMAL(10,2),
        stddev_interval_days DECIMAL(10,2),
        last_calculated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      -- Enable RLS
      ALTER TABLE maintenance_intervals ENABLE ROW LEVEL SECURITY;
      ALTER TABLE predictive_alerts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE revenue_forecasts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE workload_forecasts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE vehicle_service_patterns ENABLE ROW LEVEL SECURITY;

      CREATE POLICY IF NOT EXISTS tenant_isolation_maintenance_intervals ON maintenance_intervals
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_predictive_alerts ON predictive_alerts
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_revenue_forecasts ON revenue_forecasts
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_workload_forecasts ON workload_forecasts
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
      CREATE POLICY IF NOT EXISTS tenant_isolation_vehicle_service_patterns ON vehicle_service_patterns
        USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

      -- Indexes
      CREATE INDEX IF NOT EXISTS maintenance_intervals_tenant_idx ON maintenance_intervals(tenant_id);
      CREATE INDEX IF NOT EXISTS maintenance_intervals_vehicle_idx ON maintenance_intervals(make, model, year_start, year_end);
      CREATE INDEX IF NOT EXISTS predictive_alerts_tenant_idx ON predictive_alerts(tenant_id);
      CREATE INDEX IF NOT EXISTS predictive_alerts_vehicle_idx ON predictive_alerts(vehicle_id);
      CREATE INDEX IF NOT EXISTS predictive_alerts_status_idx ON predictive_alerts(status);
      CREATE INDEX IF NOT EXISTS predictive_alerts_due_date_idx ON predictive_alerts(predicted_due_date);
      CREATE INDEX IF NOT EXISTS revenue_forecasts_tenant_period_idx ON revenue_forecasts(tenant_id, forecast_period, period_start);
      CREATE INDEX IF NOT EXISTS workload_forecasts_tenant_date_idx ON workload_forecasts(tenant_id, forecast_date);
      CREATE INDEX IF NOT EXISTS vehicle_service_patterns_tenant_idx ON vehicle_service_patterns(tenant_id);
    `);

    console.log('✅ Predictive Analytics tables added successfully');
  } catch (error) {
    console.error('❌ Failed:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

addPredictiveTables().catch(console.error);
