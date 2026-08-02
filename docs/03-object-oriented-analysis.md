# 3. Object-Oriented Analysis (OOA)

## 3.1 Finding the Candidate Classes

Classes were extracted by **noun analysis** of the use case specifications, then filtered:
a noun becomes a class only if it has **state that must be remembered**, **behaviour of its
own**, and an **identity** independent of other objects.

| Noun found | Verdict | Reasoning |
|---|---|---|
| Book | ✅ Class | Bibliographic title — has attributes and identity (ISBN). |
| Copy / physical book | ✅ Class (`BookCopy`) | Distinct identity (barcode) and its own lifecycle; a loan attaches here, not to the title. |
| Member | ✅ Class | Identity, state (active/suspended), behaviour (`canBorrow`). |
| Librarian / Administrator | ✅ Classes | Specialise `Person`; differ by permissions. |
| Loan / Issue record | ✅ Class | The core transaction: dates, state, fine calculation. |
| Reservation | ✅ Class | Queued request with its own lifecycle and expiry. |
| Fine | ✅ Class | Money owed, with paid/unpaid state. |
| Library / Catalogue | ✅ Class | Aggregate root that owns the collection and enforces cross-object rules. |
| Membership tier | ✅ Value object (`MembershipType`) | No identity of its own; defined purely by its values. |
| Due date | ❌ Attribute of `Loan` | No behaviour or identity. |
| Barcode, ISBN | ❌ Attributes | Identifiers, not objects. |
| Receipt | ❌ DTO | A view of a `Loan`; not persisted state. |
| Search | ❌ Method | A verb — becomes `Catalogue.search()`. |

### Applying the design principles

- **Single Responsibility** — `Loan` knows dates and lateness; it does **not** know the fine
  *rate* (that is `FinePolicy`) and does **not** know how to save itself (that is
  `LoanRepository`).
- **Encapsulation** — `BookCopy.#status` is private. It can only change through
  `issue()` / `returnCopy()` / `reserve()` / `withdraw()`, each of which validates the
  transition. No caller can write an illegal status directly.
- **Information Expert** — the object holding the data does the work: `Member` decides
  `canBorrow()`, `Loan` decides `isOverdue()`, `FinePolicy` decides the amount.
- **Open/Closed** — new lending rules arrive as new `LoanPolicy` implementations, not as
  `if` branches inside `CirculationService`.

## 3.2 Class Diagram

