# Tasks

Keep open tasks in this folder. When a task is complete, move its file to the [archive](archive/) and keep the same filename.

## File names

Use `NNN-short-description.md`, for example `001-public-demo-usage-limits.md`. Write the description in lowercase and separate words with hyphens.

Assign the next number in sequence. Include open and archived tasks when choosing the number.

## File contents

### Epic

The Product Owner (PO) writes this section first. Describe who needs the work, what they need, and why it matters. Include acceptance criteria that define when the work is complete.

### Design document

The developer or tech lead documents the technical design after the epic. Explain how the design meets the acceptance criteria. Cover the topics that apply to the epic.

- **Architecture and diagrams.** Show the components involved, what each one owns, and how requests and data flow between them. Use diagrams for architecture, request sequences, or data relationships as needed.
- **Database design.** Describe schemas, relationships, constraints, and indexes. Explain how migrations and backfills will handle existing data.
- **API specifications.** Define endpoints, request and response schemas, authentication and authorization, status codes, and error responses. Cover changes to events or other service contracts where applicable.
- **Technical decisions.** Record the chosen approach, why it was chosen, and any trade-offs. Describe how the design handles retries, concurrency, and failures where relevant.
- **Verification and rollout.** Describe how to test the design and how to deploy, monitor, and roll back the change where applicable.

### Tasks

The developer or tech lead breaks the design into implementation tasks. Under each task heading, state what to do and how to verify it.

Use `<epic-number>-<serial-number>` for each task heading under `## Tasks`. Start the serial number at `1` for each epic. For epic `001`, the first two headings are `### 001-1` and `### 001-2`.
