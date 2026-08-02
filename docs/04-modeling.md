# 4. Data, Functional and Behavioural Modelling

Three complementary views of the same system:

| Model | Question it answers | Notation used |
|---|---|---|
| **Data model** | What information does the system remember? | ER diagram + schema table |
| **Functional model** | What does the system *do* with that information? | Data-flow diagram + process specs |
| **Behavioural model** | How does the system respond over time? | State/event tables + activity diagram |

---

## 4.1 Data Model

### Entity–Relationship Diagram

```mermaid
erDiagram
    MEMBER ||--o{ LOAN : "places"
    MEMBER ||--o{ RESERVATION : "makes"
    MEMBER ||--o{ FINE : "owes"
    MEMBER }o--|| MEMBERSHIP_TYPE : "holds"

    BOOK ||--|{ BOOK_COPY : "is realised as"
    BOOK ||--o{ RESERVATION : "is queued for"
    BOOK }o--o{ AUTHOR : "written by"
    BOOK }o--|| GENRE : "classified as"

    BOOK_COPY ||--o{ LOAN : "is lent in"
    LOAN ||--o| FINE : "may generate"

    STAFF ||--o{ LOAN : "processes"
    STAFF ||--o{ AUDIT_LOG : "acts in"

    MEMBER {
        string member_id PK
        string first_name
        string last_name
        string email UK
        string phone
        string membership_type FK
        date   join_date
        date   expiry_date
        string status "ACTIVE|SUSPENDED|EXPIRED"
        int    active_loan_count
        decimal outstanding_fines
    }

    MEMBERSHIP_TYPE {
        string type_code PK "STANDARD|PREMIUM|STAFF"
        int    loan_limit
        int    loan_period_days
        int    max_renewals
    }

    BOOK {
        string isbn PK
        string title
        string publisher
        int    publication_year
        string genre_id FK
        decimal replacement_cost
        text   summary
    }

    AUTHOR {
        string author_id PK
        string name
    }

    GENRE {
        string genre_id PK
        string name
    }

    BOOK_COPY {
        string barcode PK
        string isbn FK
        string status "AVAILABLE|ISSUED|RESERVED|WITHDRAWN"
        string condition "NEW|GOOD|WORN|DAMAGED"
        date   acquired_on
        string shelf_location
    }

    LOAN {
        string loan_id PK
        string barcode FK
        string member_id FK
        string issued_by FK
        date   issue_date
        date   due_date
        date   return_date "nullable"
        string status "ACTIVE|OVERDUE|CLOSED"
        int    renewal_count
    }

    RESERVATION {
        string reservation_id PK
        string isbn FK
        string member_id FK
        datetime placed_on
        datetime expires_on
        int    queue_position
        string status "PENDING|READY|FULFILLED|CANCELLED|EXPIRED"
    }

    FINE {
        string fine_id PK
        string member_id FK
        string loan_id FK "nullable"
        decimal amount
        string reason "OVERDUE|DAMAGE|LOSS"
        date   assessed_on
        boolean paid
        date   paid_on
    }

    STAFF {
        string staff_id PK
        string first_name
        string last_name
        string email UK
        string role "LIBRARIAN|ADMINISTRATOR"
        string password_hash
    }

    AUDIT_LOG {
        string log_id PK
        string entity_type
        string entity_id
        string action
        string actor_id FK
        datetime occurred_at
        json   before_after
    }
```

### Notes on the data design

- **`BOOK` vs `BOOK_COPY`** — the single most important modelling choice (decision D2).
  A loan references a **barcode**, never an ISBN, because the library lends *this copy*.
- **`AUTHOR` is many-to-many** — an anthology has several authors and an author has
  several books, so a `BOOK_AUTHOR` junction table resolves the relationship physically.
- **Derived-but-stored attributes** — `member.active_loan_count` and
  `member.outstanding_fines` are derivable from `LOAN` and `FINE`, but are stored because
  BR-01 and BR-04 are checked on *every* issue and a live aggregate would be the hot path.
  They are maintained transactionally with the rows they summarise.
- **`FINE.loan_id` is nullable** — a damage or loss fine may be raised without a loan.
- **`AUDIT_LOG` is append-only** — satisfies BR-08.

### Key integrity constraints

| Constraint | Enforcement |
|---|---|
| A copy has at most one open loan | Partial unique index on `LOAN(barcode) WHERE return_date IS NULL` |
| `due_date > issue_date` | CHECK constraint |
| `return_date >= issue_date` when present | CHECK constraint |
| A member cannot exceed their tier's loan limit | Application-layer rule (BR-01) + nightly reconciliation |
| One pending reservation per member per title | Unique index on `(isbn, member_id) WHERE status = 'PENDING'` |
| `book_copy.status = 'WITHDRAWN'` blocks issue | Domain guard in `BookCopy.issue()` (BR-07) |