```mermaid
classDiagram
    direction TB

    class Person {
        <<abstract>>
        #string id
        #string firstName
        #string lastName
        #string email
        #string phone
        +getFullName() string
        +updateContact(email, phone) void
    }

    class Member {
        -string memberId
        -MembershipType membership
        -Date joinDate
        -MemberStatus status
        -int activeLoanCount
        -number outstandingFines
        +canBorrow() Result
        +recordLoan() void
        +recordReturn() void
        +addFine(amount) void
        +payFine(amount) Receipt
        +suspend(reason) void
        +reinstate() void
        +loanLimit() int
        +loanPeriodDays() int
    }

    class Staff {
        <<abstract>>
        -string staffId
        -string[] permissions
        +hasPermission(action) boolean
    }

    class Librarian {
        +issueBook(copy, member) Loan
        +returnBook(barcode) ReturnReceipt
        +registerMember(details) Member
        +collectFine(member, amount) Receipt
    }

    class Administrator {
        +addTitle(bookData) Book
        +addCopy(isbn, barcode) BookCopy
        +withdrawCopy(barcode, reason) void
        +suspendMember(memberId, reason) void
        +generateReport(type, range) Report
    }

    class Book {
        -string isbn
        -string title
        -string author
        -string publisher
        -int publicationYear
        -string genre
        -number replacementCost
        -BookCopy[] copies
        +addCopy(barcode) BookCopy
        +availableCopies() BookCopy[]
        +availableCount() int
        +isAvailable() boolean
        +matches(query) boolean
    }

    class BookCopy {
        -string barcode
        -Book book
        -CopyStatus status
        -string condition
        -Date acquiredOn
        -string shelfLocation
        +issue() void
        +returnCopy() void
        +reserve() void
        +withdraw(reason) void
        +makeAvailable() void
        +isAvailable() boolean
        +getStatus() CopyStatus
    }

    class Loan {
        -string loanId
        -BookCopy copy
        -Member member
        -Date issueDate
        -Date dueDate
        -Date returnDate
        -LoanStatus status
        -int renewalCount
        +isOverdue(asOf) boolean
        +daysLate(asOf) int
        +close(returnDate) void
        +renew(policy) void
        +canRenew(policy) boolean
    }

    class Reservation {
        -string reservationId
        -Book book
        -Member member
        -Date placedOn
        -Date expiresOn
        -ReservationStatus status
        +fulfil(copy) void
        +cancel() void
        +hasExpired(asOf) boolean
    }

    class Fine {
        -string fineId
        -Member member
        -Loan loan
        -number amount
        -string reason
        -Date assessedOn
        -boolean paid
        -Date paidOn
        +pay() Receipt
        +isOutstanding() boolean
    }

    class Catalogue {
        -Map~string, Book~ books
        +addBook(book) void
        +findByIsbn(isbn) Book
        +search(query, field) Book[]
        +findCopy(barcode) BookCopy
        +allTitles() Book[]
    }

    class Library {
        -string name
        -Catalogue catalogue
        -Map members
        -Map loans
        -Reservation[] reservations
        -Fine[] fines
        -LoanPolicy loanPolicy
        -FinePolicy finePolicy
        +issueBook(memberId, barcode) Loan
        +returnBook(barcode) ReturnReceipt
        +renewLoan(loanId) Loan
        +reserveBook(memberId, isbn) Reservation
        +overdueLoans(asOf) Loan[]
    }

    class LoanPolicy {
        <<interface>>
        +loanPeriodFor(member) int
        +loanLimitFor(member) int
        +maxRenewals() int
        +dueDateFor(member, from) Date
    }

    class FinePolicy {
        <<interface>>
        +dailyRate() number
        +blockThreshold() number
        +assess(loan, asOf) number
    }

    class MembershipType {
        <<enumeration>>
        STANDARD
        PREMIUM
        STAFF
    }

    class CopyStatus {
        <<enumeration>>
        AVAILABLE
        ISSUED
        RESERVED
        WITHDRAWN
    }

    class LoanStatus {
        <<enumeration>>
        ACTIVE
        OVERDUE
        CLOSED
    }

    class MemberStatus {
        <<enumeration>>
        ACTIVE
        SUSPENDED
        EXPIRED
    }

    Person <|-- Member : generalisation
    Person <|-- Staff
    Staff  <|-- Librarian
    Staff  <|-- Administrator

    Library  *-- "1"  Catalogue      : composition
    Catalogue o-- "0..*" Book        : aggregation
    Book     *-- "1..*" BookCopy     : composition
    Library  o-- "0..*" Member
    Library  *-- "0..*" Loan
    Library  *-- "0..*" Reservation
    Library  *-- "0..*" Fine
    Library  --> LoanPolicy  : uses
    Library  --> FinePolicy  : uses

    Loan        --> "1" BookCopy : borrows
    Loan        --> "1" Member   : borrowed by
    Reservation --> "1" Book     : queues for
    Reservation --> "1" Member   : placed by
    Fine        --> "1" Member   : charged to
    Fine        --> "0..1" Loan  : arises from

    Member  ..> MembershipType
    Member  ..> MemberStatus
    BookCopy ..> CopyStatus
    Loan    ..> LoanStatus
```

### Reading the relationships

