import OpenAI from 'openai';
import { db } from '../db';
import { aiConversations, workOrders, vehicles, customers, inventoryItems, workOrderItems } from '../db/schema';
import { eq, and, desc, sql } from 'drizzle-orm';
import { logger } from '../utils/logger';

const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

interface AIResponse {
  response: string;
  metadata?: Record<string, unknown>;
}

async function callOpenAI(systemPrompt: string, userPrompt: string): Promise<string> {
  if (!openai) {
    // Mock mode — return realistic placeholder responses
    return `[Modo Demo — OpenAI no configurado]\n\nBasado en la información proporcionada:\n\n${userPrompt.slice(0, 200)}...`;
  }

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.7,
    max_tokens: 1500,
  });

  return completion.choices[0]?.message?.content || 'No response';
}

async function saveConversation(
  userId: string,
  tenantId: string,
  role: 'user' | 'assistant',
  content: string,
  functionName?: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  await db.insert(aiConversations).values({
    userId,
    tenantId,
    role,
    content,
    functionName: functionName || null,
    metadata: metadata || {},
  });
}

// Build shop context for AI prompts
async function buildShopContext(tenantId: string, vehicleId?: string, workOrderId?: string): Promise<string> {
  let context = '';

  // Vehicle info
  if (vehicleId) {
    const vehicle = await db.query.vehicles.findFirst({
      where: and(eq(vehicles.id, vehicleId), eq(vehicles.tenantId, tenantId)),
      with: { customer: true },
    });
    if (vehicle) {
      context += `\nVehículo: ${vehicle.make} ${vehicle.model} ${vehicle.year}\n`;
      context += `VIN: ${vehicle.vin || 'N/A'} | Placa: ${vehicle.licensePlate || 'N/A'}\n`;
      context += `Kilometraje: ${vehicle.currentMileage || vehicle.mileage || 'N/A'}\n`;
      context += `Dueño: ${vehicle.customer?.firstName} ${vehicle.customer?.lastName}\n`;
      context += `Último servicio: ${vehicle.lastServiceDate ? new Date(vehicle.lastServiceDate).toLocaleDateString() : 'N/A'}\n`;
    }
  }

  // Work order history
  if (vehicleId) {
    const history = await db.query.workOrders.findMany({
      where: and(eq(workOrders.vehicleId, vehicleId), eq(workOrders.tenantId, tenantId)),
      orderBy: [desc(workOrders.createdAt)],
      limit: 5,
    });
    if (history.length) {
      context += '\nHistorial de órdenes recientes:\n';
      for (const wo of history) {
        context += `- ${wo.woNumber}: ${wo.title} (${wo.status}) — ${wo.description || 'Sin descripción'}\n`;
      }
    }
  }

  // Current work order details
  if (workOrderId) {
    const wo = await db.query.workOrders.findFirst({
      where: and(eq(workOrders.id, workOrderId), eq(workOrders.tenantId, tenantId)),
      with: { items: true, customer: true, vehicle: true },
    });
    if (wo) {
      context += `\nOrden actual: ${wo.woNumber} — ${wo.title}\n`;
      context += `Estado: ${wo.status} | Prioridad: ${wo.priority}\n`;
      context += `Descripción: ${wo.description || 'N/A'}\n`;
      context += `Preocupaciones del cliente: ${wo.customerConcerns || 'N/A'}\n`;
      if (wo.items?.length) {
        context += 'Líneas de trabajo:\n';
        for (const item of wo.items) {
          context += `- ${item.description} (${item.type}): $${item.totalPrice}\n`;
        }
      }
    }
  }

  return context;
}

export async function diagnoseIssue(
  description: string,
  vehicleId: string,
  tenantId: string,
  userId: string
): Promise<AIResponse> {
  const context = await buildShopContext(tenantId, vehicleId);

  const systemPrompt = `Eres un asesor técnico senior de un taller mecánico. Analiza los síntomas descritos por el mecánico y proporciona un diagnóstico preliminar con posibles causas, componentes a revisar y recomendaciones. Responde en español, técnico pero claro. Usa viñetas.`;

  const userPrompt = `Síntomas reportados: ${description}\n\nContexto del taller:${context}\n\nProporciona un diagnóstico asistido con posibles causas y pasos de verificación.`;

  const response = await callOpenAI(systemPrompt, userPrompt);

  await saveConversation(userId, tenantId, 'user', `Diagnóstico: ${description}`, 'diagnoseIssue');
  await saveConversation(userId, tenantId, 'assistant', response, 'diagnoseIssue');

  return { response, metadata: { vehicleId, description } };
}

