/** Reservation — a queued request for a title whose copies are all on loan. */

import { ReservationStatus } from './enums.js';
import { addHours, formatDate } from './dates.js';

let sequence = 0;
const nextId = () => `RS-${String(++sequence).padStart(5, '0')}`;

export class Reservation {
  #reservationId;
  #book;
  #member;
  #placedOn;
  #expiresOn;
  #status;
  #heldCopy;

  constructor({ book, member, placedOn = new Date() }) {
    if (!book || !member) throw new Error('Reservation requires a book and a member');
    this.#reservationId = nextId();
    this.#book = book;
    this.#member = member;
    this.#placedOn = placedOn;
    this.#expiresOn = null; // set only once a copy is actually held
    this.#status = ReservationStatus.PENDING;
    this.#heldCopy = null;
  }

  get reservationId() { return this.#reservationId; }
  get book() { return this.#book; }
  get member() { return this.#member; }
  get placedOn() { return this.#placedOn; }
  get expiresOn() { return this.#expiresOn; }
  get status() { return this.#status; }
  get heldCopy() { return this.#heldCopy; }

  isPending() {
    return this.#status === ReservationStatus.PENDING;
  }

  isActive() {
    return this.#status === ReservationStatus.PENDING || this.#status === ReservationStatus.READY;
  }

  /** A returned copy is held for this reserver — BR-06 starts the 48h clock. */
  markReady(copy, { holdHours = 48, from = new Date() } = {}) {
    if (!this.isPending()) throw new Error(`Reservation ${this.#reservationId} is not pending`);
    this.#heldCopy = copy;
    this.#status = ReservationStatus.READY;
    this.#expiresOn = addHours(from, holdHours);
    return this.#expiresOn;
  }

  fulfil() {
    if (this.#status !== ReservationStatus.READY) {
      throw new Error(`Reservation ${this.#reservationId} is not ready for collection`);
    }
    this.#status = ReservationStatus.FULFILLED;
  }

  cancel() {
    if (!this.isActive()) throw new Error(`Reservation ${this.#reservationId} is not active`);
    this.#status = ReservationStatus.CANCELLED;
  }

  hasExpired(asOf = new Date()) {
    return this.#status === ReservationStatus.READY && this.#expiresOn !== null && asOf > this.#expiresOn;
  }

  expire() {
    this.#status = ReservationStatus.EXPIRED;
    this.#heldCopy = null;
  }

  toString() {
    return (
      `${this.#reservationId} · ${this.#book.title} · ${this.#member.getFullName()} · ` +
      `placed ${formatDate(this.#placedOn)} · ${this.#status}`
    );
  }
}