| Relationship | Type | Why |
|---|---|---|
| `Book` → `BookCopy` | **Composition** (filled diamond) | A copy has no meaning without its title; delete the title and its copies go with it. |
| `Catalogue` → `Book` | **Aggregation** (hollow diamond) | A `Book` can exist outside a particular catalogue (e.g. in an import batch). |
| `Library` → `Member` | **Aggregation** | A person exists independently of the library; deregistering does not destroy them. |
| `Library` → `Loan` / `Fine` | **Composition** | Transactions only exist inside the library that recorded them. |
| `Loan` → `BookCopy` / `Member` | **Association** (1:1 each) | A loan *refers to* both; it owns neither. |
| `Person` → `Member` / `Staff` | **Generalisation** | Shared identity and contact attributes; different responsibilities. |
| `Library` → `LoanPolicy` | **Dependency on interface** | Rules are pluggable (design decision D4). |

## 3.3 Use Case Diagram

```mermaid
flowchart LR
    GUEST(["👤 Guest"])
    MEMBER(["👤 Member"])
    LIB(["👤 Librarian"])
    ADMIN(["👤 Administrator"])
    CLOCK(["⏰ Scheduler"])
    NOTIF(["📧 Notification Service"])
    PAY(["💳 Payment Gateway"])

    subgraph SYS["Library Management System"]
        direction TB
        UC01(["UC-01 Search Catalogue"])
        UC15(["UC-15 Authenticate"])
        UC05(["UC-05 Register Member"])
        UC07(["UC-07 Suspend / Reinstate"])
        UC08(["UC-08 Issue Book"])
        UC09(["UC-09 Return Book"])
        UC10(["UC-10 Renew Loan"])
        UC11(["UC-11 Reserve Title"])
        UC13(["UC-13 Pay Fine"])
        UC14(["UC-14 Generate Report"])
        UC16(["UC-16 Send Overdue Notices"])
        UC02(["UC-02/03 Manage Catalogue"])
        INC1(["Check Eligibility"])
        INC2(["Calculate Fine"])
        EXT1(["Notify Next Reserver"])
    end

    GUEST  --- UC01
    MEMBER --- UC01
    MEMBER --- UC10
    MEMBER --- UC11
    MEMBER --- UC13
    LIB    --- UC05
    LIB    --- UC08
    LIB    --- UC09
    LIB    --- UC01
    ADMIN  --- UC02
    ADMIN  --- UC07
    ADMIN  --- UC14
    CLOCK  --- UC16

    UC08 -.->|"«include»"| UC15
    UC08 -.->|"«include»"| INC1
    UC09 -.->|"«include»"| INC2
    UC13 -.->|"«include»"| UC15
    EXT1 -.->|"«extend»"| UC09
    UC10 -.->|"«extend»"| UC08

    UC16 --- NOTIF
    EXT1 --- NOTIF
    UC13 --- PAY

    style SYS fill:#f7f9fc,stroke:#37474f,stroke-width:2px
    style INC1 fill:#fff8e1,stroke:#f9a825
    style INC2 fill:#fff8e1,stroke:#f9a825
    style EXT1 fill:#fce4ec,stroke:#ad1457
```

> **Note on notation:** UML use case diagrams use an oval boundary and stick figures.
> Rendered here in Mermaid so the diagram is version-controlled as text and renders
> directly on GitHub — actors are the rounded nodes outside the system boundary, use
> cases are the ovals inside it, and `«include»` / `«extend»` are the dashed arrows.

## 3.4 Sequence Diagram — UC-08 Issue Book

