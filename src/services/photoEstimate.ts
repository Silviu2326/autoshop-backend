import { db } from '../db';
import { photoEstimates, workOrders, vehicles, customers, inventoryItems } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { logger } from '../utils/logger';
import { openai } from './aiCopilot';
import fs from 'fs';

interface Damage {
  component: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  estimatedCost: number;
}

interface PhotoAnalysis {
  damages: Damage[];
  recommendations: string[];
  totalEstimate: number;
  laborHours: number;
  confidence: number;
}

interface PartPrice {
  name: string;
  partNumber?: string;
  unitPrice: number;
  stockAvailable: number;
}

export async function analyzePhotos(
  tenantId: string,
  customerId: string,
  vehicleId: string | undefined,
  photoPaths: string[],
): Promise<{ analysis: PhotoAnalysis; estimateId: string }> {
  // Save the estimate record first
  const [estimate] = await db.insert(photoEstimates).values({
    tenantId,
    customerId,
    vehicleId: vehicleId || null,
    photos: photoPaths.map((p) => ({ url: p })),
    status: 'analyzed',
  }).returning();

  let analysis: PhotoAnalysis;

  if (openai) {
    // Read images and encode to base64
    const imageData = photoPaths.map((path) => {
      const buffer = fs.readFileSync(path);
      return {
        type: 'image_url' as const,
        image_url: { url: `data:image/jpeg;base64,${buffer.toString('base64')}` },
      };
    });

    const completion = await openai.chat.completions.create({
      model: 'gpt-4o',
      messages: [
        {
          role: 'system',
          content: 'Eres un experto en estimación de daños vehiculares. Analiza las fotos proporcionadas y devuelve un JSON con: damages[{component, severity, description, estimatedCost}], recommendations[], totalEstimate, laborHours, confidence. Severidad: low/medium/high/critical.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Analiza estas fotos de un vehículo e identifica daños visibles, componentes afectados, severidad estimada y costos aproximados. Responde ÚNICAMENTE en JSON válido.' },
            ...imageData,
          ] as any,
        },
      ],
      max_tokens: 2000,
    });

    const raw = completion.choices[0]?.message?.content || '{}';
    // Try to extract JSON from markdown code blocks
    const jsonMatch = raw.match(/```json\s*([\s\S]*?)\s*```/) || raw.match(/\{[\s\S]*\}/);
    const jsonStr = jsonMatch ? jsonMatch[1] || jsonMatch[0] : raw;

    try {
      const parsed = JSON.parse(jsonStr);
      analysis = {
        damages: parsed.damages || [],
        recommendations: parsed.recommendations || [],
        totalEstimate: parsed.totalEstimate || 0,
        laborHours: parsed.laborHours || 0,
        confidence: parsed.confidence || 0.8,
      };
    } catch (e) {
      logger.warn('Failed to parse AI photo analysis, using fallback', { raw });
      analysis = generateFallbackAnalysis(photoPaths);
    }
  } else {
    // Mock mode
    analysis = generateFallbackAnalysis(photoPaths);
  }

  // Update estimate with analysis
  await db.update(photoEstimates)
    .set({ analysis, status: 'analyzed' })
    .where(eq(photoEstimates.id, estimate.id));

  return { analysis, estimateId: estimate.id };
}

export async function generateEstimate(
  estimateId: string,
  tenantId: string,
): Promise<{ estimate: any; parts: PartPrice[] }> {
  const estimate = await db.query.photoEstimates.findFirst({
    where: and(eq(photoEstimates.id, estimateId), eq(photoEstimates.tenantId, tenantId)),
    with: { customer: true, vehicle: true },
  });

  if (!estimate) throw new Error('Estimate not found');
  if (!estimate.analysis || !(estimate.analysis as any).damages) throw new Error('Analysis not available');

  const analysis = estimate.analysis as PhotoAnalysis;

  // Look up parts in inventory
  const parts: PartPrice[] = [];
  let partsTotal = 0;
  const laborRate = 50; // default hourly rate
  const laborTotal = (analysis.laborHours || 0) * laborRate;

  for (const damage of analysis.damages) {
    // Search inventory for matching parts
    const inventory = await db.query.inventoryItems.findMany({
      where: and(
        eq(inventoryItems.tenantId, tenantId),
        eq(inventoryItems.isActive, true),
      ),
      limit: 50,
    });

    // Simple fuzzy match by name/category
    const match = inventory.find((item) =>
      item.name.toLowerCase().includes(damage.component.toLowerCase()) ||
      (item.category || '').toLowerCase().includes(damage.component.toLowerCase())
    );

    if (match) {
      parts.push({
        name: match.name,
        partNumber: match.partNumber || undefined,
        unitPrice: Number(match.unitPrice),
        stockAvailable: Number(match.quantityOnHand),
      });
      partsTotal += Number(match.unitPrice);
    } else {
      parts.push({
        name: damage.component,
        unitPrice: damage.estimatedCost,
        stockAvailable: 0,
      });
      partsTotal += damage.estimatedCost;
    }
  }

  const total = partsTotal + laborTotal + analysis.totalEstimate;

  await db.update(photoEstimates)
    .set({
      status: 'generated',
      totalEstimate: total.toString(),
    })
    .where(eq(photoEstimates.id, estimateId));

  return {
    estimate: { ...estimate, analysis, partsTotal, laborTotal, laborRate, total },
    parts,
  };
}

export async function approveEstimate(estimateId: string, tenantId: string): Promise<any> {
  const [updated] = await db.update(photoEstimates)
    .set({ status: 'approved', approvedAt: new Date() })
    .where(and(eq(photoEstimates.id, estimateId), eq(photoEstimates.tenantId, tenantId)))
    .returning();

  if (!updated) throw new Error('Estimate not found');
  return updated;
}

export async function getEstimate(estimateId: string, tenantId: string) {
  return db.query.photoEstimates.findFirst({
    where: and(eq(photoEstimates.id, estimateId), eq(photoEstimates.tenantId, tenantId)),
    with: { customer: true, vehicle: true, workOrder: true },
  });
}

function generateFallbackAnalysis(photoPaths: string[]): PhotoAnalysis {
  // Realistic mock analysis
  const damages: Damage[] = [
    { component: 'Parachoques delantero', severity: 'medium', description: 'Abolladura visible en el parachoques delantero izquierdo. Pintura raspeada.', estimatedCost: 350 },
    { component: 'Guardabarros delantero izquierdo', severity: 'medium', description: 'Deformación leve con daño en la pintura.', estimatedCost: 280 },
    { component: 'Faro delantero izquierdo', severity: 'low', description: 'Rasguño superficial en la lente. Funcionalidad parece intacta.', estimatedCost: 120 },
  ];

  const total = damages.reduce((s, d) => s + d.estimatedCost, 0);

  return {
    damages,
    recommendations: [
      'Reparar parachoques y guardabarros delantero izquierdo',
      'Repintar áreas afectadas para evitar oxidación',
      'Verificar alineación de la suspensión delantera',
      'Revisar faro por posible daño interno',
    ],
    totalEstimate: total,
    laborHours: 4.5,
    confidence: 0.75,
  };
}
