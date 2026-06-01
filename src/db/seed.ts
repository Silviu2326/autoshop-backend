import { Pool } from 'pg';

async function seed() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgres://autoshop:autoshop_dev@localhost:5432/autoshop',
  });

  try {
    console.log('🌱 Seeding database...');

    // Create demo tenant
    const tenantResult = await pool.query(`
      INSERT INTO tenants (name, slug, currency, timezone, plan)
      VALUES ('Taller Demo', 'demo-taller', 'USD', 'America/Mexico_City', 'starter')
      RETURNING id
    `);
    const tenantId = tenantResult.rows[0].id;

    // Create demo users with different roles (password: demo123)
    const users = [
      { email: 'admin@demo.com', first_name: 'Admin', last_name: 'Demo', role: 'owner', is_active: true },
      { email: 'mecanico@demo.com', first_name: 'Luis', last_name: 'Torres', role: 'mechanic', is_active: true },
      { email: 'recepcion@demo.com', first_name: 'Diana', last_name: 'Ruiz', role: 'receptionist', is_active: true },
      { email: 'asesor@demo.com', first_name: 'Pedro', last_name: 'Molina', role: 'service_advisor', is_active: true },
      { email: 'contador@demo.com', first_name: 'Sofía', last_name: 'Castro', role: 'accountant', is_active: false },
    ];
    const hashedPassword = '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/X4.VTtYA.qGZvKG6G';
    const userIds: string[] = [];
    for (const u of users) {
      const result = await pool.query(`
        INSERT INTO users (tenant_id, email, password, first_name, last_name, role, is_active)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id
      `, [tenantId, u.email, hashedPassword, u.first_name, u.last_name, u.role, u.is_active]);
      userIds.push(result.rows[0].id);
    }

    // Create demo customers (6)
    const customers = [
      { first_name: 'Juan', last_name: 'Pérez', phone: '+5215551234567', whatsapp_number: '+5215551234567', email: 'juan@email.com', address: 'Av. Reforma 123, Ciudad de México', city: 'CDMX', total_spent: '2850.00' },
      { first_name: 'María', last_name: 'García', phone: '+5215559876543', whatsapp_number: '+5215559876543', email: 'maria@email.com', address: 'Calle Hidalgo 456, Guadalajara', city: 'Guadalajara', total_spent: '4200.00' },
      { first_name: 'Carlos', last_name: 'López', phone: '+5215554567890', email: 'carlos@email.com', address: 'Av. Juárez 789, Monterrey', city: 'Monterrey', total_spent: '1500.00' },
      { first_name: 'Ana', last_name: 'Martínez', phone: '+5215551112223', whatsapp_number: '+5215551112223', email: 'ana@email.com', city: 'Puebla', total_spent: '890.00' },
      { first_name: 'Roberto', last_name: 'Sánchez', phone: '+5215554445556', email: 'roberto@email.com', address: 'Calle 5 de Mayo 101, Toluca', city: 'Toluca', total_spent: '3200.00' },
      { first_name: 'Laura', last_name: 'Hernández', phone: '+5215557778889', email: 'laura@email.com', city: 'Querétaro', total_spent: '675.00' },
    ];
    const customerIds: string[] = [];
    for (const c of customers) {
      const result = await pool.query(`
        INSERT INTO customers (tenant_id, first_name, last_name, phone, whatsapp_number, email, address, city, total_spent)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING id
      `, [tenantId, c.first_name, c.last_name, c.phone, c.whatsapp_number, c.email, c.address || null, c.city || null, c.total_spent]);
      customerIds.push(result.rows[0].id);
    }

    // Create demo vehicles (7)
    const vehicles = [
      { customer_id: customerIds[0], make: 'Toyota', model: 'Corolla', year: 2019, color: 'Blanco', license_plate: 'ABC-123', mileage: 45000, vin: 'JTDBU4EE1B9123456', engine_type: '1.8L 4Cil', transmission: 'Automática' },
      { customer_id: customerIds[0], make: 'Honda', model: 'Civic', year: 2020, color: 'Negro', license_plate: 'DEF-456', mileage: 32000, vin: '2HGFC2F59LH512345', engine_type: '2.0L Turbo', transmission: 'CVT' },
      { customer_id: customerIds[1], make: 'Nissan', model: 'Sentra', year: 2018, color: 'Plata', license_plate: 'GHI-789', mileage: 67000, vin: '3N1AB7AP7KY123456', engine_type: '1.8L', transmission: 'Automática' },
      { customer_id: customerIds[2], make: 'Volkswagen', model: 'Jetta', year: 2021, color: 'Rojo', license_plate: 'JKL-012', mileage: 15000, vin: '3VWC57BU4LM123456', engine_type: '1.4L Turbo', transmission: 'Manual' },
      { customer_id: customerIds[3], make: 'Mazda', model: 'CX-5', year: 2022, color: 'Gris', license_plate: 'MNO-345', mileage: 22000, vin: 'JM3KE4DY5G0123456', engine_type: '2.5L', transmission: 'Automática' },
      { customer_id: customerIds[4], make: 'Ford', model: 'F-150', year: 2020, color: 'Azul', license_plate: 'PQR-678', mileage: 55000, vin: '1FTFW1EF1LFA12345', engine_type: '3.5L V6 EcoBoost', transmission: 'Automática 10vel' },
      { customer_id: customerIds[5], make: 'Kia', model: 'Rio', year: 2019, color: 'Blanco', license_plate: 'STU-901', mileage: 41000, vin: '3KPA25AB6KE123456', engine_type: '1.6L', transmission: 'Manual' },
    ];
    const vehicleIds: string[] = [];
    for (const v of vehicles) {
      const result = await pool.query(`
        INSERT INTO vehicles (tenant_id, customer_id, make, model, year, color, license_plate, mileage, current_mileage, vin, engine_type, transmission)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING id
      `, [tenantId, v.customer_id, v.make, v.model, v.year, v.color, v.license_plate, v.mileage, v.mileage, v.vin, v.engine_type || null, v.transmission || null]);
      vehicleIds.push(result.rows[0].id);
    }

    // Create demo work orders (6)
    const workOrders = [
      { customer_id: customerIds[0], vehicle_id: vehicleIds[0], wo_number: 'WO-202506-0001', title: 'Cambio de aceite y revisión general', status: 'completed', priority: 'normal', total: '850.00', profit: '320.00', profit_margin: '37.65', assigned_to: userIds[1], parts_total: '200.00', labor_total: '300.00', subtotal: '500.00', diagnosis: 'Filtro de aceite sucio, líquidos normales', recommended_actions: 'Cambio de aceite 5W-30, revisión de frenos' },
      { customer_id: customerIds[1], vehicle_id: vehicleIds[2], wo_number: 'WO-202506-0002', title: 'Frenos delanteros y alineación', status: 'in_progress', priority: 'high', total: '1200.00', profit: '480.00', profit_margin: '40.00', assigned_to: userIds[1], parts_total: '450.00', labor_total: '400.00', subtotal: '850.00', diagnosis: 'Disco delantero desgastado 3mm, pastillas al 15%', recommended_actions: 'Reemplazar discos y pastillas delanteras, alineación 4 ruedas' },
      { customer_id: customerIds[2], vehicle_id: vehicleIds[3], wo_number: 'WO-202506-0003', title: 'Servicio de transmisión', status: 'pending_approval', priority: 'normal', total: '2100.00', profit: '750.00', profit_margin: '35.71', assigned_to: null, parts_total: '900.00', labor_total: '600.00', subtotal: '1500.00', diagnosis: 'Fluido de transmisión quemado, cambios duros 2→3', recommended_actions: 'Servicio completo de transmisión, reemplazo de filtro y fluido' },
      { customer_id: customerIds[0], vehicle_id: vehicleIds[1], wo_number: 'WO-202506-0004', title: 'Diagnóstico de motor', status: 'draft', priority: 'urgent', total: '450.00', profit: '180.00', profit_margin: '40.00', assigned_to: null, parts_total: '50.00', labor_total: '300.00', subtotal: '350.00', diagnosis: 'Check engine encendido, código P0301', recommended_actions: 'Diagnóstico completo con escáner, verificar cilindro 1' },
      { customer_id: customerIds[4], vehicle_id: vehicleIds[5], wo_number: 'WO-202506-0005', title: 'Servicio de suspensión trasera', status: 'in_progress', priority: 'normal', total: '1650.00', profit: '580.00', profit_margin: '35.15', assigned_to: userIds[1], parts_total: '600.00', labor_total: '500.00', subtotal: '1100.00', diagnosis: 'Amortiguador trasero izquierdo con fuga de aceite', recommended_actions: 'Reemplazar par de amortiguadores traseros, revisión de bujes' },
      { customer_id: customerIds[3], vehicle_id: vehicleIds[4], wo_number: 'WO-202506-0006', title: 'Afinación mayor y servicio de enfriamiento', status: 'approved', priority: 'normal', total: '980.00', profit: '390.00', profit_margin: '39.80', assigned_to: userIds[1], parts_total: '280.00', labor_total: '350.00', subtotal: '630.00', diagnosis: 'Bujías al 80% de vida, refrigerante bajo', recommended_actions: 'Reemplazar bujías, limpiar throttle body, flush de refrigerante' },
    ];
    const workOrderIds: string[] = [];
    for (const wo of workOrders) {
      const result = await pool.query(`
        INSERT INTO work_orders (tenant_id, wo_number, customer_id, vehicle_id, title, status, priority, total, profit, profit_margin, parts_total, labor_total, subtotal, diagnosis, recommended_actions, assigned_to)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        RETURNING id
      `, [tenantId, wo.wo_number, wo.customer_id, wo.vehicle_id, wo.title, wo.status, wo.priority, wo.total, wo.profit, wo.profit_margin, wo.parts_total, wo.labor_total, wo.subtotal, wo.diagnosis, wo.recommended_actions, wo.assigned_to]);
      workOrderIds.push(result.rows[0].id);
    }

    // Create work order items
    const workOrderItems = [
      { work_order_id: workOrderIds[0], description: 'Aceite 5W-30 sintético (5L)', quantity: '5', unit_cost: '28.00', unit_price: '35.00', total_price: '175.00', type: 'part' },
      { work_order_id: workOrderIds[0], description: 'Filtro de aceite OEM', quantity: '1', unit_cost: '15.00', unit_price: '25.00', total_price: '25.00', type: 'part' },
      { work_order_id: workOrderIds[0], description: 'Mano de obra - Cambio de aceite', quantity: '1', unit_cost: '0', unit_price: '300.00', total_price: '300.00', type: 'labor' },
      { work_order_id: workOrderIds[1], description: 'Disco de freno delantero (par)', quantity: '1', unit_cost: '180.00', unit_price: '250.00', total_price: '250.00', type: 'part' },
      { work_order_id: workOrderIds[1], description: 'Pastillas de freno delanteras (par)', quantity: '1', unit_cost: '120.00', unit_price: '200.00', total_price: '200.00', type: 'part' },
      { work_order_id: workOrderIds[1], description: 'Mano de obra - Frenos y alineación', quantity: '1', unit_cost: '0', unit_price: '400.00', total_price: '400.00', type: 'labor' },
      { work_order_id: workOrderIds[2], description: 'Kit de servicio de transmisión', quantity: '1', unit_cost: '600.00', unit_price: '900.00', total_price: '900.00', type: 'part' },
      { work_order_id: workOrderIds[2], description: 'Mano de obra - Transmisión', quantity: '1', unit_cost: '0', unit_price: '600.00', total_price: '600.00', type: 'labor' },
    ];
    for (const item of workOrderItems) {
      await pool.query(`
        INSERT INTO work_order_items (tenant_id, work_order_id, type, description, quantity, unit_cost, unit_price, total_price)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [tenantId, item.work_order_id, item.type, item.description, item.quantity, item.unit_cost, item.unit_price, item.total_price]);
    }

    // Create inventory items (12)
    const inventoryItems = [
      { sku: 'ACE-5W30-1L', name: 'Aceite 5W-30 Sintético', description: 'Aceite sintético multigrado 5W-30', category: 'Lubricantes', brand: 'Castrol', supplier: 'Distribuidora Nacional', part_number: 'CAST-5W30-1L', location: 'Estante A1', quantity_on_hand: '48', reorder_point: '12', reorder_quantity: '24', unit_cost: '28.00', unit_price: '35.00' },
      { sku: 'FIL-ACE-001', name: 'Filtro de Aceite Universal', description: 'Filtro de aceite compatible con múltiples marcas', category: 'Filtros', brand: 'Bosch', supplier: 'Bosch México', part_number: 'BOS-72261', location: 'Estante A2', quantity_on_hand: '35', reorder_point: '10', reorder_quantity: '20', unit_cost: '15.00', unit_price: '25.00' },
      { sku: 'FRE-DISC-001', name: 'Disco de Freno Delantero', description: 'Disco de freno ventilado 280mm', category: 'Frenos', brand: 'Brembo', supplier: 'Brembo LATAM', part_number: 'BRE-09.A427.10', location: 'Estante B1', quantity_on_hand: '8', reorder_point: '6', reorder_quantity: '12', unit_cost: '180.00', unit_price: '250.00' },
      { sku: 'FRE-PAD-001', name: 'Pastillas de Freno Delanteras', description: 'Pastillas de freno cerámicas', category: 'Frenos', brand: 'Brembo', supplier: 'Brembo LATAM', part_number: 'BRE-P30078', location: 'Estante B2', quantity_on_hand: '6', reorder_point: '4', reorder_quantity: '10', unit_cost: '120.00', unit_price: '200.00' },
      { sku: 'BAT-12V-60', name: 'Batería 12V 60Ah', description: 'Batería de calcio 60Ah', category: 'Eléctrico', brand: 'LTH', supplier: 'LTH México', part_number: 'LTH-60-850', location: 'Estante C1', quantity_on_hand: '15', reorder_point: '5', reorder_quantity: '10', unit_cost: '180.00', unit_price: '280.00' },
      { sku: 'BUJ-IRI-001', name: 'Bujía Iridium', description: 'Bujía de iridium larga vida', category: 'Encendido', brand: 'NGK', supplier: 'NGK México', part_number: 'NGK-ILZKR7B-11S', location: 'Estante D1', quantity_on_hand: '24', reorder_point: '8', reorder_quantity: '16', unit_cost: '22.00', unit_price: '38.00' },
      { sku: 'REF-ANT-001', name: 'Anticongelante Rosa', description: 'Anticongelante concentrado 4L', category: 'Refrigeración', brand: 'Prestone', supplier: 'Prestone México', part_number: 'PRE-AF2000', location: 'Estante E1', quantity_on_hand: '18', reorder_point: '6', reorder_quantity: '12', unit_cost: '35.00', unit_price: '55.00' },
      { sku: 'LIM-ESC-001', name: 'Limpiaparabrisas Universal', description: 'Escobillas 26" universal', category: 'Limpieza', brand: 'Trico', supplier: 'Trico México', part_number: 'TRI-26-160', location: 'Estante F1', quantity_on_hand: '30', reorder_point: '10', reorder_quantity: '20', unit_cost: '12.00', unit_price: '22.00' },
      { sku: 'AMO-DEL-001', name: 'Amortiguador Delantero', description: 'Amortiguador gas premium', category: 'Suspensión', brand: 'Monroe', supplier: 'Monroe México', part_number: 'MON-37135', location: 'Estante G1', quantity_on_hand: '4', reorder_point: '4', reorder_quantity: '8', unit_cost: '150.00', unit_price: '230.00' },
      { sku: 'COR-ACE-001', name: 'Correa de Accesorios', description: 'Correa poli-V 6PK1700', category: 'Motor', brand: 'Gates', supplier: 'Gates México', part_number: 'GAT-6PK1700', location: 'Estante H1', quantity_on_hand: '9', reorder_point: '5', reorder_quantity: '10', unit_cost: '45.00', unit_price: '75.00' },
      { sku: 'SEN-OX-001', name: 'Sensor de Oxígeno O2', description: 'Sensor O2 upstream', category: 'Sensores', brand: 'Denso', supplier: 'Denso México', part_number: 'DEN-234-9001', location: 'Estante I1', quantity_on_hand: '2', reorder_point: '3', reorder_quantity: '6', unit_cost: '85.00', unit_price: '145.00' },
      { sku: 'FAR-HAL-001', name: 'Halógeno H7 55W', description: 'Foco halógeno H7 55W', category: 'Eléctrico', brand: 'Philips', supplier: 'Philips México', part_number: 'PHI-12972PR', location: 'Estante J1', quantity_on_hand: '42', reorder_point: '12', reorder_quantity: '24', unit_cost: '8.00', unit_price: '15.00' },
    ];
    for (const item of inventoryItems) {
      await pool.query(`
        INSERT INTO inventory_items (tenant_id, sku, name, description, category, brand, supplier, part_number, location, quantity_on_hand, reorder_point, reorder_quantity, unit_cost, unit_price)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      `, [tenantId, item.sku, item.name, item.description, item.category, item.brand, item.supplier, item.part_number, item.location, item.quantity_on_hand, item.reorder_point, item.reorder_quantity, item.unit_cost, item.unit_price]);
    }

    // Create appointments (3)
    const now = new Date();
    const appointments = [
      { customer_id: customerIds[0], vehicle_id: vehicleIds[0], title: 'Cambio de aceite programado', scheduled_date: new Date(now.getTime() + 2 * 86400000), estimated_duration: 60, bay_number: 1, service_type: 'Mantenimiento', status: 'scheduled' },
      { customer_id: customerIds[1], vehicle_id: vehicleIds[2], title: 'Revisión de frenos', scheduled_date: new Date(now.getTime() + 1 * 86400000), estimated_duration: 120, bay_number: 2, service_type: 'Frenos', status: 'confirmed' },
      { customer_id: customerIds[4], vehicle_id: vehicleIds[5], title: 'Diagnóstico de suspensión', scheduled_date: new Date(now.getTime() + 3 * 86400000), estimated_duration: 90, bay_number: 3, service_type: 'Suspensión', status: 'scheduled' },
      { customer_id: customerIds[3], vehicle_id: vehicleIds[4], title: 'Afinación mayor', scheduled_date: new Date(now.getTime() + 5 * 86400000), estimated_duration: 180, bay_number: 1, service_type: 'Mantenimiento', status: 'scheduled' },
      { customer_id: customerIds[5], vehicle_id: vehicleIds[6], title: 'Servicio de clutch', scheduled_date: new Date(now.getTime() + 7 * 86400000), estimated_duration: 240, bay_number: 2, service_type: 'Transmisión', status: 'scheduled' },
    ];
    for (const a of appointments) {
      await pool.query(`
        INSERT INTO appointments (tenant_id, customer_id, vehicle_id, title, scheduled_date, estimated_duration, bay_number, service_type, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [tenantId, a.customer_id, a.vehicle_id, a.title, a.scheduled_date, a.estimated_duration, a.bay_number, a.service_type, a.status]);
    }

    // Create invoices (3)
    const invoices = [
      { work_order_id: workOrderIds[0], customer_id: customerIds[0], invoice_number: 'INV-202506-0001', status: 'paid', subtotal: '500.00', tax_amount: '80.00', discount_amount: '0', total: '850.00', amount_paid: '850.00', due_date: new Date(now.getTime() + 15 * 86400000), paid_at: new Date(now.getTime() - 5 * 86400000), payment_method: 'credit_card' },
      { work_order_id: workOrderIds[1], customer_id: customerIds[1], invoice_number: 'INV-202506-0002', status: 'sent', subtotal: '850.00', tax_amount: '136.00', discount_amount: '0', total: '1200.00', amount_paid: '0.00', due_date: new Date(now.getTime() + 10 * 86400000), payment_method: null },
      { work_order_id: null, customer_id: customerIds[4], invoice_number: 'INV-202506-0003', status: 'draft', subtotal: '1100.00', tax_amount: '176.00', discount_amount: '0', total: '1650.00', amount_paid: '0.00', due_date: new Date(now.getTime() + 30 * 86400000), payment_method: null },
    ];
    const invoiceIds: string[] = [];
    for (const inv of invoices) {
      const result = await pool.query(`
        INSERT INTO invoices (tenant_id, work_order_id, customer_id, invoice_number, status, subtotal, tax_amount, discount_amount, total, amount_paid, due_date, paid_at, payment_method)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING id
      `, [tenantId, inv.work_order_id, inv.customer_id, inv.invoice_number, inv.status, inv.subtotal, inv.tax_amount, inv.discount_amount, inv.total, inv.amount_paid, inv.due_date, inv.paid_at, inv.payment_method]);
      invoiceIds.push(result.rows[0].id);
    }

    // Create invoice items
    const invoiceItems = [
      { invoice_id: invoiceIds[0], description: 'Cambio de aceite y revisión general', quantity: '1', unit_price: '500.00', total_price: '500.00', tax_percent: '16' },
      { invoice_id: invoiceIds[0], description: 'IVA', quantity: '1', unit_price: '80.00', total_price: '80.00', tax_percent: '0' },
      { invoice_id: invoiceIds[1], description: 'Frenos delanteros y alineación', quantity: '1', unit_price: '850.00', total_price: '850.00', tax_percent: '16' },
      { invoice_id: invoiceIds[1], description: 'IVA', quantity: '1', unit_price: '136.00', total_price: '136.00', tax_percent: '0' },
    ];
    for (const item of invoiceItems) {
      await pool.query(`
        INSERT INTO invoice_items (tenant_id, invoice_id, description, quantity, unit_price, total_price, tax_percent)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [tenantId, item.invoice_id, item.description, item.quantity, item.unit_price, item.total_price, item.tax_percent]);
    }

    // Create inspections (2)
    const inspections = [
      { work_order_id: workOrderIds[0], vehicle_id: vehicleIds[0], mechanic_id: userIds[1], template_name: 'Inspección General 30 Puntos', status: 'completed', overall_score: 85, findings: JSON.stringify([{ area: 'Aceite', condition: 'fair', notes: 'Nivel bajo, color oscuro' }, { area: 'Frenos', condition: 'good', notes: 'Pastillas al 60%' }, { area: 'Neumáticos', condition: 'good', notes: 'Desgaste uniforme, 5mm restante' }, { area: 'Batería', condition: 'good', notes: 'Voltaje 12.6V, carga correcta' }]), recommendations: 'Cambio de aceite en 1000km, revisar filtros de aire' },
      { work_order_id: workOrderIds[1], vehicle_id: vehicleIds[2], mechanic_id: userIds[1], template_name: 'Inspección Frenos y Suspensión', status: 'in_progress', overall_score: null, findings: JSON.stringify([{ area: 'Discos Delanteros', condition: 'poor', notes: 'Disco desgastado 3mm, vibración al frenar' }, { area: 'Pastillas', condition: 'poor', notes: 'Restante 15%, recomendado reemplazo inmediato' }, { area: 'Líquido de Frenos', condition: 'fair', notes: 'Nivel correcto, color oscuro, requiere cambio' }]), recommendations: 'Reemplazo inmediato de discos y pastillas delanteras, cambio de líquido de frenos' },
    ];
    for (const ins of inspections) {
      await pool.query(`
        INSERT INTO inspections (tenant_id, work_order_id, vehicle_id, mechanic_id, template_name, status, overall_score, findings, recommendations)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [tenantId, ins.work_order_id, ins.vehicle_id, ins.mechanic_id, ins.template_name, ins.status, ins.overall_score, ins.findings, ins.recommendations]);
    }

    // Create shop settings
    await pool.query(`
      INSERT INTO shop_settings (tenant_id, business_name, tax_rate, currency, default_labor_rate, working_hours_start, working_hours_end, bay_count, auto_notify_customer, notify_on_status_change, notify_on_completion, reminder_hours_before, whatsapp_enabled, whatsapp_phone_number, quickbooks_enabled, enable_invoicing, enable_digital_inspection, enable_customer_portal, enable_loyalty_program)
      VALUES ($1, 'Taller Demo', '16.00', 'MXN', '450.00', '08:00', '18:00', 4, true, true, true, 24, true, '+5215559876543', false, true, true, true, false)
    `, [tenantId]);

    // Create notifications (5)
    const notifications = [
      { user_id: userIds[0], title: 'Nueva orden creada', content: 'WO-202506-0004 fue creada por el asesor de servicio', type: 'work_order', entity_id: workOrderIds[3], is_read: false },
      { user_id: userIds[1], title: 'Orden asignada', content: 'Te asignaron WO-202506-0002 - Frenos delanteros', type: 'work_order', entity_id: workOrderIds[1], is_read: false },
      { user_id: userIds[0], title: 'Stock bajo', content: 'Sensor de Oxígeno O2 tiene 2 unidades (punto reorden: 3)', type: 'inventory', entity_id: null, is_read: true },
      { user_id: userIds[2], title: 'Cita confirmada', content: 'María García confirmó su cita para mañana 10:00', type: 'appointment', entity_id: null, is_read: false },
      { user_id: userIds[0], title: 'Factura pagada', content: 'INV-202506-0001 fue pagada por Juan Pérez', type: 'invoice', entity_id: invoiceIds[0], is_read: true },
    ];
    for (const n of notifications) {
      await pool.query(`
        INSERT INTO notifications (tenant_id, user_id, title, content, type, entity_id, is_read)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [tenantId, n.user_id, n.title, n.content, n.type, n.entity_id, n.is_read]);
    }

    console.log('✅ Database seeded successfully!');
    console.log('   Tenant ID:', tenantId);
    console.log('   Login: admin@demo.com / demo123');
    console.log('   Users: mecanico@demo.com, recepcion@demo.com, asesor@demo.com');
    console.log('   Tenant slug: demo-taller');
  } catch (error) {
    console.error('❌ Seeding failed:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

seed().catch(console.error);
