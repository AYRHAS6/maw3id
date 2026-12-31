import type { ReactNode } from 'react';
import { Brand } from './ui';

/**
 * A short full-page step (access, invitation, return from the sign-in): one card in the middle of the
 * screen, on the background of the site. brand={false} at an organization's address, which never
 * shows the provider's name.
 */
export function CenteredPage({ brand = true, icon, eyebrow, children, testId }: {
  brand?: boolean; icon?: ReactNode; eyebrow?: string; children: ReactNode; testId?: string;
}) {
  return <main className="centered-page landing-bg" data-testid={testId}>
    {brand && <Brand />}
    <section className="centered-card soft-card">
      {icon && <div className="auth-icon">{icon}</div>}
      {eyebrow && <div className="label">{eyebrow}</div>}
      {children}
    </section>
  </main>;
}
