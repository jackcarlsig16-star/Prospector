import { useState, useEffect, useCallback } from 'react';
import { SA, SA_TYPE } from '../theme';
import { goalsApi } from './goalsApi';
import { ErrorNote, Btn, cardStyle, h3Style, inputStyle } from './goalsUi';
import { num, ruleText, observedText } from './funnel/funnelText';

// audience-funnel-v1 T3 - Sales › Settings › Funnel model: the likelihood tiers. The owner names a tier, picks its rule
// and TYPES its likelihood; nothing here suggests a number. A tier with no typed likelihood shows none, anywhere. The
// observed rate (clients of the companies that reached the tier) is printed beside it with its base. Everyone else
// reads. No rule on distinct visitors is offered (the stored counts are a running total).
// The audience estimate (rulings A-1, A-2): the counted audience is always the number; an estimate range is shown beside
// it only once an owner picks its rule here, and in the investor version only with its own switch. A-4: the investor
// version names a client only with its switch. All three ship off.
const small = { fontSize: 13, color: SA.muted };
const th = { ...SA_TYPE.label, color: SA.muted, fontWeight: 500, textAlign: 'left', padding: '6px 8px', borderBottom: `1px solid ${SA.border}` };
const td = { fontSize: 13, color: SA.text, padding: '8px', borderBottom: `1px solid ${SA.border}`, verticalAlign: 'middle' };
const field = { ...inputStyle, height: 34, fontSize: 13 };

