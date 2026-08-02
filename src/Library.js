/**
 * Library — the Application/Service layer from §2.2.
 *
 * One method per use case. It *orchestrates*: loads objects, asks the domain
 * objects to decide, records the outcome. It contains no business rule of its
 * own — those live in Member, BookCopy, Loan and the Policy objects.
 */

import { Catalogue } from './Catalogue.js';
import { Loan } from './Loan.js';
import { Fine } from './Fine.js';
import { Reservation } from './Reservation.js';
import { Member } from './Person.js';
import { LoanPolicy, FinePolicy } from './policies.js';
import { CopyStatus, FineReason, LoanStatus } from './enums.js';
import { formatDate } from './dates.js';

export class Library {
  #name;
  #catalogue;
  #members;
  #loans;
  #reservations;
  #fines;
  #loanPolicy;
  #finePolicy;
  #auditLog;
  #notifications;

  constructor(name, { loanPolicy = new LoanPolicy(), finePolicy = new FinePolicy() } = {}) {
    this.#name = name;
    this.#catalogue = new Catalogue();
    this.#members = new Map();
    this.#loans = new Map();
    this.#reservations = [];
    this.#fines = [];
    this.#loanPolicy = loanPolicy;
    this.#finePolicy = finePolicy;
    this.#auditLog = [];
    this.#notifications = [];
  }

