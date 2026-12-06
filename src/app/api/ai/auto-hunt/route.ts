import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { runMultiChannelAutoHunt } from '@/lib/auto-hunter';
import { saveAutoHuntedLeads } from '@/lib/auto-hunter-save';
import { db } from '@/lib/db';
import type { AutoHuntChannel, AutoHuntResponse, ServiceLine } from '@/lib/types';

// Vercel Hobby & Pro with Fluid Compute support up to 300s (Hobby ceiling)
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  const runId = `hunt_${crypto.randomUUID().slice(0, 8)}`;
  const routeStart = Date.now();

  try {
    const body = (await req.json()) as {
      prompt?: string;
      channels?: AutoHuntChannel[];
      service_line?: ServiceLine | 'auto';
      region?: string;
      target_count?: number;
      deep_scrape_websites?: boolean;
      auto_save_mode?: 'review_first' | 'auto_add_pipeline';
      assign_owner_id?: string | null;
    };

    const prompt = (body.prompt || '').trim();
    if (!prompt || prompt.length < 3) {
      return jsonError(
        'Enter a prompt or pipeline requirement (for example: "AI labs partnerships" or "Robotics startups needing video annotation").',
        400
      );
    }

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Configure a shared Gemini API key in Team & Settings to run multi-channel AI Auto-Scraping across Google Search, X (Twitter), Facebook, and Instagram.',
        400
      );
    }

    const validChannels: AutoHuntChannel[] = (
      Array.isArray(body.channels) ? body.channels : ['google', 'facebook', 'instagram', 'x']
    ).filter(
      (c): c is AutoHuntChannel =>
        c === 'google' || c === 'facebook' || c === 'instagram' || c === 'x'
    );

    const channels: AutoHuntChannel[] =
      validChannels.length > 0 ? validChannels : ['google', 'facebook', 'instagram', 'x'];

    const targetCount = Math.min(12, Math.max(3, Number(body.target_count || 6)));
    const existingCompanies = await db.listCompanies();

    const huntResult = await runMultiChannelAutoHunt({
      runId,
      apiKey,
      model,
      prompt,
      channels,
      serviceLine: body.service_line || 'auto',
      region: (body.region || 'Global').trim() || 'Global',
      targetCount,
      deepScrapeWebsites: body.deep_scrape_websites !== false,
      existingCompanies,
    });

    let autoSaved: AutoHuntResponse['auto_saved'];
    let savingMs = 0;

    if (body.auto_save_mode === 'auto_add_pipeline' && huntResult.leads.length > 0) {
      const saveStart = Date.now();
      const ownerId =
        body.assign_owner_id !== undefined && canAssignLeads(user)
          ? body.assign_owner_id
          : user.id;

      const saved = await saveAutoHuntedLeads({
        leads: huntResult.leads.filter((l) => !l.is_duplicate),
        user,
        ownerId,
        promptSummary: prompt,
      });

      savingMs = Date.now() - saveStart;
      autoSaved = {
        companiesCreated: saved.companiesCreated,
        contactsCreated: saved.contactsCreated,
        opportunitiesCreated: saved.opportunitiesCreated,
        skippedDuplicates:
          saved.skippedDuplicates + huntResult.leads.filter((l) => l.is_duplicate).length,
      };

      console.info(
        '[auto-hunt]',
        JSON.stringify({
          run_id: runId,
          phase: 'saving',
          elapsed_ms: savingMs,
          ...autoSaved,
        })
      );
    }

    const totalMs = Date.now() - routeStart;
    const timings = {
      ...huntResult.timings,
      saving_ms: savingMs,
      total_ms: totalMs,
    };

    console.info(
      '[auto-hunt]',
      JSON.stringify({
        run_id: runId,
        phase: 'complete',
        partial: huntResult.partial,
        leads_count: huntResult.leads.length,
        planning_ms: timings.planning_ms,
        channels_ms: timings.channels_ms,
        website_crawl_ms: timings.website_crawl_ms,
        saving_ms: timings.saving_ms,
        total_ms: timings.total_ms,
        channel_outcomes: huntResult.channel_outcomes.map((c) => ({
          channel: c.channel,
          status: c.status,
          count: c.count,
          elapsed_ms: c.elapsed_ms,
        })),
      })
    );

    const payload: AutoHuntResponse = {
      run_id: runId,
      partial: huntResult.partial,
      warnings: huntResult.warnings,
      plan: huntResult.plan,
      channel_outcomes: huntResult.channel_outcomes,
      channel_stats: huntResult.channel_stats,
      timings,
      leads: huntResult.leads,
      model,
      grounded: huntResult.grounded,
      auto_saved: autoSaved,
    };

    return jsonOk(payload);
  } catch (err) {
    const totalMs = Date.now() - routeStart;
    const message = err instanceof Error ? err.message : 'Multi-channel auto-scrape failed.';
    console.error(
      '[auto-hunt]',
      JSON.stringify({ run_id: runId, phase: 'error', elapsed_ms: totalMs, error: message })
    );
    return jsonError(message, 500, { run_id: runId, elapsed_ms: totalMs });
  }
}
