import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'wouter';
import { addressElsewhere, siteHome } from '../spaces';

type Props = Omit<ComponentProps<'a'>, 'href'> & { href: string; children: ReactNode };

/** A link that follows the page to its own address (staff, signup) when it is not served here. */
export function SpaceLink({ href, ...rest }: Props) {
  const elsewhere = addressElsewhere(href);
  return elsewhere ? <a href={elsewhere} {...rest} /> : <Link href={href} {...rest} />;
}

/** The presentation site's home page. */
export function SiteHomeLink(rest: Omit<Props, 'href'>) {
  const home = siteHome();
  return home === '/' ? <Link href="/" {...rest} /> : <a href={home} {...rest} />;
}
