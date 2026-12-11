# Ember Duel — publish checklist (prepared 11 Dec 2026; NOT yet executed)

Everything below is ready to run on Diana's go-ahead. Nothing has been
published, pushed, or posted. Submission deadline: **Tue 15 Dec 2026,
12:59 WAT**.

## Current state (verified 11 Dec 2026)

- Contract live on Sepolia: `0xE22b9854Bf34D1B2aaAF70a54F56eD691e6756a8`
  (deploy tx `0x2bf91e0a215d153f022d39f0ff6f566845160b04f44dc133c19c73da2362cb5f`)
- Live smoke test passed: full VsHouse match 3–0 (see DEPLOYMENT.md)
- `frontend/config.json` points at the live contract; frontend serves and
  reads it correctly (verified locally, HTTP 200)
- Secret scan clean: no private keys outside `.env` (600, gitignored);
  `.gitignore` covers `.env`, `node_modules`, `artifacts`, `cache`, `types`,
  `deployments`, `fhevmTemp`
- README.md complete (game, confidentiality design, architecture, tests,
  judging-criteria mapping)

## Step 1 — Create the public GitHub repo (needs Diana's go-ahead)

Repo name suggestion: `ember-duel` (GitHub user Mimzy54).

```bash
cd ~/workspace/zama-ember-duel
git init -b main
git add -A
git status            # confirm .env is NOT listed
git commit -m "Ember Duel: Hidden Hand — confidential card duel on Zama FHEVM (Sepolia)"
# create the repo + push (GitHub CLI or the github connector push-files route)
gh repo create Mimzy54/ember-duel --public --source=. --push
```

Fallback if `gh` is unavailable: create the empty repo at github.com/new,
then `git remote add origin https://github.com/Mimzy54/ember-duel.git && git push -u origin main`.
Note: the Muse GitHub App can also push files via
`/opt/hatch/bin/github push-files` once the repo exists.

## Step 2 — Host the playable demo on GitHub Pages

The frontend is static (`frontend/`). Two routes:

- **Route A (simplest):** serve `frontend/` from the repo root via a
  `docs/` folder copy, or set Pages source to the `frontend` folder on
  `main` (Settings → Pages → Deploy from branch → `main` / folder).
  GitHub Pages only offers root or `/docs` folders in the classic UI, so:
  ```bash
  cp -r frontend docs
  git add docs && git commit -m "Add playable demo (GitHub Pages)" && git push
  ```
  Then Settings → Pages → Branch `main`, folder `/docs`.
  Demo URL becomes `https://mimzy54.github.io/ember-duel/`.
- **Route B:** a GitHub Actions Pages workflow uploading `frontend/` as the
  artifact — cleaner (no duplicate copy), one extra file
  (`.github/workflows/pages.yml`). Preferred if Diana approves Actions.

After publishing: open the demo URL, connect a Sepolia wallet, play one
VsHouse round in the real UI (final browser proof), screenshot it.

## Step 3 — Fill the link slots

- `pitch-and-thread.md`: replace `[DEMO URL …]` and `[GITHUB REPO URL …]`
  (Etherscan link already filled).
- Submission form fields (forms.zama.org): repo URL, demo URL, contract
  address `0xE22b9854Bf34D1B2aaAF70a54F56eD691e6756a8`, video URL, X thread URL.

## Step 4 — Optional Etherscan verification (nice for judges)

Free Etherscan API key → add `ETHERSCAN_API_KEY=` to `.env`, then:

```bash
npx hardhat verify --network sepolia 0xE22b9854Bf34D1B2aaAF70a54F56eD691e6756a8
```

## Remaining timeline to Tue 15 Dec 12:59 WAT

1. Diana approves publish → Steps 1–2 above (~15 min)
2. Zama confirmation email (draft ready in email-draft.md; Diana approved
   sending — parent agent sends)
3. Mon 14 Dec: gameplay captures + Diana records pitch narration (own
   voice) → edit → Diana approves cut → upload video
4. Diana posts X thread (draft in pitch-and-thread.md)
5. Tue 15 Dec morning: submit form with all links; keep confirmation proof
