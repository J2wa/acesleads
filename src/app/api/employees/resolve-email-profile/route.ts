import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import { looksLikeRawEmailHandle } from '@/lib/email-profile';
import {
  resolveEmailProfileServer,
  resolveEmailProfilesBatch,
  type ResolvedEmailProfile,
} from '@/lib/email-profile-server';
import type { EmployeeRecord, TeamMember } from '@/lib/types';

function canAccessOrEditEmployee(user: TeamMember, employee: EmployeeRecord): boolean {
  if (canManageProjects(user)) return true;
  if (employee.team_member_id && employee.team_member_id === user.id) return true;
  return Boolean(employee.email && normalizeEmail(employee.email) === normalizeEmail(user.email));
}

function buildNonDestructivePatch(
  employee: EmployeeRecord,
  resolved: ResolvedEmailProfile,
  options?: { allowEmailUpdate?: boolean }
): Partial<EmployeeRecord> {
  const patch: Partial<EmployeeRecord> = {};
  const refEmail = resolved.email || employee.email;
  const isRawName = looksLikeRawEmailHandle(employee.full_name, refEmail);

  if (
    resolved.full_name &&
    (isRawName || !employee.full_name.trim()) &&
    resolved.full_name.trim() !== employee.full_name.trim()
  ) {
    patch.full_name = resolved.full_name.trim();
  }

  const prefRaw = !employee.preferred_resume_name?.trim() ||
    looksLikeRawEmailHandle(employee.preferred_resume_name, refEmail);
  if (
    resolved.preferred_resume_name &&
    prefRaw &&
    resolved.preferred_resume_name.trim() !== (employee.preferred_resume_name || '').trim()
  ) {
    patch.preferred_resume_name = resolved.preferred_resume_name.trim();
  }

  if (
    resolved.email &&
    (!employee.email ||
      (options?.allowEmailUpdate &&
        normalizeEmail(resolved.email) !== normalizeEmail(employee.email)))
  ) {
    patch.email = resolved.email;
  }
  if (!employee.location.trim() && resolved.location) patch.location = resolved.location;
  if (!employee.role_title.trim() && resolved.role_title) patch.role_title = resolved.role_title;
  if (!employee.linkedin_url.trim() && resolved.linkedin_url) patch.linkedin_url = resolved.linkedin_url;
  if (!employee.portfolio_url.trim() && resolved.portfolio_url) patch.portfolio_url = resolved.portfolio_url;
  if (!employee.phone.trim() && resolved.phone) patch.phone = resolved.phone;

  if (
    patch.full_name &&
    employee.notes &&
    /\(no full name in email\)/i.test(employee.notes)
  ) {
    patch.notes = employee.notes
      .replace(/\s*\(no full name in email\)\.?/i, ` (derived from email: ${patch.full_name}).`)
      .trim();
  }

  return patch;
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      email?: string;
      employee_id?: string;
      employee_ids?: string[];
      apply?: boolean;
      use_ai?: boolean;
    };

    const useAi = body.use_ai !== false;

    // Batch lookup / update mode
    if (Array.isArray(body.employee_ids)) {
      if (!canManageProjects(user)) {
        return jsonError('Only admins or managers can batch-resolve employee email profiles.', 403);
      }

      const idSet = new Set(body.employee_ids.map((id) => String(id).trim()).filter(Boolean));
      const allEmployees = await db.listEmployees();
      const targets =
        idSet.size > 0
          ? allEmployees.filter((e) => idSet.has(e.id) && e.email)
          : allEmployees.filter((e) => e.email && looksLikeRawEmailHandle(e.full_name, e.email));

      const resolvedMap = await resolveEmailProfilesBatch(
        targets.map((e) => e.email),
        { useAi }
      );

      let updatedCount = 0;
      const results: Array<{
        employee_id: string;
        previous_name: string;
        resolved: ResolvedEmailProfile | null;
        updated: boolean;
      }> = [];

      for (const emp of targets) {
        const cleanEmail = normalizeEmail(emp.email);
        const resolved = cleanEmail ? resolvedMap.get(cleanEmail) || null : null;
        if (!resolved) {
          results.push({
            employee_id: emp.id,
            previous_name: emp.full_name,
            resolved: null,
            updated: false,
          });
          continue;
        }

        let didUpdate = false;
        if (body.apply) {
          const patch = buildNonDestructivePatch(emp, resolved);
          if (Object.keys(patch).length > 0) {
            await db.updateEmployee(emp.id, patch);
            didUpdate = true;
            updatedCount++;
          }
        }

        results.push({
          employee_id: emp.id,
          previous_name: emp.full_name,
          resolved,
          updated: didUpdate,
        });
      }

      return jsonOk({
        totalChecked: targets.length,
        updatedCount,
        results,
      });
    }

    // Single lookup / update mode
    let targetEmployee: EmployeeRecord | null = null;
    if (body.employee_id) {
      targetEmployee = await db.findEmployeeById(body.employee_id);
      if (!targetEmployee) {
        return jsonError('Employee not found.', 404);
      }
      if (!canAccessOrEditEmployee(user, targetEmployee)) {
        return jsonError('Access denied: you may only resolve your own employee profile.', 403);
      }
    }

    const rawEmailInput = (body.email || targetEmployee?.email || '').trim();
    if (!rawEmailInput) {
      return jsonError('Provide an email address to derive or look up profile details.', 400);
    }

    const resolved = await resolveEmailProfileServer(rawEmailInput, { useAi });
    if (!resolved) {
      return jsonError('No valid email address found in input.', 400);
    }

    if (body.apply && targetEmployee) {
      const patch = buildNonDestructivePatch(targetEmployee, resolved, {
        allowEmailUpdate: Boolean(body.email?.trim()),
      });
      const employee =
        Object.keys(patch).length > 0
          ? await db.updateEmployee(targetEmployee.id, patch)
          : targetEmployee;
      return jsonOk({ employee, resolved, updated: Object.keys(patch).length > 0 });
    }

    return jsonOk({ resolved });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to resolve profile from email.';
    return jsonError(message, 500);
  }
}
