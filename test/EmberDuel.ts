import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { ethers, fhevm } from "hardhat";
import { EmberDuel, EmberDuel__factory } from "../types";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";

const Mode = { TwoPlayer: 0, VsHouse: 1 };
const Phase = { WaitingForOpponent: 0, Playing: 1, Reveal: 2, Finished: 3 };

type Signers = {
  deployer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
  carol: HardhatEthersSigner;
};

async function deployFixture() {
  const factory = (await ethers.getContractFactory("EmberDuel")) as EmberDuel__factory;
  const duel = (await factory.deploy()) as EmberDuel;
  const duelAddress = await duel.getAddress();
  return { duel, duelAddress };
}

describe("EmberDuel", function () {
  let signers: Signers;
  let duel: EmberDuel;
  let duelAddress: string;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { deployer: ethSigners[0], alice: ethSigners[1], bob: ethSigners[2], carol: ethSigners[3] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn(`This hardhat test suite cannot run on Sepolia Testnet`);
      this.skip();
    }
    ({ duel, duelAddress } = await deployFixture());
  });

  /** Decrypt a player's own hand (only the owner can do this). */
  async function decryptHand(player: HardhatEthersSigner, gameId: bigint): Promise<bigint[]> {
    const handles = await duel.connect(player).getMyHand(gameId);
    const values: bigint[] = [];
    for (const h of handles) {
      values.push(await fhevm.userDecryptEuint(FhevmType.euint8, h, duelAddress, player));
    }
    return values;
  }

  /** Publicly decrypt the pending outcome and resolve the round onchain. */
  async function revealAndResolve(gameId: bigint): Promise<bigint> {
    const handle = await duel.getOutcomeHandle(gameId);
    expect(handle).to.not.eq(ethers.ZeroHash);
    const res = await fhevm.publicDecrypt([handle]);
    const tx = await duel.resolveRound(gameId, res.abiEncodedClearValues, res.decryptionProof);
    await tx.wait();
    return BigInt(res.clearValues[handle] as bigint);
  }

  it("deals an encrypted hand only the owner can decrypt", async function () {
    const tx = await duel.connect(signers.alice).createGame(Mode.VsHouse);
    await tx.wait();
    const gameId = 1n;

    const game = await duel.getGame(gameId);
    expect(game.phase).to.eq(Phase.Playing);
    expect(game.player1).to.eq(signers.alice.address);

    // Owner decrypts: 7 cards, each in [1, 8].
    const hand = await decryptHand(signers.alice, gameId);
    expect(hand.length).to.eq(7);
    for (const v of hand) {
      expect(v).to.be.gte(1n);
      expect(v).to.be.lte(8n);
    }

    // A stranger's "hand" is uninitialized (no cards were dealt to them).
    const strangerHand = await duel.connect(signers.carol).getMyHand(gameId);
    for (const h of strangerHand) expect(h).to.eq(ethers.ZeroHash);

    // Bob cannot decrypt Alice's card: the ACL only allows Alice.
    const aliceHandles = await duel.connect(signers.alice).getMyHand(gameId);
    await expect(
      fhevm.userDecryptEuint(FhevmType.euint8, aliceHandles[0], duelAddress, signers.bob),
    ).to.be.rejected;
  });

  it("plays a full VsHouse match to a finish", async function () {
    await (await duel.connect(signers.alice).createGame(Mode.VsHouse)).wait();
    const gameId = 1n;
    const hand = await decryptHand(signers.alice, gameId);

    // Greedy strategy: always play the strongest remaining card.
    const order = hand
      .map((v, i) => ({ v, i }))
      .sort((a, b) => Number(b.v - a.v))
      .map((x) => x.i);

    let roundsPlayed = 0;
    for (const idx of order) {
      const game = await duel.getGame(gameId);
      if (Number(game.phase) === Phase.Finished) break;
      await (await duel.connect(signers.alice).playCard(gameId, idx)).wait();
      const mid = await duel.getGame(gameId);
      expect(mid.phase).to.eq(Phase.Reveal);
      const outcome = await revealAndResolve(gameId);
      expect(outcome).to.be.oneOf([0n, 1n, 2n]);
      roundsPlayed++;
    }

    const final = await duel.getGame(gameId);
    expect(final.phase).to.eq(Phase.Finished);
    expect(roundsPlayed).to.be.lte(7);
    // Winner must be consistent with the public scores.
    if (Number(final.score1) > Number(final.score2)) {
      expect(final.winner).to.eq(signers.alice.address);
      expect(final.isDraw).to.eq(false);
    } else if (Number(final.score2) > Number(final.score1)) {
      expect(final.winner).to.eq(ethers.ZeroAddress); // the House
      expect(final.isDraw).to.eq(false);
    } else {
      expect(final.isDraw).to.eq(true);
    }
    // Someone reached 3 wins, or all 7 rounds were used.
    expect(Math.max(Number(final.score1), Number(final.score2)) === 3 || roundsPlayed === 7).to.eq(true);
  });

  it("two-player: outcome matches the real (decrypted) card comparison", async function () {
    await (await duel.connect(signers.alice).createGame(Mode.TwoPlayer)).wait();
    const gameId = 1n;
    let game = await duel.getGame(gameId);
    expect(game.phase).to.eq(Phase.WaitingForOpponent);

    await expect(duel.connect(signers.alice).joinGame(gameId)).to.be.revertedWithCustomError(
      duel,
      "CannotJoinOwnGame",
    );
    await (await duel.connect(signers.bob).joinGame(gameId)).wait();
    game = await duel.getGame(gameId);
    expect(game.phase).to.eq(Phase.Playing);

    const handA = await decryptHand(signers.alice, gameId);
    const handB = await decryptHand(signers.bob, gameId);

    // Round 1: both play slot 0. Expected outcome from the true values.
    await (await duel.connect(signers.alice).playCard(gameId, 0)).wait();
    // Carol is not a player.
    await expect(duel.connect(signers.carol).playCard(gameId, 0)).to.be.revertedWithCustomError(duel, "NotAPlayer");
    // Alice cannot play twice in one round.
    await expect(duel.connect(signers.alice).playCard(gameId, 1)).to.be.revertedWithCustomError(duel, "AlreadyPlayed");

    const tx = await duel.connect(signers.bob).playCard(gameId, 0);
    await expect(tx).to.emit(duel, "RoundReadyToReveal");
    await tx.wait();

    const expected = handA[0] > handB[0] ? 1n : handA[0] === handB[0] ? 0n : 2n;
    const outcome = await revealAndResolve(gameId);
    expect(outcome).to.eq(expected);

    game = await duel.getGame(gameId);
    expect(Number(game.score1)).to.eq(expected === 1n ? 1 : 0);
    expect(Number(game.score2)).to.eq(expected === 2n ? 1 : 0);

    // Slot 0 is spent for both players.
    await expect(duel.connect(signers.alice).playCard(gameId, 0)).to.be.revertedWithCustomError(
      duel,
      "CardAlreadyUsed",
    );
  });

  it("handles ties: scores unchanged, cards consumed, round replayed", async function () {
    // Card values are random in [1,8], so a tie occurs with p=1/8 per round.
    // Play rounds across fresh games until a tie is observed (bounded loop).
    let tieSeen = false;
    for (let attempt = 0; attempt < 12 && !tieSeen; attempt++) {
      await (await duel.connect(signers.alice).createGame(Mode.TwoPlayer)).wait();
      const gameId = BigInt(attempt + 1);
      await (await duel.connect(signers.bob).joinGame(gameId)).wait();
      const handA = await decryptHand(signers.alice, gameId);
      const handB = await decryptHand(signers.bob, gameId);

      // Find a pair of equal-valued slots if one exists this game.
      let tiePair: [number, number] | null = null;
      for (let i = 0; i < 7 && !tiePair; i++) {
        for (let j = 0; j < 7; j++) {
          if (handA[i] === handB[j]) {
            tiePair = [i, j];
            break;
          }
        }
      }
      if (!tiePair) continue;

      const before = await duel.getGame(gameId);
      await (await duel.connect(signers.alice).playCard(gameId, tiePair[0])).wait();
      await (await duel.connect(signers.bob).playCard(gameId, tiePair[1])).wait();
      const outcome = await revealAndResolve(gameId);
      expect(outcome).to.eq(0n);

      const after = await duel.getGame(gameId);
      expect(after.score1).to.eq(before.score1);
      expect(after.score2).to.eq(before.score2);
      expect(after.phase).to.eq(Phase.Playing); // round replayed
      expect(Number(after.round)).to.eq(Number(before.round) + 1);
      // Both tied cards are consumed.
      expect(Number(after.playedMask1) & (1 << tiePair[0])).to.not.eq(0);
      expect(Number(after.playedMask2) & (1 << tiePair[1])).to.not.eq(0);
      tieSeen = true;
    }
    expect(tieSeen, "expected to observe a tie within 12 games").to.eq(true);
  });

  it("timeout: the player who played can claim when the opponent stalls", async function () {
    await (await duel.connect(signers.alice).createGame(Mode.TwoPlayer)).wait();
    const gameId = 1n;
    await (await duel.connect(signers.bob).joinGame(gameId)).wait();

    await (await duel.connect(signers.alice).playCard(gameId, 0)).wait();
    // Too early.
    await expect(duel.connect(signers.alice).claimTimeout(gameId)).to.be.revertedWithCustomError(
      duel,
      "TimeoutNotReached",
    );

    await time.increase(3601);
    // Bob (who stalled) has nothing to claim.
    await expect(duel.connect(signers.bob).claimTimeout(gameId)).to.be.revertedWithCustomError(
      duel,
      "NothingToClaim",
    );
    const tx = await duel.connect(signers.alice).claimTimeout(gameId);
    await expect(tx).to.emit(duel, "MatchFinished").withArgs(gameId, signers.alice.address, false);

    const game = await duel.getGame(gameId);
    expect(game.phase).to.eq(Phase.Finished);
    expect(game.winner).to.eq(signers.alice.address);
  });

  it("rejects forged round results", async function () {
    await (await duel.connect(signers.alice).createGame(Mode.VsHouse)).wait();
    const gameId = 1n;
    await (await duel.connect(signers.alice).playCard(gameId, 0)).wait();

    // Forge: claim outcome = 1 with a garbage proof. KMS verification must reject.
    const fakeCleartexts = ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [1]);
    const fakeProof = "0x" + "00".repeat(66);
    await expect(duel.resolveRound(gameId, fakeCleartexts, fakeProof)).to.be.reverted;

    // The genuine result still resolves afterwards.
    const outcome = await revealAndResolve(gameId);
    expect(outcome).to.be.oneOf([0n, 1n, 2n]);
  });
});
