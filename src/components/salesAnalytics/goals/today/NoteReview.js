import { useMemo, useState } from 'react';
import Modal from '../../../../ui/overlay/Modal';
import CallNotesPanel from '../../tasks/CallNotesPanel';
import { useLinkOptions } from '../../tasks/linkTargets';
import { laWeekStart } from '../../periods';
import { useShellMembers } from '../../shellReads';
import { memberLookup } from '../goalsUi';
import { SA_THEME_CLASS } from '../../theme';

// fathom-notes-v1 F7 / facade-v1 P4 (2) - "Review": the Intake review (CallNotesPanel) on a stored call note, in the
// built Modal, so it opens from any page (a Today row, Needs attention over Pipeline or Home). extractNow: the row said
// Extract (the note holds no proposal yet) - that click is the consent; opening it any other way never spends (T4).
// Typed text in the review (a to-do's words, a title) is guarded: Esc / backdrop / ✕ ask first.
export default function NoteReview({ businessId, noteId, extractNow = false, compact = false, onClose, onAccepted }) {
  const members = useShellMembers(businessId);
  const [week] = useState(() => laWeekStart());
  const lookup = useMemo(() => memberLookup(members), [members]);
  const links = useLinkOptions(businessId, week);
  const [dirty, setDirty] = useState(false);
  return (
    <Modal label="Review call notes" onClose={onClose} width={620} compact={compact} dirty={dirty}>
      <div className={SA_THEME_CLASS} data-note-review={noteId} onInput={() => setDirty(true)} style={{ margin: '-14px -16px -20px', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <CallNotesPanel businessId={businessId} members={members} lookup={lookup} links={links} noteId={noteId} extractNow={extractNow}
          onClose={onClose} onCreated={(n, note, out) => onAccepted(n, note, out)} onShowCalls={onClose} />
      </div>
    </Modal>
  );
}
