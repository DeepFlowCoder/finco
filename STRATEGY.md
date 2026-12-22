# finco Strategy

## Vision

<!-- vision: derived from the maintainer's private vision of 2026-12-05; this public text is approved when it is merged -->

finco exists so that a household knows, with proof and without handing over its data, where its money is, what is due, and what is best to do first.
It turns a household's bank statements, documents and answers into a verified ledger, a plan, and proposals that show where they come from.
It acts as the household's financial advisor: it reviews the household's health and builds plans to get out of debt and to grow.
It owns one thing: the household's ledger, from debt to net worth, and the rules that decide which part of that ledger can be trusted.

### Data does not leave the household

Financial data lives only on the household's own devices, in folders that git ignores.
The repository holds code, specs, receipts and invented households for testing.
No commit, receipt, spec, pull request, prompt or agent message carries an account number, a tax ID, a bank transfer ID, an address or any personal data of the people it serves.
The automatic privacy filter is the minimum; what it cannot detect remains a human judgment.
These lines are fixed. For a case they do not name, the test is reasonable privacy for a household: protect what identifies people or exposes their transactions, and do not give up something useful over a risk that does not apply.
Toward an outside model there is exactly one exit: the advisor's envelope, with exact totals under invented labels, linked to the account that sends them, and the minimum needed to answer.
A question the person types leaves as written, including any name, merchant or amount in it; finco stops only the identifiers it recognizes, such as account and card numbers.
This exception covers only the text the person types and widens nothing the ledger sends.
Enlarging that envelope requires showing that the extra aggregate is needed for the answer.
When a model running on the household's own computer answers as well, measured on an invented household, the advisor stops sending outside what that model can handle.
Notifications from the system carry no figures, merchants or dates, and their content is read only inside the household's private network.
The aim is for the ledger and documents to be stored encrypted and opened with the device's own biometric unlock, with the key in each device's key store and never in a file, and for anything that runs on its own to stay closed after a restart until a person unlocks it. This is a target, not a guarantee finco enforces today: the ledger is currently opened without a biometric unlock, and a copy is protected by the plain export the administrator guards and by the household's own backup tool.
Opening another exit, or touching network access, permissions or a credential, is decided by a person, never by an agent.
Tests and CI run on invented households; an agent never opens the ledger, the data folder or a real statement on its own.

### One rule decides each thing, and when in doubt, no

Each money question has a single rule that decides it, its judge: reconciliation decides whether a statement is admitted, a trust judge decides whether a panel can be trusted, and a payment planner decides what is paid and when.
Screens, commands, the advisor and the local model use those judges; they do not recompute or copy their rules.
Reconciliation means a statement is admitted when its movements add up exactly to what the bank prints.
If every row was read and it differs only by cents, it is admitted marked "nearly balances", in plain view, and corrected by hand.
Reading statements is finished when every statement of the household is admitted without typing an amount; while a bank cannot be read, its reader comes before any other large work.
Each manual correction teaches the reader the shape of the error, never a value; if the same correction repeats three months in a row for a bank, it applies by itself from the next month, stays in the history and can be withdrawn, and reconciliation still decides.
Missing data is said to be missing: a gap is not a zero, and a view without data says "no data".
When in doubt the system says no and why; it does not guess a digit, a date or which source wins.
A fact is worth what its source is worth: a person's answer stays theirs, a document that confirms it is linked to it, and one that disagrees shows the difference before anything changes.
No screen, interview or advisor uses another rule to decide which source wins.

### The system proposes, people decide

The system does the analysis unprompted: it orders, prioritizes and says what is best first and why, including savings, retirement and investments.
Every proposal shows which data it comes from, what it assumes and what it could not see.
It projects the next twelve months from what the ledger knows, income, card cut-off dates, loans, fixed expenses and insurance, and answers "can we afford X in month Y?" with a yes or no for each month, with the arithmetic and assumptions one click away.
It orders payments to pay the least total interest, counting interest-free installments, minimum payments and promotions.
An exception to that order is decided by the people, and the system says how much extra interest it costs.
A "what if" simulator and a progress meter for each goal come from the same plan.
Until the people set a goal's figure, the meter uses a provisional one, marked as such with its assumption written out, and the people's figure replaces it.
The system also writes unprompted: a weekly summary, an unusual charge, a subscription whose price went up.
At year end it builds a complete package for the accountant on the household's computer; the people hand it over, the system never sends it, and whoever builds that feature tests it on an invented household.
Any act that moves money, signs, contracts, cancels or cannot be undone belongs to people; the system does not pay, invest or enter online banking.
The system acts alone only in the closed list of acts the project has expressly authorized: loading a statement and applying a category rule, each only when its judge in [`scripts/lib/cfo-actos.mjs`](scripts/lib/cfo-actos.mjs) allows it (for example, a statement that reconciles exactly and was not read by OCR, or a rule confirmed many times without correction and matching what the ledger remembers); each is recorded in the history and can be withdrawn. Being reversible and recorded does not by itself add an act to that list; widening it needs the maintainer's approval.
Every other change is shown first and applied with a confirmation that expires if the ledger changed in the meantime; deleting rows asks for a second yes.

