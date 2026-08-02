# 1. Requirement Analysis

## 1.1 Problem Statement

The library currently tracks its holdings, its members and its lending activity on paper.
Staff cannot answer "who has this book?" without walking the shelves, overdue items are
noticed by accident, and there is no reliable count of what the library actually owns.

The Library Management System (LMS) replaces that manual process with a single source of
truth for **holdings**, **membership** and **circulation** (borrowing and returning).

## 1.2 Scope

**In scope**

- Catalogue management — add, update, withdraw titles and physical copies.
- Membership management — register, suspend, reinstate members.
- Circulation — issue, return, renew, reserve.
- Fines — accrue on overdue returns, record payment.
- Reporting — overdue list, most-borrowed titles, member activity.

**Out of scope (explicitly deferred)**

- Acquisitions/purchasing and supplier invoicing.
- Inter-library loans.
- Digital/e-book lending and DRM.
- Self-service kiosk hardware integration.

## 1.3 Actors

Actors are grouped as **primary** (they initiate use cases to reach a goal) and
**secondary** (the system calls on them to complete a use case).

| Actor | Type | Description | Goals |
|---|---|---|---|
| **Member** | Primary, human | A registered borrower. | Find a book, borrow it, renew it, reserve an unavailable title, check their own loans and fines. |
| **Librarian** | Primary, human | Front-desk staff. | Issue and take back books, register members, collect fines, resolve disputes. |
| **Administrator** | Primary, human | System owner / head librarian. | Manage the catalogue, manage staff accounts, configure lending rules, run reports. |
| **Guest** | Primary, human | Unregistered visitor. | Search the public catalogue only. |
| **Notification Service** | Secondary, system | Email/SMS gateway. | Deliver due-date reminders, overdue notices, reservation-ready alerts. |
| **Payment Gateway** | Secondary, system | Card/mobile-money processor. | Settle fine payments made online. |
| **Clock / Scheduler** | Secondary, system | Time-triggered actor. | Fire the nightly overdue sweep. |

> **Generalisation:** `Librarian` and `Administrator` both specialise an abstract
> `Staff` actor — an Administrator can do everything a Librarian can, plus configuration.

## 1.4 Use Cases

### Catalogue

| ID | Use case | Primary actor | Brief |
|---|---|---|---|
| UC-01 | Search Catalogue | Guest, Member, Staff | Find titles by title, author, ISBN or genre; see availability. |
| UC-02 | Add Book Title | Administrator | Register bibliographic data for a new title. |
| UC-03 | Add Book Copy | Administrator | Attach a physical, barcoded copy to an existing title. |
| UC-04 | Withdraw Copy | Administrator | Retire a lost or damaged copy from circulation. |

### Membership

| ID | Use case | Primary actor | Brief |
|---|---|---|---|
| UC-05 | Register Member | Librarian | Enrol a new borrower and issue a membership number. |
| UC-06 | Update Member Details | Librarian, Member | Change contact details or membership tier. |
| UC-07 | Suspend / Reinstate Member | Administrator | Block or restore borrowing rights. |

### Circulation

| ID | Use case | Primary actor | Brief |
|---|---|---|---|
| UC-08 | **Issue Book** | Librarian | Lend an available copy to a member; set a due date. |
| UC-09 | **Return Book** | Librarian | Take a copy back, close the loan, raise a fine if late. |
| UC-10 | Renew Loan | Member, Librarian | Extend the due date when nobody is waiting. |
| UC-11 | Reserve Title | Member | Queue for a title whose copies are all on loan. |
| UC-12 | Cancel Reservation | Member | Leave the queue. |

### Finance & Administration

| ID | Use case | Primary actor | Brief |
|---|---|---|---|
| UC-13 | Pay Fine | Member | Settle an outstanding fine, at the desk or online. |
| UC-14 | Generate Report | Administrator | Produce overdue / popularity / activity reports. |
| UC-15 | Authenticate | Member, Staff | Log in and obtain a role-scoped session. |
| UC-16 | Send Overdue Notices | Clock (triggered) | Nightly sweep that flags overdue loans and notifies members. |

### Use case relationships

- `Issue Book` **«include»** `Authenticate`, `Check Borrowing Eligibility`
- `Return Book` **«include»** `Calculate Fine`
- `Return Book` **«extend»** `Notify Next Reserver` *(only when a reservation queue exists)*
- `Renew Loan` **«extend»** `Issue Book` *(condition: no pending reservation)*
- `Pay Fine` **«include»** `Authenticate`

## 1.5 Detailed Use Case Specifications

### UC-08 — Issue Book

