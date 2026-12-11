# Ember Duel — 3-minute pitch script + X thread (drafts for Diana)

**Rules reminder:** the pitch video must be a real person — Diana's own voice
narrating gameplay. No AI voice, no AI video. Face on camera is not required
by the published text (confirmation email drafted in email-draft.md). Diana
posts the X thread herself from @Mimichristoff. Nothing here is posted yet.

**Recording plan (Monday 14 Dec):** Dolly captures clean gameplay (VsHouse full
match + one 2-player round), Diana records the narration below as phone voice
notes — one numbered block per note, slow and clear — Dolly edits voice over
gameplay, Diana approves the final cut before upload. Target 2:45–3:00.

---

## Pitch script (read exactly; numbers written to be spoken)

**[0:00–0:20 — Hook, over title + a face-down hand]**
"I'm Diana, and this is Ember Duel: Hidden Hand — a card duel where nobody can
peek. On a normal blockchain, every card would be public, and the game would be
over before it starts. Zama's own brief says it best: you cannot play poker
when the hole cards are public. So in Ember Duel, the cards are encrypted —
and the hiding is the game."

**[0:20–0:55 — The deal, show hand decrypting]**
"Each player is dealt seven encrypted cards, values one to eight. The dealing
uses FHEVM's onchain encrypted randomness — there is no server, no trusted
dealer. When I sign this decryption request, only I can read my hand. My
opponent's cards stay locked — even this app cannot read them, and neither can
anyone watching the chain."

**[0:55–1:35 — A round, play a card, reveal]**
"Each round, we both play one card, face down. Watch: I play my Cinder Slam.
The contract compares the two encrypted values without ever decrypting them,
and reveals exactly one thing — who won the round. Not the cards. Never the
cards. The result is verified onchain with the KMS signatures, so nobody can
forge a win. First to three round wins takes the match. Ties burn both cards
and replay the round, so every card you spend matters."

**[1:35–2:10 — Strategy + the House]**
"Because hands are secret, the strategy is real. Do I spend my Immolate now,
or bait with a Spark and save the eight for the deciding round? And if you're
judging alone, play the House: the contract draws its own encrypted card every
round, so you can finish a full match solo."

**[2:10–2:40 — Fairness + tech, show Etherscan/test output briefly]**
"Fairness comes from the cryptography, not from trust: encrypted randomness
deals, ciphertexts compare, and one verified value reveals. The contract is a
single focused FHEVM contract with six passing tests — including one that
proves forged results revert, and one that proves a stranger cannot decrypt
your cards."

**[2:40–3:00 — Close, show final scoreboard]**
"Ember Duel runs end to end on Sepolia today. Hidden hands, honest outcomes,
no peeking — that's confidential gaming. Thank you for watching; the code and
the playable demo are linked below."

*Word count ≈ 400 words ≈ 2:45–3:00 at a calm pace. If a take runs long, trim
block 5 first.*

---

## X thread draft (Diana posts herself; attach gameplay clip/screenshots)

**1/** 🃏🔥 Introducing Ember Duel: Hidden Hand — a card duel where nobody can
peek, built for @zama's Developer Program Season 5 (Confidential Gaming).

Every hand is encrypted onchain with FHEVM. You see that your opponent played
a card — never which one. 🧵

**2/** The problem: on a public chain, hidden-information games die instantly.
If both hands are visible, every round is decided before it's played. Zama's
brief nails it: "You cannot play poker when the hole cards are public."

**3/** How Ember Duel works:
• 7 encrypted cards each (values 1–8), dealt by onchain encrypted randomness
• Play one card face down per round
• The contract compares ciphertexts and reveals ONLY the round winner
• First to 3 wins; ties burn both cards

**4/** The privacy is the strategy. Spend your Immolate (8) now, or bait with
a Spark and save it? Your opponent can't know. Even the app itself can't read
their hand — only the card's owner can decrypt it.

**5/** Fairness without trust: encrypted randomness deals, ciphertexts compare,
and the single revealed outcome is verified onchain with KMS signatures.
Forged results revert. No server, no trusted dealer.

**6/** Solo? Play vs the House — the contract draws its own encrypted card each
round, so anyone can finish a full match alone. Runs end-to-end on Sepolia
today. 🎮 https://mimzy54.github.io/ember-duel/

**7/** Built with @zama's FHEVM + relayer SDK. Code + tests: https://github.com/Mimzy54/ember-duel
Contract: https://sepolia.etherscan.io/address/0xE22b9854Bf34D1B2aaAF70a54F56eD691e6756a8

Hidden hands, honest outcomes, no peeking. That's confidential gaming. 🔐

*Posting checklist (Diana): replace bracketed links after deployment + repo
publish; attach the 3-minute pitch video or a 30-second gameplay clip to post
1; pin the thread; paste the thread URL into the submission form.*
