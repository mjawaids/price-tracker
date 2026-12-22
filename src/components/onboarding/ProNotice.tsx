import { useEffect, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { usePlan } from '../../lib/plan';
import { Btn, Sheet } from '../ui';

const seenKey = (uid: string) => `spendless-pro-notice:${uid}`;

/** Once per beta account, when sales open: Pro is theirs for 12 months. `wait` = something else is showing. */
export function ProNotice({ wait }: { wait: boolean }) {
  const app = useApp();
  const uid = useAuth().user?.id ?? null;
  const beta = usePlan().plan?.source === 'beta';
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!uid || !beta || wait || open) return;
    try {
      if (localStorage.getItem(seenKey(uid))) return;
    } catch {
      return; // no storage: it would show on every open
    }
    const t = setTimeout(() => setOpen(true), 1500);
    return () => clearTimeout(t);
  }, [uid, beta, wait, open]);

  if (!uid || !open) return null;
  const close = () => {
    try {
      localStorage.setItem(seenKey(uid), '1');
    } catch {
      /* storage unavailable */
    }
    setOpen(false);
  };
  return (
    <Sheet
      open
      onClose={close}
      title="Pro is free for you for 12 months"
      footer={
        <div className="flex flex-col gap-2">
          <Btn
            full
            size="lg"
            onClick={() => {
              close();
              app.openSheet('pro');
            }}
          >
            See what Pro does
          </Btn>
          <Btn full variant="ghost" onClick={close}>
            Close
          </Btn>
        </div>
      }
    >
      <p className="m-0 text-[15px] leading-relaxed text-ink-soft">
        SpendLess is out of beta. Thank you for joining early. You have every Pro plan and unlimited receipts, with no card needed. All your data stays in place.
      </p>
    </Sheet>
  );
}
