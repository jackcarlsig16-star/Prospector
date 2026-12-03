import { useCallback, useEffect, useRef, useState } from 'react';
import Modal from '../../../../ui/overlay/Modal';
import { toast } from '../../../../ui/overlay/Toast';
import { K2Button, PaidDot, LiveDot, PAID_WORDS } from '../../../../ui/kit2';
import { KIT2 } from '../../../../ui/tokens';
import { goalsApi } from '../goalsApi';

// facade-v1 P6 / T1 (specs/design/facade-v1/today/TodayWriteEmail) - THE Write email modal, for every draft: a Today
// row's Draft email / Draft reply, Pipeline › Map, Funnel gaps and Scout's "Open in Write email". It opens on
// "Drafting…" at once, lands editable, and nothing in it saves or sends: Open in mail app · Copy · Copy + mark done.
// A draft that cost a Claude call is never lost silently - Esc / backdrop / ✕ on an edited draft show the guard's
// copy + discard pair (T2), and so does a rewrite over an edited body.
//   target.kind 'today'   { key, verb, person?: { key }, title, company, onDone? }   POST goals/today/:key/work (tones)
//   target.kind 'compose' { type, id, name, person?, to?, prefill? }                  POST goals/compose/:type/:id
// The compose route takes no tone, so a draft from it offers Try again only.
const ISSUE_LABEL = { claim_unmatched: 'Claim not in the Brief', ref_in_body: 'Ref in the email', usage_note_missed: 'Usage note missed', number_unverified: 'Number not in the Brief', banned_claim: 'Banned phrase', pricing: 'Pricing', dash: 'Dashes', sign_off: 'Sign-off', length: 'Too long', address: 'Address in the draft', subject_missing: 'No subject', body_missing: 'No body' };
const TONES = [['shorter', 'Shorter'], ['warmer', 'Warmer']];
const field = { boxSizing: 'border-box', width: '100%', border: `1px solid ${KIT2.line}`, borderRadius: 8, background: KIT2.ground, color: KIT2.text, padding: '9px 12px', font: "14px 'Geist', ui-sans-serif, system-ui, sans-serif" };
const lintCount = lint => (Array.isArray(lint?.issues) ? lint.issues.length : lint?.issues ?? 0);

async function fetchDraft(businessId, target, tone) {
  if (target.kind === 'today') {
    const d = await goalsApi.todayWork(businessId, target.key, { verb: target.verb, ...(tone ? { tone } : {}), ...(target.person ? { person: { key: target.person.key } } : {}) });
    if (d.failed) throw new Error(d.failed.error);
    if (d.draft?.withheld) throw new Error(d.draft.reason);
    return { subject: d.draft.subject, body: d.draft.body, lint: d.draft.lint, calls: d.usage?.calls || 0, company: d.row?.company?.id ? d.row.company : null, to: d.draft.to?.name || null, claims: [], voice: d.draft.voice || null, footer: d.draft.footer || null };
  }
  const r = await goalsApi.compose(businessId, target.type, target.id, target.person || null);
  return { subject: r.draft.subject, body: r.draft.body, lint: r.lint, calls: 1, company: { type: target.type, id: target.id }, to: r.person?.name || target.to || null, claims: r.claims || [], voice: r.voice?.line || null, footer: r.context?.footer || null };
}

