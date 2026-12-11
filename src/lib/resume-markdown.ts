import { getBatchResumeContent } from './batch-prompt-utils';
import type { ResumePdfExportPayload } from './resume-pdf';

const FILE_MARKER = /^[ \t]*<!--\s*File:[ \t]*([^\n]*?)\s*-->[ \t]*$/gim;
const REVIEW_SECTION = /^={10,}[ \t]*\n[ \t]*INTERNAL ONLY\s*[—–-]\s*NEEDS REVIEW\b/im;

export function parseResumeMarkdown(markdown: string): {
  resumes: ResumePdfExportPayload[];
  errors: string[];
} {
  const text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(REVIEW_SECTION)[0].trim();
  if (!text) return { resumes: [], errors: [] };

  const markers = Array.from(text.matchAll(FILE_MARKER));
  const blocks = markers.length
    ? markers.map((marker, index) => ({
        filename: marker[1],
        content: text.slice(marker.index + marker[0].length, markers[index + 1]?.index),
      }))
    : [{ filename: '', content: text }];
  const resumes: ResumePdfExportPayload[] = [];
  const errors: string[] = [];

  for (const [index, block] of blocks.entries()) {
    const lines = block.content.trim().replace(/\n[ \t]*---[ \t]*$/, '').split('\n');
    const fullName = lines.shift()?.match(/^#[ \t]+(.+?)\s*#*$/)?.[1]?.trim();
    if (!fullName) {
      errors.push(`Resume ${index + 1} needs a candidate name starting with #.`);
      continue;
    }

    const roleMatch = lines[0]?.trim().match(/^\*\*(.*?)\*\*$/);
    if (roleMatch) lines.shift();
    const header: string[] = [];
    if (markers.length) {
      // The exported header ends at the first blank line.
      const headerEnd = lines.findIndex((line) => !line.trim() || /^\s*#{1,6}\s/.test(line));
      if (headerEnd > 0) {
        const { resumeMarkdown } = getBatchResumeContent({
          headline: '',
          resume_markdown: lines.splice(0, headerEnd).join('\n'),
          prompt_mode: true,
        });
        header.push(...resumeMarkdown.split('\n').map((line) => line.trim()).filter(Boolean));
      }
    }
    const contactLine = header.pop();

    const { resumeMarkdown } = getBatchResumeContent({
      headline: '',
      resume_markdown: lines.join('\n'),
      prompt_mode: true,
    });
    if (!resumeMarkdown) {
      errors.push(`${fullName} needs resume content below the header.`);
      continue;
    }

    const safeName = (block.filename || `${fullName}-Resume.pdf`)
      .replace(/[^\p{L}\p{N} ._-]+/gu, '_')
      .replace(/^[. ]+|[. ]+$/g, '')
      .replace(/\.pdf$/i, '')
      .slice(0, 175) || `Resume-${index + 1}`;
    resumes.push({
      fullName,
      targetRoleLabel: roleMatch?.[1].trim(),
      headline: header.join(' | '),
      contactLine,
      resumeMarkdown,
      customFilename: `${safeName}.pdf`,
    });
  }

  return { resumes, errors };
}
