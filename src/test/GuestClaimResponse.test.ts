import { describe, expect, it } from 'vitest';
import { parseGuestClaimResponse } from '../services/guestClaimResponse';

describe('guest claim RPC response boundary', () => {
  it.each([null, {}, [], { success: 'true' }, { success: true }, { success: true, complaint_id: '', reference_number: 'R' }, { success: true, complaint_id: 'id', reference_number: 7 }])('fails closed on incomplete or malformed response %j', (input) => {
    expect(parseGuestClaimResponse(input).success).toBe(false);
  });
  it('does not confuse a structured RPC rejection with success', () => {
    expect(parseGuestClaimResponse({ success: false, error: 'Too many failed claim attempts.' })).toEqual({
      success: false, error: 'Too many failed claim attempts.',
    });
  });
  it('accepts a successful claim with both identifiers', () => {
    expect(parseGuestClaimResponse({ success: true, complaint_id: 'id', reference_number: 'R' })).toEqual({
      success: true, complaintId: 'id', referenceNumber: 'R',
    });
  });
});
