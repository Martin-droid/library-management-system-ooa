/** Fine — money owed by a member, with its own paid/unpaid lifecycle. */

import { FineReason } from './enums.js';
import { formatDate } from './dates.js';

let sequence = 0;
const nextId = () => `FN-${String(++sequence).padStart(5, '0')}`;

export class Fine {
  #fineId;
  #member;
  #loan;
  #amount;
  #reason;
  #assessedOn;
  #paid;
  #paidOn;

  constructor({ member, loan = null, amount, reason = FineReason.OVERDUE, assessedOn = new Date() }) {
    if (!member) throw new Error('Fine requires a member');
    if (!(amount > 0)) throw new Error('Fine amount must be positive');
    this.#fineId = nextId();
    this.#member = member;
    this.#loan = loan;
    this.#amount = amount;
    this.#reason = reason;
    this.#assessedOn = assessedOn;
    this.#paid = false;
    this.#paidOn = null;
  }

  get fineId() { return this.#fineId; }
  get member() { return this.#member; }
  get loan() { return this.#loan; }
  get amount() { return this.#amount; }
  get reason() { return this.#reason; }
  get assessedOn() { return this.#assessedOn; }
  get paidOn() { return this.#paidOn; }

  isOutstanding() {
    return !this.#paid;
  }

  pay(paidOn = new Date()) {
    if (this.#paid) throw new Error(`Fine ${this.#fineId} is already paid`);
    this.#paid = true;
    this.#paidOn = paidOn;
    return { fineId: this.#fineId, amount: this.#amount, paidOn };
  }

  toString() {
    return (
      `${this.#fineId} · ${this.#reason} · KES ${this.#amount} · ` +
      `${this.#member.getFullName()} · assessed ${formatDate(this.#assessedOn)} · ` +
      `${this.#paid ? `paid ${formatDate(this.#paidOn)}` : 'OUTSTANDING'}`
    );
  }
}
