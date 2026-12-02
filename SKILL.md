---
project: OrgForge (Multi-Tenant SaaS Starter)
track: full-stack
level: intermediate
started: 2026-12-02
shipped:
repo:
live:
---

# 1. What this project is
<Two sentences: to a non-technical friend, then to an engineer.>

# 2. Problem it solves
<Why would anyone run this?>

# 3. Architecture
<Paste the diagram from docs/02-architecture.md once it matches reality.>

# 4. Key decisions and trade-offs
| Decision | Options I considered | What I chose | Why | What I gave up |
|---|---|---|---|---|

# 5. Skills demonstrated
- [ ] Multi-tenant architecture and data isolation. evidence:
- [ ] Role-based access control design. evidence:
- [ ] Payment gateway integration and webhook security. evidence:
- [ ] Idempotency and exactly-once handling of retried events. evidence:
- [ ] Feature flagging and usage metering. evidence:
- [ ] TypeScript end-to-end type safety with Prisma. evidence:
- [ ] CI pipeline (lint, typecheck, test, deploy). evidence:

# 6. Numbers I measured
| Metric | Before | After | How I measured it |
|---|---|---|---|

# 7. Things that broke and how I fixed them
1. Symptom:
   Cause:
   Fix:
   Lesson:

# 8. What I would do differently at 100x scale
-
-
-

# 9. Interview answers I have rehearsed
Q: A payment webhook is delivered three times. What happens, and why is the user charged once?
A:

Q: How do you guarantee a user in Org A can never read Org B's rows? Show me the code path.
A:

Q: A customer downgrades mid-cycle. Walk me through every record that changes.
A:

# 10. Honest limitations
<Test-mode payments only, no tax/invoicing, etc.>

# 11. How to run it
```bash
git clone <repo> && cd <repo>
cp .env.example .env
docker compose up --build
# open http://localhost:3000
```
Required environment variables:

# 12. Credits
- Resume Project Vault 2026 by @pratham.codes (project A2 spec)
- roadmap.sh, awesome-scalability, project-based-learning (references from the vault)
