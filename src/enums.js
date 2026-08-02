/**
 * Enumerations — the value objects from the class diagram (§3.2).
 * Frozen so a typo becomes an error instead of a silent bad state.
 */

export const CopyStatus = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  ISSUED: 'ISSUED',
  RESERVED: 'RESERVED',
  WITHDRAWN: 'WITHDRAWN',
});

export const LoanStatus = Object.freeze({
  ACTIVE: 'ACTIVE',
  OVERDUE: 'OVERDUE',
  CLOSED: 'CLOSED',
});

export const MemberStatus = Object.freeze({
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  EXPIRED: 'EXPIRED',
});

export const ReservationStatus = Object.freeze({
  PENDING: 'PENDING',
  READY: 'READY',
  FULFILLED: 'FULFILLED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
});

export const MembershipType = Object.freeze({
  STANDARD: 'STANDARD',
  PREMIUM: 'PREMIUM',
  STAFF: 'STAFF',
});

export const FineReason = Object.freeze({
  OVERDUE: 'OVERDUE',
  DAMAGE: 'DAMAGE',
  LOSS: 'LOSS',
});

/** Legal transitions for a BookCopy — the state diagram in §3.6, as data. */
export const COPY_TRANSITIONS = Object.freeze({
  [CopyStatus.AVAILABLE]: [CopyStatus.ISSUED, CopyStatus.RESERVED, CopyStatus.WITHDRAWN],
  [CopyStatus.ISSUED]: [CopyStatus.AVAILABLE, CopyStatus.RESERVED, CopyStatus.WITHDRAWN],
  [CopyStatus.RESERVED]: [CopyStatus.ISSUED, CopyStatus.AVAILABLE, CopyStatus.WITHDRAWN],
  [CopyStatus.WITHDRAWN]: [], // terminal for circulation — BR-07
});
