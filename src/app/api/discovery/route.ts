import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { normalizeDomain, todayIsoDate } from '@/lib/constants';
import { db } from '@/lib/db';
import { runDiscoveryScanWithGemini } from '@/lib/gemini';
import type { ServiceLine } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      action:
        | 'create_alert'
        | 'delete_alert'
        | 'run_alert'
        | 'add_match'
        | 'qualify_match'
        | 'dismiss_match';
      alert_id?: string;
      match_id?: string;
      name?: string;
      query_keywords?: string;
      service_line?: ServiceLine;
      company_name?: string;
      website?: string;
      source_url?: string;
      snippet?: string;
      buying_signal?: string;
      owner_id?: string | null;
      estimated_value?: number;
      next_action?: string;
      next_action_date?: string | null;
    };

    if (body.action === 'create_alert') {
      if (!body.name?.trim() || !body.query_keywords?.trim()) {
        return jsonError('Alert name and search signal keywords are required.', 400);
      }
      const alert = await db.createDiscoveryAlert({
        name: body.name.trim(),
        query_keywords: body.query_keywords.trim(),
        service_line: body.service_line || 'annotation_data',
        active: true,
        created_by: user.id,
      });
      return jsonOk({ alert }, 201);
    }

    if (body.action === 'delete_alert' && body.alert_id) {
      await db.deleteDiscoveryAlert(body.alert_id);
      return jsonOk({ ok: true });
    }

    if (body.action === 'add_match') {
      if (!body.company_name?.trim() || !body.buying_signal?.trim()) {
        return jsonError('Company name and buying signal are required.', 400);
      }
      const match = await db.createDiscoveryMatch({
        alert_id: body.alert_id || null,
        company_name: body.company_name.trim(),
        website: (body.website || '').trim(),
        domain: normalizeDomain(body.website),
        source_url: (body.source_url || body.website || '').trim(),
        snippet: (body.snippet || '').trim(),
        buying_signal: body.buying_signal.trim(),
        service_line: body.service_line || 'annotation_data',
        status: 'pending',
        reviewed_by: null,
      });
      return jsonOk({ match }, 201);
    }

    if (body.action === 'run_alert' && body.alert_id) {
      const alerts = await db.listDiscoveryAlerts();
      const alert = alerts.find((a) => a.id === body.alert_id);
      if (!alert) return jsonError('Discovery alert not found.', 404);

      const { apiKey, model } = await db.getEffectiveGeminiConfig();
      if (!apiKey) {
        return jsonError(
          'Configure your Gemini API key in Settings to run automated discovery scans.',
          400
        );
      }

      const [companies, existingMatches] = await Promise.all([
        db.listCompanies(),
        db.listDiscoveryMatches(),
      ]);
      const excludeDomains = [
        ...companies.map((c) => c.domain),
        ...existingMatches.map((m) => m.domain),
      ].filter(Boolean);

      const { matches, grounded } = await runDiscoveryScanWithGemini(
        apiKey,
        model,
        alert,
        excludeDomains
      );

      const saved = [];
      for (const candidate of matches) {
        const created = await db.createDiscoveryMatch({
          alert_id: alert.id,
          company_name: candidate.company_name,
          website: candidate.website,
          domain: candidate.domain,
          source_url: candidate.source_url,
          snippet: candidate.snippet,
          buying_signal: candidate.buying_signal,
          service_line: alert.service_line,
          status: 'pending',
          reviewed_by: null,
        });
        saved.push(created);
      }

      await db.touchDiscoveryAlertRun(alert.id);
      return jsonOk({ matches: saved, grounded, count: saved.length });
    }

    if (body.action === 'qualify_match' && body.match_id) {
      const matches = await db.listDiscoveryMatches();
      const match = matches.find((m) => m.id === body.match_id);
      if (!match) return jsonError('Discovery match not found.', 404);

      const ownerId =
        body.owner_id && canAssignLeads(user) ? body.owner_id : user.id;

      let company = match.domain ? await db.findCompanyByDomain(match.domain) : null;
      if (!company) {
        company = await db.createCompany({
          name: match.company_name,
          website: match.website || (match.domain ? `https://${match.domain}` : ''),
          domain: match.domain,
          industry: '',
          region: '',
          company_size: '',
          source: 'Discovery Alert',
          source_url: match.source_url || match.website,
          source_post_title: match.buying_signal.slice(0, 120),
          source_post_excerpt: match.snippet || match.buying_signal,
          source_posted_at: match.created_at ? match.created_at.slice(0, 10) : '',
          date_found: todayIsoDate(),
          buying_signal: match.buying_signal,
          proposed_pitch: '',
          service_fit: [match.service_line],
          fit_tier: 'high',
          owner_id: ownerId,
          notes: match.snippet || '',
          created_by: user.id,
        });
      }

      const opportunity = await db.createOpportunity({
        company_id: company.id,
        title: `${company.name} — ${match.service_line.replace('_', ' ')} pilot`,
        owner_id: ownerId,
        stage: 'qualified',
        service_line: match.service_line,
        estimated_value: Number(body.estimated_value || 0),
        next_action: (body.next_action || 'Find decision-maker & send tailored outreach').trim(),
        next_action_date: body.next_action_date || todayIsoDate(),
        paused_until: null,
        source: 'Discovery Alert',
        template_id: null,
        lost_reason: '',
        notes: match.buying_signal,
        created_by: user.id,
      });

      const updatedMatch = await db.updateDiscoveryMatch(match.id, {
        status: 'qualified',
        reviewed_by: user.id,
      });

      return jsonOk({ match: updatedMatch, company, opportunity });
    }

    if (body.action === 'dismiss_match' && body.match_id) {
      const updatedMatch = await db.updateDiscoveryMatch(body.match_id, {
        status: 'dismissed',
        reviewed_by: user.id,
      });
      return jsonOk({ match: updatedMatch });
    }

    return jsonError('Unsupported discovery action.', 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Discovery operation failed.';
    return jsonError(message, 500);
  }
}
