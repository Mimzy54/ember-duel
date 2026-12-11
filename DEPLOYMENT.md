# Ember Duel — Deployment record

- **Network:** sepolia (chainId 11155111)
- **Contract:** `0xE22b9854Bf34D1B2aaAF70a54F56eD691e6756a8`
- **Deploy tx:** `0x2bf91e0a215d153f022d39f0ff6f566845160b04f44dc133c19c73da2362cb5f`
- **Deployer (throwaway testnet wallet):** `0x85c65f8d326d8Fb52265eF541732be01D4891479`
- **Deployed at:** 2026-12-11T20:21:01.347Z
- **Etherscan:** https://sepolia.etherscan.io/address/0xE22b9854Bf34D1B2aaAF70a54F56eD691e6756a8
- **Verify:** `npx hardhat verify --network sepolia 0xE22b9854Bf34D1B2aaAF70a54F56eD691e6756a8` (needs ETHERSCAN_API_KEY)

## Redeploy (one command)

```bash
cd ~/workspace/zama-ember-duel
npx hardhat run scripts/deploy.ts --network sepolia
```

The deployer key lives only in `.env` (chmod 600, gitignored). The frontend
reads the address from `frontend/config.json`, rewritten on every deploy.

## Live smoke test — PASSED (11 Dec 2026, ~21:26 WAT)

Full VsHouse match played end-to-end on Sepolia against the deployed contract
via `scripts/smoke-sepolia.ts` (real Zama relayer, not mock):

- Game 2 created: tx `0xffbc47b0a1d725a1f00440b8f45b60f730d2e326e553211c10cc18af0931cc75` (3,062,301 gas)
- Encrypted deal verified: 7 non-zero ciphertext handles
- Owner user-decryption via relayer/KMS: hand `7,7,6,6,5,3,8` (all in [1,8])
- Round 1: outcome 1 (player) — resolve tx `0x936db529085fce63c9767b0e8b08dc643f69ec08470d486f2cc17adffdb40e04`
- Round 2: outcome 1 (player) — resolve tx `0x169b2599450c847f2f1ce5b990ef7d9df9e39b248191f7ba3561edfce28a8306`
- Round 3: outcome 0 (tie, cards burned) — resolve tx `0x3f9df94d4a6e80dfbc741a6fdf08fbd94613832a59eebaee23a2e33aa8edfae0`
- Round 4: outcome 1 (player) — resolve tx `0x3544e9ea6d54b9b4aead36ae40236373d9fbb7919e6d9a2d9147fc150ee82e91`
- Final: phase Finished, score 3–0, winner `0x85c65f8d326d8Fb52265eF541732be01D4891479`

Proven live: contract deployment + reads, match creation, encrypted dealing
(FHE.randEuint8), owner-only user decryption through the real relayer,
branchless outcome computation, public decryption, KMS-verified
`resolveRound`, tie handling, match completion. Still mock-only: two-player
join flow, timeout claims, forgery rejection (all covered by the 6 passing
Hardhat mock tests; the live two-player path uses the same code paths proven
above except `joinGame`).

Faucet funding tx: `0x71bc37dd7e28e11a67ff1a570a325111e73bfb1bcb44fd15b03e1e3c18afe5cb`
(0.05 Sepolia ETH, Google Cloud Web3 faucet). Deploy + full match cost
≈0.0000013 ETH total at current Sepolia gas prices; ~0.049999 ETH remains —
enough for many more matches and a redeploy if ever needed.

Optional: Etherscan source verification needs a free ETHERSCAN_API_KEY in
`.env`, then `npx hardhat verify --network sepolia 0xE22b9854Bf34D1B2aaAF70a54F56eD691e6756a8`.
