'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Globe,
  Plus,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  addDaysIsoDate,
  CHANNEL_LABEL_MAP,
  FIT_TIERS,
  formatRelativeDate,
  LEAD_SOURCES,
  normalizeDomain,
  normalizeEmail,
  parseCsv,
  SERVICE_LINE_MAP,
  SERVICE_LINES,
  toCsv,
  todayIsoDate,
} from '@/lib/constants';
import type {
  Company,
  Contact,
  FitTier,
  Opportunity,
  OutreachLog,
  ScrapedWebsiteResult,
  ServiceLine,
  TeamMember,
} from '@/lib/types';

interface CompaniesViewProps {
  currentUser: TeamMember;
  team: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  hasGeminiKey: boolean;
  onOpenCompany: (companyId: string) => void;
  onCreateCompany: (payload: Record<string, unknown>) => Promise<void>;
  onImportCsv: (payload: Record<string, unknown>) => Promise<{
    createdCount: number;
    mergedCount: number;
    duplicateCount: number;
    errorCount: number;
  }>;
  onToast: (msg: string, isError?: boolean) => void;
}

const SAMPLE_CSV = `company_name,website,industry,region,source,buying_signal,service_fit,contact_name,contact_role,contact_email,contact_linkedin
Auralis Voice AI,https://auralisvoice.ai,Speech AI,Singapore,Vendor Call / RFP,Hiring Tagalog & Malay transcription QA vendor for 400hr dataset,annotation_data,Nina Tan,Head of Data,nina@auralisvoice.ai,https://linkedin.com/in/ninatan
OrthoVision Labs,https://orthovision.med,Medical Imaging AI,Boston US,Hiring Post,Needs licensed physical therapists for VLM rubric evaluation,model_evaluation,Dr. Marco Reyes,Clinical AI Lead,mreyes@orthovision.med,https://linkedin.com/in/marcoreyes`;

