import { ethers } from "hardhat";
import { createInstance, SepoliaConfig } from "@zama-fhe/relayer-sdk/node";
import * as fs from "fs";
import * as path from "path";

// Live Sepolia smoke test for EmberDuel: VsHouse match end-to-end via the
// real Zama relayer (user decryption + public decryption).
// Run: npx hardhat run scripts/smoke-sepolia.ts --network sepolia
async function main() {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "frontend", "config.json"), "utf8"));
  const address: string = cfg.contractAddress;
  if (!address) throw new Error("No contractAddress in frontend/config.json");
  console.log("Contract:", address);

  const [deployer] = await ethers.getSigners();
  console.log("Player (deployer):", deployer.address);
  console.log("Balance ETH:", ethers.formatEther(await ethers.provider.getBalance(deployer.address)));

  const duel = await ethers.getContractAt("EmberDuel", address, deployer);
  console.log("HAND_SIZE:", (await duel.HAND_SIZE()).toString());
  console.log("Code bytes:", ((await ethers.provider.getCode(address)).length - 2) / 2);

  const instance = await createInstance({
    ...SepoliaConfig,
    network: process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
  });
  console.log("Relayer instance created");

  // Create VsHouse game (Mode.VsHouse = 1), or resume via GAME_ID env
  let gameId: bigint;
  if (process.env.GAME_ID) {
    gameId = BigInt(process.env.GAME_ID);
    console.log("Resuming gameId:", gameId.toString());
  } else {
    const createTx = await duel.createGame(1);
    const createRcpt = await createTx.wait();
    console.log("createGame tx:", createTx.hash, "gas:", createRcpt?.gasUsed.toString());
    let found: bigint | undefined;
    for (const log of createRcpt!.logs) {
      try {
        const parsed = duel.interface.parseLog(log);
        if (parsed && parsed.name === "GameCreated") found = parsed.args[0];
      } catch {
        /* not ours */
      }
    }
    if (found === undefined) throw new Error("GameCreated event not found");
    gameId = found;
    console.log("gameId:", gameId.toString());
  }

  // Encrypted deal: 7 non-zero handles
  const hand = await duel.getMyHand(gameId);
  const handles: string[] = hand.map((h: string) => h);
  const zero = "0x" + "0".repeat(64);
  if (handles.some((h) => h === zero)) throw new Error("Zero handle in dealt hand");
  console.log("Encrypted deal: OK (7 non-zero handles)");

  // User-decrypt own hand through the real relayer/KMS
  const keypair = instance.generateKeypair();
  const startTimestamp = Math.floor(Date.now() / 1000);
  const durationDays = 1;
  const eip712 = instance.createEIP712(keypair.publicKey, [address], startTimestamp, durationDays);
  const signature = await deployer.signTypedData(
    eip712.domain,
    { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
    eip712.message,
  );
  const decrypted = await instance.userDecrypt(
    handles.map((handle) => ({ handle, contractAddress: address })),
    keypair.privateKey,
    keypair.publicKey,
    signature.replace("0x", ""),
    [address],
    deployer.address,
    startTimestamp,
    durationDays,
  );
  const values = handles.map((h) => BigInt(decrypted[h]));
  console.log("My decrypted hand:", values.map((v) => v.toString()).join(","));
  if (!values.every((v) => v >= 1n && v <= 8n)) throw new Error("Card value out of [1,8]");

  // Play rounds until finished (Phase.Finished = 3)
  for (let round = 1; round <= 7; round++) {
    const g = await duel.getGame(gameId);
    console.log(`Round ${round}: phase=${g.phase} score=${g.score1}-${g.score2} round=${g.round}`);
    if (Number(g.phase) === 3) break;
    if (Number(g.phase) === 1) {
      let idx = 0;
      while (Number(g.playedMask1) & (1 << idx)) idx++;
      const playTx = await duel.playCard(gameId, idx);
      await playTx.wait();
      console.log(`  played slot ${idx} (value ${values[idx]}) tx:`, playTx.hash);
    } else {
      console.log("  already in Reveal phase; resolving");
    }

    // Poll: public RPC reads can lag a block behind the play tx
    let handle = await duel.getOutcomeHandle(gameId);
    for (let i = 0; i < 15 && handle === zero; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      handle = await duel.getOutcomeHandle(gameId);
    }
    if (handle === zero) throw new Error("Outcome handle stayed zero after playCard");
    console.log("  outcome handle:", handle);
    const res = await instance.publicDecrypt([handle]);
    const outcome = Number(BigInt(res.clearValues[handle]));
    console.log("  public-decrypted outcome:", outcome, "(0 tie / 1 me / 2 house)");
    const resolveTx = await duel.resolveRound(gameId, res.abiEncodedClearValues, res.decryptionProof);
    await resolveTx.wait();
    console.log("  resolveRound tx:", resolveTx.hash);
  }

  const final = await duel.getGame(gameId);
  console.log(
    "FINAL: phase=%s score=%s-%s winner=%s isDraw=%s",
    final.phase.toString(),
    final.score1.toString(),
    final.score2.toString(),
    final.winner,
    final.isDraw,
  );
  if (Number(final.phase) !== 3) throw new Error("Match did not finish");
  console.log("SMOKE TEST PASSED");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