// campaign-tracking-v1 K5: the four numbers the campaign rules read (GET goals/campaigns/meta). Empty = the shipped
// default, printed beside the input; the server keeps each inside its range. The owner edits, everyone else reads.
const THRESHOLDS = [
  ['live_days', 'Live window', 'days', 'A campaign is live while it has sent inside this many days.'],
  ['min_people', 'Smallest base for a rate', 'people', 'A campaign that reached fewer people is “too few to rely on” when shapes are ranked.'],
  ['quiet_days', 'Quiet after', 'days', 'An approached vertical with no send for this long is suggested again.'],
  ['audience_pct', 'Audience percentile', 'th percentile', 'A vertical is suggested when its known audience is at or above this percentile of the seven.'],
  // Stage 2b K4: the verdict's numbers, counted in CONTACTS (people emailed) - the plan's own figures until typed.
  ['verdict_min_contacts', 'Verdict · too small under', 'contacts', 'A campaign that emailed fewer contacts reads Too small.'],
  ['verdict_replies_per_100', 'Verdict · scale at', 'replies per 100 contacts', 'At this many replies per hundred contacts, or more, a campaign reads Scale.'],
  ['verdict_stop_contacts', 'Verdict · stop from', 'contacts', 'From this many contacts, a campaign below the scale rate reads Stop or rewrite; under it, Keep testing.'],
  // A-2 / K9
  ['attribution_days', 'Attribution window', 'days', 'A meeting, an opportunity or a signing is credited to the campaign with the last delivered email inside this many days before it.'],
  ['visitor_window_days', 'Visitor window', 'days', 'Needs attention counts the companies that visited inside this many days and were never approached.'],
  ['visitor_untouched_days', 'Untouched after a visit', 'days', 'A company that visited after our last touch is flagged once that touch is this many days old (2 days = 48 hours).'],
  // K6: R6's evidence bonuses, in points. No default - R6 says nothing until all five are typed.
  ['bonus_proven', 'R6 bonus · proven', 'points', 'Added to a bucket whose campaigns hold one that reads Scale.'],
  ['bonus_untested', 'R6 bonus · untested', 'points', 'Added to a bucket with only drafts, or no campaign at all.'],
  ['bonus_too_little', 'R6 bonus · too little data', 'points', 'Added to a bucket whose campaigns all read Too small.'],
  ['bonus_keep_testing', 'R6 bonus · keep testing', 'points', 'Added to a bucket whose best verdict is Keep testing.'],
  ['bonus_not_working', 'R6 bonus · not working', 'points', 'Added to a bucket with a Stop or rewrite and no Scale. It may be negative.'],
];
const isBonus = key => key.startsWith('bonus_');
const DECIMAL = ['verdict_replies_per_100'];
function CampaignThresholds({ businessId, isOwner }) {
  const [meta, setMeta] = useState(null);
  const [draft, setDraft] = useState({});
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const read = useCallback(() => goalsApi.campaignMeta(businessId).then(m => { setMeta(m); setDraft(Object.fromEntries(THRESHOLDS.map(([key]) => { const v = isBonus(key) ? m.thresholds.bonuses?.[key.slice(6)] : m.thresholds.set[key]; return [key, v == null ? '' : String(v)]; }))); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { read(); }, [read]);
  if (!meta) return error ? <ErrorNote message={error} /> : null;
  const typed = key => (draft[key].trim() === '' ? null : Number(draft[key]));
  const rangeOf = key => (isBonus(key) ? meta.bonus_range : meta.ranges[key]) || [1, 100000];
  const stored = key => (isBonus(key) ? meta.thresholds.bonuses?.[key.slice(6)] : meta.thresholds.set[key]) ?? null;
  const inUse = key => (isBonus(key) ? stored(key) : meta.thresholds[key]);
  const waiting = key => !!meta.thresholds.pending || (key === 'attribution_days' && !!meta.thresholds.attribution_pending);
  const valid = key => { const v = typed(key), [lo, hi] = rangeOf(key); return v === null || (Number.isFinite(v) && (DECIMAL.includes(key) || Number.isInteger(v)) && v >= lo && v <= hi); };
  const dirty = key => typed(key) !== stored(key);
  const bonusesSet = THRESHOLDS.filter(([key]) => isBonus(key)).every(([key]) => stored(key) != null);
  const save = async key => {
    setBusy(true); setError(''); setNote('');
    try { await goalsApi.saveCampaignThresholds(businessId, { [key]: typed(key) }); await read(); setNote('Saved. The campaign rules read it from now on.'); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <div data-campaign-thresholds style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
      <b style={{ fontSize: 14, fontWeight: 600, color: SA.text }}>Campaign rules</b>
      <span style={small}>The numbers behind Pipeline › Campaigns’ suggestions, verdicts and credit, and Needs attention’s visitor rows. Leave one empty to use its default; an R6 bonus has no default. {meta.thresholds.pending ? 'Not set up yet: its migration has not run.' : ''}{meta.thresholds.attribution_pending ? ' The attribution window’s migration has not run: it reads 30 days.' : ''}{isOwner ? '' : ' The workspace owner sets these.'}</span>
      <span data-bonuses-state style={small}>{bonusesSet ? 'All five R6 bonuses are typed: the bucket scores show on Campaigns.' : 'R6 bonuses not set: the bucket scores stay hidden until all five hold a number.'}</span>
      {error && <ErrorNote message={error} />}
      {note && <span role="status" style={{ fontSize: 13, color: SA.good }}>{note}</span>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>{['Threshold', 'In use', isOwner ? 'Typed' : 'Set by', 'What it does'].map(h => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
        <tbody>
          {THRESHOLDS.map(([key, label, unit, what]) => (
            <tr key={key} data-threshold-row={key}>
              <th scope="row" style={{ ...td, textAlign: 'left', fontWeight: 600 }}>{label}</th>
              <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{inUse(key) == null ? <span style={small}>not set</span> : <>{num(inUse(key))}{unit === 'th percentile' ? 'th percentile' : ` ${unit}`}</>}</td>
              <td style={td}>
                {isOwner ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <input aria-label={`${label}, ${rangeOf(key)[0]} to ${rangeOf(key)[1]}`} inputMode={DECIMAL.includes(key) ? 'decimal' : 'numeric'} value={draft[key]} placeholder={isBonus(key) ? 'no default' : `default ${meta.defaults[key]}`} disabled={busy || waiting(key)} onChange={e => setDraft(d => ({ ...d, [key]: e.target.value }))} style={{ ...field, width: 110 }} />
                    <Btn disabled={busy || !valid(key) || !dirty(key)} style={{ height: 34 }} aria-label={`Save ${label}`} onClick={() => save(key)}>Save</Btn>
                  </span>
                ) : <span style={small}>{stored(key) == null ? (isBonus(key) ? 'not typed' : 'the default') : 'the owner'}</span>}
              </td>
              <td style={{ ...td, color: SA.soft }}>{what}{isOwner && !valid(key) ? <span style={{ color: SA.warn }}> A {DECIMAL.includes(key) ? '' : 'whole '}number from {num(rangeOf(key)[0])} to {num(rangeOf(key)[1])}.</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TierRow({ row, isOwner, busy, onSave, onDelete }) {
  const [name, setName] = useState(row.tier);
  const [pct, setPct] = useState(row.typed.likelihood_pct == null ? '' : String(row.typed.likelihood_pct));
  const typed = pct.trim() === '' ? null : Number(pct);
  const valid = name.trim() && (typed == null || (Number.isFinite(typed) && typed >= 0 && typed <= 100));
  const dirty = name.trim() !== row.tier || typed !== row.typed.likelihood_pct;
  const body = extra => ({ id: row.id, tier: name.trim(), rule: row.rule, sort: row.sort, note: row.note, likelihood_pct: typed, enabled: row.enabled, ...extra });
  return (
    <tr data-tier-row={row.tier}>
      <td style={td}>{isOwner ? <input aria-label={`Name of tier ${row.tier}`} value={name} onChange={e => setName(e.target.value)} maxLength={60} style={{ ...field, width: '100%', minWidth: 140 }} /> : <b style={{ fontWeight: 600 }}>{row.tier}</b>}</td>
      <td style={{ ...td, color: SA.soft, overflowWrap: 'anywhere' }}>{ruleText(row.rule)}</td>
      <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{num(row.companies)}</td>
      <td style={td}>
        {isOwner ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input aria-label={`Typed likelihood for ${row.tier}, percent`} inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} placeholder="not typed" style={{ ...field, width: 92 }} />
            <span style={small}>%</span>
          </span>
        ) : <span data-tier-typed style={{ color: row.typed.likelihood_pct == null ? SA.muted : SA.text }}>{row.typed.likelihood_pct == null ? 'not typed' : `${row.typed.likelihood_pct}%`}</span>}
      </td>
      <td style={{ ...td, color: SA.soft, fontVariantNumeric: 'tabular-nums' }}>{observedText(row)}</td>
      <td style={td}>
        {isOwner ? (
          <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: SA.text }}>
              <input type="checkbox" checked={row.enabled} disabled={busy} onChange={e => onSave(body({ enabled: e.target.checked }))} /> On
            </label>
            <Btn disabled={busy || !valid || !dirty} style={{ height: 34 }} aria-label={`Save tier ${row.tier}`} onClick={() => onSave(body())}>Save</Btn>
            <button type="button" className="ui-link" style={{ fontSize: 13 }} disabled={busy} aria-label={`Delete tier ${row.tier}`} onClick={() => onDelete(row)}>Delete</button>
          </span>
        ) : <span style={small}>{row.enabled ? 'On' : 'Off'}</span>}
      </td>
    </tr>
  );
}

export default function FunnelModelSettings({ businessId, isOwner }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState({ name: '', field: 'visit_weeks', value: '2' });
  const load = useCallback(() => goalsApi.accountFunnel(businessId, 'all').then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);

  if (!data) return error ? <ErrorNote message={error} /> : null;
  const rows = data.tiers.rows;
  const fields = Object.entries(data.rule_fields).filter(([, kind]) => kind !== 'stage');
  const kindOf = f => data.rule_fields[f];
  const run = async (fn, done) => {
    setBusy(true); setError(''); setNote('');
    try { await fn(); await load(); setNote(done); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const save = body => run(() => goalsApi.saveFunnelTier(businessId, body), `Saved ${body.tier}.`);
  const remove = row => run(() => goalsApi.deleteFunnelTier(businessId, row.id), `Deleted ${row.tier}.`);
  const addShapes = () => run(async () => { for (const t of data.suggested_tiers) await goalsApi.saveFunnelTier(businessId, { tier: t.tier, rule: t.rule, sort: t.sort }); }, 'Added the suggested shapes. No likelihood is typed yet.');
  const draftRule = () => { const kind = kindOf(draft.field); return { all: [{ field: draft.field, op: kind === 'flag' ? 'is' : 'gte', value: kind === 'flag' ? draft.value !== 'no' : Number(draft.value) }] }; };
  const draftOk = draft.name.trim() && (kindOf(draft.field) === 'flag' || /^\d+$/.test(String(draft.value).trim()));
  const setting = (body, done) => run(() => goalsApi.saveFunnelSettings(businessId, body), done);
  const ms = data.model_settings;
  const add = () => run(async () => { await goalsApi.saveFunnelTier(businessId, { tier: draft.name.trim(), rule: draftRule(), sort: rows.reduce((m, r) => Math.max(m, r.sort), 0) + 1 }); setDraft(d => ({ ...d, name: '' })); }, `Added ${draft.name.trim()}.`);

  return (
    <section data-funnel-model aria-labelledby="h-funnel-model" style={{ ...cardStyle, maxWidth: 980, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 id="h-funnel-model" style={h3Style}>Funnel model</h2>
        <p style={{ ...small, margin: '4px 0 0' }}>
          Likelihood tiers for the account funnel. A company stands in the highest tier whose rule it matches. The likelihood is typed by the owner and is an assumption; the observed rate is clients ÷ companies that reached the tier, shown with its base (under {num(data.min_observed_base)} it is marked too few to rely on). {isOwner ? '' : 'The workspace owner sets this.'}
        </p>
      </div>
      {error && <ErrorNote message={error} />}
      {note && <span role="status" style={{ fontSize: 13, color: SA.good }}>{note}</span>}
      {rows.length === 0 ? (
        <div data-funnel-model-empty style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={small}>No tiers yet, so no likelihood is shown anywhere. {isOwner ? 'Start from the suggested rule shapes (names and rules only — you type every likelihood), or add your own below.' : ''}</span>
          <ul style={{ margin: 0, paddingLeft: 18, ...small }}>{data.suggested_tiers.map(t => <li key={t.tier}>{t.tier} — {ruleText(t.rule)}</li>)}</ul>
          {isOwner && <span><Btn primary disabled={busy} onClick={addShapes}>Add the suggested shapes</Btn></span>}
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr>{['Tier', 'Rule', 'Companies', 'Typed likelihood', 'Observed (clients of base)', isOwner ? 'On · save' : 'State'].map(h => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>{rows.map(r => <TierRow key={`${r.id}-${r.tier}-${r.typed.likelihood_pct}-${r.enabled}`} row={r} isOwner={isOwner} busy={busy} onSave={save} onDelete={remove} />)}</tbody>
          </table>
        </div>
      )}
      <div data-funnel-model-settings style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
        <b style={{ fontSize: 14, fontWeight: 600, color: SA.text }}>Audience estimate</b>
        <span style={small}>The counted audience is always the number shown. An estimate for the employers of unknown size can sit beside it, in amber, labelled with its rule; it is never added into a count. {ms.pending ? 'Not set up yet: its migration has not run.' : ''}</span>
        {isOwner ? (
          <>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: SA.text, flexWrap: 'wrap' }}>
              Rule
              <select aria-label="Audience estimate rule" value={ms.range_rule} disabled={busy || ms.pending} onChange={e => setting({ range_rule: e.target.value }, 'Estimate rule saved.')} style={field}>
                {ms.rules.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
              {data.rollup.estimate?.unavailable && <span style={small}>{data.rollup.estimate.unavailable}.</span>}
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: SA.text }}>
              <input type="checkbox" checked={ms.investor_estimate} disabled={busy || ms.pending} onChange={e => setting({ investor_estimate: e.target.checked }, 'Saved.')} /> Show the audience estimate in the investor version
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: SA.text }}>
              <input type="checkbox" checked={ms.investor_name_clients} disabled={busy || ms.pending} onChange={e => setting({ investor_name_clients: e.target.checked }, 'Saved.')} /> Name clients in the investor version
            </label>
          </>
        ) : <span data-funnel-model-settings-read style={small}>Rule: {ms.rules.find(r => r.id === ms.range_rule)?.label} · estimate in the investor version: {ms.investor_estimate ? 'on' : 'off'} · clients named in the investor version: {ms.investor_name_clients ? 'on' : 'off'}</span>}
      </div>
      <CampaignThresholds businessId={businessId} isOwner={isOwner} />
      {isOwner && (
        <form data-funnel-model-add onSubmit={e => { e.preventDefault(); if (draftOk) add(); }} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
          <input aria-label="New tier name" value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} placeholder="New tier name" maxLength={60} style={{ ...field, flex: '1 1 180px', minWidth: 0 }} />
          <select aria-label="New tier rule field" value={draft.field} onChange={e => setDraft(d => ({ ...d, field: e.target.value, value: kindOf(e.target.value) === 'flag' ? 'yes' : '2' }))} style={field}>
            {fields.map(([f]) => <option key={f} value={f}>{ruleText({ all: [{ field: f, op: 'is', value: true }] })}</option>)}
          </select>
          {kindOf(draft.field) === 'flag' ? (
            <select aria-label="New tier rule value" value={draft.value} onChange={e => setDraft(d => ({ ...d, value: e.target.value }))} style={field}><option value="yes">is true</option><option value="no">is not true</option></select>
          ) : (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, ...small }}>at least <input aria-label="New tier rule value" inputMode="numeric" value={draft.value} onChange={e => setDraft(d => ({ ...d, value: e.target.value }))} style={{ ...field, width: 64 }} /></span>
          )}
          <Btn disabled={busy || !draftOk} style={{ height: 34 }} type="submit">Add tier</Btn>
        </form>
      )}
    </section>
  );
}