---

## 4.2 Functional Model

### Context diagram (DFD level 0)

```mermaid
flowchart LR
    M(["Member"])
    L(["Librarian"])
    A(["Administrator"])
    N(["Notification Service"])
    P(["Payment Gateway"])

    SYS(("Library<br/>Management<br/>System"))

    M -->|"search query, reservation request,<br/>renewal request, fine payment"| SYS
    SYS -->|"search results, loan status,<br/>due-date reminders, receipts"| M

    L -->|"member card scan, barcode scan,<br/>registration details"| SYS
    SYS -->|"loan receipt, return receipt,<br/>eligibility warnings"| L

    A -->|"new titles, copies, policy config,<br/>report requests"| SYS
    SYS -->|"reports, catalogue confirmations"| A

    SYS -->|"overdue notices,<br/>reservation-ready alerts"| N
    SYS -->|"payment authorisation request"| P
    P -->|"payment confirmation"| SYS

    style SYS fill:#e7f0fb,stroke:#1565c0,stroke-width:3px
```

### Level-1 data-flow diagram

```mermaid
flowchart TB
    M(["Member"])
    L(["Librarian"])
    A(["Administrator"])
    N(["Notification Service"])

    P1["1.0<br/>Search<br/>Catalogue"]
    P2["2.0<br/>Manage<br/>Membership"]
    P3["3.0<br/>Issue<br/>Book"]
    P4["4.0<br/>Return<br/>Book"]
    P5["5.0<br/>Manage<br/>Reservations"]
    P6["6.0<br/>Assess &<br/>Collect Fines"]
    P7["7.0<br/>Generate<br/>Reports"]

    D1[("D1  Book / BookCopy")]
    D2[("D2  Member")]
    D3[("D3  Loan")]
    D4[("D4  Reservation")]
    D5[("D5  Fine")]
    D6[("D6  Audit Log")]

    M -->|query| P1
    P1 -->|read titles + availability| D1
    P1 -->|result set| M

    L -->|member details| P2
    P2 <-->|member record| D2

    L -->|memberId + barcode| P3
    P3 -->|read eligibility| D2
    P3 -->|read + set status ISSUED| D1
    P3 -->|create loan| D3
    P3 -->|read queue| D4
    P3 -->|write event| D6
    P3 -->|loan receipt| L

    L -->|barcode| P4
    P4 -->|close loan| D3
    P4 -->|set status AVAILABLE / RESERVED| D1
    P4 -->|decrement loan count| D2
    P4 -->|lateness| P6
    P4 -->|check queue| D4
    P4 -->|write event| D6
    P4 -->|return receipt| L

    M -->|reserve / cancel| P5
    P5 <-->|reservation record| D4
    P5 -->|alert request| N

    P6 -->|create fine| D5
    P6 -->|update balance| D2
    M -->|payment| P6
    P6 -->|receipt| M

    A -->|report request| P7
    D3 --> P7
    D1 --> P7
    D5 --> P7
    P7 -->|report| A

    style P3 fill:#e8f4ea,stroke:#2e7d32,stroke-width:2px
    style P4 fill:#e8f4ea,stroke:#2e7d32,stroke-width:2px
```

### Process specifications (mini-specs)

**Process 3.0 — Issue Book**

```
INPUT   : memberId, barcode, actingStaffId
READS   : D2 Member, D1 BookCopy, D4 Reservation
WRITES  : D3 Loan (create), D1 BookCopy (status), D2 Member (count), D6 Audit

PROCESS :
    member ← D2.find(memberId)                         ; error if absent
    copy   ← D1.findCopy(barcode)                      ; error if absent
    REJECT IF member.status ≠ ACTIVE                   ; BR-07 membership
    REJECT IF member.activeLoanCount ≥ limit(tier)     ; BR-01
    REJECT IF member.outstandingFines ≥ 500            ; BR-04
    REJECT IF copy.status ≠ AVAILABLE                  ; BR-07
    REJECT IF copy is RESERVED for a different member
    dueDate ← today + loanPeriod(member.tier)          ; BR-02
    loan    ← new Loan(copy, member, today, dueDate)
    copy.status ← ISSUED
    member.activeLoanCount ← member.activeLoanCount + 1
    audit("ISSUE", copy, member, actingStaffId)
OUTPUT  : LoanReceipt{loanId, title, dueDate}  |  Rejection{reason}
```