export async function generateWorkOrderDescription(
  vehicleId: string,
  customerNotes: string,
  tenantId: string,
  userId: string
): Promise<AIResponse> {
  const context = await buildShopContext(tenantId, vehicleId);

  const systemPrompt = `Eres un asesor de servicio profesional de un taller mecánico. Genera una descripción técnica clara y profesional para una orden de trabajo, basada en las notas del cliente y el historial del vehículo. Incluye pasos recomendados de inspección.`;

  const userPrompt = `Notas del cliente: ${customerNotes}\n\nContexto del vehículo:${context}\n\nGenera una descripción técnica profesional para la orden de trabajo.`;

  const response = await callOpenAI(systemPrompt, userPrompt);

  await saveConversation(userId, tenantId, 'user', `Generar descripción: ${customerNotes}`, 'generateWorkOrderDescription');
  await saveConversation(userId, tenantId, 'assistant', response, 'generateWorkOrderDescription');

  return { response, metadata: { vehicleId, customerNotes } };
}

export async function recommendMaintenance(
  vehicleId: string,
  tenantId: string,
  userId: string
): Promise<AIResponse> {
  const context = await buildShopContext(tenantId, vehicleId);

  const systemPrompt = `Eres un asesor de mantenimiento preventivo. Revisa el historial y kilometraje del vehículo y recomienda servicios de mantenimiento próximos (filtros, aceite, frenos, etc.). Organiza por prioridad y estima intervalos.`;

  const userPrompt = `Contexto del vehículo:${context}\n\nRecomienda servicios de mantenimiento basados en el kilometraje y el historial.`;

  const response = await callOpenAI(systemPrompt, userPrompt);

  await saveConversation(userId, tenantId, 'user', 'Recomendación de mantenimiento', 'recommendMaintenance');
  await saveConversation(userId, tenantId, 'assistant', response, 'recommendMaintenance');

  return { response, metadata: { vehicleId } };
}

export async function generateCustomerResponse(
  workOrderId: string,
  tone: 'professional' | 'friendly' | 'urgent',
  tenantId: string,
  userId: string
): Promise<AIResponse> {
  const context = await buildShopContext(tenantId, undefined, workOrderId);

  const toneInstructions: Record<string, string> = {
    professional: 'tono profesional y formal, apropiado para un taller de confianza',
    friendly: 'tono cercano y amigable, como hablar con un cliente habitual',
    urgent: 'tono respetuoso pero urgente, destacando la importancia de la acción',
  };

  const systemPrompt = `Eres el asesor de servicio de un taller mecánico. Redacta un mensaje para el cliente sobre el estado de su vehículo. Usa ${toneInstructions[tone]}. Sé claro, conciso y empático.`;

  const userPrompt = `Contexto de la orden:${context}\n\nRedacta un mensaje para el cliente sobre el estado de su vehículo.`;

  const response = await callOpenAI(systemPrompt, userPrompt);

  await saveConversation(userId, tenantId, 'user', `Respuesta al cliente (tono ${tone})`, 'generateCustomerResponse');
  await saveConversation(userId, tenantId, 'assistant', response, 'generateCustomerResponse');

  return { response, metadata: { workOrderId, tone } };
}

export async function chatWithCopilot(
  message: string,
  tenantId: string,
  userId: string
): Promise<AIResponse> {
  const context = await buildShopContext(tenantId);

  const systemPrompt = `Eres el AI Copilot de AutoShop Pro, un asistente inteligente para talleres mecánicos. Ayudas a mecánicos y asesores de servicio con diagnósticos, recomendaciones, y consultas sobre el taller. Tienes acceso al historial de vehículos y órdenes del taller. Responde en español, con precisión técnica.`;

  const userPrompt = `Contexto del taller:${context}\n\nPregunta del usuario: ${message}`;

  const response = await callOpenAI(systemPrompt, userPrompt);

  await saveConversation(userId, tenantId, 'user', message, 'chat');
  await saveConversation(userId, tenantId, 'assistant', response, 'chat');

  return { response, metadata: { message } };
}

export async function getConversationHistory(
  userId: string,
  tenantId: string,
  limit: number = 50
) {
  const rows = await db.query.aiConversations.findMany({
    where: and(eq(aiConversations.userId, userId), eq(aiConversations.tenantId, tenantId)),
    orderBy: [desc(aiConversations.createdAt)],
    limit,
  });
  return rows.reverse(); // chronological order
}

export { openai };