| Field | Value |
|---|---|
| **Actor** | Librarian (primary), Member (beneficiary) |
| **Goal** | A physical copy leaves the library, correctly attributed to a member. |
| **Pre-conditions** | Librarian authenticated; member exists and is `ACTIVE`; at least one copy of the title is `AVAILABLE`. |
| **Post-conditions** | Copy is `ISSUED`; a `Loan` exists with a due date; the member's active-loan count is incremented. |
| **Trigger** | Member presents a book at the desk. |

**Main flow**

1. Librarian scans the member's card → system loads the member.
2. System verifies the member is `ACTIVE`, is under the loan cap, and has fines below the block threshold.
3. Librarian scans the copy barcode → system loads the copy.
4. System verifies the copy status is `AVAILABLE`.
5. System computes `dueDate = today + loanPeriod(membershipTier)`.
6. System creates a `Loan`, sets the copy to `ISSUED`, and increments the member's loan count.
7. System returns a receipt (loan id, title, due date) and the librarian hands over the book.

**Alternate / exception flows**

- **2a. Member suspended** → reject with reason; use case ends.
- **2b. Loan cap reached** → reject, listing current loans; use case ends.
- **2c. Outstanding fines ≥ threshold** → reject and offer UC-13 *Pay Fine*.
- **4a. Copy not available** (already issued / withdrawn) → reject; offer another copy or UC-11 *Reserve Title*.
- **4b. Title is reserved for a different member** → reject unless the requester is first in the queue.

### UC-09 — Return Book

| Field | Value |
|---|---|
| **Actor** | Librarian |
| **Goal** | The copy is back on the shelf, the loan is closed, and any late fee is recorded. |
| **Pre-conditions** | Librarian authenticated; the copy is `ISSUED` against an open loan. |
| **Post-conditions** | Loan is `CLOSED` with a return date; copy is `AVAILABLE` (or `RESERVED`); a `Fine` exists if late; the member's loan count is decremented. |
| **Trigger** | Member hands a book back at the desk. |

**Main flow**

1. Librarian scans the copy barcode.
2. System finds the open `Loan` for that copy.
3. System sets `returnDate = today` and closes the loan.
4. System computes `daysLate = max(0, returnDate − dueDate)`.
5. If `daysLate > 0`, system creates a `Fine` of `daysLate × dailyRate` (capped at the title's replacement cost) against the member.
6. System decrements the member's active-loan count.
7. If a reservation queue exists for the title, the copy becomes `RESERVED` and the next member is notified; otherwise it becomes `AVAILABLE`.
8. System returns a return-receipt showing any fine charged.

**Alternate / exception flows**

- **2a. No open loan for the copy** → flag to the librarian for manual reconciliation.
- **5a. Copy returned damaged** → librarian records damage; system raises a damage fine and sets the copy to `WITHDRAWN` (repair) instead of `AVAILABLE`.
- **7a. Notification delivery fails** → the reservation still stands; the notice is queued for retry (the return itself is never rolled back).

## 1.6 Business Rules

| ID | Rule |
|---|---|
| BR-01 | A member may hold at most **N** concurrent loans, where N is set by membership tier (Standard = 3, Premium = 6, Staff = 10). |
| BR-02 | Standard loan period is 14 days; Premium 21; Staff 30. |
| BR-03 | Overdue fine = **KES 10 per day per item**, capped at the title's replacement cost. |
| BR-04 | Borrowing is blocked when outstanding fines reach **KES 500**. |
| BR-05 | A loan may be renewed at most **twice**, and only if no reservation is pending for the title. |
| BR-06 | A returned copy with a non-empty reservation queue is held for the first reserver for **48 hours** before returning to general circulation. |
| BR-07 | A copy that is `WITHDRAWN` can never be issued. |
| BR-08 | Every state change to a copy or a loan is recorded with a timestamp and the acting user (audit trail). |

## 1.7 Non-Functional Requirements

| Category | Requirement |
|---|---|
| **Performance** | A catalogue search returns in < 2 s for a 100 000-title catalogue; an issue/return transaction completes in < 1 s. |
| **Availability** | 99 % during opening hours; circulation must degrade to an offline queue if the network drops. |
| **Security** | Passwords hashed (bcrypt/argon2); role-based access control; members can only read their own records. |
| **Auditability** | Every circulation transaction is immutable and attributable (BR-08). |
| **Usability** | Issue and return must each be completable in ≤ 3 keystrokes/scans. |
| **Scalability** | Up to 50 000 members and 200 000 copies without redesign. |
| **Maintainability** | Business rules (loan period, fine rate, caps) are configuration, not code. |
