import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import type {
  AcesCompanyProfile,
  AcesKnowledgeEntry,
  SavedAcesDocument,
} from '@/lib/types';

export async function GET() {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const profile = await db.getAcesProfile();
    return jsonOk({ profile });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load ACES company profile.';
    return jsonError(message, 500);
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as Partial<
      Pick<
        AcesCompanyProfile,
        | 'company_name'
        | 'legal_entity_name'
        | 'tagline'
        | 'website'
        | 'contact_email'
        | 'hq_location'
        | 'founded_year'
        | 'founder_leadership'
        | 'company_overview'
        | 'core_pillars'
        | 'flagship_offers_sla'
        | 'pricing_and_commercials'
        | 'security_and_compliance'
        | 'case_studies_and_proof'
        | 'legal_and_billing_details'
      >
    > & {
      add_knowledge_entry?: Omit<
        AcesKnowledgeEntry,
        'id' | 'created_at' | 'updated_at'
      > & { id?: string };
      add_knowledge_entries?: Array<
        Omit<AcesKnowledgeEntry, 'id' | 'created_at' | 'updated_at'> & { id?: string }
      >;
      update_knowledge_entry?: Partial<AcesKnowledgeEntry> & { id: string };
      delete_knowledge_entry_id?: string;
      save_document?: Omit<SavedAcesDocument, 'id' | 'created_at' | 'updated_at'> & {
        id?: string;
      };
      delete_document_id?: string;
    };

    const profile = await db.updateAcesProfile(body, {
      id: user.id,
      name: user.full_name,
    });
    return jsonOk({ profile });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update ACES company profile.';
    return jsonError(message, 500);
  }
}
