// The Microsoft grant lives on the server; these hand the browser to the connect route and back to this page.
export function connectMicrosoft() {
  const back = window.location.pathname + window.location.search;
  window.location.assign(`/api/microsoft/connect?return=${encodeURIComponent(back)}`);
}

export function enableTeamSending() {
  const back = window.location.pathname + window.location.search;
  window.location.assign(`/api/microsoft/connect?scope=send&return=${encodeURIComponent(back)}`);
}

const FOLDER_LABEL = { sentitems: 'Sent', inbox: 'Inbox', calendar: 'Calendar' };
const n = v => Number(v || 0).toLocaleString('en-US');
export function describeRun(f) {
  const skipped = f.skipped_draft + f.skipped_internal + f.skipped_personal;
  return `${FOLDER_LABEL[f.folder]}: ${n(f.seen)} seen · ${n(f.stored)} kept · ${n(skipped)} skipped (${n(f.skipped_internal)} internal, ${n(f.skipped_personal)} personal, ${n(f.skipped_draft)} drafts)${f.capped ? ' · capped, continues next run' : ''}${f.error ? ` · error: ${f.error}` : ''}`;
}
