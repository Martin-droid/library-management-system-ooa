/**
 * Policy objects — business rules BR-01…BR-05 as configuration, not code
 * (design decision D4). Swap an implementation to change library policy without
 * touching a single domain class.
 */

import { MembershipType } from './enums.js';
import { addDays, daysBetween } from './dates.js';

/** BR-01, BR-02, BR-05 */
export class LoanPolicy {
  static #RULES = {
    [MembershipType.STANDARD]: { limit: 3, periodDays: 14, maxRenewals: 2 },
    [MembershipType.PREMIUM]: { limit: 6, periodDays: 21, maxRenewals: 2 },
    [MembershipType.STAFF]: { limit: 10, periodDays: 30, maxRenewals: 3 },
  };

  #rules;

  constructor(overrides = {}) {
    this.#rules = { ...LoanPolicy.#RULES, ...overrides };
  }

  #rulesFor(member) {
    const rules = this.#rules[member.membership];
    if (!rules) throw new Error(`No loan rules for membership "${member.membership}"`);
    return rules;
  }

  loanLimitFor(member) {
    return this.#rulesFor(member).limit;
  }

  loanPeriodFor(member) {
    return this.#rulesFor(member).periodDays;
  }

  maxRenewalsFor(member) {
    return this.#rulesFor(member).maxRenewals;
  }

  dueDateFor(member, from = new Date()) {
    return addDays(from, this.loanPeriodFor(member));
  }
}

/** BR-03, BR-04 */
export class FinePolicy {
  #dailyRate;
  #blockThreshold;
  #holdHours;

  constructor({ dailyRate = 10, blockThreshold = 500, holdHours = 48 } = {}) {
    this.#dailyRate = dailyRate;
    this.#blockThreshold = blockThreshold;
    this.#holdHours = holdHours;
  }

  get dailyRate() {
    return this.#dailyRate;
  }

  /** Borrowing is blocked at or above this outstanding balance. */
  get blockThreshold() {
    return this.#blockThreshold;
  }

  /** BR-06 — how long a returned copy is held for the first reserver. */
  get holdHours() {
    return this.#holdHours;
  }

  /**
   * Overdue fine for a loan, capped at the title's replacement cost.
   * Returns 0 when the loan is not late.
   */
  assess(loan, asOf = new Date()) {
    const reference = loan.returnDate ?? asOf;
    const daysLate = Math.max(0, daysBetween(loan.dueDate, reference));
    if (daysLate === 0) return 0;
    return Math.min(daysLate * this.#dailyRate, loan.copy.book.replacementCost);
  }
}
