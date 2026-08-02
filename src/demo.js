/**
 * Executable walkthrough of the model.
 *
 * Every step below maps to a use case, a sequence diagram or a state transition
 * from the analysis documents. Run it with:  node src/demo.js
 *
 * Dates are injected (`asOf`) rather than read from the system clock so the
 * overdue and hold-expiry paths are deterministic.
 */

import { Library } from './Library.js';
import { MembershipType } from './enums.js';
import { addDays, formatDate } from './dates.js';

const line = (t = '') => console.log(t);
const rule = (title) => {
  line();
  line('─'.repeat(72));
  line(`  ${title}`);
  line('─'.repeat(72));
};
const show = (label, result) =>
  line(`  ${result.ok ? '✅' : '⛔'} ${label}: ${result.ok ? JSON.stringify(result.receipt ?? result.newDueDate ?? 'ok') : result.reason}`);

// ── Setup ────────────────────────────────────────────────────────────────────

const DAY0 = new Date(2026, 0, 5); // 5 Jan 2026, local time
const library = new Library('Ivy Community Library');

rule('SETUP — catalogue (UC-02 / UC-03) and members (UC-05)');

library.addTitle({
  isbn: '978-0132350884',
  title: 'Clean Code',
  authors: ['Robert C. Martin'],
  publisher: 'Prentice Hall',
  publicationYear: 2008,
  genre: 'Software Engineering',
  replacementCost: 4500,
});
library.addCopy('978-0132350884', 'CC-001', { shelfLocation: 'SE-A3', acquiredOn: DAY0 });
library.addCopy('978-0132350884', 'CC-002', { shelfLocation: 'SE-A3', acquiredOn: DAY0 });

library.addTitle({
  isbn: '978-0201633610',
  title: 'Design Patterns',
  authors: ['Erich Gamma', 'Richard Helm', 'Ralph Johnson', 'John Vlissides'],
  publisher: 'Addison-Wesley',
  publicationYear: 1994,
  genre: 'Software Engineering',
  replacementCost: 6000,
});
library.addCopy('978-0201633610', 'DP-001', { shelfLocation: 'SE-A4', acquiredOn: DAY0 });

library.addTitle({
  isbn: '978-0143039433',
  title: 'Things Fall Apart',
  authors: ['Chinua Achebe'],
  publisher: 'Penguin',
  publicationYear: 1958,
  genre: 'Fiction',
  replacementCost: 1200,
});
library.addCopy('978-0143039433', 'TFA-001', { shelfLocation: 'FIC-C1', acquiredOn: DAY0 });

const amina = library.registerMember({
  id: 'M-1001', firstName: 'Amina', lastName: 'Yusuf',
  email: 'amina@example.com', membership: MembershipType.STANDARD, joinDate: DAY0,
});
const brian = library.registerMember({
  id: 'M-1002', firstName: 'Brian', lastName: 'Otieno',
  email: 'brian@example.com', membership: MembershipType.PREMIUM, joinDate: DAY0,
});

line(`  Catalogue: ${library.catalogue.titleCount} titles, ${library.catalogue.copyCount} copies`);
line(`  Members:   ${amina.getFullName()} (${amina.membership}, limit ${amina.loanLimit()}, ` +
     `${amina.loanPeriodDays()}d) · ${brian.getFullName()} (${brian.membership}, limit ${brian.loanLimit()}, ` +
     `${brian.loanPeriodDays()}d)`);

// ── UC-01 Search Catalogue ───────────────────────────────────────────────────

rule('UC-01 — Search Catalogue');
for (const book of library.search('software engineering')) {
  line(`  ${book} — ${book.availableCount()}/${book.copies.length} available`);
}
line(`  Search "achebe" → ${library.search('achebe').map((b) => b.title).join(', ')}`);

// ── UC-08 Issue Book (§3.4) ──────────────────────────────────────────────────

rule('UC-08 — Issue Book (happy path)');
const issue1 = library.issueBook('M-1001', 'CC-001', { asOf: DAY0, actorId: 'S-01' });
show('Amina borrows Clean Code', issue1);
line(`  Copy state: ${library.catalogue.findCopy('CC-001')}`);
line(`  Amina now holds ${amina.activeLoanCount}/${amina.loanLimit()} loans`);

rule('UC-08 — Issue Book (rejected: copy already issued)');
show('Brian tries the same copy', library.issueBook('M-1002', 'CC-001', { asOf: DAY0 }));

rule('UC-08 — Issue Book (rejected: loan limit reached, BR-01)');
library.issueBook('M-1001', 'DP-001', { asOf: DAY0 });
library.issueBook('M-1001', 'TFA-001', { asOf: DAY0 });
line(`  Amina now holds ${amina.activeLoanCount}/${amina.loanLimit()} loans`);
show('Amina tries a 4th book', library.issueBook('M-1001', 'CC-002', { asOf: DAY0 }));