**Process 4.0 — Return Book**

```
INPUT   : barcode, actingStaffId, condition
READS   : D3 Loan, D1 BookCopy, D4 Reservation
WRITES  : D3 Loan (close), D1 BookCopy (status), D2 Member, D5 Fine, D6 Audit

PROCESS :
    loan ← D3.findOpenLoan(barcode)                    ; flag if absent
    loan.returnDate ← today
    loan.status     ← CLOSED
    daysLate ← MAX(0, today − loan.dueDate)
    IF daysLate > 0 THEN
        amount ← MIN(daysLate × 10, book.replacementCost)   ; BR-03
        D5.create(Fine(member, loan, amount, "OVERDUE"))
        member.outstandingFines ← member.outstandingFines + amount
    member.activeLoanCount ← member.activeLoanCount − 1
    IF condition = DAMAGED THEN
        copy.status ← WITHDRAWN ; raise damage fine
    ELSE IF D4.hasPendingFor(loan.copy.book) THEN
        copy.status ← RESERVED ; hold 48h ; enqueue notification   ; BR-06
    ELSE
        copy.status ← AVAILABLE
    audit("RETURN", copy, member, actingStaffId)
OUTPUT  : ReturnReceipt{title, daysLate, fineCharged}
```

**Process 6.0 — Assess & Collect Fines**

```
ASSESS  : triggered by process 4.0 with a late loan
          amount ← MIN(daysLate × dailyRate, replacementCost)
COLLECT : INPUT payment{memberId, amount, method}
          apply payment oldest-fine-first
          IF member.outstandingFines < 500 AND member.status = SUSPENDED
              THEN member.status ← ACTIVE                ; BR-04 released
OUTPUT  : PaymentReceipt{amountPaid, remainingBalance}
```

### Functional decomposition

```mermaid
flowchart TD
    ROOT["Library Management System"]
    ROOT --> F1["Catalogue Management"]
    ROOT --> F2["Membership Management"]
    ROOT --> F3["Circulation"]
    ROOT --> F4["Financial"]
    ROOT --> F5["Reporting & Admin"]

    F1 --> F11["Search titles"]
    F1 --> F12["Add / edit title"]
    F1 --> F13["Add / withdraw copy"]

    F2 --> F21["Register member"]
    F2 --> F22["Update details"]
    F2 --> F23["Suspend / reinstate"]

    F3 --> F31["Issue book"]
    F3 --> F32["Return book"]
    F3 --> F33["Renew loan"]
    F3 --> F34["Reserve / cancel"]
    F3 --> F35["Overdue sweep"]

    F4 --> F41["Assess fine"]
    F4 --> F42["Collect payment"]
    F4 --> F43["Waive fine"]

    F5 --> F51["Overdue report"]
    F5 --> F52["Popularity report"]
    F5 --> F53["Member activity report"]
    F5 --> F54["Configure policies"]
```

---

## 4.3 Behavioural Model

