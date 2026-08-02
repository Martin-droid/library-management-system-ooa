# 5. From Abstraction to Implementation

This section closes the loop: it shows how each modelling artefact from §1–§4 becomes
running code. The complete implementation lives in [`../src/`](../src/) and is executable
— `npm run demo` walks every use case, state transition and business rule end to end.

## 5.1 Traceability — model element → code

| Model artefact | Implementation | File |
|---|---|---|
| `Person` / `Member` / `Staff` generalisation (§3.2) | `class Person` (abstract), `class Member extends Person` | [`src/Person.js`](../src/Person.js) |
| `Book` ◆— `BookCopy` composition (§3.2) | `Book.addCopy()` constructs and owns `BookCopy` | [`src/Book.js`](../src/Book.js) |
| Book-copy state machine (§3.6) | `COPY_TRANSITIONS` table + guarded `#transition()` | [`src/enums.js`](../src/enums.js), [`src/Book.js`](../src/Book.js) |
| Loan lifecycle (§3.6) | `Loan.refreshStatus()`, `Loan.close()` | [`src/Loan.js`](../src/Loan.js) |
| Business rules BR-01…BR-05 | `LoanPolicy`, `FinePolicy` | [`src/policies.js`](../src/policies.js) |
| Eligibility («include» in §3.4) | `Member.canBorrow()` | [`src/Person.js`](../src/Person.js) |
| Fine calculation («include» in §3.5) | `FinePolicy.assess()` | [`src/policies.js`](../src/policies.js) |
| UC-08 sequence diagram (§3.4) | `Library.issueBook()` | [`src/Library.js`](../src/Library.js) |
| UC-09 sequence diagram (§3.5) | `Library.returnBook()` | [`src/Library.js`](../src/Library.js) |
| Temporal events E5/E6/E7 (§4.3) | `Library.runNightlySweep()` | [`src/Library.js`](../src/Library.js) |
| Audit trail BR-08 | `BookCopy.history`, `Library.auditLog` | [`src/Book.js`](../src/Book.js), [`src/Library.js`](../src/Library.js) |
| Data model entities (§4.1) | Class fields map 1:1 to the ER attributes | all of `src/` |

## 5.2 Pseudocode → JavaScript

### The `BookCopy` state machine

**Pseudocode** (from the transition table in §3.6):

```
CLASS BookCopy
    PRIVATE status ← AVAILABLE
    PRIVATE history ← []

    PRIVATE PROCEDURE transition(target, event, at)
        IF target NOT IN LEGAL_TRANSITIONS[status] THEN
            RAISE IllegalTransition(status, target)
        APPEND {from: status, to: target, at, event} TO history
        status ← target

    PROCEDURE issue(at)
        IF status = WITHDRAWN THEN RAISE "withdrawn copies never circulate"   // BR-07
        transition(ISSUED, "issue", at)

    PROCEDURE returnCopy(at)  → transition(AVAILABLE, "return", at)
    PROCEDURE reserve(at)     → transition(RESERVED,  "reserve", at)
    PROCEDURE withdraw(r, at) → transition(WITHDRAWN, "withdraw:" + r, at)
```

**JavaScript** — the transition table is *data*, so the diagram and the code cannot drift:

```js
// src/enums.js — the state diagram, as data
export const COPY_TRANSITIONS = Object.freeze({
  AVAILABLE: ['ISSUED', 'RESERVED', 'WITHDRAWN'],
  ISSUED:    ['AVAILABLE', 'RESERVED', 'WITHDRAWN'],
  RESERVED:  ['ISSUED', 'AVAILABLE', 'WITHDRAWN'],
  WITHDRAWN: [],                                   // terminal — BR-07
});

// src/Book.js — one gate, so an illegal state is unreachable
#transition(to, event, at) {
  if (!COPY_TRANSITIONS[this.#status].includes(to)) {
    throw new Error(
      `Illegal transition ${this.#status} → ${to} on copy ${this.#barcode} (event: ${event})`,
    );
  }
  this.#history.push({ from: this.#status, to, at, event });
  this.#status = to;
}
```

`#status` is a genuinely private field. There is no setter, so *no caller anywhere* can
write an illegal status — encapsulation enforced by the language, not by convention.

### Eligibility — the Information Expert principle

**Pseudocode:**

