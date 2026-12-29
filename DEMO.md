# Can we send this proposal?

A fictional fund wants a reliable way to combine monthly grant reports. Sample Studio has drafted an answer. Your job is to decide whether the package is ready to leave the building.

Everything in the exercise is invented. No accounts, cloud services, model calls or buyer contact are required.

## Start from an empty workspace

Use a fresh clone with Node 24 and Bun. Leave `DATABASE_URL` unset. Keep this exercise separate from any real company database.

```sh
bun install --frozen-lockfile
bun run db:seed
bun run dev
```

Open [Pursuit Board](http://127.0.0.1:3000/pursuits). The seed only adds the example when the local database has no organization. If an entity already exists, use a fresh clone in a separate directory. Stop the app before running database scripts.

## Review the package

1. Open **Community grant reporting pilot (demo)**. The notice asks for a duplicate check, an independent staff handoff and a reconciliation report. Return to the board and click **Response Workspace**.
2. In **Compliance Matrix**, check the coverage. It starts at **1 of 2**. The duplicate check is addressed. The handoff still needs review.
3. In **Drafts**, read **Monthly refresh**. Find the part where a staff member independently refreshes a new month and compares the totals with the original spreadsheet.
4. Return to **Compliance Matrix**. Set the second row to **Addressed**, add a note about the independent refresh and click **Save**. Reload the page to check that the note and **2 of 2** persist.
5. Open **Export**. All mandatory rows are covered. The draft still awaits approval and **Attachments** shows a missing sample reconciliation report. Download the proposal DOCX and matrix XLSX to inspect the working copies locally.

**Decision — hold the submission.** Ask the project lead for an example report and have a reviewer approve the draft. The coverage count answers one question about the package. It cannot establish readiness on its own.

## Engineering case study

An interrupted setup used to leave the organization in the database even if creating the rest of the example failed. The next attempt would see that organization and skip setup.

The example now creates the organization, opportunity, pursuit, draft, requirements and attachment in a single database transaction. A failure at the attachment step rolls back the earlier writes. The [regression test](tests/demo.test.js) deliberately rejects that final insert in an isolated embedded database, lifts the restriction, retries and runs the seed again. It checks for one pursuit with the expected linked requirements and outstanding attachment.

```sh
bun test tests/demo.test.js
```

This exercise demonstrates recoverable setup and proposal review. It makes no claim about contract awards, client results or time saved.
