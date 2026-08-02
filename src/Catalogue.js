/** Catalogue — owns the collection of titles and the barcode index (UC-01…UC-04). */

import { Book } from './Book.js';

export class Catalogue {
  #books;      // isbn    → Book
  #copyIndex;  // barcode → BookCopy

  constructor() {
    this.#books = new Map();
    this.#copyIndex = new Map();
  }

  addBook(bookOrData) {
    const book = bookOrData instanceof Book ? bookOrData : new Book(bookOrData);
    if (this.#books.has(book.isbn)) throw new Error(`ISBN ${book.isbn} is already catalogued`);
    this.#books.set(book.isbn, book);
    book.copies.forEach((c) => this.#copyIndex.set(c.barcode, c));
    return book;
  }

  addCopy(isbn, barcode, options = {}) {
    const book = this.findByIsbn(isbn);
    if (!book) throw new Error(`No title with ISBN ${isbn}`);
    if (this.#copyIndex.has(barcode)) throw new Error(`Barcode ${barcode} is already in use`);
    const copy = book.addCopy(barcode, options);
    this.#copyIndex.set(barcode, copy);
    return copy;
  }

  findByIsbn(isbn) {
    return this.#books.get(isbn) ?? null;
  }

  findCopy(barcode) {
    return this.#copyIndex.get(barcode) ?? null;
  }

  /** UC-01 — free-text search, optionally narrowed to one field. */
  search(query, field = 'any') {
    const q = String(query).toLowerCase().trim();
    if (!q) return [];
    return this.allTitles().filter((book) => {
      switch (field) {
        case 'title':  return book.title.toLowerCase().includes(q);
        case 'author': return book.authors.some((a) => a.toLowerCase().includes(q));
        case 'isbn':   return book.isbn.toLowerCase().includes(q);
        case 'genre':  return book.genre.toLowerCase().includes(q);
        default:       return book.matches(q);
      }
    });
  }

  allTitles() {
    return [...this.#books.values()];
  }

  get titleCount() { return this.#books.size; }
  get copyCount() { return this.#copyIndex.size; }
}
