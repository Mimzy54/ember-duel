// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Ember Duel: Hidden Hand
/// @author Diana (Miracle Chukwu) — Zama Developer Program Season 5 entry
/// @notice A two-player confidential card duel on Zama's FHEVM.
///
/// How it works:
/// - Each player is dealt a hand of 7 encrypted cards (values 1..8) using
///   onchain encrypted randomness (`FHE.randEuint8`). A card's value can be
///   decrypted ONLY by its owner (user decryption). Nobody — not the
///   opponent, not a chain observer — can see another player's cards.
/// - Every round, each player plays one card from their hand, face down.
///   The contract compares the two encrypted values branchlessly
///   (`FHE.gt` / `FHE.eq` / `FHE.select`) and publicly decrypts ONLY the
///   round outcome (0 = tie, 1 = player 1, 2 = player 2). Card values are
///   never revealed, not even after the match.
/// - First to 3 round wins takes the match (best of 5 decisive rounds);
///   ties consume both cards and the round is replayed. A match lasts at
///   most 7 rounds (hand size); if scores are level after 7, it is a draw.
/// - "Vs the House" mode: the contract itself is the opponent. Each round
///   the House draws a fresh encrypted card from onchain randomness, so a
///   lone player (or judge) can complete a full match solo.
///
/// Fairness: dealing and House draws use FHEVM's encrypted randomness, the
/// comparison happens over ciphertexts, and the single public decryption
/// (the outcome) is verified onchain with `FHE.checkSignatures`, so no one
/// can forge a result.
contract EmberDuel is ZamaEthereumConfig {
    // ------------------------------------------------------------------
    // Types
    // ------------------------------------------------------------------

    enum Mode {
        TwoPlayer,
        VsHouse
    }

    enum Phase {
        WaitingForOpponent, // two-player game created, not yet joined
        Playing, // both players may play a card this round
        Reveal, // both cards played; outcome awaits public decryption
        Finished
    }

    struct Game {
        address player1;
        address player2; // address(0) in VsHouse mode (the House)
        Mode mode;
        Phase phase;
        uint8 round; // 1-based current round
        uint8 score1;
        uint8 score2;
        uint8 playedMask1; // bitmask of hand slots already used by player 1
        uint8 playedMask2;
        bool p1Played;
        bool p2Played;
        euint8 p1Card; // encrypted card played this round
        euint8 p2Card;
        euint8 outcome; // encrypted outcome awaiting public decryption
        uint64 roundDeadline; // unix time; after this, claimTimeout applies
        address winner; // address(0) while playing, or for a draw
        bool isDraw;
    }

    // ------------------------------------------------------------------
    // Constants & storage
    // ------------------------------------------------------------------

    uint8 public constant HAND_SIZE = 7;
    uint8 public constant WINS_NEEDED = 3;
    uint8 public constant MAX_CARD_VALUE = 8;
    uint64 public constant ROUND_TIMEOUT = 1 hours;

    uint256 public nextGameId = 1;
    mapping(uint256 => Game) private _games;
    /// @dev Encrypted hands. Slot i holds the card value (1..8) encrypted
    /// under FHE; only the owning player is ACL-allowed to decrypt it.
    mapping(uint256 => mapping(address => euint8[HAND_SIZE])) private _hands;

    // ------------------------------------------------------------------
    // Events (never carry plaintext card values)
    // ------------------------------------------------------------------

    event GameCreated(uint256 indexed gameId, address indexed player1, Mode mode);
    event PlayerJoined(uint256 indexed gameId, address indexed player2);
    event HandDealt(uint256 indexed gameId, address indexed player);
    event CardPlayed(uint256 indexed gameId, address indexed player, uint8 round, uint8 handIndex);
    event RoundReadyToReveal(uint256 indexed gameId, uint8 round, bytes32 outcomeHandle);
    /// @param outcome 0 = tie, 1 = player 1 won the round, 2 = player 2 / House won
    event RoundResolved(uint256 indexed gameId, uint8 round, uint8 outcome, uint8 score1, uint8 score2);
    event MatchFinished(uint256 indexed gameId, address winner, bool isDraw);
    event TimeoutClaimed(uint256 indexed gameId, address indexed claimer);

    // ------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------

    error GameNotFound();
    error WrongPhase();
    error NotAPlayer();
    error AlreadyPlayed();
    error InvalidHandIndex();
    error CardAlreadyUsed();
    error CannotJoinOwnGame();
    error TimeoutNotReached();
    error NothingToClaim();

    // ------------------------------------------------------------------
    // Game creation & joining
    // ------------------------------------------------------------------

    /// @notice Create a game and receive your encrypted hand.
    /// @param mode TwoPlayer (waits for an opponent to join) or VsHouse
    /// (starts immediately against the contract's House).
    function createGame(Mode mode) external returns (uint256 gameId) {
        gameId = nextGameId++;
        Game storage g = _games[gameId];
        g.player1 = msg.sender;
        g.mode = mode;
        g.round = 1;
        _dealHand(gameId, msg.sender);
        if (mode == Mode.VsHouse) {
            g.phase = Phase.Playing;
            g.roundDeadline = uint64(block.timestamp) + ROUND_TIMEOUT;
        } else {
            g.phase = Phase.WaitingForOpponent;
        }
        emit GameCreated(gameId, msg.sender, mode);
    }

    /// @notice Join an open two-player game and receive your encrypted hand.
    function joinGame(uint256 gameId) external {
        Game storage g = _getGame(gameId);
        if (g.phase != Phase.WaitingForOpponent) revert WrongPhase();
        if (msg.sender == g.player1) revert CannotJoinOwnGame();
        g.player2 = msg.sender;
        _dealHand(gameId, msg.sender);
        g.phase = Phase.Playing;
        g.roundDeadline = uint64(block.timestamp) + ROUND_TIMEOUT;
        emit PlayerJoined(gameId, msg.sender);
    }

    // ------------------------------------------------------------------
    // Playing a round
    // ------------------------------------------------------------------

    /// @notice Play the card in hand slot `handIndex` (0..6), face down.
    /// The slot index is public (like sliding a card across the table);
    /// the card's value stays encrypted. When both cards are in, the
    /// round outcome is computed over ciphertexts and marked for public
    /// decryption — call `resolveRound` with the relayer's result.
    function playCard(uint256 gameId, uint8 handIndex) external {
        Game storage g = _getGame(gameId);
        if (g.phase != Phase.Playing) revert WrongPhase();
        if (handIndex >= HAND_SIZE) revert InvalidHandIndex();

        bool isP1 = msg.sender == g.player1;
        bool isP2 = g.mode == Mode.TwoPlayer && msg.sender == g.player2;
        if (!isP1 && !isP2) revert NotAPlayer();

        euint8 card = _hands[gameId][msg.sender][handIndex];
        if (isP1) {
            if (g.p1Played) revert AlreadyPlayed();
            uint8 bit = uint8(1) << handIndex;
            if (g.playedMask1 & bit != 0) revert CardAlreadyUsed();
            g.playedMask1 |= bit;
            g.p1Card = card;
            g.p1Played = true;
        } else {
            if (g.p2Played) revert AlreadyPlayed();
            uint8 bit = uint8(1) << handIndex;
            if (g.playedMask2 & bit != 0) revert CardAlreadyUsed();
            g.playedMask2 |= bit;
            g.p2Card = card;
            g.p2Played = true;
        }
        emit CardPlayed(gameId, msg.sender, g.round, handIndex);

        if (g.mode == Mode.VsHouse) {
            // The House draws a fresh encrypted card from onchain randomness.
            g.p2Card = _drawCard();
            g.p2Played = true;
        }

        if (g.p1Played && g.p2Played) {
            _computeOutcome(gameId, g);
        }
    }

    /// @notice Resolve the current round with the public decryption of the
    /// outcome handle. Anyone may call this with the relayer's result; the
    /// KMS signatures are verified onchain, so results cannot be forged.
    /// @param abiEncodedCleartexts ABI-encoded decrypted outcome (uint8)
    /// @param decryptionProof KMS proof returned by the relayer
    function resolveRound(uint256 gameId, bytes calldata abiEncodedCleartexts, bytes calldata decryptionProof)
        external
    {
        Game storage g = _getGame(gameId);
        if (g.phase != Phase.Reveal) revert WrongPhase();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint8.unwrap(g.outcome);
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);

        uint8 outcome = abi.decode(abiEncodedCleartexts, (uint8));
        uint8 resolvedRound = g.round;
        if (outcome == 1) {
            g.score1++;
        } else if (outcome == 2) {
            g.score2++;
        }
        emit RoundResolved(gameId, resolvedRound, outcome, g.score1, g.score2);

        bool decided = g.score1 >= WINS_NEEDED || g.score2 >= WINS_NEEDED;
        bool handsExhausted = g.round >= HAND_SIZE;
        if (decided || handsExhausted) {
            g.phase = Phase.Finished;
            if (g.score1 > g.score2) {
                g.winner = g.player1;
            } else if (g.score2 > g.score1) {
                // In VsHouse mode player2 is address(0): the House.
                g.winner = g.player2;
            } else {
                g.isDraw = true;
            }
            emit MatchFinished(gameId, g.winner, g.isDraw);
        } else {
            g.round++;
            g.p1Played = false;
            g.p2Played = false;
            g.phase = Phase.Playing;
            g.roundDeadline = uint64(block.timestamp) + ROUND_TIMEOUT;
        }
    }

    /// @notice Claim the match if your opponent let the round deadline pass
    /// without playing. In VsHouse mode this never applies (the House
    /// always plays instantly).
    function claimTimeout(uint256 gameId) external {
        Game storage g = _getGame(gameId);
        if (g.phase != Phase.Playing) revert WrongPhase();
        if (block.timestamp <= g.roundDeadline) revert TimeoutNotReached();

        bool isP1 = msg.sender == g.player1;
        bool isP2 = g.mode == Mode.TwoPlayer && msg.sender == g.player2;
        if (!isP1 && !isP2) revert NotAPlayer();
        // The claimer must have played while the opponent has not.
        if (isP1 && !(g.p1Played && !g.p2Played)) revert NothingToClaim();
        if (isP2 && !(g.p2Played && !g.p1Played)) revert NothingToClaim();

        g.phase = Phase.Finished;
        g.winner = msg.sender;
        emit TimeoutClaimed(gameId, msg.sender);
        emit MatchFinished(gameId, msg.sender, false);
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    /// @notice Your encrypted hand for a game. Decrypt each handle locally
    /// with the relayer SDK (user decryption) — only you can.
    function getMyHand(uint256 gameId) external view returns (euint8[HAND_SIZE] memory) {
        return _hands[gameId][msg.sender];
    }

    /// @notice Public game state. Contains no card values.
    function getGame(uint256 gameId)
        external
        view
        returns (
            address player1,
            address player2,
            Mode mode,
            Phase phase,
            uint8 round,
            uint8 score1,
            uint8 score2,
            uint8 playedMask1,
            uint8 playedMask2,
            bool p1Played,
            bool p2Played,
            uint64 roundDeadline,
            address winner,
            bool isDraw
        )
    {
        Game storage g = _games[gameId];
        return (
            g.player1,
            g.player2,
            g.mode,
            g.phase,
            g.round,
            g.score1,
            g.score2,
            g.playedMask1,
            g.playedMask2,
            g.p1Played,
            g.p2Played,
            g.roundDeadline,
            g.winner,
            g.isDraw
        );
    }

    /// @notice The encrypted outcome handle for the round awaiting reveal
    /// (bytes32(0) when no round is in Reveal phase).
    function getOutcomeHandle(uint256 gameId) external view returns (bytes32) {
        Game storage g = _games[gameId];
        if (g.phase != Phase.Reveal) return bytes32(0);
        return euint8.unwrap(g.outcome);
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _getGame(uint256 gameId) internal view returns (Game storage) {
        Game storage g = _games[gameId];
        if (g.player1 == address(0)) revert GameNotFound();
        return g;
    }

    /// @dev Draw one encrypted card with value in [1, MAX_CARD_VALUE].
    /// `randEuint8(8)` yields [0, 8); adding 1 shifts to [1, 8].
    function _drawCard() internal returns (euint8) {
        euint8 card = FHE.add(FHE.randEuint8(MAX_CARD_VALUE), FHE.asEuint8(1));
        FHE.allowThis(card);
        return card;
    }

    function _dealHand(uint256 gameId, address player) internal {
        for (uint8 i = 0; i < HAND_SIZE; i++) {
            euint8 card = _drawCard();
            FHE.allow(card, player); // only the owner may decrypt this card
            _hands[gameId][player][i] = card;
        }
        emit HandDealt(gameId, player);
    }

    /// @dev Branchless comparison over ciphertexts. Only the outcome
    /// (0 tie / 1 p1 / 2 p2) is made publicly decryptable — the card
    /// values themselves are never decrypted by anyone but their owners.
    function _computeOutcome(uint256 gameId, Game storage g) internal {
        ebool p1Wins = FHE.gt(g.p1Card, g.p2Card);
        ebool tie = FHE.eq(g.p1Card, g.p2Card);
        euint8 outcome = FHE.select(p1Wins, FHE.asEuint8(1), FHE.select(tie, FHE.asEuint8(0), FHE.asEuint8(2)));
        FHE.allowThis(outcome);
        g.outcome = FHE.makePubliclyDecryptable(outcome);
        g.phase = Phase.Reveal;
        emit RoundReadyToReveal(gameId, g.round, euint8.unwrap(g.outcome));
    }
}
