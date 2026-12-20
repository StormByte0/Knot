import { describe, expect, it } from 'vitest';
import {
  validateGroupName,
  validatePassageName,
  validateRelativeTweePath,
  validateTag,
} from '../domain/validation';

describe('validation', () => {
  it('validates passage names', () => {
    expect(validatePassageName('Valid Name')).toBeNull();
    expect(validatePassageName('   ')).not.toBeNull();
    expect(validatePassageName('bad::name')).not.toBeNull();
    expect(validatePassageName('bad[tag]')).not.toBeNull();
    expect(validatePassageName('Taken', new Set(['Taken']))).not.toBeNull();
  });

  it('validates tags, groups, and relative twee paths', () => {
    expect(validateTag('combat')).toBeNull();
    expect(validateTag('bad tag')).not.toBeNull();
    expect(validateGroupName('Act 1')).toBeNull();
    expect(validateGroupName('Act {1}')).not.toBeNull();
    expect(validateRelativeTweePath('chapters/act1.twee')).toBeNull();
    expect(validateRelativeTweePath('../escape.twee')).not.toBeNull();
    expect(validateRelativeTweePath('notes.txt')).not.toBeNull();
  });
});
