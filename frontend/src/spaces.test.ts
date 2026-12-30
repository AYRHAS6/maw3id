import { describe, expect, it } from 'vitest';
import { addressElsewhere, customerAddress, isCustomerPage, siteHome, spaceOf } from './spaces';

const hosts = { portal: 'maw3id.lat', app: 'app.maw3id.lat' };
const at = (hostname: string, port = '') => ({ protocol: 'https:', hostname, port, origin: `https://${hostname}${port ? ':' + port : ''}` });

describe('spaceOf', () => {
  it('gives each address its own space', () => {
    expect(spaceOf('maw3id.lat', hosts)).toBe('site');
    expect(spaceOf('app.maw3id.lat', hosts)).toBe('staff');
    expect(spaceOf('cabinet-amal.maw3id.lat', hosts)).toBe('organization');
    expect(spaceOf('rendezvous.clinique.ma', hosts)).toBe('organization');
  });
  it('keeps every page on the portal when no staff address is configured', () => {
    expect(spaceOf('maw3id.lat', { portal: 'maw3id.lat', app: '' })).toBe('all');
    expect(spaceOf('localhost', { portal: 'localhost' })).toBe('all');
    expect(spaceOf('fit.localhost', { portal: 'localhost' })).toBe('organization');
  });
  it('serves every page on a local address', () => {
    expect(spaceOf('localhost', hosts)).toBe('all');
    expect(spaceOf('127.0.0.1', hosts)).toBe('all');
  });
});

describe('addressElsewhere', () => {
  it('sends staff pages to the staff address, with their parameters', () => {
    expect(addressElsewhere('/login', at('maw3id.lat'), hosts)).toBe('https://app.maw3id.lat/login');
    expect(addressElsewhere('/join?token=abc', at('maw3id.lat'), hosts)).toBe('https://app.maw3id.lat/join?token=abc');
    expect(addressElsewhere('/app/team', at('cabinet-amal.maw3id.lat'), hosts)).toBe('https://app.maw3id.lat/app/team');
  });
  it('sends the signup to the site', () => {
    expect(addressElsewhere('/signup?plan=PRO', at('app.maw3id.lat'), hosts)).toBe('https://maw3id.lat/signup?plan=PRO');
  });
  it('opens a page in place at its own address, or when the spaces are not separated', () => {
    expect(addressElsewhere('/app/team', at('app.maw3id.lat'), hosts)).toBeNull();
    expect(addressElsewhere('/signup', at('maw3id.lat'), hosts)).toBeNull();
    expect(addressElsewhere('/citizen', at('cabinet-amal.maw3id.lat'), hosts)).toBeNull();
    expect(addressElsewhere('/auth/return?code=1', at('maw3id.lat'), hosts)).toBeNull();
    expect(addressElsewhere('/app/team', at('maw3id.lat'), { portal: 'maw3id.lat' })).toBeNull();
  });
  it('keeps the port and never follows another site', () => {
    expect(addressElsewhere('/login', at('site.localhost', '3000'), { portal: 'site.localhost', app: 'app.localhost' })).toBe('https://app.localhost:3000/login');
    expect(addressElsewhere('//evil.test/app', at('maw3id.lat'), hosts)).toBeNull();
    expect(addressElsewhere('/apparent', at('maw3id.lat'), hosts)).toBeNull();
  });
  it('finds the site home page from the staff space', () => {
    expect(siteHome(at('app.maw3id.lat'), hosts)).toBe('https://maw3id.lat/');
    expect(siteHome(at('maw3id.lat'), hosts)).toBe('/');
  });
});

describe('customerAddress', () => {
  it('uses the address of the organization, wherever the staff screen is shown', () => {
    expect(customerAddress('/queue/abc', 'https://cabinet-amal.maw3id.lat', at('app.maw3id.lat'), hosts)).toBe('https://cabinet-amal.maw3id.lat/queue/abc');
  });
  it('gives no link from the staff space while that address is unknown', () => {
    expect(customerAddress('/queue/abc', null, at('app.maw3id.lat'), hosts)).toBeNull();
    expect(customerAddress('/queue/abc', undefined, at('localhost', '3000'), {})).toBe('https://localhost:3000/queue/abc');
  });
});

it('recognizes the customer pages only', () => {
  for (const path of ['/citizen', '/citizen/book/x', '/queue/abc', '/ticket/1', '/o/org-1', '/booking/t', '/arrival/p']) expect(isCustomerPage(path)).toBe(true);
  for (const path of ['/', '/app/queues', '/login', '/signup', '/organization']) expect(isCustomerPage(path)).toBe(false);
});
