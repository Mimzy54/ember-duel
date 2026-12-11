/* Ember Duel: Hidden Hand — frontend.
 * Wallet + Sepolia + Zama relayer SDK (user decryption for your own hand,
 * public decryption for the round outcome). Your opponent's cards are
 * ciphertexts: this page has no way to read them, by design. */
"use strict";

const SEPOLIA_CHAIN_ID = "0xaa36a7";
const CARD_NAMES = {
  1: "Piercing Spark", 2: "Kindle", 3: "Ember Strike", 4: "Ashen Blade",
  5: "Cinder Slam", 6: "Heavy Cleave", 7: "Pyre Blast", 8: "Immolate",
};
const PHASE = ["Waiting for opponent", "Playing — pick a card", "Reveal — outcome ready", "Match finished"];

const state = {
  provider: null, signer: null, address: null,
  contract: null, contractAddress: null, abi: null,
  fhevm: null, gameId: null, myHand: null, pollTimer: null, busy: false,
};

const $ = (id) => document.getElementById(id);
function toast(msg, ms = 4200) {
  const t = $("toast"); t.textContent = msg; t.classList.remove("hidden");
  setTimeout(() => t.classList.add("hidden"), ms);
}
function log(msg) {
  const li = document.createElement("li"); li.textContent = msg;
  $("log").prepend(li);
}
function shortAddr(a) { return a ? a.slice(0, 6) + "…" + a.slice(-4) : ""; }
function popcount(n) { let c = 0; while (n) { c += n & 1; n >>= 1; } return c; }

async function loadConfig() {
  const [cfgRes, abiRes] = await Promise.all([fetch("config.json"), fetch("abi.json")]);
  state.abi = await abiRes.json();
  if (cfgRes.ok) {
    const cfg = await cfgRes.json();
    if (cfg.network === "sepolia") state.contractAddress = cfg.contractAddress;
  }
  $("contractLine").innerHTML = state.contractAddress
    ? `Contract (Sepolia): <a href="https://sepolia.etherscan.io/address/${state.contractAddress}" target="_blank" rel="noopener">${state.contractAddress}</a>`
    : "Contract: not deployed to Sepolia yet — run <code>npx hardhat run scripts/deploy.ts --network sepolia</code>.";
}

async function connect() {
  if (!window.ethereum) { toast("No wallet found. Install MetaMask (or open in a wallet browser), then connect."); return; }
  try {
    await window.ethereum.request({ method: "eth_requestAccounts" });
    try {
      await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: SEPOLIA_CHAIN_ID }] });
    } catch (e) {
      if (e.code === 4902) {
        await window.ethereum.request({ method: "wallet_addEthereumChain", params: [{
          chainId: SEPOLIA_CHAIN_ID, chainName: "Sepolia",
          rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
          nativeCurrency: { name: "Sepolia ETH", symbol: "ETH", decimals: 18 },
          blockExplorerUrls: ["https://sepolia.etherscan.io"],
        }]});
      } else throw e;
    }
    state.provider = new ethers.BrowserProvider(window.ethereum);
    state.signer = await state.provider.getSigner();
    state.address = await state.signer.getAddress();
    const bal = await state.provider.getBalance(state.address);
    $("walletInfo").textContent = `${shortAddr(state.address)} · ${Number(ethers.formatEther(bal)).toFixed(4)} Sepolia ETH`;
    $("walletInfo").classList.remove("hidden");
    $("connectBtn").textContent = "Connected";
    if (!state.contractAddress) { toast("Wallet connected, but no Sepolia deployment found in config.json yet."); return; }
    state.contract = new ethers.Contract(state.contractAddress, state.abi, state.signer);
    await initFhevm();
    for (const id of ["vsHouseBtn", "twoPlayerBtn", "joinBtn", "loadBtn"]) $(id).disabled = false;
    toast("Connected. Start a duel, or join with a game ID.");
  } catch (e) {
    console.error(e); toast("Connect failed: " + (e.shortMessage || e.message || e));
  }
}

async function initFhevm() {
  const SDK = window.RelayerSDK;
  if (!SDK) throw new Error("Zama relayer SDK failed to load (CDN). Check your connection and reload.");
  await SDK.initSDK();
  state.fhevm = await SDK.createInstance({ ...SDK.SepoliaConfig, network: window.ethereum });
}

