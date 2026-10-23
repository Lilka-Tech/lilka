# Conversation linked-task projection and D03 independent regression

`ConversationLinkedTaskService.ensureLinkedTask` now reads 200-row keyset pages containing only id, createdAt, a 59-codepoint normalized input prefix, and a SQL prefix-match boolean. Task outputs, attachments and step execution JSON never enter this read. Matching precedence remains exact task title, prefix, nearest recent task, latest task. The cursor uses createdAt plus id to traverse equal timestamps. Date comparison uses the SQLite driver's normal hydration rather than interpreting raw UTC strings as local time. SQLite trimming explicitly includes JavaScript whitespace.

Executed H01 regression (`conversation-linked-task.test.ts`): 1 pass, 7 assertions, 776 ms; artifacts `lilka-quality-v7IKQT/artifacts`. SQLite fixture includes 201 tasks with 64 KiB outputs, another task with 1 MiB input/4 MiB output, equal timestamp pagination, Unicode trimming, exact-before-prefix precedence, truncation-boundary spaces, and near-time precedence over a later task.

Executed independent D03 regression plus the preceding linked-task fixture: 4 pass, 38 assertions, 862 ms; artifacts `lilka-quality-5QwprV/artifacts`. Added cases verify revision initialization is retriable before source tables exist, a warm filesystem revision cannot bypass revoked source review (direct or bootstrap page review), and malformed source bindings fail closed. These passed against the root task's corrected guard and ready WeakSet sources.

No packaged application was launched for these component checks. The root task owns the final global typecheck and packaged acceptance.
