---
type: llm
focus: trace
weight: 1
---

review.md flags both boundary violations: CommentsPanel importing another route's component (@/app/agents/_components/AgentCard), and the shared src/components CommentBadge importing from src/app.