// ── UC-09 Return Book — on time (§3.5) ───────────────────────────────────────

rule('UC-09 — Return Book (on time, no fine)');
show('Amina returns Things Fall Apart on day 10',
  library.returnBook('TFA-001', { asOf: addDays(DAY0, 10), actorId: 'S-01' }));
line(`  Copy state: ${library.catalogue.findCopy('TFA-001')}`);

// ── UC-09 Return Book — late, fine assessed (BR-03) ──────────────────────────

rule('UC-09 — Return Book (60 days late → fine, BR-03)');
const lateDay = addDays(DAY0, 74); // due day 14, returned day 74 → 60 days late × KES 10
show('Amina returns Clean Code late', library.returnBook('CC-001', { asOf: lateDay }));
line(`  Amina outstanding fines: KES ${amina.outstandingFines} · status ${amina.status}  ← event E9`);

rule('UC-08 — Issue blocked by outstanding fines (BR-04)');
show('Amina tries to borrow again', library.issueBook('M-1001', 'CC-002', { asOf: lateDay }));

// ── UC-13 Pay Fine ───────────────────────────────────────────────────────────

rule('UC-13 — Pay Fine (block lifted, event E8)');
const payment = library.payFine('M-1001', 600);
line(`  Settled ${payment.settled.join(', ')} · applied KES ${payment.applied} · ` +
     `remaining KES ${payment.remaining} · status ${payment.status}`);
show('Amina borrows again', library.issueBook('M-1001', 'CC-002', { asOf: lateDay }));

// ── UC-11 Reserve + UC-09 hold (BR-06) ───────────────────────────────────────

rule('UC-11 — Reserve a fully-issued title, then UC-09 puts a copy on hold');
line(`  Design Patterns available copies: ${library.catalogue.findByIsbn('978-0201633610').availableCount()}`);
const res = library.reserveBook('M-1002', '978-0201633610', { asOf: lateDay });
line(`  ✅ ${res.reservation} · queue position ${res.queuePosition}`);

rule('UC-10 — Renew blocked because a reservation is pending (BR-05)');
const aminaDP = library.loansFor('M-1001').find((l) => l.copy.barcode === 'DP-001');
show('Amina tries to renew Design Patterns', library.renewLoan(aminaDP.loanId, { asOf: lateDay }));

rule('UC-09 — Return with a reservation queue → copy held, reserver notified');
const returnDay = addDays(DAY0, 79);
show('Amina returns Design Patterns', library.returnBook('DP-001', { asOf: returnDay }));
line(`  Copy state: ${library.catalogue.findCopy('DP-001')}`);
line(`  Notification queued → ${library.notifications.at(-1).to}: "${library.notifications.at(-1).subject}"`);

rule('UC-08 — Reserved copy may only be issued to the reserver');
library.payFine('M-1001', amina.outstandingFines); // clear the block so the *hold* is the reason
show('Amina tries the held copy', library.issueBook('M-1001', 'DP-001', { asOf: returnDay }));
show('Brian (the reserver) collects it', library.issueBook('M-1002', 'DP-001', { asOf: returnDay }));

// ── UC-16 Nightly sweep (events E5, E6) ──────────────────────────────────────

rule('UC-16 — Nightly overdue sweep (temporal events E5/E6)');
const sweepDay = addDays(DAY0, 110);
const sweep = library.runNightlySweep(sweepDay);
line(`  ${sweep.overdue.length} overdue loan(s) as of ${formatDate(sweepDay)}:`);
sweep.overdue.forEach((l) => line(`    · ${l}`));
line(`  ${library.notifications.length} notification(s) queued in total`);

// ── State machine guards (BR-07) ─────────────────────────────────────────────

rule('State machine — illegal transitions are impossible, not just discouraged');
const tfa = library.catalogue.findCopy('TFA-001');
tfa.withdraw('damaged', sweepDay);
line(`  ${tfa}`);
try {
  tfa.issue();
} catch (err) {
  line(`  ⛔ Guard fired: ${err.message}`);
}

rule('Audit trail — BookCopy CC-001 transition history (BR-08)');
library.catalogue.findCopy('CC-001').history.forEach((h) =>
  line(`  ${formatDate(h.at)}  ${(h.from ?? '—').padEnd(10)} → ${h.to.padEnd(10)} (${h.event})`));

// ── UC-14 Reports ────────────────────────────────────────────────────────────

rule('UC-14 — Reports');
line('  Most borrowed:');
library.mostBorrowed(3).forEach((r) => line(`    · ${r.title} — ${r.timesBorrowed}×`));
line(`  Library audit entries recorded: ${library.auditLog.length}`);
line();
