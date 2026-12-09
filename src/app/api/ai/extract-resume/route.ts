import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { extractResumeFromFileWithGemini } from '@/lib/gemini-resume';

// ~7.5 MB binary (~10 MB base64) ceiling so request payloads stay fast
const MAX_BASE64_LENGTH = 10 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      filename?: string;
      mime_type?: string;
      data_base64?: string;
      text_content?: string;
    };

    const filename = (body.filename || 'resume').trim().slice(0, 140);
    const rawMime = (body.mime_type || '').trim().toLowerCase();
    const isPdf = rawMime === 'application/pdf' || filename.toLowerCase().endsWith('.pdf');
    const isMarkdown =
      rawMime === 'text/markdown' || filename.toLowerCase().endsWith('.md');
    const mimeType: 'application/pdf' | 'text/plain' | 'text/markdown' = isPdf
      ? 'application/pdf'
      : isMarkdown
        ? 'text/markdown'
        : 'text/plain';

    if (isPdf) {
      const rawBase64 = (body.data_base64 || '')
        .trim()
        .replace(/^data:[^;]+;base64,/, '');
      if (!rawBase64) {
        return jsonError('Uploaded PDF file is empty.', 400);
      }
      if (rawBase64.length > MAX_BASE64_LENGTH) {
        return jsonError('PDF resume is too large. Please keep files under 7.5 MB.', 400);
      }

      const { apiKey, model } = await db.getEffectiveGeminiConfig();
      if (!apiKey) {
        return jsonError(
          'Gemini API key is required to extract text from PDF resumes. Configure it in Team & Settings → Gemini AI, or upload a .txt / .md resume.',
          400
        );
      }

      const extracted = await extractResumeFromFileWithGemini(apiKey, model, {
        filename,
        mimeType: 'application/pdf',
        dataBase64: rawBase64,
      });
      return jsonOk(extracted);
    }

    const textContent = (body.text_content || '').trim();
    if (!textContent) {
      return jsonError('Uploaded resume file is empty.', 400);
    }

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    const extracted = await extractResumeFromFileWithGemini(apiKey, model, {
      filename,
      mimeType,
      textContent: textContent.slice(0, 80000),
    });
    return jsonOk(extracted);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to extract resume.';
    return jsonError(message, 500);
  }
}
