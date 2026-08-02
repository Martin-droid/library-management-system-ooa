# Library Management System — Object-Oriented Analysis & Architectural Modelling

A checkpoint project: analyse and model a simplified Library Management System using
Object-Oriented Analysis (OOA) and architectural design, then carry the model through to
a small, executable implementation.

> Scope note: per the brief, the goal is analysis and modelling, not a full production
> system. The code in [`src/`](src/) exists to prove the model is coherent and
> implementable, not to be feature-complete software.

## Contents

| Doc | Covers |
|---|---|
| [01 — Requirement Analysis](docs/01-requirements-analysis.md) | Actors, use cases, detailed use-case specs, business rules, non-functional requirements |
| [02 — System Architecture](docs/02-system-architecture.md) | Layered architecture, component diagram, deployment view, key design decisions |
| [03 — Object-Oriented Analysis](docs/03-object-oriented-analysis.md) | Class diagram, use case diagram, sequence diagrams (Issue/Return), state diagram (Book copy lifecycle) |
| [04 — Data, Functional & Behavioural Modelling](docs/04-modeling.md) | ER diagram, data-flow diagrams, process specs, event–response table, activity diagram |
| [05 — Abstraction to Implementation](docs/05-abstraction-to-implementation.md) | Pseudocode → JavaScript traceability, sample run, design principles in evidence |

All diagrams are written in [Mermaid](https://mermaid.js.org/) and render directly on
GitHub — no external tool needed to view them.

## Executable model

```bash
npm run demo
```

Runs [`src/demo.js`](src/demo.js): a scripted walkthrough that exercises every use case
in §1, following the sequence diagrams in §3 step by step — issuing and returning books,
hitting the loan-limit and fine-block business rules, reserving a fully-issued title,
watching a returned copy get held for the reserver, running the nightly overdue sweep,
and showing that an illegal state transition (issuing a withdrawn copy) is rejected by
the domain model itself.

```
src/
├── enums.js       # Status enumerations + the BookCopy state-transition table, as data
├── dates.js       # Local-date arithmetic helpers
├── policies.js    # LoanPolicy / FinePolicy — business rules as pluggable config
├── Person.js      # Person → Member, Person → Staff → Librarian / Administrator
├── Book.js        # Book (title) and BookCopy (physical item + state machine)
├── Loan.js        # The circulation transaction
├── Fine.js        # Money owed, paid/unpaid lifecycle
├── Reservation.js # Queued request for an unavailable title
├── Catalogue.js   # Title/copy lookup and search (UC-01)
├── Library.js     # Application/service layer — one method per use case
└── demo.js        # Executable walkthrough of the whole model
```

## Requirements

Node.js ≥ 18 (ES modules, no external dependencies).