```
FUNCTION Member.canBorrow() RETURNS {allowed, reason}
    IF status ≠ ACTIVE                    THEN RETURN {false, "membership is " + status}
    IF activeLoanCount ≥ loanLimit()       THEN RETURN {false, "loan limit reached"}   // BR-01
    IF outstandingFines ≥ blockThreshold   THEN RETURN {false, "fines exceed limit"}   // BR-04
    RETURN {true, null}
```

**JavaScript:**

```js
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
    return { allowed: false, reason: `Outstanding fines KES ${this.#outstandingFines} ≥ ${threshold}` };
  }
  return { allowed: true, reason: null };
}
```

The rule sits on `Member` because `Member` owns the data the rule needs. A `Result`
object is returned rather than an exception thrown: "not eligible" is an **expected
outcome** of UC-08, not an error.

### Business rules as pluggable policy (design decision D4)

```js
export class LoanPolicy {
  static #RULES = {
    STANDARD: { limit: 3,  periodDays: 14, maxRenewals: 2 },   // BR-01, BR-02, BR-05
    PREMIUM:  { limit: 6,  periodDays: 21, maxRenewals: 2 },
    STAFF:    { limit: 10, periodDays: 30, maxRenewals: 3 },
  };
  dueDateFor(member, from = new Date()) {
    return addDays(from, this.loanPeriodFor(member));
  }
}

