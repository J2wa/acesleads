'use client';

import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';

interface DealCoachMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  promptText?: string;
  citations?: Array<{ title: string; url: string }>;
}

interface DealCoachToolProps {
  companyId: string;
  companyName: string;
  hasGeminiKey: boolean;
  onSaveNote?: (entry: {
    prompt: string;
    response: string;
    model?: string;
    citations?: Array<{ title: string; url: string }>;
  }) => Promise<void>;
}

const QUICK_PROMPTS = [
  'Check live news, recent funding, or active AI/data hiring for this company.',
  'Draft a sharp counter for: "We already handle data annotation and model evals in-house."',
  'Scope a concrete 50-sample ACES Intelligence calibration pilot tailored to this company.',
  'Give me a 3-point call prep brief and top discovery questions for a 15-min intro call.',
];

export default function DealCoachTool({
  companyId,
  companyName,
  hasGeminiKey,
  onSaveNote,
}: DealCoachToolProps) {
  const [messages, setMessages] = useState<DealCoachMessage[]>([]);
  const [savedMsgIds, setSavedMsgIds] = useState<Record<string, boolean>>({});
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [useGoogleSearch, setUseGoogleSearch] = useState(true);
  const [streaming, setStreaming] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [error, setError] = useState('');
  const [activeModel, setActiveModel] = useState('gemini-4-hydrogen');
  const endRef = useRef<HTMLDivElement | null>(null);
  const msgCounterRef = useRef(0);

  async function sendMessage(textOverride?: string) {
    const promptText = (textOverride ?? input).trim();
    if (!promptText || streaming || !hasGeminiKey) return;

    setError('');
    setInput('');
    setStreaming(true);
    setStatusLabel(useGoogleSearch ? 'Connecting to Gemini 4 + Google Search…' : 'Thinking…');

    msgCounterRef.current += 1;
    const userMsg: DealCoachMessage = {
      id: `u-${msgCounterRef.current}`,
      role: 'user',
      text: promptText,
    };
    msgCounterRef.current += 1;
    const assistantId = `a-${msgCounterRef.current}`;
    const assistantMsg: DealCoachMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      promptText,
      citations: [],
    };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    try {
      const res = await fetch('/api/ai/deal-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          message: promptText,
          previous_interaction_id: interactionId || undefined,
          use_google_search: useGoogleSearch,
        }),
      });

      if (!res.ok || !res.body) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Deal Coach failed (HTTP ${res.status}).`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const chunk of parts) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          const evt = JSON.parse(raw) as {
            type: string;
            text?: string;
            label?: string;
            interaction_id?: string;
            model?: string;
            citations?: Array<{ title: string; url: string }>;
            error?: string;
          };

          if (evt.type === 'meta') {
            if (evt.interaction_id) setInteractionId(evt.interaction_id);
            if (evt.model) setActiveModel(evt.model);
          } else if (evt.type === 'status' && evt.label) {
            setStatusLabel(evt.label);
          } else if (evt.type === 'delta' && evt.text) {
            setStatusLabel('');
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + evt.text } : m))
            );
          } else if (evt.type === 'done') {
            if (evt.interaction_id) setInteractionId(evt.interaction_id);
            if (evt.model) setActiveModel(evt.model);
            if (evt.citations && evt.citations.length > 0) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, citations: evt.citations } : m
                )
              );
            }
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Deal Coach stream error.');
          }
        }
      }
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Deal Coach request failed.';
      setError(msg);
      setMessages((prev) => prev.filter((m) => !(m.id === assistantId && !m.text)));
    } finally {
      setStreaming(false);
      setStatusLabel('');
    }
  }

  function handleReset() {
    setMessages([]);
    setInteractionId(null);
    setError('');
  }

  return (
    <div className="tool-pane">
      <div className="decision-panel-head">
        <div>
          <span className="kicker">
            <MessageSquare size={12} /> AI TOOL · STATEFUL DEAL COACH ({activeModel.toUpperCase()})
          </span>
          <h3 className="card-title" style={{ marginTop: 2 }}>
            Deal Coach &amp; Objection Handler for {companyName}
          </h3>
        </div>
        <div className="decision-panel-actions">
          <label className="tool-toggle-label">
            <input
              type="checkbox"
              checked={useGoogleSearch}
              onChange={(e) => setUseGoogleSearch(e.target.checked)}
              disabled={streaming}
            />
            <Globe size={12} /> Live Search
          </label>
          {messages.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={streaming}
              onClick={handleReset}
            >
              <RotateCcw size={12} /> New Thread
            </button>
          )}
        </div>
      </div>

      {!hasGeminiKey && (
        <div className="banner banner-warn" style={{ marginTop: 10 }}>
          <span>
            Add a Gemini API key in <strong>Team &amp; Settings</strong> to chat with the stateful{' '}
            <span className="mono">gemini-4-hydrogen</span> Deal Coach.
          </span>
        </div>
      )}

      {error && (
        <div className="banner banner-danger" style={{ marginTop: 10 }}>
          <span>{error}</span>
        </div>
      )}

      {/* Quick Prompts */}
      <div className="tool-chip-row">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            className="tool-prompt-chip"
            disabled={streaming || !hasGeminiKey}
            onClick={() => sendMessage(q)}
          >
            <Sparkles size={11} /> {q}
          </button>
        ))}
      </div>

      {/* Chat Thread */}
      {messages.length > 0 && (
        <div className="coach-thread">
          {messages.map((m) => (
            <div key={m.id} className={`coach-msg coach-msg-${m.role}`}>
              <div className="coach-msg-meta mono">
                {m.role === 'user' ? 'You' : `Deal Coach · ${activeModel}`}
              </div>
              <div className="coach-msg-body">{m.text || (streaming ? '…' : '')}</div>
              {m.citations && m.citations.length > 0 && (
                <div className="coach-citations">
                  {m.citations.slice(0, 4).map((c) => (
                    <a
                      key={c.url}
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className="pill"
                      style={{ fontSize: 11, color: 'var(--blue)' }}
                    >
                      {c.title.slice(0, 42)} ↗
                    </a>
                  ))}
                </div>
              )}
              {m.role === 'assistant' && m.text.trim() && onSaveNote && !streaming && (
                <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${savedMsgIds[m.id] ? 'btn-ok' : 'btn-secondary'}`}
                    disabled={savedMsgIds[m.id] || savingMsgId === m.id}
                    onClick={async () => {
                      setSavingMsgId(m.id);
                      try {
                        await onSaveNote({
                          prompt: m.promptText || `Deal Coach note for ${companyName}`,
                          response: m.text,
                          model: activeModel,
                          citations: m.citations,
                        });
                        setSavedMsgIds((prev) => ({ ...prev, [m.id]: true }));
                      } finally {
                        setSavingMsgId(null);
                      }
                    }}
                  >
                    <CheckCircle2 size={12} />{' '}
                    {savedMsgIds[m.id]
                      ? 'Saved to Company Profile'
                      : savingMsgId === m.id
                        ? 'Saving…'
                        : 'Save Note to Profile'}
                  </button>
                </div>
              )}
            </div>
          ))}
          {statusLabel && (
            <div className="mono" style={{ fontSize: 11.5, color: 'var(--blue)' }}>
              <RefreshCw size={11} className="spin" style={{ marginRight: 5 }} />
              {statusLabel}
            </div>
          )}
          <div ref={endRef} />
        </div>
      )}

      {/* Composer */}
      <form
        className="coach-input-row"
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
      >
        <input
          className="input"
          placeholder={`Ask about ${companyName}, paste an objection, or scope a pilot…`}
          value={input}
          disabled={streaming || !hasGeminiKey}
          onChange={(e) => setInput(e.target.value)}
        />
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={streaming || !hasGeminiKey || !input.trim()}
        >
          {streaming ? <RefreshCw size={13} className="spin" /> : <Send size={13} />} Send
        </button>
      </form>

      {interactionId && (
        <div className="mono" style={{ marginTop: 6, fontSize: 10.5, color: 'var(--muted)' }}>
          Stateful thread active via Interactions API ({interactionId.slice(0, 18)}…)
        </div>
      )}
    </div>
  );
}
