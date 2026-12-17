# Synko Sample Task Import

## Backlog
- [ ] Add saved custom filter views [low]
- [ ] Support file attachments via Convex File Storage [medium] (due: 2027-01-15)
- [ ] Add OAuth 2.1 remote MCP connector [low]

## Todo
- [ ] Implement task comments and agent handoff threads [high] (due: 2026-12-24)
  - [ ] Add taskComments table and indexes in Convex schema
  - [ ] Expose add_task_comment MCP tool
  - [ ] Render comment thread in Task Detail drawer
- [ ] Link technical spec documents directly to tasks [high] (due: 2026-12-26)
- [ ] Add project labels and board filter chips [medium] (due: 2026-12-29)

## In Progress
- [ ] Harden MCP rate limiting and audit log filters [urgent] (due: 2026-12-20)
  - [ ] Add 429 retry-after verification test
- [ ] Connect production GitHub App webhooks [high] (due: 2026-12-22)

## In Review
- [ ] Polish Linear-style Kanban lanes and Light Mode contrast [medium] (due: 2026-12-18)
- [ ] Verify bulk CSV, Markdown, and JSON task import [high] (due: 2026-12-19)

## Done
- [x] Set up Convex Auth v2 username and password sign-in [high]
- [x] Ship 15-tool stateless Streamable HTTP MCP server [urgent]
- [x] Build Markdown docs editor with line-by-line version diff [medium]

## Cancelled
- [ ] Build custom Jira-style workflow state builder [low]
