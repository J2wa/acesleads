'use client';

import React from 'react';
import { Calendar, ExternalLink, FileText } from 'lucide-react';
import { formatPostedDate, formatSourceUrlLabel } from '@/lib/source-evidence';

interface SourceEvidenceBoxProps {
  sourceUrl?: string | null;
  postTitle?: string | null;
  postExcerpt?: string | null;
  postedAt?: string | null;
  dateFound?: string | null;
  compact?: boolean;
  stopPropagation?: boolean;
}

export default function SourceEvidenceBox({
  sourceUrl,
  postTitle,
  postExcerpt,
  postedAt,
  dateFound,
  compact = false,
  stopPropagation = false,
}: SourceEvidenceBoxProps) {
  const cleanUrl = (sourceUrl || '').trim();
  const cleanTitle = (postTitle || '').trim();
  const cleanExcerpt = (postExcerpt || '').trim();
  const formattedPosted = formatPostedDate(postedAt);
  const urlInfo = formatSourceUrlLabel(cleanUrl);

  if (!cleanUrl && !cleanTitle && !cleanExcerpt && !formattedPosted) {
    return null;
  }

  const href = cleanUrl
    ? /^https?:\/\//i.test(cleanUrl)
      ? cleanUrl
      : `https://${cleanUrl}`
    : '';

  if (compact) {
    return (
      <div
        style={{
          padding: '7px 9px',
          borderRadius: 8,
          background: 'var(--paper)',
          border: '1px solid var(--line)',
          fontSize: 11.5,
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
        onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            flexWrap: 'wrap',
          }}
        >
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              title={cleanUrl}
              style={{
                color: 'var(--blue)',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              <FileText size={11} style={{ flexShrink: 0 }} />
              <span>{urlInfo.isSpecificPost ? `Open ${urlInfo.platformLabel}` : urlInfo.label}</span>
              <ExternalLink size={10} style={{ flexShrink: 0 }} />
            </a>
          ) : (
            <span style={{ fontWeight: 700, color: 'var(--ink-2)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <FileText size={11} /> Source Post
            </span>
          )}

          {formattedPosted ? (
            <span
              className="mono"
              style={{
                fontSize: 10.5,
                color: 'var(--ink-2)',
                background: '#fff',
                border: '1px solid var(--line)',
                borderRadius: 999,
                padding: '1px 6px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                whiteSpace: 'nowrap',
              }}
            >
              <Calendar size={9.5} /> Posted {formattedPosted}
            </span>
          ) : dateFound ? (
            <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
              Scraped {dateFound}
            </span>
          ) : null}
        </div>

        {cleanTitle && (
          <div
            style={{
              fontWeight: 600,
              color: 'var(--ink)',
              lineHeight: 1.3,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={cleanTitle}
          >
            {cleanTitle}
          </div>
        )}

        {cleanExcerpt && (
          <div
            style={{
              color: 'var(--muted)',
              lineHeight: 1.38,
              borderLeft: '2px solid rgba(21, 72, 237, 0.35)',
              paddingLeft: 7,
              fontStyle: 'italic',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
            title={cleanExcerpt}
          >
            &ldquo;{cleanExcerpt}&rdquo;
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 10,
        background: 'var(--paper)',
        border: '1px solid rgba(21, 72, 237, 0.18)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
      onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span
            className="pill pill-blue"
            style={{ fontSize: 10.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <FileText size={11} />
            {urlInfo.platformLabel} Evidence
          </span>
          {formattedPosted ? (
            <span
              className="pill mono"
              style={{
                fontSize: 10.5,
                background: '#fff',
                color: 'var(--ink)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Calendar size={10.5} /> Posted {formattedPosted}
            </span>
          ) : (
            <span className="pill mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
              <Calendar size={10.5} style={{ marginRight: 3 }} />
              {dateFound ? `Scraped ${dateFound} · Post date not listed` : 'Post date not listed'}
            </span>
          )}
        </div>

        {href && (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary btn-sm"
            style={{
              padding: '3px 9px',
              minHeight: 26,
              fontSize: 11.5,
              color: 'var(--blue)',
              textDecoration: 'none',
            }}
          >
            Open Exact Post / Page <ExternalLink size={11} />
          </a>
        )}
      </div>

      {cleanTitle && (
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{cleanTitle}</div>
      )}

      {cleanExcerpt && (
        <blockquote
          style={{
            margin: 0,
            padding: '7px 10px',
            borderLeft: '3px solid var(--blue)',
            background: '#fff',
            borderRadius: '0 6px 6px 0',
            fontSize: 12.5,
            lineHeight: 1.48,
            color: 'var(--ink-2)',
          }}
        >
          &ldquo;{cleanExcerpt}&rdquo;
        </blockquote>
      )}

      {href && (
        <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', wordBreak: 'break-all' }}>
          Source URL:{' '}
          <a href={href} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)' }}>
            {cleanUrl}
          </a>
        </div>
      )}
    </div>
  );
}
