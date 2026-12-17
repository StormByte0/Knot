import { describe, it, expect, vi } from 'vitest';

// The extension's utils.ts imports the 'vscode' module at the top; only
// the pure helpers are exercised here, but the import must resolve.
// Mock the vscode API surface with the bits the module touches.
vi.mock('vscode', () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({ get: vi.fn(() => '') })),
  },
}));

import {
    isTweeLanguage,
    extractPassageName,
    stripJsonBlock,
    stripTagBlock,
} from '../utils';

// ── isTweeLanguage ──────────────────────────────────────────────────────────

describe('isTweeLanguage', () => {
    it('accepts every Twee language ID', () => {
        for (const id of ['twee', 'twee-sugarcube', 'twee-harlowe', 'twee-chapbook', 'twee-snowman']) {
            expect(isTweeLanguage(id)).toBe(true);
        }
    });

    it('rejects non-Twee language IDs', () => {
        expect(isTweeLanguage('javascript')).toBe(false);
        expect(isTweeLanguage('markdown')).toBe(false);
        expect(isTweeLanguage('')).toBe(false);
    });
});

// ── extractPassageName ─────────────────────────────────────────────────────
// Must match the Rust-side `extract_passage_name()` in knot_formats::header —
// these tests pin the client side of that contract.

describe('extractPassageName', () => {
    it('extracts a bare name', () => {
        expect(extractPassageName(':: Start')).toBe('Start');
    });

    it('strips tag blocks', () => {
        expect(extractPassageName(':: Cellar [dark danger]')).toBe('Cellar');
    });

    it('strips JSON metadata blocks', () => {
        expect(extractPassageName(':: Hall {"position":"100,200"}')).toBe('Hall');
    });

    it('strips tags and metadata together', () => {
        expect(extractPassageName(':: Hall [weather] {"position":"100,200","size":"100,100"}')).toBe('Hall');
    });

    it('handles nested JSON objects in metadata', () => {
        expect(extractPassageName(':: Shop {"position":"10,20","extra":{"a":1}}')).toBe('Shop');
    });

    it('keeps names containing braces that are not valid JSON metadata', () => {
        // `{not json}` is not a metadata block — the name keeps it.
        expect(extractPassageName(':: Weird {not json} Name')).toBe('Weird {not json} Name');
    });

    it('keeps names with bracket-like characters that are not a tag block', () => {
        expect(extractPassageName(':: Choice [A or B')).toBe('Choice [A or B');
    });

    it('trims surrounding whitespace', () => {
        expect(extractPassageName('::   Spaced   ')).toBe('Spaced');
    });
});

// ── stripJsonBlock / stripTagBlock (the primitives) ────────────────────────

describe('stripJsonBlock', () => {
    it('returns the string unchanged when no brace block exists', () => {
        expect(stripJsonBlock('no braces here')).toBe('no braces here');
    });

    it('removes a valid JSON object once', () => {
        expect(stripJsonBlock('before {"a":1} after')).toBe('before  after');
    });

    it('leaves invalid JSON in place', () => {
        expect(stripJsonBlock('x {oops} y')).toBe('x {oops} y');
    });

    it('handles nested braces in valid JSON', () => {
        expect(stripJsonBlock('n {"a":{"b":2}} t')).toBe('n  t');
    });
});

describe('stripTagBlock', () => {
    it('removes a simple tag block', () => {
        expect(stripTagBlock('a [tag] b')).toBe('a  b');
    });

    it('leaves text without brackets untouched', () => {
        expect(stripTagBlock('nothing')).toBe('nothing');
    });

    it('leaves an unclosed bracket untouched', () => {
        expect(stripTagBlock('open [ only')).toBe('open [ only');
    });
});
