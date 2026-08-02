/**
 * Book (bibliographic title) and BookCopy (physical, barcoded item).
 *
 * Keeping these apart is design decision D2: a search matches a *title*, but a
 * loan attaches to a *copy*. Merged into one class, "three copies of one title"
 * becomes unrepresentable.
 */

import { CopyStatus, COPY_TRANSITIONS } from './enums.js';

export class Book {
  #isbn;
  #title;
  #authors;
  #publisher;
  #publicationYear;
  #genre;
  #replacementCost;
  #copies;

  constructor({
    isbn,
    title,
    authors = [],
    publisher = 'Unknown',
    publicationYear = null,
    genre = 'General',
    replacementCost = 1500,
  }) {
    if (!isbn || !title) throw new Error('Book requires an isbn and a title');
    this.#isbn = isbn;
    this.#title = title;
    this.#authors = Array.isArray(authors) ? authors : [authors];
    this.#publisher = publisher;
    this.#publicationYear = publicationYear;
    this.#genre = genre;
    this.#replacementCost = replacementCost;
    this.#copies = [];
  }

  get isbn() { return this.#isbn; }
  get title() { return this.#title; }
  get authors() { return [...this.#authors]; }
  get publisher() { return this.#publisher; }
  get publicationYear() { return this.#publicationYear; }
  get genre() { return this.#genre; }
  get replacementCost() { return this.#replacementCost; }

  /** Defensive copy — callers cannot mutate the collection from outside. */
  get copies() { return [...this.#copies]; }

  addCopy(barcode, { shelfLocation = 'GEN', condition = 'GOOD', acquiredOn = new Date() } = {}) {
    if (this.#copies.some((c) => c.barcode === barcode)) {
      throw new Error(`Copy ${barcode} already exists for "${this.#title}"`);
    }
    const copy = new BookCopy({ barcode, book: this, shelfLocation, condition, acquiredOn });
    this.#copies.push(copy);
    return copy;
  }

  availableCopies() {
    return this.#copies.filter((c) => c.isAvailable());
  }

  availableCount() {
    return this.availableCopies().length;
  }

  isAvailable() {
    return this.availableCount() > 0;
  }

  /** Case-insensitive match across title, author, ISBN and genre — UC-01. */
  matches(query) {
    const q = String(query).toLowerCase().trim();
    if (!q) return false;
    return (
      this.#title.toLowerCase().includes(q) ||
      this.#isbn.toLowerCase().includes(q) ||
      this.#genre.toLowerCase().includes(q) ||
      this.#authors.some((a) => a.toLowerCase().includes(q))
    );
  }

  toString() {
    return `"${this.#title}" by ${this.#authors.join(', ') || 'Unknown'} (${this.#isbn})`;
  }
}

/**
 * BookCopy — owner of the lifecycle in the state diagram (§3.6).
 *
 * `#status` is private and every transition goes through a guarded method, so
 * an illegal state such as WITHDRAWN → ISSUED (BR-07) is impossible to reach,
 * not merely discouraged.
 */
export class BookCopy {
  #barcode;
  #book;
  #status;
  #condition;
  #acquiredOn;
  #shelfLocation;
  #history;

  constructor({ barcode, book, shelfLocation = 'GEN', condition = 'GOOD', acquiredOn = new Date() }) {
    if (!barcode || !book) throw new Error('BookCopy requires a barcode and a book');
    this.#barcode = barcode;
    this.#book = book;
    this.#status = CopyStatus.AVAILABLE;
    this.#condition = condition;
    this.#acquiredOn = acquiredOn;
    this.#shelfLocation = shelfLocation;
    this.#history = [{ to: CopyStatus.AVAILABLE, at: acquiredOn, event: 'acquire' }];
  }

  get barcode() { return this.#barcode; }
  get book() { return this.#book; }
  get condition() { return this.#condition; }
  get shelfLocation() { return this.#shelfLocation; }
  get acquiredOn() { return this.#acquiredOn; }

  getStatus() { return this.#status; }

  /** Append-only transition log — BR-08 audit trail. */
  get history() { return this.#history.map((h) => ({ ...h })); }

  isAvailable() {
    return this.#status === CopyStatus.AVAILABLE;
  }

  /** The single gate every state change passes through. */
  #transition(to, event, at) {
    const allowed = COPY_TRANSITIONS[this.#status];
    if (!allowed.includes(to)) {
      throw new Error(
        `Illegal transition ${this.#status} → ${to} on copy ${this.#barcode} (event: ${event})`,
      );
    }
    this.#history.push({ from: this.#status, to, at, event });
    this.#status = to;
  }

  issue(at = new Date()) {
    if (this.#status === CopyStatus.WITHDRAWN) {
      throw new Error(`Copy ${this.#barcode} is withdrawn and can never be issued (BR-07)`);
    }
    this.#transition(CopyStatus.ISSUED, 'issue', at);
  }

  returnCopy(at = new Date()) {
    this.#transition(CopyStatus.AVAILABLE, 'return', at);
  }

  reserve(at = new Date()) {
    this.#transition(CopyStatus.RESERVED, 'reserve', at);
  }

  makeAvailable(at = new Date()) {
    this.#transition(CopyStatus.AVAILABLE, 'hold-expired', at);
  }

  withdraw(reason = 'damaged', at = new Date()) {
    this.#transition(CopyStatus.WITHDRAWN, `withdraw:${reason}`, at);
    this.#condition = reason === 'damaged' ? 'DAMAGED' : this.#condition;
  }

  toString() {
    return `[${this.#barcode}] ${this.#book.title} — ${this.#status}`;
  }
}