export default function WriteEmail({ businessId, target, compact = false, onClose }) {
  const pre = target.prefill;
  const [phase, setPhase] = useState(pre ? 'ready' : 'drafting'); // drafting | ready | failed
  const [draft, setDraft] = useState(pre ? { subject: pre.subject, body: pre.body, lint: null, calls: 1, company: { type: target.type, id: target.id }, to: target.to || null, claims: [] } : null);
  const [subject, setSubject] = useState(pre?.subject || '');
  const [body, setBody] = useState(pre?.body || '');
  const [calls, setCalls] = useState(pre ? 1 : 0);
  const [error, setError] = useState('');
  const [rewrite, setRewrite] = useState(null); // { tone } waiting on the guard
  const [linting, setLinting] = useState(false);
  const live = useRef(true), seq = useRef(0);
  useEffect(() => () => { live.current = false; }, []);

  const generate = useCallback(async (tone = null) => {
    const mine = ++seq.current;
    setRewrite(null); setPhase('drafting'); setError('');
    try {
      const d = await fetchDraft(businessId, target, tone);
      if (!live.current || mine !== seq.current) return;
      setDraft(d); setSubject(d.subject); setBody(d.body); setCalls(n => n + d.calls); setPhase('ready');
    } catch (e) {
      if (!live.current || mine !== seq.current) return;
      setError(e.message); setPhase('failed');
    }
  }, [businessId, target]);
  useEffect(() => { if (!pre) generate(); /* once, on open: the click that opened it is the consent */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = phase === 'ready' && !!draft && (subject !== draft.subject || body !== draft.body);
  const text = `Subject: ${subject}\n\n${body}\n`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast('Draft copied.'); return true; }
    catch { toast('Not copied: the browser blocked the clipboard - select and copy.', { tone: 'bad' }); return false; }
  };
  const copyDone = async () => { if (await copy()) { onClose(); target.onDone(); } };
  const again = tone => (dirty ? setRewrite({ tone }) : generate(tone));
  const lintAgain = async () => {
    if (!draft?.company?.id) return;
    setLinting(true);
    try { const r = await goalsApi.composeLint(businessId, { type: draft.company.type, id: draft.company.id, subject, body, claims: draft.claims }); if (live.current) setDraft(d => ({ ...d, lint: r.lint })); }
    catch (e) { toast(e.message, { tone: 'bad' }); }
    finally { if (live.current) setLinting(false); }
  };
  const mailto = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const big = compact ? { height: 44 } : null;
  const sub = target.kind === 'today' ? [target.title, target.company].filter(Boolean).join(' · ') : `Draft email · ${target.name}`;
  const toName = draft?.to || target.to || null;
  const tones = target.kind === 'today' ? TONES : [];
  const lint = draft?.lint;

  const spent = calls === 1 ? 'One Claude call spent on this draft' : `${calls} Claude calls spent on this draft`;
  const footer = phase === 'ready' ? (
    <>
      {!compact && <span className="k2-mono" style={{ flex: 1, minWidth: 160 }} data-write-spent>{spent} · it isn’t kept anywhere</span>}
      <a className="k2-btn" style={{ ...big, textDecoration: 'none' }} href={mailto} title="Opens your mail app with the draft - you add the recipient; nothing is sent" data-write-mail>Open in mail app</a>
      <K2Button style={big} onClick={copy} data-write-copy>Copy</K2Button>
      {target.onDone && <K2Button style={big} onClick={copyDone} data-write-copy-done>Copy + mark done</K2Button>}
    </>
  ) : <><span style={{ flex: 1 }} /><K2Button disabled style={big}>Copy</K2Button></>;

  return (
    <Modal label="Write email" sub={compact ? null : sub} width={680} compact={compact} onClose={onClose} dirty={dirty} onCopy={copy} hold={phase === 'drafting'} footRule
      ask={rewrite ? { onDiscard: () => generate(rewrite.tone), onKeep: () => setRewrite(null) } : null} footer={footer} data-write-email={phase}>
      {compact && <p className="k2-mono" style={{ margin: '0 0 12px' }}>{sub}</p>}
      {phase === 'drafting' && (
        <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start', padding: '16px 2px 24px' }} data-write-drafting>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}><LiveDot /><b>Drafting…</b></span>
          <span className="k2-mono">one Claude call · Esc here stops nothing that has been paid for - the draft opens when it lands</span>
        </div>
      )}
      {phase === 'failed' && (
        <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start', padding: '8px 2px 16px' }} data-write-failed>
          <span style={{ color: KIT2.bad }}>{error || 'The draft did not come back.'}</span>
          <K2Button onClick={() => generate()} aria-label={`Try again, ${PAID_WORDS}`}>Try again <PaidDot /></K2Button>
        </div>
      )}
      {phase === 'ready' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!compact && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="k2-eb">To</span>
              <div style={{ ...field, color: KIT2.body }} data-write-to>{toName ? <>{toName} <span className="k2-mono">· the address stays in your mail app</span></> : <span className="k2-mono">the company · address it in your mail app</span>}</div>
            </div>
          )}
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="k2-eb">Subject</span>
            <input value={subject} onChange={e => setSubject(e.target.value)} style={field} data-write-subject />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="k2-eb">Body</span>
            <textarea value={body} onChange={e => setBody(e.target.value)} rows={compact ? 12 : 10} style={{ ...field, lineHeight: 1.55, resize: 'vertical', fontSize: compact ? 15 : 14 }} data-write-body data-guard-focus />
          </label>
          {/* follow-up F-5: whose voice wrote it and which of our lines it was handed */}
          {(draft?.voice || draft?.footer) && <span className="k2-mono" style={{ fontSize: 12 }} data-write-wrote>{[draft.voice, draft.footer].filter(Boolean).join(' · ')}</span>}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {!compact && <span className="k2-mono" data-write-lint>Lint: {lint ? (lint.ok ? '0 issues' : `${lintCount(lint)} issue${lintCount(lint) === 1 ? '' : 's'}`) : 'not run'} ·</span>}
            {!compact && draft?.company?.id && <button type="button" className="ov-link" disabled={linting} onClick={lintAgain} data-write-lint-again>{linting ? 'Linting…' : 'Lint again'}</button>}
            <span style={{ flex: 1 }} />
            {!compact && <span className="k2-mono">Rewrite:</span>}
            {tones.map(([id, label]) => <K2Button key={id} style={big} onClick={() => again(id)} aria-label={`${label}, ${PAID_WORDS}`} data-write-tone={id}>{label} <PaidDot /></K2Button>)}
            <K2Button style={big} onClick={() => again(null)} aria-label={`Try again, ${PAID_WORDS}`} data-write-again>Try again <PaidDot /></K2Button>
          </div>
          {Array.isArray(lint?.issues) && lint.issues.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: KIT2.body }} data-write-issues>{lint.issues.map((i, k) => <li key={k}><b>{ISSUE_LABEL[i.rule] || i.rule}:</b> {i.detail}</li>)}</ul>
          )}
        </div>
      )}
    </Modal>
  );
}