/** Decrypt MY hand. Only works for cards the ACL allows me to read — mine. */
async function decryptMyHand() {
  const handles = await state.contract.getMyHand(state.gameId);
  const nonZero = handles.filter((h) => h !== ethers.ZeroHash);
  if (nonZero.length === 0) { state.myHand = null; return; }
  const keypair = state.fhevm.generateKeypair();
  const startTimestamp = Math.floor(Date.now() / 1000);
  const durationDays = 1;
  const eip712 = state.fhevm.createEIP712(keypair.publicKey, [state.contractAddress], startTimestamp, durationDays);
  const types = { ...eip712.types }; delete types.EIP712Domain;
  const signature = await state.signer.signTypedData(eip712.domain, types, eip712.message);
  const pairs = handles.map((h) => ({ handle: h, contractAddress: state.contractAddress }));
  const res = await state.fhevm.userDecrypt(
    pairs, keypair.privateKey, keypair.publicKey, signature.replace("0x", ""),
    [state.contractAddress], state.address, startTimestamp, durationDays,
  );
  state.myHand = handles.map((h) => (h === ethers.ZeroHash ? null : Number(res[h])));
}

async function createGame(mode) {
  if (state.busy) return; state.busy = true;
  try {
    toast("Dealing your encrypted hand… confirm in your wallet.");
    const tx = await state.contract.createGame(mode);
    const receipt = await tx.wait();
    for (const lg of receipt.logs) {
      try {
        const parsed = state.contract.interface.parseLog(lg);
        if (parsed && parsed.name === "GameCreated") state.gameId = parsed.args.gameId;
      } catch { /* not our log */ }
    }
    if (state.gameId == null) state.gameId = (await state.contract.nextGameId()) - 1n;
    log(`Game #${state.gameId} created (${mode === 1 ? "vs the House" : "2-player"}). Share the ID with your opponent.`);
    await openGame();
  } catch (e) { console.error(e); toast("Create failed: " + (e.shortMessage || e.message || e)); }
  state.busy = false;
}

async function joinGame() {
  const id = $("joinId").value; if (!id) { toast("Enter a game ID first."); return; }
  if (state.busy) return; state.busy = true;
  try {
    const tx = await state.contract.joinGame(BigInt(id));
    await tx.wait();
    state.gameId = BigInt(id);
    log(`Joined game #${id}. Your encrypted hand was dealt.`);
    await openGame();
  } catch (e) { console.error(e); toast("Join failed: " + (e.shortMessage || e.message || e)); }
  state.busy = false;
}

async function loadGame() {
  const id = $("joinId").value; if (!id) { toast("Enter a game ID first."); return; }
  state.gameId = BigInt(id);
  await openGame();
}

async function openGame() {
  $("gamePanel").classList.remove("hidden");
  $("gamePanel").scrollIntoView({ behavior: "smooth" });
  try { await decryptMyHand(); } catch (e) { console.error(e); toast("Hand decryption needs your signature — approve it to see your cards."); }
  await refresh();
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = setInterval(refresh, 5000);
}

async function refresh() {
  if (state.gameId == null || !state.contract) return;
  try {
    const g = await state.contract.getGame(state.gameId);
    render(g);
  } catch (e) { console.error(e); }
}

function iAmP1(g) { return g.player1.toLowerCase() === state.address.toLowerCase(); }
function iAmPlayer(g) {
  return iAmP1(g) || (Number(g.mode) === 0 && g.player2.toLowerCase() === state.address.toLowerCase());
}