### The people of the household

Each person sees the household's detail on their own phone and computer, with their own identity and one session per device.
A device joins by pairing inside the household's private network, with a one-time code; never through a public link.
People make everyday changes from any paired device, through the same door and according to their role.
Two people may approve a decision and the notes of a version.
What cannot be undone and what touches documents happens only on the administrator's own computer: removing accounts or debts, loading or correcting statements, reading them by OCR, and shutting down.
From a paired phone the administrator can only send a statement to the computer's inbox; incorporating it still happens on the computer.
Only the administrator, from that computer, manages people, roles, devices, restores and versions.
The exception: if the administrator cannot, another person pairs a device of their own or disconnects a lost one with a printed recovery code the administrator generated beforehand and keeps at home.
Every change is recorded: who, from which device and by which path, and it can be rolled back to an earlier point.
The record is chained, so a later deletion or edit is noticeable; rolling back is recorded as one more step and what was undone stays in view.

### Local, and only approved versions

The app runs on the administrator's computer and can be reached only inside the household's private network.
No outside service stores or processes the ledger or the documents: there is no cloud, public link or public API, and a PDF travels only inside the private network. The only exception is the optional advisor, which sends the question and the totals it consults, as described above.
A second always-on device in the household may serve the same approved version with a copy of the ledger; only the administrator's computer writes.
The household's devices run only named versions whose notes were approved, installed and rolled back with a restore point.
A version is offered to devices only after the previous published version installed it and went back, on an invented household.
A device installs a version only if it carries a signature made with a key that is not kept where the release is published: the signing key lives in the chip of the maintainer's Mac and signs with their fingerprint, once per release, and a recovery key is kept offline; whoever can publish a release can attach any file, but cannot make that signature.
A version counts as installed only after it opened the household's ledger; until then the device keeps the previous one. Going back to the previous version does not depend on the new version working: it is reachable from the app's own window when the new version does not start.
Old code does not write over a newer ledger, and the shape of the ledger is not silently moved back to an earlier one.

### The vision, the pull request and the receipt are the contract

This vision decides what gets built; within it, the maintainers decide how, and the pull request says what was chosen and why.
Before code, the maintainer approves separately only what is costly to get wrong: a new or changed judge, a data exit or a privacy rule, a change to the shape of the ledger, or anything that cannot be undone.
Specs describe how the system behaves and are updated in the same pull request that changes that behavior; they are no longer a prior permission.
Each decision is recorded in `decisions.md` in the pull request that applies it, one entry per decision, without rewriting earlier ones.
A change to a contract, to the data or to a judge leaves a receipt with the proof that was actually run; an adjustment that does not change behavior needs only its commit and green CI.
A test fails before it passes, and a new control is tested by sabotaging it in the same change.

### Scope

finco is not a bank aggregator, a cloud service, or an executor of payments or investments.
Another household can run the same code on its own devices; its data stays with it, and the code assumes no household's data.
Real data, documents and PDF crops stay in the household; what is published is code, specs, receipts and invented households.

### Aligning and resisting

A change aligns when it fits this vision or a recorded decision and keeps data in the household. Beyond that, apply the conditions that fit its kind: a change in code that decides a financial question uses an existing judge (or a new one the maintainer approved first), says what it does not know, and is tested on an invented household; a feature either removes typing work or brings a household closer to its goals by showing its arithmetic. A change with no effect on behavior, such as a typo, needs only to fit the vision.

A change must be resisted when it:

- takes an account number, tax ID, address or personal data out of the household;
- sends outside the advisor's envelope a figure, a merchant or a date from the ledger (what the person types in a question is the stated exception);
- loosens a judge without saying so;
- presents a model's query as a verdict;
- performs an act that moves money or cannot be undone;
- hands an agent what belongs to the household's administrator;
- reaches a device without an approved version;
- makes going back depend on the new version working;
- builds what neither this vision nor a recorded decision names;
- changes a judge, a data exit, the shape of the ledger or anything irreversible without the maintainer's prior approval.
