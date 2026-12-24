export const BITS_HYDERABAD_DOMAIN = 'hyderabad.bits-pilani.ac.in';

/**
 * BITS Pilani Hyderabad Campus student Google Workspace emails follow:
 *   fYYYYNNNN@hyderabad.bits-pilani.ac.in
 * Example:
 *   f20250047@hyderabad.bits-pilani.ac.in -> admissionBatch: 2025, username: "5-0047"
 */
const BITS_STUDENT_EMAIL_REGEX = /^f(20\d{2})(\d{4})@hyderabad\.bits-pilani\.ac\.in$/;

export type EmailParseResult =
  | {
      valid: true;
      normalizedEmail: string;
      admissionBatch: number;
      username: string;
      studentNumber: string;
    }
  | {
      valid: false;
      reason: string;
    };

export function parseBitsHyderabadStudentEmail(rawEmail: string): EmailParseResult {
  const normalizedEmail = rawEmail.trim().toLowerCase();
  if (!normalizedEmail) {
    return { valid: false, reason: 'Email address is required.' };
  }

  if (!normalizedEmail.endsWith(`@${BITS_HYDERABAD_DOMAIN}`)) {
    return {
      valid: false,
      reason: `Only verified @${BITS_HYDERABAD_DOMAIN} accounts are permitted.`,
    };
  }

  const match = BITS_STUDENT_EMAIL_REGEX.exec(normalizedEmail);
  if (!match) {
    return {
      valid: false,
      reason: `Email must match the BITS Hyderabad student format fYYYYNNNN@${BITS_HYDERABAD_DOMAIN} (e.g. f20250047@${BITS_HYDERABAD_DOMAIN}).`,
    };
  }

  const yearStr = match[1];
  const studentNumber = match[2];
  const admissionBatch = Number.parseInt(yearStr, 10);
  const batchShortDigit = yearStr.slice(-1);
  const username = `${batchShortDigit}-${studentNumber}`;

  return {
    valid: true,
    normalizedEmail,
    admissionBatch,
    username,
    studentNumber,
  };
}
