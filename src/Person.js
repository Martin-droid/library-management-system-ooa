/**
 * Person hierarchy — the generalisation from the class diagram (§3.2).
 * Person ◁— Member, Person ◁— Staff ◁— Librarian / Administrator
 */

import { MemberStatus, MembershipType } from './enums.js';

export class Person {
  #id;
  #firstName;
  #lastName;
  #email;
  #phone;

  constructor({ id, firstName, lastName, email, phone = null }) {
    if (new.target === Person) {
      throw new TypeError('Person is abstract — instantiate Member or Staff');
    }
    if (!id || !firstName || !lastName || !email) {
      throw new Error('Person requires id, firstName, lastName and email');
    }
    this.#id = id;
    this.#firstName = firstName;
    this.#lastName = lastName;
    this.#email = email;
    this.#phone = phone;
  }

  get id() { return this.#id; }
  get email() { return this.#email; }
  get phone() { return this.#phone; }

  getFullName() {
    return `${this.#firstName} ${this.#lastName}`;
  }

  updateContact({ email, phone }) {
    if (email) this.#email = email;
    if (phone !== undefined) this.#phone = phone;
  }

  toString() {
    return `${this.constructor.name}(${this.#id}: ${this.getFullName()})`;
  }
}

/**
 * Member — Information Expert for "may this person borrow?".
 * All mutable state is private; the only way in is through a method that
 * keeps the invariants (encapsulation, §3.1).
 */
export class Member extends Person {
  #membership;
  #status;
  #joinDate;
  #activeLoanCount;
  #outstandingFines;
  #policy;

  constructor({ membership = MembershipType.STANDARD, joinDate = new Date(), policy, ...person }) {
    super(person);
    if (!Object.values(MembershipType).includes(membership)) {
      throw new Error(`Unknown membership type "${membership}"`);
    }
    this.#membership = membership;
    this.#status = MemberStatus.ACTIVE;
    this.#joinDate = joinDate;
    this.#activeLoanCount = 0;
    this.#outstandingFines = 0;
    this.#policy = policy; // { loanPolicy, finePolicy } injected by the Library
  }

  get memberId() { return this.id; }
  get membership() { return this.#membership; }
  get status() { return this.#status; }
  get joinDate() { return this.#joinDate; }
  get activeLoanCount() { return this.#activeLoanCount; }
  get outstandingFines() { return this.#outstandingFines; }

  loanLimit() {
    return this.#policy.loanPolicy.loanLimitFor(this);
  }

  loanPeriodDays() {
    return this.#policy.loanPolicy.loanPeriodFor(this);
  }

  /**
   * The eligibility rule, in one place — BR-01, BR-04 and membership status.
   * Returns a result object rather than throwing: "not allowed" is an expected
   * outcome of the use case, not an exceptional one.
   */
  canBorrow() {
    if (this.#status !== MemberStatus.ACTIVE) {
      return { allowed: false, reason: `Membership is ${this.#status}` };
    }
    const limit = this.loanLimit();
    if (this.#activeLoanCount >= limit) {
      return { allowed: false, reason: `Loan limit reached (${this.#activeLoanCount}/${limit})` };
    }
    const threshold = this.#policy.finePolicy.blockThreshold;
    if (this.#outstandingFines >= threshold) {
      return {
        allowed: false,
        reason: `Outstanding fines KES ${this.#outstandingFines} ≥ block threshold ${threshold}`,
      };
    }
    return { allowed: true, reason: null };
  }

  recordLoan() {
    this.#activeLoanCount += 1;
  }

  recordReturn() {
    this.#activeLoanCount = Math.max(0, this.#activeLoanCount - 1);
  }

  addFine(amount) {
    if (amount <= 0) return;
    this.#outstandingFines += amount;
    if (this.#outstandingFines >= this.#policy.finePolicy.blockThreshold) {
      this.#status = MemberStatus.SUSPENDED; // event E9
    }
  }

  /** Returns the amount actually applied and the remaining balance. */
  payFine(amount) {
    if (amount <= 0) throw new Error('Payment must be positive');
    const applied = Math.min(amount, this.#outstandingFines);
    this.#outstandingFines -= applied;
    if (
      this.#status === MemberStatus.SUSPENDED &&
      this.#outstandingFines < this.#policy.finePolicy.blockThreshold
    ) {
      this.#status = MemberStatus.ACTIVE; // block lifted — event E8
    }
    return { applied, remaining: this.#outstandingFines };
  }

  suspend(reason = 'policy breach') {
    this.#status = MemberStatus.SUSPENDED;
    return reason;
  }

  reinstate() {
    this.#status = MemberStatus.ACTIVE;
  }

  attachPolicy(policy) {
    this.#policy = policy;
  }
}

export class Staff extends Person {
  #role;
  #permissions;

  constructor({ role, permissions = [], ...person }) {
    super(person);
    if (new.target === Staff) {
      throw new TypeError('Staff is abstract — instantiate Librarian or Administrator');
    }
    this.#role = role;
    this.#permissions = new Set(permissions);
  }

  get role() { return this.#role; }

  hasPermission(action) {
    return this.#permissions.has('*') || this.#permissions.has(action);
  }
}

export class Librarian extends Staff {
  constructor(person) {
    super({
      ...person,
      role: 'LIBRARIAN',
      permissions: ['ISSUE', 'RETURN', 'REGISTER_MEMBER', 'COLLECT_FINE', 'SEARCH'],
    });
  }
}

export class Administrator extends Staff {
  constructor(person) {
    super({ ...person, role: 'ADMINISTRATOR', permissions: ['*'] });
  }
}
