/**
 * Loan — the circulation transaction.
 *
 * Single Responsibility in practice: Loan knows *dates and lateness*. It does not
 * know the fine rate (FinePolicy) and it does not know how to persist itself
 * (LoanRepository).
 */

import { LoanStatus } from './enums.js';
import { addDays, daysBetween, formatDate } from './dates.js';

let sequence = 0;
const nextId = () => `LN-${String(++sequence).padStart(5, '0')}`;

export class Loan {
  #loanId;
  #copy;
  #member;
  #issueDate;
  #dueDate;
  #returnDate;
  #status;
  #renewalCount;

  constructor({ copy, member, issueDate = new Date(), dueDate }) {
    if (!copy || !member) throw new Error('Loan requires a copy and a member');
    if (!dueDate) throw new Error('Loan requires a due date');
    if (daysBetween(issueDate, dueDate) <= 0) {
      throw new Error('dueDate must be after issueDate');
    }
    this.#loanId = nextId();
    this.#copy = copy;
    this.#member = member;
    this.#issueDate = issueDate;
    this.#dueDate = dueDate;
    this.#returnDate = null;
    this.#status = LoanStatus.ACTIVE;
    this.#renewalCount = 0;
  }

  get loanId() { return this.#loanId; }
  get copy() { return this.#copy; }
  get member() { return this.#member; }
  get issueDate() { return this.#issueDate; }
  get dueDate() { return this.#dueDate; }
  get returnDate() { return this.#returnDate; }
  get renewalCount() { return this.#renewalCount; }
  get status() { return this.#status; }

  isOpen() {
    return this.#status !== LoanStatus.CLOSED;
  }

  /** Event E5 — the clock, not a user, drives ACTIVE → OVERDUE. */
  isOverdue(asOf = new Date()) {
    if (!this.isOpen()) return false;
    return daysBetween(this.#dueDate, asOf) > 0;
  }

  daysLate(asOf = new Date()) {
    const reference = this.#returnDate ?? asOf;
    return Math.max(0, daysBetween(this.#dueDate, reference));
  }

  /** Refresh the status against the clock; used by the nightly sweep (E6). */
  refreshStatus(asOf = new Date()) {
    if (this.isOpen()) {
      this.#status = this.isOverdue(asOf) ? LoanStatus.OVERDUE : LoanStatus.ACTIVE;
    }
    return this.#status;
  }

  canRenew(policy, { hasReservation = false } = {}) {
    if (!this.isOpen()) return { allowed: false, reason: 'Loan is already closed' };
    if (hasReservation) return { allowed: false, reason: 'Title is reserved by another member (BR-05)' };
    const max = policy.maxRenewalsFor(this.#member);
    if (this.#renewalCount >= max) {
      return { allowed: false, reason: `Renewal limit reached (${this.#renewalCount}/${max})` };
    }
    return { allowed: true, reason: null };
  }

  renew(policy, { hasReservation = false, from = new Date() } = {}) {
    const check = this.canRenew(policy, { hasReservation });
    if (!check.allowed) throw new Error(check.reason);
    this.#dueDate = addDays(from, policy.loanPeriodFor(this.#member));
    this.#renewalCount += 1;
    this.refreshStatus(from);
    return this.#dueDate;
  }

  close(returnDate = new Date()) {
    if (!this.isOpen()) throw new Error(`Loan ${this.#loanId} is already closed`);
    this.#returnDate = returnDate;
    this.#status = LoanStatus.CLOSED;
    return this;
  }

  toString() {
    return (
      `${this.#loanId} · ${this.#copy.book.title} → ${this.#member.getFullName()} · ` +
      `issued ${formatDate(this.#issueDate)} · due ${formatDate(this.#dueDate)} · ` +
      `returned ${formatDate(this.#returnDate)} · ${this.#status}`
    );
  }
}
