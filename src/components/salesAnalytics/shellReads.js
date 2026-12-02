import { createContext, useContext, useEffect, useState } from 'react';
import { fetchMe } from '../../utils/authSession';
import { goalsApi } from './goals/goalsApi';

// facade-v1 P3 - the shell pays once. /api/me, goals/members and the Today badge are read once per app load by the
// shell (useWorkspaceShell) and handed down through this context; a page, a drawer or a panel reads them from here
// and never asks again. Outside the shell (a unit test, a page mounted alone) each hook falls back to its own read.
//   value: { businessId, me, members, todayBadge }
export const ShellReads = createContext(null);

export function useShellMe({ skip = false } = {}) {
  const shell = useContext(ShellReads);
  const [own, setOwn] = useState(null);
  const handed = !!shell;
  useEffect(() => {
    if (handed || skip) return undefined;
    let live = true;
    Promise.resolve().then(() => fetchMe()).then(who => { if (live) setOwn(who); }).catch(() => { if (live) setOwn(null); });
    return () => { live = false; };
  }, [handed, skip]);
  return skip ? null : handed ? shell.me : own;
}

export function useShellMembers(businessId, { skip = false, onError } = {}) {
  const shell = useContext(ShellReads);
  const [own, setOwn] = useState([]);
  const handed = !!shell && shell.businessId === businessId;
  useEffect(() => {
    if (handed || skip || !businessId) return undefined;
    let live = true;
    goalsApi.members(businessId).then(ms => { if (live) setOwn(ms || []); }).catch(e => { if (live) { setOwn([]); onError?.(e); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handed, skip, businessId]);
  return handed ? shell.members : own;
}

// null outside the shell: the caller then keeps its own badge read.
export function useShellTodayBadge(businessId) {
  const shell = useContext(ShellReads);
  return shell && shell.businessId === businessId ? shell.todayBadge : null;
}
