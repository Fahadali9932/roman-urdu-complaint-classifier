export type GuestClaimResponse = { success: boolean; complaintId?: string; referenceNumber?: string; error?: string };

/** Treat transport success as distinct from an authorized claim. */
export function parseGuestClaimResponse(data: unknown): GuestClaimResponse {
  const fallback = 'Invalid reference number or claim code. Please check and try again.';
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { success: false, error: fallback };
  }
  const result = data as Record<string, unknown>;
  if (result.success !== true) {
    return { success: false, error: typeof result.error === 'string' && result.error.trim() ? result.error : fallback };
  }
  if (typeof result.complaint_id !== 'string' || !result.complaint_id.trim() ||
      typeof result.reference_number !== 'string' || !result.reference_number.trim()) {
    return { success: false, error: fallback };
  }
  return { success: true, complaintId: result.complaint_id, referenceNumber: result.reference_number };
}
