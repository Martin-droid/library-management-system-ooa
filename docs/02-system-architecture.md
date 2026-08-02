# 2. System Architecture Design

## 2.1 Architectural Style

The LMS uses a **layered (n-tier) architecture** with a **domain-centric core**.

Why this style:

- Circulation is **rule-heavy but not throughput-heavy** — the value sits in the domain
  rules (eligibility, fines, reservation priority), so those rules get their own layer
  that no UI or database concern is allowed to leak into.
- The rules must be **testable without a database or a browser**. A pure domain layer
  can be unit-tested in milliseconds.
- The team is small and the deployment is a single library branch — microservices would
  add distribution cost with no benefit at this scale.

**Dependency rule:** dependencies point *inward only*. The Domain layer knows nothing
about the Application layer, which knows nothing about the Presentation or Infrastructure
layers. Outer layers depend on inner ones through interfaces (Dependency Inversion), so
the persistence technology can be swapped without touching a business rule.

## 2.2 Layers and Responsibilities

| Layer | Responsibility | Must **not** contain |
|---|---|---|
| **Presentation** | Render screens, capture input, format output. Web UI for members, desk console for librarians, admin dashboard. | Business rules, SQL |
| **Application (Service)** | Orchestrate use cases end-to-end. One method per use case. Transaction boundaries, authorisation checks, coordination between domain objects. | Domain invariants, SQL |
| **Domain** | Entities, value objects, state machines, business rules and invariants. The heart of the system. | Any framework, I/O, persistence |
| **Data Access (Repository)** | Translate between domain objects and stored rows. One repository per aggregate. | Business rules |
| **Infrastructure** | Database, email/SMS gateway, payment gateway, scheduler, logging. | Business rules |
| **Cross-cutting** | Authentication, authorisation, audit logging, validation, error handling. Applied as decorators/middleware around the Application layer. | — |

## 2.3 High-Level Architecture Diagram

```mermaid
flowchart TD
    subgraph PRES["🖥️  Presentation Layer"]
        direction LR
        MW["Member Web Portal<br/><i>search, reserve, my loans</i>"]
        LC["Librarian Desk Console<br/><i>issue, return, register</i>"]
        AD["Admin Dashboard<br/><i>catalogue, reports, config</i>"]
    end

    subgraph APP["⚙️  Application / Service Layer"]
        direction LR
        CS["CirculationService<br/><i>issue · return · renew</i>"]
        CAT["CatalogueService<br/><i>search · add · withdraw</i>"]
        MS["MembershipService<br/><i>register · suspend</i>"]
        FS["FineService<br/><i>assess · pay</i>"]
        RS["ReservationService<br/><i>reserve · fulfil</i>"]
        RPT["ReportingService"]
    end

    subgraph DOM["🧠  Domain Layer — business rules & invariants"]
        direction LR
        E1["Book · BookCopy"]
        E2["Member · Membership"]
        E3["Loan · Reservation · Fine"]
        E4["Policy objects<br/><i>LoanPolicy · FinePolicy</i>"]
    end

    subgraph DAL["🗄️  Data Access Layer — repository interfaces"]
        direction LR
        R1["BookRepository"]
        R2["MemberRepository"]
        R3["LoanRepository"]
        R4["ReservationRepository"]
        R5["FineRepository"]
    end

    subgraph INF["🔌  Infrastructure Layer"]
        direction LR
        DB[("Relational DB<br/>PostgreSQL")]
        SI[("Search Index")]
        NG["Notification Gateway<br/><i>email / SMS</i>"]
        PG["Payment Gateway"]
        SCH["Scheduler<br/><i>nightly overdue sweep</i>"]
    end

    XC["🔐 Cross-cutting: AuthN/AuthZ · Audit Log · Validation · Error Handling"]

    PRES -->|"DTOs over REST/JSON"| APP
    APP -->|"invokes rules on"| DOM
    APP -->|"depends on interfaces"| DAL
    DAL -->|"implemented by"| INF
    APP -.->|"notify / charge"| INF
    SCH -.->|"triggers UC-16"| APP
    XC -.-|"wraps"| APP

    style DOM fill:#e8f4ea,stroke:#2e7d32,stroke-width:2px
    style APP fill:#e7f0fb,stroke:#1565c0,stroke-width:2px
    style PRES fill:#fdf3e3,stroke:#ef6c00,stroke-width:2px
    style DAL fill:#f3e9f7,stroke:#6a1b9a,stroke-width:2px
    style INF fill:#f0f0f0,stroke:#555,stroke-width:2px
    style XC fill:#fdecec,stroke:#c62828,stroke-dasharray:4 3
```

