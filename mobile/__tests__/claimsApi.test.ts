import { validateClaim } from '../src/services/claimsApi';

describe('validateClaim', () => {
  it('returns false for a short address', () => {
    expect(validateClaim({ claimantName: 'Test', address: '123', email: 'test@example.com' })).toHaveProperty('ok', false);
  });

  it('returns false for a missing street number', () => {
    expect(validateClaim({ claimantName: 'Test', address: 'Main Street', email: 'test@example.com' })).toHaveProperty('ok', false);
  });

  it('returns false for a bad email', () => {
    expect(validateClaim({ claimantName: 'Test', address: '123 Main Street, City, State', email: 'not-an-email' })).toHaveProperty('ok', false);
  });

  it('returns true for a valid claim', () => {
    expect(validateClaim({ claimantName: 'Test', address: '123 Main Street, City, State', email: 'user@example.com' })).toHaveProperty('ok', true);
  });
});