function render(g) {
  const mode = Number(g.mode), phase = Number(g.phase);
  const me1 = iAmP1(g);
  const myScore = me1 ? Number(g.score1) : Number(g.score2);
  const oppScore = me1 ? Number(g.score2) : Number(g.score1);
  const myMask = me1 ? Number(g.playedMask1) : Number(g.playedMask2);
  const oppMask = me1 ? Number(g.playedMask2) : Number(g.playedMask1);
  const myPlayed = me1 ? g.p1Played : g.p2Played;
  const oppPlayed = me1 ? g.p2Played : g.p1Played;

  $("gameTitle").textContent = `Game #${state.gameId} · ${mode === 1 ? "vs the House" : "2-player"}`;
  $("roundLabel").textContent = `Round ${g.round} · first to 3`;
  $("phaseLabel").textContent = PHASE[phase] || "";
  $("ptsMe").textContent = myScore;
  $("ptsOpp").textContent = oppScore;
  $("oppName").textContent = mode === 1 ? "The House" : (me1 ? shortAddr(g.player2) : shortAddr(g.player1)) || "Opponent";

  // Opponent hand: face-down ciphertexts (count only — values unreadable).
  const oppRemaining = 7 - popcount(oppMask);
  $("oppHand").innerHTML = "";
  for (let i = 0; i < oppRemaining; i++) {
    const d = document.createElement("div"); d.className = "card facedown";
    d.innerHTML = "🔒<small>encrypted</small>"; $("oppHand").appendChild(d);
  }
  $("oppPlayed").textContent = oppPlayed ? "Opponent has played a card (face down)." : "";

  // My hand.
  const handEl = $("myHand"); handEl.innerHTML = "";
  const canPlay = phase === 1 && iAmPlayer(g) && !myPlayed && !state.busy;
  for (let i = 0; i < 7; i++) {
    const used = (myMask & (1 << i)) !== 0;
    const v = state.myHand ? state.myHand[i] : null;
    const d = document.createElement("div");
    d.className = "card" + (used ? " used" : "") + (canPlay && !used ? " playable" : "");
    d.innerHTML = v == null
      ? `<div class="pip">slot ${i + 1}</div><div class="val">?</div><div class="name">decrypt to view</div>`
      : `<div class="pip">slot ${i + 1}</div><div class="val">${v}</div><div class="name">${CARD_NAMES[v] || ""}</div>`;
    if (canPlay && !used) d.addEventListener("click", () => playCard(i));
    handEl.appendChild(d);
  }
  $("myPlayed").textContent = myPlayed && phase === 1 ? "You played — waiting for your opponent…" : "";

  $("revealBtn").classList.toggle("hidden", phase !== 2);
  const deadlinePassed = Math.floor(Date.now() / 1000) > Number(g.roundDeadline);
  $("timeoutBtn").classList.toggle("hidden", !(phase === 1 && deadlinePassed && myPlayed && !oppPlayed));

  const banner = $("banner");
  if (phase === 3) {
    banner.classList.remove("hidden");
    if (g.isDraw) { banner.textContent = "Match drawn — the embers settle evenly."; banner.className = "banner"; }
    else if (g.winner.toLowerCase() === state.address.toLowerCase()) { banner.textContent = "🏆 You win the duel!"; banner.className = "banner win"; }
    else if (mode === 1) { banner.textContent = "The House wins this duel. Shuffle the embers and try again."; banner.className = "banner"; }
    else { banner.textContent = `${shortAddr(g.winner)} wins the duel.`; banner.className = "banner"; }
  } else if (phase === 0) {
    banner.classList.remove("hidden"); banner.className = "banner";
    banner.textContent = `Waiting for an opponent — share game ID ${state.gameId}.`;
  } else {
    banner.classList.add("hidden");
  }
}

async function playCard(idx) {
  if (state.busy) return; state.busy = true;
  try {
    const v = state.myHand ? state.myHand[idx] : "?";
    toast(`Playing ${CARD_NAMES[v] || "card"} (${v}) face down…`);
    const tx = await state.contract.playCard(state.gameId, idx);
    await tx.wait();
    log(`You played slot ${idx + 1}.`);
    await refresh();
  } catch (e) { console.error(e); toast("Play failed: " + (e.shortMessage || e.message || e)); }
  state.busy = false;
  await refresh();
}

async function reveal() {
  if (state.busy) return; state.busy = true;
  try {
    const handle = await state.contract.getOutcomeHandle(state.gameId);
    toast("Asking the relayer to publicly decrypt ONLY the outcome…");
    const res = await state.fhevm.publicDecrypt([handle]);
    const tx = await state.contract.resolveRound(state.gameId, res.abiEncodedClearValues, res.decryptionProof);
    const receipt = await tx.wait();
    for (const lg of receipt.logs) {
      try {
        const parsed = state.contract.interface.parseLog(lg);
        if (parsed && parsed.name === "RoundResolved") {
          const o = Number(parsed.args.outcome);
          log(`Round ${parsed.args.round}: ${o === 0 ? "tie — cards consumed, round replayed" : o === 1 ? "player 1 takes the round" : "player 2 / House takes the round"} (score ${parsed.args.score1}–${parsed.args.score2}). The cards themselves stay secret.`);
        }
      } catch { /* ignore */ }
    }
  } catch (e) { console.error(e); toast("Reveal failed: " + (e.shortMessage || e.message || e)); }
  state.busy = false;
  await refresh();
}

async function claimTimeout() {
  try {
    const tx = await state.contract.claimTimeout(state.gameId);
    await tx.wait(); log("Timeout claimed — match awarded to you.");
  } catch (e) { console.error(e); toast("Timeout claim failed: " + (e.shortMessage || e.message || e)); }
  await refresh();
}

$("connectBtn").addEventListener("click", connect);
$("vsHouseBtn").addEventListener("click", () => createGame(1));
$("twoPlayerBtn").addEventListener("click", () => createGame(0));
$("joinBtn").addEventListener("click", joinGame);
$("loadBtn").addEventListener("click", loadGame);
$("revealBtn").addEventListener("click", reveal);
$("timeoutBtn").addEventListener("click", claimTimeout);
$("refreshBtn").addEventListener("click", refresh);
loadConfig().catch((e) => { console.error(e); toast("Could not load config.json / abi.json"); });
