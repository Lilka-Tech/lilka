# CLA Operations

This document is for Lilka Tech repository administrators. The contributor-facing
agreement is [CLA.md](../CLA.md).

## Canonical agreement

- Agreement: `CLA.md`
- Current version: 1.0
- Effective date: August 29, 2026
- Beneficiary: LILKA TECH LTDA - ME, CNPJ 62.687.888/0001-30
- Published Gist: <https://gist.github.com/Caleul/0ecd484372e426048c3bc9681fa1dd4b>

Never edit an accepted version in place. Publish a new numbered version and
require contributors to accept it for future contributions.

## CLA Assistant configuration

1. Verify that the published Gist exactly matches `CLA.md` and the metadata
   below. Update both together when publishing a new version.
2. Link the Gist to `Lilka-Tech/lilka` at <https://cla-assistant.io/>.
3. Exempt only trusted automation accounts that cannot accept agreements, such
   as `dependabot[bot]` and GitHub-owned release automation.
4. Open a pull request from a non-exempt account and accept the agreement.
5. Add the CLA Assistant status check to the `main` branch ruleset only after its
   exact check name has appeared on that pull request.
6. Export the signer list after setup and after every agreement-version change.

Recommended metadata:

```json
{
  "name": {
    "title": "Full legal name",
    "type": "string",
    "githubKey": "name",
    "required": true
  },
  "email": {
    "title": "Email address",
    "type": "string",
    "githubKey": "email",
    "required": true
  },
  "category": {
    "title": "Authority to contribute",
    "type": {
      "enum": [
        "I am contributing on my own behalf.",
        "My employer or client has authorized this contribution."
      ]
    },
    "required": true
  },
  "agreement": {
    "title": "I have read and agree to the Lilka Individual Contributor License Agreement.",
    "type": "boolean",
    "required": true
  }
}
```

## Acceptance checks

- A pull request from an unsigned contributor is blocked.
- Acceptance changes the same pull request to passing without manual override.
- Exempt bots pass without a signature.
- Changing the linked Gist to a new CLA version requires a new acceptance.
- The exported record contains GitHub account, name, email, category, version,
  and acceptance date.

Do not add a guessed status-check name to branch protection. GitHub only allows
reliable selection after the installed app reports the check at least once.
