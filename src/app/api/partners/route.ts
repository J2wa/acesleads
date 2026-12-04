import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import type { PartnerContract, PartnerJob, PartnerRecord, PartnerStatus } from '@/lib/types';

export async function GET() {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const partners = await db.listPartners();
    return jsonOk({ partners });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load partners.';
    return jsonError(message, 500);
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as Partial<PartnerRecord>;
    const partnerName = (body.partner_name || '').trim();
    if (!partnerName) {
      return jsonError('Partner name is required.', 400);
    }

    const contracts: PartnerContract[] = Array.isArray(body.contracts)
      ? body.contracts
          .filter((c) => c && c.title?.trim())
          .map((c) => ({
            id: c.id || crypto.randomUUID(),
            title: c.title.trim(),
            status: c.status || 'active',
            start_date: (c.start_date || '').trim(),
            end_date: (c.end_date || '').trim(),
            contract_url: (c.contract_url || '').trim(),
            notes: (c.notes || '').trim(),
          }))
      : [];

    const jobs: PartnerJob[] = Array.isArray(body.jobs)
      ? body.jobs
          .filter((j) => j && j.title?.trim())
          .map((j) => ({
            id: j.id || crypto.randomUUID(),
            title: j.title.trim(),
            service_line: j.service_line || 'annotation_data',
            status: j.status || 'in_progress',
            agreed_rate: (j.agreed_rate || '').trim(),
            scope_notes: (j.scope_notes || '').trim(),
          }))
      : [];

    const validStatuses: PartnerStatus[] = [
      'active',
      'onboarding',
      'negotiating',
      'paused',
      'completed',
      'archived',
    ];
    const status: PartnerStatus = validStatuses.includes(body.status as PartnerStatus)
      ? (body.status as PartnerStatus)
      : 'active';

    const partner = await db.createPartner({
      company_id: body.company_id || null,
      partner_name: partnerName,
      contact_name: (body.contact_name || '').trim(),
      contact_email: (body.contact_email || '').trim().toLowerCase(),
      website: (body.website || '').trim(),
      status,
      agreed_rate: (body.agreed_rate || '').trim(),
      billing_cycle: (body.billing_cycle || '').trim(),
      contracts,
      jobs,
      next_action: (body.next_action || '').trim(),
      next_action_date: body.next_action_date || null,
      owner_id: body.owner_id !== undefined ? body.owner_id : user.id,
      notes: (body.notes || '').trim(),
      created_by: user.id,
    });

    return jsonOk({ partner }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create partner.';
    return jsonError(message, 500);
  }
}