export default function CompaniesView({
  currentUser,
  team,
  companies,
  contacts,
  opportunities,
  outreachLogs,
  hasGeminiKey,
  onOpenCompany,
  onCreateCompany,
  onImportCsv,
  onToast,
}: CompaniesViewProps) {
  const [search, setSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');

  const [showAddModal, setShowAddModal] = useState(false);
  const [showScrapeModal, setShowScrapeModal] = useState(false);
  const [showCsvModal, setShowCsvModal] = useState(false);

  // Add Company manual form
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [industry, setIndustry] = useState('');
  const [region, setRegion] = useState('');
  const [source, setSource] = useState<string>('Vendor Call / RFP');
  const [sourceUrl, setSourceUrl] = useState('');
  const [dateFound, setDateFound] = useState(todayIsoDate());
  const [buyingSignal, setBuyingSignal] = useState('');
  const [proposedPitch, setProposedPitch] = useState('');
  const [serviceFit, setServiceFit] = useState<ServiceLine[]>(['annotation_data']);
  const [fitTier, setFitTier] = useState<FitTier>('high');
  const [ownerId, setOwnerId] = useState(currentUser.id);
  const [contactName, setContactName] = useState('');
  const [contactRole, setContactRole] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactLinkedin, setContactLinkedin] = useState('');
  const [alsoCreateOpp, setAlsoCreateOpp] = useState(true);
  const [oppTitle, setOppTitle] = useState('');
  const [oppValue, setOppValue] = useState('25000');
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  // Scraper state
  const [scrapeUrl, setScrapeUrl] = useState('');
  const [scraping, setScraping] = useState(false);
  const [scrapeErr, setScrapeErr] = useState('');
  const [scrapedResult, setScrapedResult] = useState<ScrapedWebsiteResult | null>(null);

  // CSV Import state
  const [csvFilename, setCsvFilename] = useState('');
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<string[][]>([]);
  const [colMap, setColMap] = useState<Record<string, number>>({});
  const [dupStrategy, setDupStrategy] = useState<'skip' | 'merge'>('skip');
  const [csvCreateOpps, setCsvCreateOpps] = useState(false);
  const [importing, setImporting] = useState(false);

  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';
  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);

  const existingDomainMap = useMemo(
    () => new Map(companies.filter((c) => c.domain).map((c) => [normalizeDomain(c.domain), c])),
    [companies]
  );
  const existingEmailSet = useMemo(
    () => new Set(contacts.filter((c) => c.email).map((c) => normalizeEmail(c.email))),
    [contacts]
  );

  const latestOutreachByCompany = useMemo(() => {
    const map = new Map<string, OutreachLog>();
    for (const log of outreachLogs) {
      const prev = map.get(log.company_id);
      if (!prev || log.sent_at > prev.sent_at) {
        map.set(log.company_id, log);
      }
    }
    return map;
  }, [outreachLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (ownerFilter !== 'all' && c.owner_id !== ownerFilter) return false;
      if (sourceFilter !== 'all' && c.source !== sourceFilter) return false;
      if (serviceFilter !== 'all' && !c.service_fit.includes(serviceFilter as ServiceLine)) {
        return false;
      }
      if (q) {
        const hay = `${c.name} ${c.domain} ${c.industry} ${c.buying_signal} ${c.region}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [companies, ownerFilter, sourceFilter, serviceFilter, search]);

  // Live duplicate checks on Add Company form
  const liveDupCompany = useMemo(() => {
    const d = normalizeDomain(website);
    return d ? existingDomainMap.get(d) || null : null;
  }, [website, existingDomainMap]);

  const liveDupEmail = useMemo(() => {
    const em = normalizeEmail(contactEmail);
    return em ? existingEmailSet.has(em) : false;
  }, [contactEmail, existingEmailSet]);

  function toggleServiceFit(id: ServiceLine) {
    setServiceFit((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function resetManualForm() {
    setName('');
    setWebsite('');
    setIndustry('');
    setRegion('');
    setSource('Vendor Call / RFP');
    setSourceUrl('');
    setDateFound(todayIsoDate());
    setBuyingSignal('');
    setProposedPitch('');
    setServiceFit(['annotation_data']);
    setFitTier('high');
    setOwnerId(currentUser.id);
    setContactName('');
    setContactRole('');
    setContactEmail('');
    setContactLinkedin('');
    setAlsoCreateOpp(true);
    setOppTitle('');
    setOppValue('25000');
    setFormErr('');
  }

  async function handleSaveCompany(e: React.FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!name.trim()) {
      setFormErr('Company name is required.');
      return;
    }
    setSaving(true);
    try {
      await onCreateCompany({
        name: name.trim(),
        website: website.trim(),
        industry: industry.trim(),
        region: region.trim(),
        source,
        source_url: sourceUrl.trim(),
        date_found: dateFound,
        buying_signal: buyingSignal.trim(),
        proposed_pitch: proposedPitch.trim(),
        service_fit: serviceFit,
        fit_tier: fitTier,
        owner_id: canAssign ? ownerId : currentUser.id,
        initial_contact:
          contactName.trim() || contactEmail.trim()
            ? {
                full_name: contactName.trim(),
                role: contactRole.trim(),
                email: contactEmail.trim(),
                linkedin_url: contactLinkedin.trim(),
              }
            : undefined,
        create_opportunity: alsoCreateOpp
          ? {
              title: oppTitle.trim() || `${name.trim()} — ACES Pilot`,
              service_line: serviceFit[0] || 'annotation_data',
              estimated_value: Number(oppValue || 0),
              next_action: 'Qualify buying signal & send tailored outreach',
              next_action_date: addDaysIsoDate(1),
            }
          : undefined,
      });
      setShowAddModal(false);
      resetManualForm();
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Could not save company.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRunScrape(e: React.FormEvent) {
    e.preventDefault();
    if (!scrapeUrl.trim()) return;
    setScrapeErr('');
    setScrapedResult(null);
    setScraping(true);
    try {
      const res = await fetch('/api/ai/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: scrapeUrl.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setScrapeErr(json.error || 'Scrape failed.');
        return;
      }
      setScrapedResult(json.result as ScrapedWebsiteResult);
    } catch {
      setScrapeErr('Network error while scraping URL.');
    } finally {
      setScraping(false);
    }
  }

  function transferScrapedToForm() {
    if (!scrapedResult) return;
    setName(scrapedResult.company_name);
    setWebsite(`https://${scrapedResult.domain}`);
    setIndustry(scrapedResult.industry);
    setRegion(scrapedResult.region);
    setSource('Web Scraper');
    setSourceUrl(scrapedResult.url);
    setDateFound(todayIsoDate());
    setBuyingSignal(scrapedResult.buying_signal);
    setProposedPitch(scrapedResult.proposed_pitch);
    setServiceFit(
      scrapedResult.service_fit.length > 0 ? scrapedResult.service_fit : ['annotation_data']
    );
    setFitTier(scrapedResult.fit_tier || 'medium');
    const firstContact = scrapedResult.contacts[0];
    setContactName(firstContact?.full_name || '');
    setContactRole(firstContact?.role || '');
    setContactEmail(firstContact?.email || scrapedResult.emails[0] || '');
    setContactLinkedin(firstContact?.linkedin_url || scrapedResult.linkedin_urls[0] || '');
    setOppTitle(`${scrapedResult.company_name} — ACES Pilot`);
    setShowScrapeModal(false);
    setShowAddModal(true);
  }

  function handleCsvFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const parsed = parseCsv(text);
      setCsvHeaders(parsed.headers);
      setCsvRows(parsed.rows);

      // Smart header auto-mapping
      const lowerHeaders = parsed.headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
      const findCol = (candidates: string[]) =>
        lowerHeaders.findIndex((h) => candidates.some((c) => h.includes(c)));

      setColMap({
        name: findCol(['companyname', 'company', 'organization', 'name']),
        website: findCol(['website', 'domain', 'url']),
        industry: findCol(['industry', 'sector', 'vertical']),
        region: findCol(['region', 'location', 'country', 'city']),
        source: findCol(['source', 'channel']),
        buying_signal: findCol(['signal', 'reason', 'buying', 'notes']),
        service_fit: findCol(['service', 'fit', 'tags']),
        contact_name: findCol(['contactname', 'person', 'decisionmaker', 'fullname']),
        contact_role: findCol(['contactrole', 'role', 'title']),
        contact_email: findCol(['contactemail', 'email', 'workemail']),
        contact_linkedin: findCol(['linkedin']),
      });
    };
    reader.readAsText(file);
  }

  const csvPreviewStats = useMemo(() => {
    if (csvRows.length === 0) return { dupDomains: 0, dupEmails: 0, validRows: 0 };
    let dupDomains = 0;
    let dupEmails = 0;
    let validRows = 0;
    const seenDomains = new Set<string>();
    for (const r of csvRows) {
      const n = colMap.name >= 0 ? (r[colMap.name] || '').trim() : '';
      if (n) validRows++;
      const d = colMap.website >= 0 ? normalizeDomain(r[colMap.website]) : '';
      if (d && (existingDomainMap.has(d) || seenDomains.has(d))) dupDomains++;
      if (d) seenDomains.add(d);
      const em = colMap.contact_email >= 0 ? normalizeEmail(r[colMap.contact_email]) : '';
      if (em && existingEmailSet.has(em)) dupEmails++;
    }
    return { dupDomains, dupEmails, validRows };
  }, [csvRows, colMap, existingDomainMap, existingEmailSet]);

  async function handleConfirmCsvImport() {
    if (csvRows.length === 0) return;
    setImporting(true);
    try {
      const mappedRows = csvRows.map((r) => ({
        name: colMap.name >= 0 ? r[colMap.name] || '' : '',
        website: colMap.website >= 0 ? r[colMap.website] || '' : '',
        industry: colMap.industry >= 0 ? r[colMap.industry] || '' : '',
        region: colMap.region >= 0 ? r[colMap.region] || '' : '',
        source: colMap.source >= 0 ? r[colMap.source] || 'CSV Import' : 'CSV Import',
        buying_signal: colMap.buying_signal >= 0 ? r[colMap.buying_signal] || '' : '',
        service_fit: colMap.service_fit >= 0 ? r[colMap.service_fit] || '' : '',
        contact_name: colMap.contact_name >= 0 ? r[colMap.contact_name] || '' : '',
        contact_role: colMap.contact_role >= 0 ? r[colMap.contact_role] || '' : '',
        contact_email: colMap.contact_email >= 0 ? r[colMap.contact_email] || '' : '',
        contact_linkedin: colMap.contact_linkedin >= 0 ? r[colMap.contact_linkedin] || '' : '',
      }));

      const res = await onImportCsv({
        filename: csvFilename || 'companies.csv',
        rows: mappedRows,
        duplicateStrategy: dupStrategy,
        defaultOwnerId: currentUser.id,
        createOpportunities: csvCreateOpps,
      });

      onToast(
        `CSV imported: ${res.createdCount} added, ${res.mergedCount} merged, ${res.duplicateCount} duplicates flagged.`
      );
      setShowCsvModal(false);
      setCsvHeaders([]);
      setCsvRows([]);
      setCsvFilename('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'CSV import failed.', true);
    } finally {
      setImporting(false);
    }
  }

  function handleExportCsv() {
    const headers = [
      'company_name',
      'website',
      'domain',
      'industry',
      'region',
      'source',
      'date_found',
      'fit_tier',
      'service_fit',
      'owner',
      'buying_signal',
      'proposed_pitch',
      'primary_contact',
      'primary_email',
    ];
    const rows = filtered.map((c) => {
      const cContacts = contacts.filter((ct) => ct.company_id === c.id);
      const primary = cContacts.find((ct) => ct.is_primary) || cContacts[0];
      return [
        c.name,
        c.website,
        c.domain,
        c.industry,
        c.region,
        c.source,
        c.date_found,
        c.fit_tier,
        c.service_fit.join(';'),
        teamMap.get(c.owner_id || '')?.email || '',
        c.buying_signal,
        c.proposed_pitch,
        primary?.full_name || '',
        primary?.email || '',
      ];
    });
    const csv = toCsv(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aces-leads-companies-${todayIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadSampleCsv() {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aces-leads-sample-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
          marginBottom: 16,
        }}
      >
        <div>
          <p className="kicker">
            <span className="kicker-muted">04 /</span> PROSPECT SOURCING &amp; COMPANIES
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Which companies should we <span className="serif">contact?</span>
          </h2>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setScrapeErr('');
              setScrapedResult(null);
              setScrapeUrl('');
              setShowScrapeModal(true);
            }}
          >
            <Globe size={15} /> Paste Link / AI Scrape
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowCsvModal(true)}
          >
            <Upload size={15} /> Import CSV
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleExportCsv}>
            <Download size={15} /> Export CSV
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              resetManualForm();
              setShowAddModal(true);
            }}
          >
            <Plus size={15} /> Add Company
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-input-wrap">
          <Search size={14} />
          <input
            className="input"
            placeholder="Search company, domain, buying signal, industry…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="select"
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
        >
          <option value="all">All ACES service fit</option>
          {SERVICE_LINES.map((sl) => (
            <option key={sl.id} value={sl.id}>
              {sl.label}
            </option>
          ))}
        </select>

        <select
          className="select"
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
        >
          <option value="all">All owners</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.full_name}
            </option>
          ))}
        </select>

        <select
          className="select"
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
        >
          <option value="all">All sources</option>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Companies Table */}
      <section className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Company &amp; Domain</th>
                <th>ACES Service Fit &amp; Signal</th>
                <th>Owner</th>
                <th>Latest Interaction (Coordination)</th>
                <th>Contacts / Opps</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 32, color: 'var(--muted)' }}>
                    No companies match your filters. Add manually, import a CSV, or scrape a URL.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const owner = c.owner_id ? teamMap.get(c.owner_id) : null;
                  const cContacts = contacts.filter((ct) => ct.company_id === c.id);
                  const cOpps = opportunities.filter((o) => o.company_id === c.id);
                  const latest = latestOutreachByCompany.get(c.id);
                  const latestBy = latest?.logged_by ? teamMap.get(latest.logged_by) : null;

                  return (
                    <tr
                      key={c.id}
                      className="clickable"
                      onClick={() => onOpenCompany(c.id)}
                    >
                      <td style={{ minWidth: 190 }}>
                        <div style={{ fontWeight: 700, color: 'var(--ink)', fontSize: 14 }}>{c.name}</div>
                        <div className="mono" style={{ fontSize: 11.5, color: 'var(--blue)' }}>
                          {c.domain || '—'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                          {[c.industry, c.region].filter(Boolean).join(' · ') || 'Unspecified'}
                        </div>
                      </td>
                      <td style={{ maxWidth: 340 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 5 }}>
                          <span
                            className={`pill ${
                              c.fit_tier === 'high'
                                ? 'pill-ok'
                                : c.fit_tier === 'medium'
                                  ? 'pill-blue'
                                  : ''
                            }`}
                            style={{ fontSize: 10.5 }}
                          >
                            {c.fit_tier} fit
                          </span>
                          {c.service_fit.map((sf) => (
                            <span key={sf} className="pill" style={{ fontSize: 10.5 }}>
                              {SERVICE_LINE_MAP[sf]?.shortLabel}
                            </span>
                          ))}
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.45 }}>
                          {c.buying_signal || <span style={{ color: 'var(--muted)' }}>No buying signal logged</span>}
                        </div>
                      </td>
                      <td>
                        {owner ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                            <span className="avatar avatar-sm">
                              {owner.full_name.slice(0, 2).toUpperCase()}
                            </span>
                            <span style={{ fontSize: 13, fontWeight: 600 }}>{owner.full_name}</span>
                          </div>
                        ) : (
                          <span className="pill pill-warn">Unassigned</span>
                        )}
                      </td>
                      <td style={{ minWidth: 210 }}>
                        {latest ? (
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span className={`pill ${latest.replied ? 'pill-ok' : 'pill-blue'}`} style={{ fontSize: 10.5 }}>
                                {CHANNEL_LABEL_MAP[latest.channel]} · {formatRelativeDate(latest.sent_at)}
                              </span>
                              {latest.replied && (
                                <span style={{ fontSize: 11, color: 'var(--ok)', fontWeight: 700 }}>
                                  Replied
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                              By {latestBy?.full_name || 'ACES Team'}: {latest.pitch_summary.slice(0, 72)}
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                            Not contacted yet — clear to claim
                          </span>
                        )}
                      </td>
                      <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>
                        <div>{cContacts.length} contacts</div>
                        <div style={{ color: 'var(--blue)' }}>{cOpps.length} opps</div>
                      </td>
                      <td>
                        <div style={{ fontSize: 12.5, fontWeight: 600 }}>{c.source}</div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {c.date_found}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ==================== ADD COMPANY MODAL ==================== */}
      {showAddModal && (
        <div className="overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">PROSPECT INTAKE</p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  Add company &amp; qualification
                </h3>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAddModal(false)}>
                <X size={17} />
              </button>
            </div>
            <form onSubmit={handleSaveCompany}>
              <div className="modal-body">
                {formErr && <div className="banner banner-danger">{formErr}</div>}

                {liveDupCompany && (
                  <div className="banner banner-danger">
                    <AlertTriangle size={16} />
                    <span>
                      <strong>Duplicate domain flagged:</strong>{' '}
                      <span className="mono">{liveDupCompany.domain}</span> is already tracked under{' '}
                      <strong>{liveDupCompany.name}</strong>.{' '}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ marginLeft: 8 }}
                        onClick={() => {
                          setShowAddModal(false);
                          onOpenCompany(liveDupCompany.id);
                        }}
                      >
                        Open existing record
                      </button>
                    </span>
                  </div>
                )}

                {liveDupEmail && (
                  <div className="banner banner-warn">
                    <AlertTriangle size={16} />
                    <span>
                      <strong>Duplicate contact email flagged:</strong>{' '}
                      <span className="mono">{contactEmail}</span> already exists in Contacts.
                    </span>
                  </div>
                )}

                <div className="form-grid">
                  <div className="field">
                    <label>Company Name *</label>
                    <input
                      className="input"
                      required
                      placeholder="e.g. VoxSEA Labs"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Website / Domain</label>
                    <input
                      className="input"
                      placeholder="https://company.ai"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Industry</label>
                    <input
                      className="input"
                      placeholder="e.g. Speech AI, Healthcare AI, Robotics"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Region / HQ</label>
                    <input
                      className="input"
                      placeholder="e.g. Singapore, San Francisco, Manila"
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Source</label>
                    <select className="select" value={source} onChange={(e) => setSource(e.target.value)}>
                      {LEAD_SOURCES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Date Found</label>
                    <input
                      type="date"
                      className="input"
                      value={dateFound}
                      onChange={(e) => setDateFound(e.target.value)}
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Source URL (Vendor call, hiring post, or referral link)</label>
                    <input
                      className="input"
                      placeholder="https://..."
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                    />
                  </div>

                  <div className="field col-span-2">
                    <label>ACES Service Fit</label>
                    <div className="chip-group">
                      {SERVICE_LINES.map((sl) => (
                        <button
                          key={sl.id}
                          type="button"
                          className={`chip-toggle ${serviceFit.includes(sl.id) ? 'selected' : ''}`}
                          onClick={() => toggleServiceFit(sl.id)}
                        >
                          <span className="mono" style={{ opacity: 0.75 }}>{sl.code}</span>
                          {sl.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <label>Qualification Fit Tier</label>
                    <select
                      className="select"
                      value={fitTier}
                      onChange={(e) => setFitTier(e.target.value as FitTier)}
                    >
                      {FIT_TIERS.map((ft) => (
                        <option key={ft.id} value={ft.id}>
                          {ft.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label>Account Owner</label>
                    <select
                      className="select"
                      disabled={!canAssign}
                      value={ownerId}
                      onChange={(e) => setOwnerId(e.target.value)}
                    >
                      {team
                        .filter((m) => m.active)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name} ({m.role})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="field col-span-2">
                    <label>Buying Signal / Why this company looks promising</label>
                    <textarea
                      className="textarea"
                      placeholder="e.g. Open call for Tagalog speech vendors (600 hours needed Q1)"
                      value={buyingSignal}
                      onChange={(e) => setBuyingSignal(e.target.value)}
                    />
                  </div>

                  <div className="field col-span-2">
                    <label>Proposed ACES Pitch</label>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 68 }}
                      placeholder="e.g. Offer 50-clip calibration pilot with senior Manila bilingual QA leads"
                      value={proposedPitch}
                      onChange={(e) => setProposedPitch(e.target.value)}
                    />
                  </div>
                </div>

                {/* Primary Contact */}
                <div style={{ paddingTop: 8, borderTop: '1px solid var(--line)' }}>
                  <p className="kicker" style={{ marginBottom: 10 }}>
                    PRIMARY DECISION-MAKER (OPTIONAL)
                  </p>
                  <div className="form-grid">
                    <div className="field">
                      <label>Contact Full Name</label>
                      <input
                        className="input"
                        placeholder="e.g. Darren Lim"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Role / Title</label>
                      <input
                        className="input"
                        placeholder="e.g. Head of Speech Data"
                        value={contactRole}
                        onChange={(e) => setContactRole(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Work Email</label>
                      <input
                        type="email"
                        className="input"
                        placeholder="darren@company.ai"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>LinkedIn URL</label>
                      <input
                        className="input"
                        placeholder="https://linkedin.com/in/..."
                        value={contactLinkedin}
                        onChange={(e) => setContactLinkedin(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* Auto-create Opportunity */}
                <div
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--paper)',
                    border: '1px solid var(--line)',
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={alsoCreateOpp}
                      onChange={(e) => setAlsoCreateOpp(e.target.checked)}
                    />
                    Also open an initial pipeline opportunity for this company
                  </label>
                  {alsoCreateOpp && (
                    <div className="form-grid" style={{ marginTop: 10 }}>
                      <div className="field">
                        <label>Opportunity Title</label>
                        <input
                          className="input"
                          placeholder="Leave blank for '<Company> — ACES Pilot'"
                          value={oppTitle}
                          onChange={(e) => setOppTitle(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label>Est. Value (USD)</label>
                        <input
                          type="number"
                          className="input"
                          value={oppValue}
                          onChange={(e) => setOppValue(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="modal-foot">
                <button type="button" className="btn btn-ghost" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving || Boolean(liveDupCompany)}
                >
                  {saving ? 'Saving…' : 'Save Prospect'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== AI WEB SCRAPER MODAL ==================== */}
      {showScrapeModal && (
        <div className="overlay" onClick={() => setShowScrapeModal(false)}>
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">
                  <Sparkles size={13} /> WEBSITE &amp; VENDOR-CALL AI SCRAPER
                </p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  Extract emails, contacts &amp; ACES fit from any URL
                </h3>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowScrapeModal(false)}>
                <X size={17} />
              </button>
            </div>
            <div className="modal-body">
              <form onSubmit={handleRunScrape} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 260 }}
                  required
                  placeholder="https://company.ai or vendor RFP / hiring post URL"
                  value={scrapeUrl}
                  onChange={(e) => setScrapeUrl(e.target.value)}
                />
                <button type="submit" className="btn btn-primary" disabled={scraping}>
                  <Globe size={14} /> {scraping ? 'Scraping & Analyzing…' : 'Scrape Website'}
                </button>
              </form>

              {!hasGeminiKey && (
                <div className="banner banner-warn">
                  <span>
                    Scraper will extract HTML metadata, emails, phones, and LinkedIn links right
                    now. Add a <strong>Gemini API key</strong> in Settings to also auto-generate
                    industry classification, buying signals, and proposed ACES pitch angles.
                  </span>
                </div>
              )}

              {scrapeErr && <div className="banner banner-danger">{scrapeErr}</div>}

              {scrapedResult && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {scrapedResult.duplicate_company && (
                    <div className="banner banner-danger">
                      <AlertTriangle size={16} />
                      <span>
                        <strong>Duplicate domain detected:</strong>{' '}
                        <span className="mono">{scrapedResult.duplicate_company.domain}</span> is
                        already tracked as <strong>{scrapedResult.duplicate_company.name}</strong>.
                      </span>
                    </div>
                  )}

                  <div className="card card-pad" style={{ background: 'var(--paper)' }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                        marginBottom: 10,
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 16, color: 'var(--ink)' }}>
                          {scrapedResult.company_name}
                        </strong>
                        <div className="mono" style={{ fontSize: 12, color: 'var(--blue)' }}>
                          {scrapedResult.domain} · {scrapedResult.industry || 'Industry TBD'} ·{' '}
                          {scrapedResult.region || 'Global'}
                        </div>
                      </div>
                      <span className={`pill ${scrapedResult.used_gemini ? 'pill-ok' : 'pill-blue'}`}>
                        {scrapedResult.used_gemini
                          ? 'Enriched with Gemini AI'
                          : 'HTML + Email Scrape'}
                      </span>
                    </div>

                    <div style={{ fontSize: 13.5, marginBottom: 8 }}>
                      <strong>Buying Signal:</strong> {scrapedResult.buying_signal}
                    </div>
                    {scrapedResult.proposed_pitch && (
                      <div style={{ fontSize: 13.5, marginBottom: 10 }}>
                        <strong>Proposed ACES Pitch:</strong> {scrapedResult.proposed_pitch}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                      {scrapedResult.service_fit.map((sf) => (
                        <span key={sf} className="pill pill-blue">
                          {SERVICE_LINE_MAP[sf]?.label}
                        </span>
                      ))}
                    </div>

                    <div className="split-2">
                      <div>
                        <div className="kpi-label">Emails Found ({scrapedResult.emails.length})</div>
                        {scrapedResult.emails.length === 0 ? (
                          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                            No public emails visible on fetched pages.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {scrapedResult.emails.map((em) => (
                              <span key={em} className="mono" style={{ fontSize: 12 }}>
                                {em}{' '}
                                {scrapedResult.duplicate_contact_emails.includes(em) && (
                                  <span className="pill pill-warn" style={{ fontSize: 10 }}>
                                    Exists
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="kpi-label">
                          LinkedIn &amp; Pages ({scrapedResult.pages_fetched.length} scanned)
                        </div>
                        {scrapedResult.linkedin_urls.length === 0 ? (
                          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                            No LinkedIn links found.
                          </div>
                        ) : (
                          scrapedResult.linkedin_urls.slice(0, 4).map((li) => (
                            <div key={li} className="mono" style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {li}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setShowScrapeModal(false)}>
                Close
              </button>
              {scrapedResult && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={transferScrapedToForm}
                >
                  Review &amp; Save to Prospects →
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== CSV IMPORT MODAL ==================== */}
      {showCsvModal && (
        <div className="overlay" onClick={() => setShowCsvModal(false)}>
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">BULK CSV IMPORT → SUPABASE</p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  Import companies &amp; contacts from CSV
                </h3>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCsvModal(false)}>
                <X size={17} />
              </button>
            </div>
            <div className="modal-body">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: 16,
                  borderRadius: 12,
                  border: '1px dashed var(--line-2)',
                  background: 'var(--paper)',
                }}
              >
                <div>
                  <strong style={{ display: 'block', marginBottom: 4 }}>Upload .csv file</strong>
                  <input type="file" accept=".csv,text/csv" onChange={handleCsvFileChange} />
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={downloadSampleCsv}>
                  <Download size={13} /> Download Sample CSV
                </button>
              </div>

              {csvHeaders.length > 0 && (
                <>
                  <div className="banner">
                    <span>
                      Parsed <strong>{csvRows.length} rows</strong> from{' '}
                      <span className="mono">{csvFilename}</span> ·{' '}
                      <strong>{csvPreviewStats.validRows}</strong> valid ·{' '}
                      <strong style={{ color: csvPreviewStats.dupDomains > 0 ? 'var(--warn)' : 'var(--ok)' }}>
                        {csvPreviewStats.dupDomains} duplicate domains
                      </strong>{' '}
                      · <strong>{csvPreviewStats.dupEmails} duplicate contact emails</strong>
                    </span>
                  </div>

                  <div>
                    <p className="kicker" style={{ marginBottom: 10 }}>
                      COLUMN MAPPING
                    </p>
                    <div className="form-grid-3">
                      {(
                        [
                          ['name', 'Company Name *'],
                          ['website', 'Website / Domain'],
                          ['industry', 'Industry'],
                          ['region', 'Region'],
                          ['source', 'Source'],
                          ['buying_signal', 'Buying Signal'],
                          ['service_fit', 'ACES Service Fit'],
                          ['contact_name', 'Contact Name'],
                          ['contact_email', 'Contact Email'],
                        ] as const
                      ).map(([fieldKey, label]) => (
                        <div key={fieldKey} className="field">
                          <label>{label}</label>
                          <select
                            className="select"
                            value={colMap[fieldKey] ?? -1}
                            onChange={(e) =>
                              setColMap((prev) => ({ ...prev, [fieldKey]: Number(e.target.value) }))
                            }
                          >
                            <option value={-1}>— Ignore —</option>
                            {csvHeaders.map((h, idx) => (
                              <option key={`${h}-${idx}`} value={idx}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="form-grid">
                    <div className="field">
                      <label>When duplicate domain is found</label>
                      <select
                        className="select"
                        value={dupStrategy}
                        onChange={(e) => setDupStrategy(e.target.value as 'skip' | 'merge')}
                      >
                        <option value="skip">Skip duplicate domain (recommended)</option>
                        <option value="merge">Merge signal &amp; new contact into existing company</option>
                      </select>
                    </div>
                    <div className="field" style={{ justifyContent: 'center' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 18 }}>
                        <input
                          type="checkbox"
                          checked={csvCreateOpps}
                          onChange={(e) => setCsvCreateOpps(e.target.checked)}
                        />
                        Auto-create a &ldquo;New&rdquo; opportunity for each imported company
                      </label>
                    </div>
                  </div>
                </>
              )}
            </div>
            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setShowCsvModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={importing || csvRows.length === 0}
                onClick={handleConfirmCsvImport}
              >
                <Upload size={14} /> {importing ? 'Importing…' : `Import ${csvRows.length} Rows`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
