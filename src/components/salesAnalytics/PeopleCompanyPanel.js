import { useState, useEffect, useCallback } from 'react';
import { goalsApi } from './goals/goalsApi';
import CompanyPanel from './goals/CompanyPanel';
import { pinAct } from './goals/pinStar';
import { companyRowFor } from './peopleModel';

// sales-ia-v2 P5 - "Open company" from a People row: the P4 company panel on
// the Pipeline row behind the person's company (the linked opportunity, else
// the record with that name). The board loads on first open and reloads after
// every write, like Pipeline > Companies. No row = a toast, nothing to show.
// onOpenFull (a scanned list's quick window, e.g. Home's Visiting companies): the window carries "Open full ▸".
export default function PeopleCompanyPanel({ businessId, person, canEdit, members, meId, onToast, onClose, onOpenFull }) {
  const [rows, setRows] = useState(null);
  const [key, setKey] = useState(null);
  const load = useCallback(() => goalsApi.pipelineBoard(businessId, true), [businessId]);

  useEffect(() => {
    let live = true;
    load().then(r => { if (live) setRows(r); }).catch(e => { if (live) { onToast({ text: e.message }); onClose(); } });
    return () => { live = false; };
  }, [load, onToast, onClose]);
  useEffect(() => {
    if (!rows) return;
    const row = companyRowFor(person, rows);
    if (!row) { onToast({ text: `${person.company} isn't in the Pipeline yet - add it from Pipeline › Companies.` }); onClose(); return; }
    setKey(k => k || `${row.type}-${row.id}`);
  }, [rows, person, onToast, onClose]);

  const row = key && rows ? rows.find(r => `${r.type}-${r.id}` === key) || null : null;
  const reload = useCallback(() => load().then(setRows).catch(e => onToast({ text: e.message })), [load, onToast]);
  if (!row) return null;
  const patchStar = patch => setRows(rs => rs.map(x => (x.id === row.id ? { ...x, ...patch } : x)));
  const star = async (action, reason) => {
    const out = await pinAct(businessId, row, action, reason);
    patchStar(out.patch);
    onToast({ text: out.text, undo: out.undo ? async () => patchStar(await out.undo()) : null });
  };
  return (
    <CompanyPanel businessId={businessId} row={row} canEdit={canEdit} members={members} meId={meId}
      onStar={star} onPatch={patch => setRows(rs => rs.map(x => (`${x.type}-${x.id}` === key ? { ...x, ...patch } : x)))} onChanged={reload}
      onConvert={async created => { await reload(); setKey(`${created.type}-${created.id}`); }} onClose={onClose} onOpenFull={onOpenFull} />
  );
}
