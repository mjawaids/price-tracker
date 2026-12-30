// The frame of the public pages (pricing, refunds, terms): header, title, sections, links.
import { ReactNode, useEffect } from 'react';
import { privacyUrl, supportUrl, SupportPlacement } from '../lib/links';
import { isPlayBuild } from '../lib/playBuild';
import { Icon } from './ui';

const focus = 'rounded-[10px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';
export const infoLink = `text-accent-ink font-semibold underline underline-offset-2 ${focus}`;

export function InfoSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="bg-surface rounded-card shadow-card p-5 sm:p-7">
      <h2 className="m-0 mb-3 font-display font-bold text-xl tracking-[-0.02em]">{title}</h2>
      <div className="space-y-3 text-[15.5px] leading-relaxed text-ink-soft">{children}</div>
    </section>
  );
}

export function InfoPage({
  title,
  intro,
  description,
  support,
  children,
}: {
  title: string;
  intro: string;
  /** The page's meta description. */
  description: string;
  support: SupportPlacement;
  children: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} • SpendLess`;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'description';
      document.head.appendChild(meta);
    }
    meta.content = description;
  }, [title, description]);
  // The Play app has no links that lead to a checkout.
  const play = isPlayBuild();
  const nav = `inline-flex items-center min-h-[48px] hover:text-ink ${focus}`;

  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="bg-surface border-b border-line">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <a href="/" className={`inline-flex items-center gap-2.5 text-ink no-underline ${focus}`}>
            <span className="grid place-items-center bg-accent text-accent-on" style={{ width: 34, height: 34, borderRadius: 11 }}>
              <Icon name="tag" size={19} stroke={2.4} />
            </span>
            <span className="font-display font-extrabold text-xl tracking-[-0.03em]">SpendLess</span>
          </a>
          <a href="/" className={`inline-flex items-center gap-1.5 min-h-[48px] px-2 text-sm font-semibold text-ink-soft hover:text-ink ${focus}`}>
            <Icon name="back" size={16} />
            Back to the app
          </a>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <h1 className="m-0 font-display font-extrabold text-4xl sm:text-5xl tracking-[-0.035em]">{title}</h1>
        <p className="mt-3 mb-8 text-lg text-ink-soft leading-relaxed max-w-2xl">{intro}</p>
        <div className="space-y-4">{children}</div>
        <nav aria-label="More pages" className="mt-8 flex flex-wrap gap-x-5 text-sm text-ink-soft">
          {!play && (
            <a href="/pricing" className={nav}>
              Pricing
            </a>
          )}
          <a href="/terms" className={nav}>
            Terms
          </a>
          {!play && (
            <a href="/refund" className={nav}>
              Refund Policy
            </a>
          )}
          <a href={privacyUrl('page_nav')} target="_blank" rel="noopener" className={nav}>
            Privacy
          </a>
          <a href="/delete-account" className={nav}>
            Delete account
          </a>
          <a href={supportUrl(support)} target="_blank" rel="noopener" className={nav}>
            Support
          </a>
        </nav>
      </main>
    </div>
  );
}
