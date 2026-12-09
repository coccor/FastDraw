# CI pipeline from a workflow file

## Request

Draw the CI pipeline in .github/workflows/release.yml.

## Questions

1. Which job does pack wait for?
   Answer: only tidy.
2. What must pass before canary deploys to staging?
   Answer: prove and walkthrough.
3. Who approves the production deploy, and after which job?
   Answer: the harbormasters team, after probe.
4. On which branches does canary run?
   Answer: main and release/*.
