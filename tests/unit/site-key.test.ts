import { describe, expect, it } from 'vitest';
import { getSiteKey } from '../../src/core/guards/site-key';

describe('getSiteKey', () => {
  it('groups standard subdomains under the same registrable site key', () => {
    expect(getSiteKey('amazon.com')).toBe('amazon.com');
    expect(getSiteKey('www.amazon.com')).toBe('amazon.com');
    expect(getSiteKey('smile.amazon.com')).toBe('amazon.com');
    expect(getSiteKey('WWW.AMAZON.COM.')).toBe('amazon.com');
    expect(getSiteKey('en.wikipedia.org')).toBe('wikipedia.org');
    expect(getSiteKey('m.youtube.com')).toBe('youtube.com');
  });

  it('handles two-label public suffixes accurately', () => {
    expect(getSiteKey('amazon.co.uk')).toBe('amazon.co.uk');
    expect(getSiteKey('www.amazon.co.uk')).toBe('amazon.co.uk');
    expect(getSiteKey('shop.bbc.co.uk')).toBe('bbc.co.uk');
    expect(getSiteKey('www.amazon.co.jp')).toBe('amazon.co.jp');
    expect(getSiteKey('news.abc.com.au')).toBe('abc.com.au');
  });

  it('keeps multi-tenant hosting subdomains distinct', () => {
    expect(getSiteKey('alice.github.io')).toBe('alice.github.io');
    expect(getSiteKey('bob.github.io')).toBe('bob.github.io');
    expect(getSiteKey('docs.alice.github.io')).toBe('alice.github.io');
    expect(getSiteKey('app-one.vercel.app')).toBe('app-one.vercel.app');
    expect(getSiteKey('app-two.vercel.app')).toBe('app-two.vercel.app');
  });

  it('preserves localhost, IPv4, and IPv6 addresses distinctly', () => {
    expect(getSiteKey('localhost')).toBe('localhost');
    expect(getSiteKey('127.0.0.1')).toBe('127.0.0.1');
    expect(getSiteKey('[::1]')).toBe('[::1]');
    expect(getSiteKey('')).toBe('');
  });
});
