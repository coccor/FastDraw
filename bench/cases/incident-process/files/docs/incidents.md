# Incident response

**Roles:** Klaxon (our alerting system), the primary on-call, the team lead of the service's team, the incident commander (IC, a weekly rotation), the scribe (named by the IC), and the reliability-council.

1. An alert fires. **Klaxon** pages the **primary on-call**.
2. The primary has 4 minutes to acknowledge. If they do not, Klaxon pages the **team lead**, who either takes it or hands it to someone on the team. There is no secondary on-call.
3. The engineer who has it triages and sets a severity:
   - **SEV3** (one feature degraded, a workaround exists): they open a ticket in the **TRIAGE-B** queue and fix it in working hours. No incident is declared and there is no IC.
   - **SEV1** or **SEV2**: they declare an incident in the `#inc` channel.
4. On a declared incident the **IC** takes command: they run the call, assign work, and decide when it is resolved. The IC names a **scribe**, who keeps the timeline and posts on the status page every 20 minutes until it is resolved.
5. After a SEV1 or SEV2 is resolved, the engineer who fixed it writes the postmortem within 3 business days. The **reliability-council** reviews it at its Thursday meeting and owns the follow-up actions.