The behavioural model describes **how the system reacts to events over time**. The state
diagrams in [§3.6](03-object-oriented-analysis.md#36-state-diagram--the-book-copy-lifecycle)
give the object lifecycles; this section adds the **event/response table** and an
**activity diagram** for the circulation workflow.

### Event–response table

| # | Event | Source | Type | System response | State change |
|---|---|---|---|---|---|
| E1 | Book presented for borrowing | Librarian | External | Validate eligibility & availability, create loan, print receipt | Copy `AVAILABLE → ISSUED`; Loan `→ ACTIVE` |
| E2 | Book handed back | Librarian | External | Close loan, assess fine, re-shelve or hold | Copy `ISSUED → AVAILABLE/RESERVED`; Loan `→ CLOSED` |
| E3 | Renewal requested | Member | External | Check renewal count & queue, extend due date | Loan `dueDate` extended, `renewalCount++` |
| E4 | Reservation placed | Member | External | Append to queue, confirm position | Reservation `→ PENDING` |
| E5 | Due date passes | Clock | Temporal | Mark loan overdue, queue reminder | Loan `ACTIVE → OVERDUE` |
| E6 | Nightly 00:05 sweep | Clock | Temporal | Recompute overdue set, dispatch notices, accrue fines | Fines created/updated |
| E7 | 48-hour hold lapses | Clock | Temporal | Expire reservation, promote next in queue | Reservation `READY → EXPIRED`; Copy `RESERVED → AVAILABLE` |
| E8 | Fine paid | Member | External | Record payment, reduce balance, lift block if cleared | Fine `→ PAID`; Member may go `SUSPENDED → ACTIVE` |
| E9 | Outstanding fines reach 500 | System | Internal | Block borrowing | Member `ACTIVE → SUSPENDED` |
| E10 | Copy reported lost/damaged | Librarian | External | Raise replacement fine, retire copy | Copy `→ WITHDRAWN` |
| E11 | Membership expiry date reached | Clock | Temporal | Deactivate borrowing rights, notify member | Member `ACTIVE → EXPIRED` |

### Activity diagram — end-to-end circulation

```mermaid
flowchart TD
    START([Member arrives at desk]) --> SCAN["Scan membership card"]
    SCAN --> AUTH{"Member found<br/>and ACTIVE?"}
    AUTH -->|No| REJ1["Reject: suspended /<br/>expired / unknown"] --> END1([End])
    AUTH -->|Yes| CAP{"activeLoans <<br/>tier limit?"}
    CAP -->|No| REJ2["Reject: loan limit reached"] --> END1
    CAP -->|Yes| FINE{"outstandingFines<br/>< 500?"}
    FINE -->|No| PAYQ{"Pay now?"}
    PAYQ -->|No| REJ3["Reject: settle fines first"] --> END1
    PAYQ -->|Yes| PAY["Collect payment<br/>process 6.0"] --> BAR
    FINE -->|Yes| BAR["Scan copy barcode"]

    BAR --> AVAIL{"Copy status<br/>AVAILABLE?"}
    AVAIL -->|No| ALT{"Another copy<br/>available?"}
    ALT -->|Yes| BAR
    ALT -->|No| RESQ{"Place reservation?"}
    RESQ -->|Yes| MKRES["Create reservation<br/>PENDING"] --> END2([End])
    RESQ -->|No| END2

    AVAIL -->|Yes| DUE["Compute dueDate<br/>= today + tier period"]
    DUE --> MKLOAN["Create Loan (ACTIVE)<br/>Copy → ISSUED<br/>activeLoanCount++"]
    MKLOAN --> AUDIT1["Write audit entry"]
    AUDIT1 --> RECEIPT["Print loan receipt"]
    RECEIPT --> LOANOUT([Book issued])

    LOANOUT -.->|"time passes"| DUECHK{"Returned by<br/>due date?"}
    DUECHK -->|No| OVERDUE["Loan → OVERDUE<br/>notice sent nightly"] --> RET
    DUECHK -->|Yes| RET["Copy returned at desk"]

    RET --> CLOSE["Close loan<br/>returnDate = today"]
    CLOSE --> LATE{"daysLate > 0?"}
    LATE -->|Yes| MKFINE["Fine = min(daysLate × 10,<br/>replacementCost)<br/>add to balance"] --> COND
    LATE -->|No| COND{"Condition<br/>acceptable?"}
    COND -->|No| WD["Copy → WITHDRAWN<br/>+ damage fine"] --> AUDIT2
    COND -->|Yes| QUEUE{"Reservation<br/>pending?"}
    QUEUE -->|Yes| HOLD["Copy → RESERVED<br/>48h hold<br/>notify next reserver"] --> AUDIT2
    QUEUE -->|No| SHELF["Copy → AVAILABLE<br/>re-shelve"] --> AUDIT2
    AUDIT2["Write audit entry"] --> RREC["Print return receipt"] --> END3([End])

    style MKLOAN fill:#e8f4ea,stroke:#2e7d32
    style CLOSE fill:#e8f4ea,stroke:#2e7d32
    style REJ1 fill:#fdecec,stroke:#c62828
    style REJ2 fill:#fdecec,stroke:#c62828
    style REJ3 fill:#fdecec,stroke:#c62828
```

### Model traceability

Every use case in §1.4 lands in all three models — this is the check that the analysis is
complete and consistent:

| Use case | Data model touchpoints | Functional process | Behavioural trigger |
|---|---|---|---|
| UC-01 Search | D1 Book, BookCopy | 1.0 | Member query event |
| UC-05 Register Member | D2 Member | 2.0 | Registration event |
| UC-08 Issue Book | D1, D2, D3, D4, D6 | 3.0 | E1 |
| UC-09 Return Book | D1, D2, D3, D4, D5, D6 | 4.0 | E2 |
| UC-10 Renew Loan | D3, D4 | 3.0 (variant) | E3 |
| UC-11 Reserve Title | D4 | 5.0 | E4 |
| UC-13 Pay Fine | D5, D2 | 6.0 | E8 |
| UC-14 Generate Report | D1, D3, D5 | 7.0 | Admin request |
| UC-16 Overdue Notices | D3, D5, D2 | 4.0/6.0 | E5, E6 |
