# Problem & Scope

- **Problem:** Disaster response teams lose visibility over flooded areas and must coordinate scanning and aid deliveries manually across unreliable comms and battery limits.
- **Target User:** Hackathon judges, demo presenters, and emergency-ops reviewers exploring human-in-the-loop drone coordination.
- **Success Criteria:** Live backend and standalone browser mode run identically, stay visually crisp across desktop/tablet/mobile and zoom levels, and pass all tests and parity checks.

## MVP Scope
- Boustrophedon sweep across 68 Chennai coastal zones with A* obstacle avoidance.
- Low-battery return-to-base, weather drain multipliers, and comms blackout queuing.
- Commander approve/override loop, dynamic fleet `+/-`, randomize survivors, and restart.
- Hybrid FastAPI WebSocket backend plus standalone JavaScript engine parity.

## Out of Scope (For Now)
- Real drone hardware integration or external AI/ML models.
- User accounts, authentication, or multi-mission isolation.
- Editing `docs/contract.md` without teammate PR approval.
