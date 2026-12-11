import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

/**
 * Deploy EmberDuel and record the result in DEPLOYMENT.md + frontend/config.json.
 *
 * Usage:
 *   npx hardhat run scripts/deploy.ts --network sepolia
 *
 * Requires DEPLOYER_PRIVATE_KEY in .env (chmod 600, gitignored) funded with
 * Sepolia ETH. See DEPLOYMENT.md for faucet routes.
 */
async function main() {
  const [deployer] = await ethers.getSigners();
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Network: ${network.name}`);
  console.log(`Deployer: ${deployer.address}`);
  console.log(`Balance: ${ethers.formatEther(balance)} ETH`);
  if (network.name === "sepolia" && balance === 0n) {
    throw new Error(
      "Deployer has 0 Sepolia ETH. Fund it via a faucet first (see DEPLOYMENT.md), then re-run.",
    );
  }

  const factory = await ethers.getContractFactory("EmberDuel");
  const duel = await factory.deploy();
  const deployTx = duel.deploymentTransaction();
  await duel.waitForDeployment();
  const address = await duel.getAddress();
  console.log(`EmberDuel deployed at: ${address}`);
  console.log(`Deploy tx: ${deployTx?.hash}`);

  // Sanity: read a public constant back.
  const handSize = await duel.HAND_SIZE();
  console.log(`HAND_SIZE check: ${handSize}`);

  const record = {
    network: network.name,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    contractAddress: address,
    deployTxHash: deployTx?.hash ?? null,
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
  };

  const frontendDir = path.join(__dirname, "..", "frontend");
  fs.mkdirSync(frontendDir, { recursive: true });
  fs.writeFileSync(path.join(frontendDir, "config.json"), JSON.stringify(record, null, 2) + "\n");

  const md = `# Ember Duel — Deployment record

- **Network:** ${record.network} (chainId ${record.chainId})
- **Contract:** \`${address}\`
- **Deploy tx:** \`${record.deployTxHash}\`
- **Deployer (throwaway testnet wallet):** \`${record.deployer}\`
- **Deployed at:** ${record.deployedAt}
- **Etherscan:** https://sepolia.etherscan.io/address/${address}
- **Verify:** \`npx hardhat verify --network sepolia ${address}\` (needs ETHERSCAN_API_KEY)

## Redeploy (one command)

\`\`\`bash
cd ~/workspace/zama-ember-duel
npx hardhat run scripts/deploy.ts --network sepolia
\`\`\`

The deployer key lives only in \`.env\` (chmod 600, gitignored). The frontend
reads the address from \`frontend/config.json\`, rewritten on every deploy.
`;
  fs.writeFileSync(path.join(__dirname, "..", "DEPLOYMENT.md"), md);
  console.log("Wrote DEPLOYMENT.md and frontend/config.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
