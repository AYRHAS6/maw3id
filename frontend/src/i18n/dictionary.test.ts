/**
 * Fix 5 and fix 4: error and audit codes and the dictionary match exactly.
 * ALREADY_WAITING is removed: customers have no account, so the server cannot know "you already
 * hold a ticket"; the code had no use.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AUDIT_CODES, ERROR_CODES } from '../api';
import { auditText, translate, type T } from './index';
import { fr } from './fr';

const keys = Object.keys(fr);

describe('error codes', () => {
  it('ALREADY_WAITING is gone, from the codes and from the dictionary', () => {
    expect(ERROR_CODES).not.toContain('ALREADY_WAITING');
    expect(keys).not.toContain('error.ALREADY_WAITING');
  });

  it('every error code has a sentence, and every error sentence belongs to a code', () => {
    for (const code of ERROR_CODES) expect(keys).toContain(`error.${code}`);
    const orphans = keys
      .filter(k => k.startsWith('error.') && !k.startsWith('error.boundary.') && k !== 'error.unknown')
      .filter(k => !(ERROR_CODES as readonly string[]).includes(k.slice('error.'.length)));
    expect(orphans).toEqual([]);
  });
});

describe('audit codes', () => {
  it('every audit code has a sentence, and every audit sentence belongs to a code', () => {
    for (const code of AUDIT_CODES) expect(keys).toContain(`audit.${code}`);
    const orphans = keys.filter(k => k.startsWith('audit.')).filter(k => !(AUDIT_CODES as readonly string[]).includes(k.slice('audit.'.length)));
    expect(orphans).toEqual([]);
  });

  // the image build has the frontend folder only; ci runs this with the whole repository
  const root = fileURLToPath(new URL('../../../backend/organization-service/src/main/java', import.meta.url));
  it.skipIf(!existsSync(root))('every code the server writes in the log has a sentence', () => {
    const written = new Set<string>();
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.java'))) {
      const source = readFileSync(join(root, file), 'utf8');
      for (const line of source.matchAll(/\baudit\([^;]*?;|INSERT INTO audit_log[^;]*;/g)) {
        for (const code of line[0].matchAll(/["']([A-Z]+(?:_[A-Z]+)+)["']/g)) written.add(code[1]);
      }
    }
    expect(written.size).toBeGreaterThan(20);
    expect([...written].filter(code => !keys.includes(`audit.${code}`))).toEqual([]);
  });

  it('a code this version does not know is shown as it is, and never breaks the page', () => {
    const t: T = (key, params) => translate('counter', key, params);
    expect(auditText(t, 'STAFF_INVITATION_ACCEPTED')).toBe('Invitation acceptée');
    expect(auditText(t, 'SOMETHING_NEW')).toBe('SOMETHING_NEW');
  });
});
