import { API_BASE_URL } from '../config';

export const DEFAULT_CLAIM_PRICE_CENTS = 999;

export type ClaimRequest = {
  address: string;
  claimantName: string;
  email: string;
  propertyId?: string;
};

export async function fetchClaimConfig() {
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/claims/config`);
    if (!res.ok) throw new Error('HTTP error');
    const data = await res.json();
    if (typeof data.price_cents !== 'number' || typeof data.currency !== 'string') {
      throw new Error('Invalid config body');
    }
    return { price_cents: data.price_cents, currency: data.currency };
  } catch {
    return { price_cents: DEFAULT_CLAIM_PRICE_CENTS, currency: 'USD' };
  }
}

export function validateClaim(input: ClaimRequest) {
  const errors: Record<string, string> = {};
  if (input.address.length < 8 || !/\d/.test(input.address)) {
    errors.address = 'Address must be at least 8 characters and contain a street number';
  }
  if (input.claimantName.length < 2) {
    errors.claimantName = 'Name must be at least 2 characters';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
    errors.email = 'Invalid email address';
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

export async function submitClaim(input: ClaimRequest) {
  const validation = validateClaim(input);
  if (!validation.ok) {
    throw new Error(Object.values(validation.errors).join('; '));
  }
  const res = await fetch(`${API_BASE_URL}/api/v1/claims`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw new Error(`HTTP error: ${res.status}`);
  }
  return res.json();
}