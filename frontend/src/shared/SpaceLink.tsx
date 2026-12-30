import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'wouter';
import { addressElsewhere } from '../spaces';

type Props = Omit<ComponentProps<'a'>, 'href'> & { href: string; children: ReactNode };

/**
 * A link that follows the page to its own address (staff, signup) when it is not served here. The
 * other address opens in its own tab: the browser's arrows never lead from one space to another.
 */
export function SpaceLink({ href, ...rest }: Props) {
  const elsewhere = addressElsewhere(href);
  return elsewhere ? <a href={elsewhere} target="_blank" rel="noopener" {...rest} /> : <Link href={href} {...rest} />;
}
