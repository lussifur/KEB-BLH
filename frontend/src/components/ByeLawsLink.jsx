import { useState } from 'react';
import { Modal } from './ui';
import ByeLawsReader from './ByeLawsReader';

/**
 * A word in a sentence that opens the Bye-Laws in a window on top of the current page.
 * The person never leaves what they were doing (for example a half-filled application form);
 * the Close button (or clicking outside the window) brings them straight back.
 */
export default function ByeLawsLink({ children = 'Bye-Laws' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="link-magenta link-button" onClick={() => setOpen(true)}>{children}</button>
      {open && (
        <Modal title="Bye-Laws" wide onClose={() => setOpen(false)}>
          <ByeLawsReader />
          <div className="btn-row" style={{ marginTop: 14 }}>
            <button type="button" className="btn-outline" onClick={() => setOpen(false)}>Close and go back</button>
          </div>
        </Modal>
      )}
    </>
  );
}