  get name() { return this.#name; }
  get catalogue() { return this.#catalogue; }
  get auditLog() { return this.#auditLog.map((e) => ({ ...e })); }
  get notifications() { return this.#notifications.map((n) => ({ ...n })); }

  // ── Cross-cutting: audit (BR-08) and fire-and-forget notification (D5) ──────

  #audit(action, detail, actorId = 'SYSTEM', at = new Date()) {
    this.#auditLog.push({ action, detail, actorId, at });
  }

  #notify(recipient, subject, body, at = new Date()) {
    // Queued, never awaited: a failing gateway must not roll back a completed
    // circulation transaction (UC-09 flow 7a).
    this.#notifications.push({ to: recipient.email, subject, body, at });
  }

  // ── UC-05 Register Member ──────────────────────────────────────────────────

  registerMember(details) {
    if (this.#members.has(details.id)) throw new Error(`Member ${details.id} already exists`);
    const member = new Member({
      ...details,
      policy: { loanPolicy: this.#loanPolicy, finePolicy: this.#finePolicy },
    });
    this.#members.set(member.memberId, member);
    this.#audit('REGISTER_MEMBER', member.memberId);
    return member;
  }

  findMember(memberId) {
    return this.#members.get(memberId) ?? null;
  }

  // ── UC-02/03 Catalogue ─────────────────────────────────────────────────────

  addTitle(bookData) {
    const book = this.#catalogue.addBook(bookData);
    this.#audit('ADD_TITLE', book.isbn);
    return book;
  }

  addCopy(isbn, barcode, options) {
    const copy = this.#catalogue.addCopy(isbn, barcode, options);
    this.#audit('ADD_COPY', barcode);
    return copy;
  }

  // ── UC-01 Search ───────────────────────────────────────────────────────────

  search(query, field) {
    return this.#catalogue.search(query, field);
  }

  // ── UC-08 Issue Book ───────────────────────────────────────────────────────

  /**
   * Follows the sequence diagram in §3.4 step for step.
   * Returns { ok: true, loan, receipt } or { ok: false, reason }.
   */
  issueBook(memberId, barcode, { asOf = new Date(), actorId = 'SYSTEM' } = {}) {
    const member = this.findMember(memberId);
    if (!member) return { ok: false, reason: `Unknown member ${memberId}` };

    const copy = this.#catalogue.findCopy(barcode);
    if (!copy) return { ok: false, reason: `Unknown barcode ${barcode}` };

    // «include» Check Eligibility — the Member is the Information Expert
    const eligibility = member.canBorrow();
    if (!eligibility.allowed) return { ok: false, reason: eligibility.reason };

    // Availability, including the reservation-priority rule
    const status = copy.getStatus();
    if (status === CopyStatus.RESERVED) {
      const hold = this.#reservations.find((r) => r.heldCopy === copy && r.status === 'READY');
      if (hold && hold.member !== member) {
        return { ok: false, reason: `Copy is being held for ${hold.member.getFullName()}` };
      }
      if (hold) hold.fulfil();
    } else if (status !== CopyStatus.AVAILABLE) {
      return { ok: false, reason: `Copy ${barcode} is ${status}` };
    }

    const dueDate = this.#loanPolicy.dueDateFor(member, asOf);
    const loan = new Loan({ copy, member, issueDate: asOf, dueDate });

    copy.issue(asOf);     // guarded transition AVAILABLE/RESERVED → ISSUED
    member.recordLoan();   // activeLoanCount++
    this.#loans.set(loan.loanId, loan);

    this.#audit('ISSUE', `${barcode} → ${memberId}`, actorId, asOf);
    return {
      ok: true,
      loan,
      receipt: {
        loanId: loan.loanId,
        title: copy.book.title,
        member: member.getFullName(),
        dueDate: formatDate(dueDate),
      },
    };
  }

  // ── UC-09 Return Book ──────────────────────────────────────────────────────

  /** Follows the sequence diagram in §3.5. */
  returnBook(barcode, { asOf = new Date(), condition = 'GOOD', actorId = 'SYSTEM' } = {}) {
    const copy = this.#catalogue.findCopy(barcode);
    if (!copy) return { ok: false, reason: `Unknown barcode ${barcode}` };

    const loan = this.#openLoanFor(copy);
    if (!loan) return { ok: false, reason: `No open loan for copy ${barcode} — reconcile manually` };

    loan.close(asOf);
    const member = loan.member;

    // «include» Calculate Fine — BR-03
    let fineCharged = 0;
    const daysLate = loan.daysLate(asOf);
    if (daysLate > 0) {
      fineCharged = this.#finePolicy.assess(loan, asOf);
      if (fineCharged > 0) {
        this.#fines.push(new Fine({ member, loan, amount: fineCharged, reason: FineReason.OVERDUE }));
        member.addFine(fineCharged);
      }
    }

    member.recordReturn();

    // Where does the copy go next?
    let disposition;
    if (condition === 'DAMAGED') {
      const damageFee = copy.book.replacementCost;
      this.#fines.push(new Fine({ member, loan, amount: damageFee, reason: FineReason.DAMAGE }));
      member.addFine(damageFee);
      copy.withdraw('damaged', asOf);
      disposition = 'WITHDRAWN (damaged)';
    } else {
      const next = this.#nextPendingReservation(copy.book);
      if (next) {
        copy.reserve(asOf);                                          // ISSUED → RESERVED
        next.markReady(copy, { holdHours: this.#finePolicy.holdHours, from: asOf });
        this.#notify(next.member, 'Your reserved book is ready',
          `"${copy.book.title}" is held for you until ${next.expiresOn.toISOString()}.`, asOf);
        disposition = `RESERVED for ${next.member.getFullName()}`;
      } else {
        copy.returnCopy(asOf);                                       // ISSUED → AVAILABLE
        disposition = 'AVAILABLE';
      }
    }

    this.#audit('RETURN', `${barcode} ← ${member.memberId}`, actorId, asOf);
    return {
      ok: true,
      loan,
      receipt: {
        loanId: loan.loanId,
        title: copy.book.title,
        returnedOn: formatDate(asOf),
        daysLate,
        fineCharged,
        disposition,
      },
    };
  }

  // ── UC-10 Renew Loan ───────────────────────────────────────────────────────

  renewLoan(loanId, { asOf = new Date() } = {}) {
    const loan = this.#loans.get(loanId);
    if (!loan) return { ok: false, reason: `Unknown loan ${loanId}` };
    const hasReservation = Boolean(this.#nextPendingReservation(loan.copy.book));
    const check = loan.canRenew(this.#loanPolicy, { hasReservation });
    if (!check.allowed) return { ok: false, reason: check.reason };
    const newDue = loan.renew(this.#loanPolicy, { hasReservation, from: asOf });
    this.#audit('RENEW', loanId);
    return { ok: true, loan, newDueDate: formatDate(newDue) };
  }

  // ── UC-11 Reserve Title ────────────────────────────────────────────────────

  reserveBook(memberId, isbn, { asOf = new Date() } = {}) {
    const member = this.findMember(memberId);
    const book = this.#catalogue.findByIsbn(isbn);
    if (!member) return { ok: false, reason: `Unknown member ${memberId}` };
    if (!book) return { ok: false, reason: `Unknown ISBN ${isbn}` };
    if (this.#reservations.some((r) => r.book === book && r.member === member && r.isActive())) {
      return { ok: false, reason: 'You already have an active reservation for this title' };
    }
    const reservation = new Reservation({ book, member, placedOn: asOf });
    this.#reservations.push(reservation);
    this.#audit('RESERVE', `${isbn} ← ${memberId}`);
    return { ok: true, reservation, queuePosition: this.#queueFor(book).length };
  }

  // ── UC-13 Pay Fine ─────────────────────────────────────────────────────────

  payFine(memberId, amount) {
    const member = this.findMember(memberId);
    if (!member) return { ok: false, reason: `Unknown member ${memberId}` };

    // Oldest fine first; a fine is settled only if the payment covers it in full.
    const outstanding = this.#fines
      .filter((f) => f.member === member && f.isOutstanding())
      .sort((a, b) => a.assessedOn - b.assessedOn);

    let budget = amount;
    const settled = [];
    for (const fine of outstanding) {
      if (budget < fine.amount) break;
      fine.pay();
      settled.push(fine.fineId);
      budget -= fine.amount;
    }

    const applied = amount - budget;
    if (applied === 0) {
      return { ok: false, reason: `KES ${amount} does not cover the oldest outstanding fine` };
    }

    const result = member.payFine(applied);
    this.#audit('PAY_FINE', `${memberId}: KES ${result.applied}`);
    return { ok: true, settled, ...result, unapplied: budget, status: member.status };
  }

  // ── UC-16 Overdue sweep (events E5, E6, E7) ────────────────────────────────

  runNightlySweep(asOf = new Date()) {
    const overdue = [];
    for (const loan of this.#loans.values()) {
      if (loan.refreshStatus(asOf) === LoanStatus.OVERDUE) {
        overdue.push(loan);
        this.#notify(loan.member, 'Overdue book',
          `"${loan.copy.book.title}" was due ${formatDate(loan.dueDate)} — ${loan.daysLate(asOf)} day(s) late.`);
      }
    }

    const expired = [];
    for (const reservation of this.#reservations) {
      if (reservation.hasExpired(asOf)) {
        const copy = reservation.heldCopy;
        reservation.expire();
        copy.makeAvailable(asOf);            // RESERVED → AVAILABLE
        expired.push(reservation.reservationId);
      }
    }

    this.#audit('NIGHTLY_SWEEP', `${overdue.length} overdue, ${expired.length} holds expired`);
    return { overdue, expired };
  }

  // ── UC-14 Reports ──────────────────────────────────────────────────────────

  overdueLoans(asOf = new Date()) {
    return [...this.#loans.values()].filter((l) => l.isOverdue(asOf));
  }

  loansFor(memberId) {
    return [...this.#loans.values()].filter((l) => l.member.memberId === memberId);
  }

  outstandingFinesFor(memberId) {
    return this.#fines.filter((f) => f.member.memberId === memberId && f.isOutstanding());
  }

  mostBorrowed(limit = 5) {
    const counts = new Map();
    for (const loan of this.#loans.values()) {
      const key = loan.copy.book;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([book, count]) => ({ title: book.title, timesBorrowed: count }));
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  #openLoanFor(copy) {
    return [...this.#loans.values()].find((l) => l.copy === copy && l.isOpen()) ?? null;
  }

  #queueFor(book) {
    return this.#reservations
      .filter((r) => r.book === book && r.isPending())
      .sort((a, b) => a.placedOn - b.placedOn);
  }

  #nextPendingReservation(book) {
    return this.#queueFor(book)[0] ?? null;
  }
}
