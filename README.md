# Ember Duel: Hidden Hand

**A two-player card duel where nobody can peek — every hand is encrypted onchain.**
Built for the **Zama Developer Program, Season 5 "Confidential Gaming"** by Diana (Miracle Chukwu).

- **Play the demo:** https://mimzy54.github.io/ember-duel/ (Sepolia testnet)
- **Code:** https://github.com/Mimzy54/ember-duel
- **Contract (Sepolia):** https://sepolia.etherscan.io/address/0xE22b9854Bf34D1B2aaAF70a54F56eD691e6756a8

> "You cannot play poker when the hole cards are public." — Zama's Season 5 brief.
> Ember Duel is built on exactly that idea: hidden hands are not a feature of the
> game, they *are* the game.

## The game

- Each player is dealt **7 encrypted cards** with values 1–8 (Piercing Spark …
  Immolate, card names adapted from Diana's Ember Deck). A card's value can be
  decrypted **only by its owner**.
- Every round, both players play one card **face down**. The contract compares
  the two encrypted values and publicly reveals **only the round outcome**
  (tie / player 1 / player 2). Card values are never revealed — not during the
  match, not after it.
- **First to 3 round wins** takes the match. Ties consume both cards and the
  round is replayed; a match lasts at most 7 rounds (hand size), and level
  scores after 7 rounds are a draw.
- **Vs the House (solo mode):** the contract itself is your opponent, drawing a
  fresh encrypted card from onchain randomness each round — so a lone judge can
  play a complete match with no second player.
- **Timeout rule:** if your opponent doesn't play within 1 hour, you can claim
  the match.

Strategy is real because hands are secret: do you spend your Immolate (8) now,
or bait with a Spark and save the 8 for the deciding round? Your opponent sees
*that* you played, never *what*.

## How the confidentiality works

| Game element | Mechanism |
| --- | --- |
| Dealing | `FHE.randEuint8(8) + 1` — onchain encrypted randomness (FHEVM). Values exist onchain only as ciphertexts. |
| Reading your hand | ACL: each card is `FHE.allow`-ed to its owner only. The frontend uses the relayer SDK's EIP-712 **user decryption**; your opponent's cards return ciphertexts to everyone, including this app's own UI. |
| Playing a card | You submit a hand *slot index* (public, like sliding a card across a table). The value stays encrypted; a public bitmask prevents replaying a spent slot. |
| Comparing | Branchless over ciphertexts: `FHE.gt`, `FHE.eq`, `FHE.select` produce an encrypted outcome (0/1/2). No plaintext comparison ever happens. |
| Revealing | Only the outcome handle is `makePubliclyDecryptable`. Anyone can fetch its public decryption from the relayer and call `resolveRound`; the contract verifies the KMS signatures with `FHE.checkSignatures`, so results **cannot be forged**. |
| The House | Draws `FHE.randEuint8` cards each round — same encrypted randomness, no server, no trusted dealer. |
| Events | `GameCreated`, `CardPlayed`, `RoundReadyToReveal`, `RoundResolved`, `MatchFinished` — none carry card values. |

**Fairness:** dealing and House draws use FHEVM's encrypted randomness (no
blockhash games, no server seed), comparison happens over ciphertexts, and the
single public decryption is cryptographically verified onchain. A forged
"player 1 wins" submission reverts — this is covered by a test.

## Architecture

```
contracts/EmberDuel.sol   The game contract (FHEVM, ~330 lines, NatSpec throughout)
test/EmberDuel.ts         Hardhat mock-mode tests (6 tests, all passing)
scripts/deploy.ts         One-command Sepolia deploy; writes frontend/config.json
frontend/                 Static playable UI (ethers v6 + Zama relayer SDK via CDN)
  index.html · app.js · style.css · abi.json · config.json
DEPLOYMENT.md             Deployment record + faucet unblock steps
```

Game state machine: `WaitingForOpponent → Playing → Reveal → (next round | Finished)`.
Public state (scores, masks, phase, deadlines) is plaintext by design — it is
the scoreboard. Card values are the secret, and they are the only secret.

## Play it

1. Get free Sepolia test ETH (links are in the UI).
2. Open the demo page, connect a Sepolia wallet.
3. **Play vs the House** for a solo match, or create a 2-player game and share
   the game ID; your opponent joins with it.
4. Sign the decryption request to see your hand (only you can). Click a card to
   play it. When both cards are in, hit **Reveal round result**.

## Run locally

```bash
npm install
npx hardhat test                      # mock-mode test suite (6 tests)
npx hardhat run scripts/deploy.ts --network sepolia   # needs funded .env (see DEPLOYMENT.md)
npx serve frontend                    # or any static server
```

## Tests

`test/EmberDuel.ts` proves, in FHEVM mock mode:

1. Hands are dealt encrypted; only the owner can decrypt (a stranger's decrypt
   attempt is rejected by the ACL); all values ∈ [1, 8].
2. A full VsHouse match completes with a score-consistent winner.
3. Two-player outcomes match the true decrypted card comparison.
4. Ties: scores unchanged, both cards consumed, round replayed.
5. Timeout claims work only for the player who actually played.
6. Forged round results (fake cleartexts/proof) revert.

## Judging-criteria mapping (Season 5)

- **Gameplay & UX** — one-click solo mode, readable scoreboard, face-down
  opponent cards, card names/ember theme from Ember Deck; encrypted state
  presented as "your cards vs their locked cards".
- **Confidentiality design** — the game breaks if state were public (every
  round would be pre-decided); only the outcome is ever decrypted.
- **Fairness** — onchain encrypted randomness for dealing and the House;
  KMS-verified public decryption; no trusted dealer or server.
- **Functionality** — full match playable end-to-end on Sepolia (deploy record
  in DEPLOYMENT.md).
- **Demo quality** — 3-minute real-person pitch video (see pitch-and-thread.md).
- **Code quality** — single focused contract, NatSpec, custom errors, 6 passing
  tests including adversarial cases (forgery, ACL, timeout abuse).

## Notes

- Testnet only. No wagering, no tokens, no real funds at stake — prizes, if
  any, come from the Zama program, not from players.
- Built on the official `zama-ai/fhevm-hardhat-template` (Hardhat 2, FHEVM
  Solidity 0.11). Contract compiled with `viaIR` for the wide `getGame` view.