```mermaid
sequenceDiagram
    autonumber
    actor L as Librarian
    participant UI as Desk Console
    participant CS as CirculationService
    participant MR as MemberRepository
    participant CAT as Catalogue
    participant M as Member
    participant C as BookCopy
    participant LP as LoanPolicy
    participant LN as Loan
    participant LR as LoanRepository

    L->>UI: scan member card + book barcode
    UI->>CS: issueBook(memberId, barcode)

    CS->>MR: findById(memberId)
    MR-->>CS: member
    CS->>CAT: findCopy(barcode)
    CAT-->>CS: copy

    Note over CS,M: Eligibility check — «include» Check Eligibility
    CS->>M: canBorrow()
    M->>M: status == ACTIVE?
    M->>M: activeLoanCount < loanLimit?  (BR-01)
    M->>M: outstandingFines < 500?       (BR-04)
    M-->>CS: { allowed: true }

    alt member not eligible
        M-->>CS: { allowed: false, reason }
        CS-->>UI: IssueRejected(reason)
        UI-->>L: show reason, stop
    end

    CS->>C: isAvailable()
    C-->>CS: true

    alt copy not available
        C-->>CS: false
        CS-->>UI: IssueRejected("copy not available")
        UI-->>L: offer another copy or reserve
    end

    CS->>LP: dueDateFor(member, today)
    LP-->>CS: dueDate                      %% BR-02

    CS->>LN: new Loan(copy, member, today, dueDate)
    CS->>C: issue()
    Note right of C: AVAILABLE → ISSUED<br/>(guarded transition)
    CS->>M: recordLoan()
    Note right of M: activeLoanCount++

    CS->>LR: save(loan)
    LR-->>CS: persisted

    CS-->>UI: LoanReceipt{loanId, title, dueDate}
    UI-->>L: print receipt
    L-->>L: hand book to member
```

## 3.5 Sequence Diagram — UC-09 Return Book

```mermaid
sequenceDiagram
    autonumber
    actor L as Librarian
    participant UI as Desk Console
    participant CS as CirculationService
    participant LR as LoanRepository
    participant LN as Loan
    participant FP as FinePolicy
    participant F as Fine
    participant M as Member
    participant C as BookCopy
    participant RQ as ReservationQueue
    participant NS as Notification Service

    L->>UI: scan returned book barcode
    UI->>CS: returnBook(barcode)

    CS->>LR: findOpenLoanByBarcode(barcode)
    LR-->>CS: loan

    alt no open loan found
        LR-->>CS: null
        CS-->>UI: Error("no active loan for this copy")
        UI-->>L: flag for manual reconciliation
    end

    CS->>LN: close(today)
    Note right of LN: returnDate = today<br/>status ACTIVE/OVERDUE → CLOSED

    Note over CS,F: «include» Calculate Fine
    CS->>LN: daysLate(today)
    LN-->>CS: daysLate

    alt daysLate > 0
        CS->>FP: assess(loan, today)
        FP-->>CS: amount = daysLate × 10, capped at replacementCost
        CS->>F: new Fine(member, loan, amount, "OVERDUE")
        CS->>M: addFine(amount)
        Note right of M: outstandingFines += amount  (BR-03)
    end

    CS->>M: recordReturn()
    Note right of M: activeLoanCount--

    Note over CS,NS: «extend» Notify Next Reserver
    CS->>RQ: nextFor(loan.copy.book)
    alt reservation queue not empty
        RQ-->>CS: reservation
        CS->>C: reserve()
        Note right of C: ISSUED → RESERVED<br/>held 48h (BR-06)
        CS-)NS: notifyReservationReady(member, title)
        Note right of NS: fire-and-forget —<br/>failure never rolls back the return
    else queue empty
        RQ-->>CS: null
        CS->>C: returnCopy()
        Note right of C: ISSUED → AVAILABLE
    end

    CS->>LR: save(loan)
    CS-->>UI: ReturnReceipt{title, daysLate, fineCharged}
    UI-->>L: show receipt (and fine, if any)
```

## 3.6 State Diagram — the Book copy lifecycle