export class FinePolicy {
  assess(loan, asOf = new Date()) {                            // BR-03
    const daysLate = Math.max(0, daysBetween(loan.dueDate, loan.returnDate ?? asOf));
    if (daysLate === 0) return 0;
    return Math.min(daysLate * this.#dailyRate, loan.copy.book.replacementCost);
  }
}
```

Changing the fine rate is `new FinePolicy({ dailyRate: 15 })` — a configuration change,
not an edit to `Loan`, `Member` or `Library`.

### UC-08 — the sequence diagram, executed

`Library.issueBook()` is the §3.4 sequence diagram read top to bottom:

```js
issueBook(memberId, barcode, { asOf = new Date(), actorId = 'SYSTEM' } = {}) {
  const member = this.findMember(memberId);                        // ① load member
  if (!member) return { ok: false, reason: `Unknown member ${memberId}` };

  const copy = this.#catalogue.findCopy(barcode);                  // ② load copy
  if (!copy) return { ok: false, reason: `Unknown barcode ${barcode}` };

  const eligibility = member.canBorrow();                          // ③ «include» eligibility
  if (!eligibility.allowed) return { ok: false, reason: eligibility.reason };

  const status = copy.getStatus();                                 // ④ availability + hold priority
  if (status === CopyStatus.RESERVED) {
    const hold = this.#reservations.find((r) => r.heldCopy === copy && r.status === 'READY');
    if (hold && hold.member !== member) {
      return { ok: false, reason: `Copy is being held for ${hold.member.getFullName()}` };
    }
    if (hold) hold.fulfil();
  } else if (status !== CopyStatus.AVAILABLE) {
    return { ok: false, reason: `Copy ${barcode} is ${status}` };
  }

  const dueDate = this.#loanPolicy.dueDateFor(member, asOf);        // ⑤ BR-02
  const loan = new Loan({ copy, member, issueDate: asOf, dueDate }); // ⑥ create loan
  copy.issue(asOf);                                                //    guarded transition
  member.recordLoan();                                             //    activeLoanCount++
  this.#loans.set(loan.loanId, loan);

  this.#audit('ISSUE', `${barcode} → ${memberId}`, actorId, asOf); // ⑦ BR-08
  return { ok: true, loan, receipt: { /* … */ } };
}
```

Note what this method *does not* contain: no loan-period arithmetic, no fine formula, no
status assignment. It orchestrates; the domain objects decide. That is the Application
layer boundary from §2.2 holding in practice.

## 5.3 Running it

```bash
node src/demo.js      # or: npm run demo
```

Dates are injected (`asOf`) rather than read from the system clock, so the overdue,
fine and hold-expiry paths are deterministic and the walkthrough reads the same on
any day.

### Sample output (abridged)

```
────────────────────────────────────────────────────────────────────────
  UC-08 — Issue Book (happy path)
────────────────────────────────────────────────────────────────────────
  ✅ Amina borrows Clean Code: {"loanId":"LN-00001","title":"Clean Code",
                                "member":"Amina Yusuf","dueDate":"2026-01-19"}
  Copy state: [CC-001] Clean Code — ISSUED
  Amina now holds 1/3 loans

────────────────────────────────────────────────────────────────────────
  UC-08 — Issue Book (rejected: loan limit reached, BR-01)
────────────────────────────────────────────────────────────────────────
  Amina now holds 3/3 loans
  ⛔ Amina tries a 4th book: Loan limit reached (3/3)

────────────────────────────────────────────────────────────────────────
  UC-09 — Return Book (60 days late → fine, BR-03)
────────────────────────────────────────────────────────────────────────
  ✅ Amina returns Clean Code late: {"daysLate":60,"fineCharged":600,
                                     "disposition":"AVAILABLE"}
  Amina outstanding fines: KES 600 · status SUSPENDED  ← event E9

────────────────────────────────────────────────────────────────────────
  UC-08 — Issue blocked by outstanding fines (BR-04)
────────────────────────────────────────────────────────────────────────
  ⛔ Amina tries to borrow again: Membership is SUSPENDED

────────────────────────────────────────────────────────────────────────
  UC-13 — Pay Fine (block lifted, event E8)
────────────────────────────────────────────────────────────────────────
  Settled FN-00001 · applied KES 600 · remaining KES 0 · status ACTIVE
  ✅ Amina borrows again: {"loanId":"LN-00004","dueDate":"2026-04-03"}

────────────────────────────────────────────────────────────────────────
  UC-09 — Return with a reservation queue → copy held, reserver notified
────────────────────────────────────────────────────────────────────────
  ✅ Amina returns Design Patterns: {"disposition":"RESERVED for Brian Otieno"}
  Copy state: [DP-001] Design Patterns — RESERVED
  Notification queued → brian@example.com: "Your reserved book is ready"

────────────────────────────────────────────────────────────────────────
  UC-08 — Reserved copy may only be issued to the reserver
────────────────────────────────────────────────────────────────────────
  ⛔ Amina tries the held copy: Copy is being held for Brian Otieno
  ✅ Brian (the reserver) collects it: {"loanId":"LN-00005","dueDate":"2026-04-15"}

────────────────────────────────────────────────────────────────────────
  State machine — illegal transitions are impossible, not just discouraged
────────────────────────────────────────────────────────────────────────
  [TFA-001] Things Fall Apart — WITHDRAWN
  ⛔ Guard fired: Copy TFA-001 is withdrawn and can never be issued (BR-07)

────────────────────────────────────────────────────────────────────────
  Audit trail — BookCopy CC-001 transition history (BR-08)
────────────────────────────────────────────────────────────────────────
  2026-01-05  —          → AVAILABLE  (acquire)
  2026-01-05  AVAILABLE  → ISSUED     (issue)
  2026-03-20  ISSUED     → AVAILABLE  (return)
```

## 5.4 What the code deliberately leaves out

This is an **analysis and modelling** exercise, so the implementation stops at the domain
and application layers. The following are modelled in §2 but stubbed or omitted in code —
and the architecture is what makes adding them cheap:

| Omitted | Where it would attach | Why it changes nothing structurally |
|---|---|---|
| Persistence | Repository interfaces behind `Library`'s maps | The in-memory `Map`s already sit where a repository would; swapping them touches no domain class. |
| REST/HTTP layer | Above the Application layer | Each `Library` method is already one use case — a thin controller maps a route to a method. |
| Real notifications | `Library.#notify()` | Currently pushes to an array; a queue client drops in behind the same call (design decision D5). |
| Authentication | Cross-cutting decorator around the Application layer | `actorId` is already threaded through to the audit log. |
| Payment gateway | `Library.payFine()` | The domain records settlement; the gateway call sits in front of it. |

## 5.5 Design principles, and where to see them

| Principle | Evidence |
|---|---|
| **Single Responsibility** | `Loan` handles dates/lateness; `FinePolicy` owns the money formula; `Library` orchestrates; none does another's job. |
| **Encapsulation** | Every mutable field is `#private`. `Book.copies` and `BookCopy.history` return defensive copies, so external code cannot mutate internal collections. |
| **Information Expert** | `Member.canBorrow()`, `Loan.isOverdue()`, `Book.matches()` — behaviour sits with the data it needs. |
| **Open/Closed** | New lending rules = a new `LoanPolicy`, not an `if` branch in `issueBook()`. |
| **Dependency Inversion** | `Library` depends on the `LoanPolicy` / `FinePolicy` abstractions injected through its constructor, not on concrete rules. |
| **Fail-fast invariants** | Constructors reject incomplete objects (`Loan` without a due date, `Fine` with a non-positive amount) — an invalid object can never exist. |
