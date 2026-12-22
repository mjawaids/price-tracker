import { useApp } from '../../contexts/AppContext';
import { usePlan } from '../../lib/plan';
import { Btn, Icon } from '../ui';

/** What Free leaves out, where it would be: a button to Pro, or only words in the Play app. */
export function ProCard({ title, body }: { title: string; body: string }) {
  const app = useApp();
  const { canBuy } = usePlan();
  return (
    <section className="rounded-[20px] bg-accent-wash flex flex-col gap-3" style={{ padding: 16 }} aria-label="SpendLess Pro">
      <div className="flex items-start gap-3">
        <span className="grid place-items-center rounded-[12px] bg-surface text-accent-ink shrink-0" style={{ width: 40, height: 40 }}>
          <Icon name="lock" size={19} stroke={2.2} />
        </span>
        <div className="min-w-0">
          <div className="font-extrabold text-[16px] leading-snug">{title}</div>
          <div className="text-[13.5px] text-ink-soft leading-snug mt-0.5">{body}</div>
        </div>
      </div>
      {canBuy && (
        <Btn full onClick={() => app.openSheet('pro')}>
          See SpendLess Pro
        </Btn>
      )}
    </section>
  );
}