The lifecycle belongs to **`BookCopy`**, the physical item, because that is what is
actually issued and returned. (`Book`, the bibliographic title, has no interesting
lifecycle of its own — it is either catalogued or withdrawn.) The required
`Available → Issued → Returned` path is the main cycle below; "Returned" is modelled as
the *transition* back into `AVAILABLE`, since a returned book on the shelf is by
definition available again.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> AVAILABLE : acquire / catalogue copy

    AVAILABLE --> ISSUED : issue()<br/>[member eligible ∧ copy available]
    ISSUED --> AVAILABLE : returnCopy()<br/>[no reservation queue]
    ISSUED --> RESERVED : returnCopy()<br/>[reservation pending]
    ISSUED --> ISSUED : renew()<br/>[renewals < 2 ∧ no reservation]

    RESERVED --> ISSUED : issue() to reserver
    RESERVED --> AVAILABLE : hold expires after 48h<br/>/ reservation cancelled

    AVAILABLE --> RESERVED : reserve()<br/>[queued member arrives]

    AVAILABLE --> WITHDRAWN : withdraw(damaged / obsolete)
    ISSUED --> WITHDRAWN : reported lost<br/>/ returned damaged
    RESERVED --> WITHDRAWN : withdraw()

    WITHDRAWN --> [*] : removed from catalogue

    note right of ISSUED
        Sub-state driven by the clock:
        the loan becomes OVERDUE when
        today > dueDate. The copy is
        still ISSUED — overdue is a
        property of the Loan, not the copy.
    end note

    note left of WITHDRAWN
        Terminal for circulation (BR-07):
        a WITHDRAWN copy can never be issued.
    end note
```

### Transition table

| From | Event | Guard | To | Action |
|---|---|---|---|---|
| — | `acquire` | — | AVAILABLE | Create copy, assign barcode & shelf location |
| AVAILABLE | `issue()` | member eligible (BR-01, BR-04) | ISSUED | Create `Loan`, set due date, `activeLoanCount++` |
| ISSUED | `renew()` | `renewalCount < 2` ∧ no reservation (BR-05) | ISSUED | Extend `dueDate`, `renewalCount++` |
| ISSUED | `returnCopy()` | reservation queue empty | AVAILABLE | Close loan, assess fine if late, `activeLoanCount--` |
| ISSUED | `returnCopy()` | reservation queue non-empty | RESERVED | Close loan, assess fine, start 48h hold, notify reserver (BR-06) |
| ISSUED | `reportLost()` / returned damaged | — | WITHDRAWN | Charge replacement/damage fine |
| RESERVED | `issue()` | requester is first in queue | ISSUED | Fulfil reservation, create loan |
| RESERVED | `holdExpires` | 48 h elapsed | AVAILABLE | Expire reservation, notify next in queue |
| AVAILABLE / RESERVED | `withdraw()` | admin permission | WITHDRAWN | Record reason in audit log |
| WITHDRAWN | `removeFromCatalogue` | — | — | Archive record |

### Related lifecycles

```mermaid
stateDiagram-v2
    direction LR
    state "Loan" as L {
        [*] --> ACTIVE : issue
        ACTIVE --> OVERDUE : today > dueDate
        ACTIVE --> CLOSED : return on time
        OVERDUE --> CLOSED : return late / fine assessed
        CLOSED --> [*]
    }
```

```mermaid
stateDiagram-v2
    direction LR
    state "Member" as M {
        [*] --> ACTIVE : register
        ACTIVE --> SUSPENDED : fines ≥ 500 / policy breach
        SUSPENDED --> ACTIVE : fines cleared / reinstated
        ACTIVE --> EXPIRED : membership lapses
        EXPIRED --> ACTIVE : renew membership
        EXPIRED --> [*] : deregister
    }
```

```mermaid
stateDiagram-v2
    direction LR
    state "Reservation" as R {
        [*] --> PENDING : reserve()
        PENDING --> READY : copy returned & held
        READY --> FULFILLED : reserver collects
        PENDING --> CANCELLED : member cancels
        READY --> EXPIRED : 48h hold lapses
        FULFILLED --> [*]
        CANCELLED --> [*]
        EXPIRED --> [*]
    }
```