## 2.4 Component Interaction — "Issue Book" traced through the layers

```mermaid
flowchart LR
    A["Librarian scans<br/>card + barcode"] --> B["Desk Console<br/><i>Presentation</i>"]
    B -->|"POST /loans<br/>{memberId, barcode}"| C["CirculationService<br/><i>Application</i>"]
    C --> D["MemberRepository<br/>BookRepository<br/><i>Data Access</i>"]
    D --> E[("PostgreSQL<br/><i>Infrastructure</i>")]
    E --> D
    D -->|"Member, BookCopy"| C
    C --> F["member.canBorrow()<br/>copy.issueTo()<br/>LoanPolicy.dueDate()<br/><i>Domain</i>"]
    F -->|"Loan object<br/>or rule violation"| C
    C --> G["LoanRepository.save()"]
    G --> E
    C -->|"LoanReceiptDTO"| B
    B --> H["Receipt printed ·<br/>book handed over"]

    style F fill:#e8f4ea,stroke:#2e7d32,stroke-width:2px
    style C fill:#e7f0fb,stroke:#1565c0,stroke-width:2px
```

## 2.5 Deployment View

```mermaid
flowchart TB
    subgraph CLIENT["Client tier"]
        BR["Member browser"]
        WS["Librarian workstation<br/>+ barcode scanner"]
    end

    subgraph APPTIER["Application tier — library server"]
        WEB["Web / API server<br/><i>Node.js</i>"]
        WORKER["Background worker<br/><i>overdue sweep, notices</i>"]
    end

    subgraph DATATIER["Data tier"]
        PG[("PostgreSQL<br/>primary")]
        RP[("Read replica /<br/>search index")]
    end

    subgraph EXT["External services"]
        MAIL["Email / SMS provider"]
        PAY["Payment provider"]
    end

    BR -->|HTTPS| WEB
    WS -->|HTTPS on LAN| WEB
    WEB --> PG
    WEB --> RP
    WORKER --> PG
    WORKER --> MAIL
    WEB --> PAY
    PG -.replicates.-> RP
```

## 2.6 Key Design Decisions

| # | Decision | Rationale | Trade-off accepted |
|---|---|---|---|
| D1 | Layered monolith, not microservices | One branch, small team; circulation rules are highly cohesive and would only be split by force. | Must re-architect if the library scales to many branches. |
| D2 | Separate `Book` (title) from `BookCopy` (physical item) | Loans attach to a *physical* item, searches attach to a *title*. Merging them makes "3 copies of one title" unrepresentable. | One extra table/class. |
| D3 | Repository interfaces owned by the Domain, implemented in Infrastructure | Keeps the dependency rule intact; lets tests use an in-memory repository. | Slight indirection. |
| D4 | Lending rules (period, cap, fine rate) live in `Policy` objects loaded from config | BR-01…BR-05 change by library policy, not by code release (NFR maintainability). | Rules aren't visible in a single class. |
| D5 | Notifications are fire-and-forget through a queue | A failing email gateway must never roll back a completed return (UC-09, flow 7a). | Notices can be delayed. |
| D6 | Append-only audit table for every state change | BR-08 / auditability NFR; disputes are resolvable. | Extra write per transaction. |
