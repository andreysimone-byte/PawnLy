import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { supabase } from "./supabase-client.js";

const chess = new Chess();
const board = document.getElementById("board");
const status = document.getElementById("status");
const moveList = document.getElementById("move-list");
const promotionModal = document.getElementById("promotion-modal");
const promotionOptions = document.getElementById("promotion-options");

const pieces = {
  w: { k:"♔", q:"♕", r:"♖", b:"♗", n:"♘", p:"♙" },
  b: { k:"♚", q:"♛", r:"♜", b:"♝", n:"♞", p:"♟" }
};

let selectedSquare = null;
let flipped = false;
let pendingPromotion = null;
let opponent = "bot";
let timeControl = 600;
let clocks = { w: 600, b: 600 };
let clockTimer = null;
let gameStarted = false;
let gameConcluded = false;
let soundEnabled = true;
let botThinking = false;
let botTimer = null;
let botDifficulty = "medium";
let boardTheme = localStorage.getItem("pawnly-board-theme") || "classic";
let pieceTheme = localStorage.getItem("pawnly-piece-theme") || "classic";
const defaultAccounts = [{
  id: "sergio",
  name: "Sergio",
  wins: 0,
  losses: 0,
  draws: 0,
  rating: 1200
}];
let accounts = JSON.parse(localStorage.getItem("pawnly-accounts") || "null") || defaultAccounts;
const andrey = {
  id: "andrey",
  name: "Andrey",
  wins: 0,
  losses: 0,
  draws: 0,
  rating: 1200
};
if (!localStorage.getItem("pawnly-starter-stats-reset-v2")) {
  for (const account of accounts) {
    if (["sergio", "andrey"].includes(account.name.toLowerCase())) {
      account.wins = 0;
      account.losses = 0;
      account.draws = 0;
      account.rating = 1200;
    }
  }
  localStorage.setItem("pawnly-starter-stats-reset-v2", "true");
}
if (!accounts.some(account => account.id === "andrey" || account.name.toLowerCase() === "andrey")) {
  accounts.push(andrey);
}
localStorage.setItem("pawnly-accounts", JSON.stringify(accounts));
let activeAccountId = localStorage.getItem("pawnly-active-account") || "sergio";
let peer = null;
let peerConnection = null;
let roomId = new URLSearchParams(location.hash.slice(1)).get("room");
let onlineSide = "w";
let onlineOpponentName = "Friend";
let presencePeer = null;
let incomingChallenge = null;
let challengePeerConnection = null;
let presenceChannel = null;
let presenceTimer = null;
let cloudUser = null;
let cloudAccount = null;
let cloudReady = false;
let cloudLoadingUserId = null;
let cloudPresenceTimer = null;
let challengeChannel = null;
let matchChannel = null;
let currentSubscribedMatchId = null;
let currentCloudMatch = null;
let incomingCloudMatch = null;
let friendsRefreshTimer = null;
const renderedChatIds = new Set();
const presenceLastSeen = new Map();
const friends = JSON.parse(localStorage.getItem("pawnly-friends") || "null") || [
  { name: "Andrey", username: "andrey" },
  { name: "Sergio", username: "sergio" }
];
let puzzleActive = false;
let activePuzzle = null;
let puzzleSolved = Number(localStorage.getItem("pawnly-puzzles-solved") || 0);
let puzzleStatus = "";
let resultRecorded = false;
let draggedSquare = null;

const puzzles = [
  {
    title: "Queen mate",
    subtitle: "Find checkmate in one",
    rating: "800",
    icon: "♛",
    fen: "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1",
    move: { from: "f7", to: "g7" },
    hint: "Move the queen to g7."
  },
  {
    title: "Capture the queen",
    subtitle: "Win the enemy queen",
    rating: "900",
    icon: "♕",
    fen: "3q2k1/8/8/8/8/8/8/3Q2K1 w - - 0 1",
    move: { from: "d1", to: "d8" },
    hint: "Bring the queen down the d-file."
  },
  {
    title: "Back rank mate",
    subtitle: "Spot the finishing move",
    rating: "1100",
    icon: "♔",
    fen: "6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1",
    move: { from: "d1", to: "d8" },
    hint: "Use the open d-file."
  }
];

function getLegalMoves(square) {
  return chess.moves({ square, verbose: true });
}

function findKing(color) {
  for (const rank of [1,2,3,4,5,6,7,8]) {
    for (const file of "abcdefgh") {
      const square = file + rank;
      const piece = chess.get(square);
      if (piece?.type === "k" && piece.color === color) return square;
    }
  }
  return null;
}

function renderBoard() {
  board.innerHTML = "";
  const files = flipped ? [..."hgfedcba"] : [..."abcdefgh"];
  const ranks = flipped ? [1,2,3,4,5,6,7,8] : [8,7,6,5,4,3,2,1];
  const lastMove = chess.history({ verbose: true }).at(-1);
  const legalMoves = selectedSquare ? getLegalMoves(selectedSquare) : [];
  const checkedKing = chess.isCheck() ? findKing(chess.turn()) : null;

  for (const rank of ranks) {
    for (let fi = 0; fi < files.length; fi++) {
      const file = files[fi];
      const square = file + rank;
      const piece = chess.get(square);
      const ri = ranks.indexOf(rank);
      const squareElement = document.createElement("div");
      squareElement.className = `square ${(fi + ri) % 2 === 0 ? "light" : "dark"}`;
      squareElement.dataset.square = square;
      squareElement.setAttribute("role", "button");
      squareElement.tabIndex = 0;
      squareElement.setAttribute(
        "aria-label",
        `${square}${piece ? ` ${piece.color === "w" ? "white" : "black"} ${piece.type}` : ""}`
      );
      squareElement.setAttribute("aria-pressed", String(selectedSquare === square));

      if (selectedSquare === square) squareElement.classList.add("selected");
      if (lastMove && (lastMove.from === square || lastMove.to === square)) squareElement.classList.add("last-move");
      if (checkedKing === square) squareElement.classList.add("check");

      const target = legalMoves.find(move => move.to === square);
      if (target) squareElement.classList.add(piece ? "capture-target" : "legal-target");

      if (piece) {
        const pieceElement = document.createElement("span");
        pieceElement.className = `piece ${piece.color === "w" ? "white-piece" : "black-piece"}`;
        pieceElement.textContent = pieces[piece.color][piece.type];
        pieceElement.draggable = piece.color === chess.turn() &&
          gameStarted &&
          !chess.isGameOver() &&
          !botThinking &&
          !pendingPromotion &&
          (!puzzleActive || piece.color === chess.turn()) &&
          (opponent !== "bot" || chess.turn() === "w") &&
          (opponent !== "online" || chess.turn() === onlineSide);
        pieceElement.addEventListener("dragstart", event => {
          draggedSquare = square;
          selectedSquare = square;
          event.dataTransfer?.setData("text/plain", square);
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
          squareElement.classList.add("selected");
          for (const move of getLegalMoves(square)) {
            const target = board.querySelector(`[data-square="${move.to}"]`);
            target?.classList.add(chess.get(move.to) ? "capture-target" : "legal-target");
          }
        });
        pieceElement.addEventListener("dragend", () => {
          if (draggedSquare === square) draggedSquare = null;
          if (!selectedSquare || selectedSquare === square) {
            selectedSquare = null;
            renderBoard();
          }
        });
        squareElement.appendChild(pieceElement);
      }

      if (fi === 0) {
        const rankLabel = document.createElement("span");
        rankLabel.className = "coordinate rank-coordinate";
        rankLabel.textContent = rank;
        squareElement.appendChild(rankLabel);
      }
      if (ri === 7) {
        const fileLabel = document.createElement("span");
        fileLabel.className = "coordinate file-coordinate";
        fileLabel.textContent = file;
        squareElement.appendChild(fileLabel);
      }

      squareElement.addEventListener("click", () => handleSquareClick(square));
      squareElement.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          handleSquareClick(square);
        }
      });
      squareElement.addEventListener("dragover", event => {
        if (draggedSquare) event.preventDefault();
      });
      squareElement.addEventListener("drop", event => {
        event.preventDefault();
        const from = draggedSquare || event.dataTransfer?.getData("text/plain");
        draggedSquare = null;
        if (!from) return;
        selectedSquare = from;
        handleSquareClick(square);
      });
      board.appendChild(squareElement);
    }
  }
  updateStatus();
  updateMoveHistory();
  updateCapturedPieces();
}

function updateCapturedPieces() {
  const whiteCaptured = [];
  const blackCaptured = [];
  for (const move of chess.history({ verbose: true })) {
    if (!move.captured) continue;
    const victimColor = move.color === "w" ? "b" : "w";
    const capturedSymbol = pieces[victimColor][move.captured];
    (move.color === "w" ? whiteCaptured : blackCaptured).push(capturedSymbol);
  }
  const topColor = flipped ? "w" : "b";
  const bottomColor = flipped ? "b" : "w";
  const captures = { w: whiteCaptured, b: blackCaptured };
  const topCaptured = document.querySelector(".player-top .captured-pieces");
  const bottomCaptured = document.querySelector(".player-bottom .captured-pieces");
  topCaptured.textContent = captures[topColor].join(" ");
  bottomCaptured.textContent = captures[bottomColor].join(" ");
  topCaptured.setAttribute("aria-label", `${topColor === "w" ? "White" : "Black"} captured pieces`);
  bottomCaptured.setAttribute("aria-label", `${bottomColor === "w" ? "White" : "Black"} captured pieces`);
}

function updatePlayerRows() {
  const account = getActiveAccount();
  if (!account) return;

  const playerColor = opponent === "online" ? onlineSide : "w";
  const topColor = flipped ? "w" : "b";
  const bottomColor = flipped ? "b" : "w";
  const totalGames = account.wins + account.losses + account.draws;
  const botRatings = { easy: "800", medium: "1200", hard: "1600" };

  for (const [position, color] of [["top", topColor], ["bottom", bottomColor]]) {
    const row = document.querySelector(`.player-${position}`);
    const isLocalPlayer = color === playerColor;
    const name = isLocalPlayer
      ? account.name
      : opponent === "bot" && color === "b"
        ? "Chess Bot"
        : onlineOpponentName;
    const avatar = row.querySelector(".player-avatar");
    const initials = getInitials(name);

    row.querySelector(".player-info strong").textContent = name;
    row.querySelector(".player-info small").textContent = isLocalPlayer
      ? `${color === "w" ? "White" : "Black"} · ${account.rating} · ${account.wins}/${totalGames} wins`
      : opponent === "bot" && color === "b"
        ? `${color === "w" ? "White" : "Black"} · ${botRatings[botDifficulty]} · ${botDifficulty}`
        : `${color === "w" ? "White" : "Black"} · ${opponent === "local" ? "Local player" : "Online"}`;
    avatar.textContent = opponent === "bot" && color === "b" ? "♞" : initials;
    avatar.classList.toggle("bot-avatar", opponent === "bot" && color === "b");
    avatar.classList.toggle("human-avatar", !(opponent === "bot" && color === "b"));
  }
  updateClocks();
}

function handleSquareClick(square) {
  if (!gameStarted || gameConcluded || chess.isGameOver() || pendingPromotion || botThinking) return;
  if (opponent === "bot" && chess.turn() === "b") return;
  if (opponent === "online" && chess.turn() !== onlineSide) return;

  const piece = chess.get(square);
  if (!selectedSquare) {
    if (piece?.color === chess.turn()) {
      selectedSquare = square;
      renderBoard();
    }
    return;
  }
  if (piece?.color === chess.turn()) {
    selectedSquare = square;
    renderBoard();
    return;
  }

  const matchingMoves = getLegalMoves(selectedSquare).filter(move => move.to === square);
  if (!matchingMoves.length) {
    selectedSquare = null;
    renderBoard();
    return;
  }

  if (matchingMoves.some(move => move.promotion)) {
    pendingPromotion = { from: selectedSquare, to: square };
    showPromotionMenu();
    return;
  }
  makeMove(selectedSquare, square);
}

function showPromotionMenu() {
  promotionOptions.innerHTML = "";
  const color = chess.turn();
  for (const type of ["q","r","b","n"]) {
    const button = document.createElement("button");
    button.textContent = pieces[color][type];
    button.addEventListener("click", () => {
      if (!pendingPromotion) return;
      makeMove(pendingPromotion.from, pendingPromotion.to, type);
      pendingPromotion = null;
      promotionModal.classList.add("hidden");
    });
    promotionOptions.appendChild(button);
  }
  promotionModal.classList.remove("hidden");
}

function makeMove(from, to, promotion = "q") {
  try {
    chess.move({ from, to, promotion });
    selectedSquare = null;
    playMoveSound();

    if (puzzleActive && activePuzzle) {
      const correct = activePuzzle.move.from === from && activePuzzle.move.to === to;
      if (!correct) {
        chess.undo();
        puzzleStatus = "Not quite — try another move";
        document.getElementById("puzzle-board-status").textContent = puzzleStatus;
      } else {
        puzzleSolved++;
        puzzleStatus = "Correct! Puzzle solved";
        document.getElementById("puzzle-score").textContent = puzzleSolved;
        localStorage.setItem("pawnly-puzzles-solved", String(puzzleSolved));
        document.getElementById("puzzle-board-status").textContent = "Correct! Puzzle solved";
      }
    }

    renderBoard();
    if (opponent === "online") {
      if (cloudUser && currentCloudMatch?.status === "playing") {
        syncCloudMatch().catch(error => reportCloudError("Could not save your move", error));
      } else if (peerConnection?.open) {
        peerConnection.send({ type: "position", fen: chess.fen() });
      }
    }
    if (!puzzleActive && !chess.isGameOver() && opponent === "bot" && chess.turn() === "b") {
      scheduleBotMove();
    }
  } catch (error) {
    console.error(error);
  }
}

const botPieceValues = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

function evaluatePosition(game) {
  if (game.isCheckmate()) {
    return game.turn() === "w" ? 100000 : -100000;
  }
  if (game.isDraw() || game.isStalemate() || game.isThreefoldRepetition()) return 0;

  let score = 0;
  for (const rank of [1,2,3,4,5,6,7,8]) {
    for (const file of "abcdefgh") {
      const piece = game.get(file + rank);
      if (!piece) continue;
      let value = botPieceValues[piece.type];
      const rankIndex = rank - 1;
      const fileIndex = "abcdefgh".indexOf(file);
      const centerDistance = Math.abs(3.5 - fileIndex) + Math.abs(3.5 - rankIndex);
      const centralBonus = piece.type !== "k" ? Math.round((7 - centerDistance) * 4) : 0;
      const pawnBonus = piece.type === "p"
        ? (piece.color === "b" ? rankIndex : 7 - rankIndex) * 7
        : 0;
      score += (piece.color === "b" ? value : -value);
      score += (piece.color === "b" ? centralBonus + pawnBonus : -centralBonus - pawnBonus);
    }
  }
  score += (game.moves().length * (game.turn() === "b" ? 1 : -1));
  return score;
}

function orderedMoves(game) {
  return game.moves({ verbose: true }).sort((a, b) => {
    const moveScore = move => {
      let score = 0;
      if (move.captured) score += botPieceValues[move.captured] - botPieceValues[move.piece] / 10;
      if (move.promotion) score += botPieceValues[move.promotion];
      if (move.san.includes("+")) score += 80;
      if (move.san.includes("#")) score += 10000;
      return score;
    };
    return moveScore(b) - moveScore(a);
  });
}

function minimax(game, depth, alpha, beta, maximizing) {
  if (depth === 0 || game.isGameOver()) return evaluatePosition(game);

  const moves = orderedMoves(game);
  if (maximizing) {
    let best = -Infinity;
    for (const move of moves) {
      game.move({ from: move.from, to: move.to, promotion: move.promotion });
      best = Math.max(best, minimax(game, depth - 1, alpha, beta, false));
      game.undo();
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  }

  let best = Infinity;
  for (const move of moves) {
    game.move({ from: move.from, to: move.to, promotion: move.promotion });
    best = Math.min(best, minimax(game, depth - 1, alpha, beta, true));
    game.undo();
    beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return best;
}

function chooseBotMove() {
  const moves = chess.moves({ verbose: true });
  if (!moves.length) return null;

  if (botDifficulty === "easy") {
    const captures = moves.filter(move => move.captured);
    const checks = moves.filter(move => move.san.includes("+"));
    const pool = checks.length && Math.random() < .35
      ? checks
      : (captures.length && Math.random() < .45 ? captures : moves);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  const openingMoves = {
    "e4": ["e5", "c5", "e6", "d5"],
    "d4": ["d5", "Nf6"],
    "c4": ["e5", "Nf6"],
    "Nf3": ["d5", "Nf6"],
  };
  const history = chess.history();
  const firstMove = history[0];
  if (history.length <= 2 && openingMoves[firstMove]) {
    const candidates = openingMoves[firstMove]
      .map(san => moves.find(move => move.san.replace("+", "").replace("#", "") === san))
      .filter(Boolean);
    if (candidates.length) {
      return candidates[Math.floor(Math.random() * candidates.length)];
    }
  }

  const depth = botDifficulty === "hard" ? 3 : 2;
  let bestMove = moves[0];
  let bestScore = -Infinity;

  for (const move of orderedMoves(chess)) {
    chess.move({ from: move.from, to: move.to, promotion: move.promotion });
    const score = minimax(chess, depth - 1, -Infinity, Infinity, false);
    chess.undo();
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }
  return bestMove;
}

function scheduleBotMove() {
  botThinking = true;
  status.textContent = "Chess Bot is thinking...";
  clearTimeout(botTimer);
  botTimer = window.setTimeout(() => {
    if (gameConcluded || opponent !== "bot" || chess.isGameOver() || chess.turn() !== "b") {
      botThinking = false;
      return;
    }
    const move = chooseBotMove();
    if (move) chess.move({ from: move.from, to: move.to, promotion: move.promotion });
    botThinking = false;
    playMoveSound();
    renderBoard();
  }, botDifficulty === "hard" ? 850 : botDifficulty === "medium" ? 550 : 350);
}

function updateStatus() {
  document.getElementById("undo-button").disabled =
    chess.history().length === 0 || opponent === "online";
  if (puzzleActive && puzzleStatus) {
    status.textContent = puzzleStatus;
    return;
  }
  if (gameConcluded && !chess.isGameOver()) return;
  let message;
  if (chess.isCheckmate()) {
    gameConcluded = true;
    const winner = chess.turn() === "w" ? "b" : "w";
    message = `Checkmate — ${winner === "w" ? "White" : "Black"} wins`;
    const playerColor = opponent === "online" ? onlineSide : "w";
    recordGameResult(winner === playerColor ? "win" : "loss");
  }
  else if (chess.isStalemate()) {
    gameConcluded = true;
    message = "Draw — stalemate";
    recordGameResult("draw");
  }
  else if (chess.isThreefoldRepetition()) {
    gameConcluded = true;
    message = "Draw — repetition";
    recordGameResult("draw");
  }
  else if (chess.isInsufficientMaterial()) {
    gameConcluded = true;
    message = "Draw — insufficient material";
    recordGameResult("draw");
  }
  else if (chess.isDraw()) {
    gameConcluded = true;
    message = "Draw";
    recordGameResult("draw");
  }
  else {
    const player = chess.turn() === "w" ? "White" : "Black";
    message = `${player} to move${chess.isCheck() ? " — check" : ""}`;
  }
  status.textContent = message;
  updateClocks();
}

function updateMoveHistory() {
  const history = chess.history();
  moveList.innerHTML = "";
  if (!history.length) {
    moveList.innerHTML = '<div class="move-placeholder">The game has started</div>';
    return;
  }
  for (let i = 0; i < history.length; i += 2) {
    const row = document.createElement("div");
    row.className = "move-pair";
    const number = document.createElement("span");
    number.className = "move-number";
    number.textContent = `${Math.floor(i / 2) + 1}.`;
    const white = document.createElement("span");
    white.textContent = history[i];
    const black = document.createElement("span");
    black.textContent = history[i + 1] || "";
    if (i === history.length - 1) (history.length % 2 ? white : black).classList.add("current");
    row.append(number, white, black);
    moveList.appendChild(row);
  }
  moveList.scrollTop = moveList.scrollHeight;
}

function formatTime(seconds) {
  if (seconds <= 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${minutes}:${String(secs).padStart(2,"0")}`;
}

function startClock() {
  clearInterval(clockTimer);
  if (!gameStarted || timeControl === 0) return;
  clockTimer = setInterval(() => {
    if (chess.isGameOver() || gameConcluded) {
      clearInterval(clockTimer);
      return;
    }
    clocks[chess.turn()] = Math.max(0, clocks[chess.turn()] - 1);
    updateClocks();
    if (clocks[chess.turn()] === 0) {
      clearInterval(clockTimer);
      gameConcluded = true;
      status.textContent = `Time — ${chess.turn() === "w" ? "Black" : "White"} wins`;
      const winner = chess.turn() === "w" ? "b" : "w";
      const playerColor = opponent === "online" ? onlineSide : "w";
      recordGameResult(winner === playerColor ? "win" : "loss");
      if (cloudUser && currentCloudMatch?.status === "playing") {
        finishCloudMatch(winner, "timeout").catch(error =>
          reportCloudError("Could not save game result", error)
        );
      }
    }
  }, 1000);
}

function updateClocks() {
  const topClock = document.getElementById("top-clock");
  const bottomClock = document.getElementById("bottom-clock");
  const topColor = flipped ? "w" : "b";
  const bottomColor = flipped ? "b" : "w";
  topClock.textContent = timeControl === 0 ? "∞" : formatTime(clocks[topColor]);
  bottomClock.textContent = timeControl === 0 ? "∞" : formatTime(clocks[bottomColor]);
  topClock.classList.toggle("active", chess.turn() === topColor);
  bottomClock.classList.toggle("active", chess.turn() === bottomColor);
  topClock.classList.toggle("low-time", timeControl !== 0 && clocks[topColor] <= 10);
  bottomClock.classList.toggle("low-time", timeControl !== 0 && clocks[bottomColor] <= 10);
}

function getActiveAccount() {
  return cloudAccount || accounts.find(account => account.id === activeAccountId) || accounts[0];
}

function getInitials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

function renderAccounts() {
  const localSection = document.getElementById("local-account-section");
  const authForm = document.getElementById("cloud-auth-form");
  const signOutButton = document.getElementById("cloud-sign-out");
  const authStatus = document.getElementById("cloud-auth-status");
  localSection.classList.toggle("hidden", Boolean(cloudUser));
  authForm.classList.toggle("hidden", Boolean(cloudUser));
  signOutButton.classList.toggle("hidden", !cloudUser);
  authStatus.textContent = cloudUser
    ? cloudReady
      ? `Signed in as @${cloudAccount.username}. This account works across devices.`
      : "Signed in, but online setup is incomplete. Run supabase-schema.sql in Supabase."
    : "Sign in or create an online account to play friends across devices.";

  const accountList = document.getElementById("account-list");
  accountList.innerHTML = "";
  accounts.forEach(account => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `account-card${account.id === activeAccountId ? " active" : ""}`;
    button.textContent = account.name;
    button.addEventListener("click", () => selectAccount(account.id));
    accountList.appendChild(button);
  });
}

function renderActiveAccount() {
  const account = getActiveAccount();
  if (!account) return;
  const initials = getInitials(account.name);
  const totalGames = account.wins + account.losses + account.draws;
  const winRate = totalGames ? Math.round((account.wins / totalGames) * 100) : 0;

  document.querySelector("#top-profile-button span").textContent = initials;
  document.querySelector("#top-profile-button strong").textContent = account.name;
  document.querySelector("#profile-button .nav-icon").textContent = initials;
  document.querySelector("#profile-button > span:last-child").textContent = account.name;
  updatePlayerRows();

  document.getElementById("profile-avatar").textContent = initials;
  document.getElementById("profile-name").textContent = account.name;
  document.getElementById("profile-username").textContent =
    `@${account.username || account.name.toLowerCase().replace(/[^a-z0-9]+/g, "")} · Member since 2026`;
  document.getElementById("profile-wins").textContent = account.wins;
  document.getElementById("profile-losses").textContent = account.losses;
  document.getElementById("profile-draws").textContent = account.draws;
  document.getElementById("profile-win-rate").textContent = `${winRate}%`;
  document.getElementById("profile-rating").textContent = account.rating;
  renderAccounts();
}

function selectAccount(id) {
  if (cloudUser) {
    showToast("Log out before switching to a local demo account");
    return;
  }
  activeAccountId = id;
  localStorage.setItem("pawnly-active-account", id);
  renderActiveAccount();
  setupPresence();
  showToast(`${getActiveAccount().name} selected`);
}

function accountPresenceId(name) {
  const username = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `pawnly-user-${username || "player"}`;
}

function setupPresence() {
  if (cloudUser) {
    setupCloudPresence();
    return;
  }
  const account = getActiveAccount();
  if ("BroadcastChannel" in window) {
    presenceChannel?.close();
    presenceChannel = new BroadcastChannel("pawnly-presence");
    presenceChannel.onmessage = event => {
      const data = event.data;
      if (data?.type === "presence-query") {
        presenceChannel.postMessage({ type: "heartbeat", name: account.name });
      }
      if (data?.type === "heartbeat" && data.name) {
        presenceLastSeen.set(data.name.toLowerCase(), Date.now());
      }
      if (data?.type === "challenge" && data.toName?.toLowerCase() === account.name.toLowerCase()) {
        handlePresenceData(null, data);
      }
      if (data?.type === "challenge-declined" || data?.type === "challenge-accepted") {
        handlePresenceData(null, data);
      }
    };
    presenceChannel.postMessage({ type: "heartbeat", name: account.name });
    localStorage.setItem(`pawnly-presence-${account.name.toLowerCase()}`, String(Date.now()));
    clearInterval(presenceTimer);
    presenceTimer = window.setInterval(() => {
      presenceChannel?.postMessage({ type: "heartbeat", name: account.name });
      localStorage.setItem(`pawnly-presence-${account.name.toLowerCase()}`, String(Date.now()));
      for (const [name, seen] of presenceLastSeen) {
        if (Date.now() - seen > 5000) presenceLastSeen.delete(name);
      }
    }, 2000);
  }
  presencePeer?.destroy();
  if (!window.Peer) return;
  presencePeer = new Peer(accountPresenceId(account.name));
  presencePeer.on("connection", connection => {
    connection.on("open", () => connection.send({
      type: "presence",
      name: account.name
    }));
    connection.on("data", data => handlePresenceData(connection, data));
  });
  presencePeer.on("error", error => {
    if (error.type !== "unavailable-id") console.warn(error);
  });
}

function reportCloudError(action, error) {
  console.error(`${action}:`, error);
  showToast(`${action}: ${error.message || "Supabase request failed"}`);
}

function requireCloudAccount() {
  if (cloudUser && cloudReady && cloudAccount) return true;
  document.getElementById("profile-modal").classList.remove("hidden");
  showToast("Log in or create an online account first");
  return false;
}

async function loadCloudAccount(user) {
  if (cloudUser?.id === user.id && cloudReady) return;
  if (cloudLoadingUserId === user.id) return;
  cloudLoadingUserId = user.id;
  cloudUser = user;
  cloudReady = false;
  cloudAccount = {
    id: user.id,
    username: user.user_metadata?.username || user.email || "player",
    name: user.user_metadata?.display_name || user.user_metadata?.username || user.email || "Player",
    wins: 0,
    losses: 0,
    draws: 0,
    rating: 1200
  };
  renderActiveAccount();
  try {
    const { data: profile, error } = await supabase
      .from("profiles")
      .select("id, username, display_name, wins, losses, draws, rating")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (!profile) throw new Error("Online profile missing. Run supabase-schema.sql in the Supabase SQL Editor.");
    if (cloudUser?.id !== user.id) return;

    cloudAccount = {
      id: profile.id,
      username: profile.username,
      name: profile.display_name,
      wins: profile.wins,
      losses: profile.losses,
      draws: profile.draws,
      rating: profile.rating
    };
    cloudReady = true;
    activeAccountId = profile.id;
    renderActiveAccount();
    setupCloudPresence();
    subscribeToIncomingMatches();
    resumeCloudMatch().catch(error => reportCloudError("Could not resume online game", error));
  } finally {
    if (cloudLoadingUserId === user.id) cloudLoadingUserId = null;
  }
}

function stopCloudSession() {
  clearInterval(cloudPresenceTimer);
  clearInterval(friendsRefreshTimer);
  cloudPresenceTimer = null;
  friendsRefreshTimer = null;
  challengeChannel?.unsubscribe();
  matchChannel?.unsubscribe();
  challengeChannel = null;
  matchChannel = null;
  currentSubscribedMatchId = null;
  currentCloudMatch = null;
  incomingCloudMatch = null;
  cloudUser = null;
  cloudAccount = null;
  cloudReady = false;
  cloudLoadingUserId = null;
  renderActiveAccount();
}

function setupCloudPresence() {
  if (!cloudUser || !cloudReady || cloudPresenceTimer) return;
  const updatePresence = async () => {
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ last_seen_at: new Date().toISOString() })
        .eq("id", cloudUser.id);
      if (error) reportCloudError("Could not update online status", error);
    } catch (error) {
      reportCloudError("Could not update online status", error);
    }
  };
  updatePresence();
  cloudPresenceTimer = window.setInterval(updatePresence, 10000);
}

function subscribeToIncomingMatches() {
  challengeChannel?.unsubscribe();
  if (!cloudUser || !cloudReady) return;
  const userId = cloudUser.id;
  challengeChannel = supabase
    .channel(`pawnly-challenges-${cloudUser.id}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "matches",
      filter: `black_id=eq.${cloudUser.id}`
    }, async payload => {
      await showIncomingCloudChallenge(payload.new);
    })
    .subscribe(status => {
      if (status === "CHANNEL_ERROR") {
        showToast("Could not connect to online challenges");
      }
    });
  supabase.from("matches")
    .select("*")
    .eq("black_id", userId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .then(({ data, error }) => {
      if (error) reportCloudError("Could not load pending challenges", error);
      else if (data?.[0] && cloudUser?.id === userId) showIncomingCloudChallenge(data[0]);
    })
    .catch(error => reportCloudError("Could not load pending challenges", error));
}

async function showIncomingCloudChallenge(match) {
  if (!cloudUser || match.status !== "pending") return;
  const { data: challenger, error } = await supabase
    .from("profiles")
    .select("id, username, display_name")
    .eq("id", match.white_id)
    .maybeSingle();
  if (error) {
    reportCloudError("Could not load challenger", error);
    return;
  }
  incomingCloudMatch = { ...match, challenger };
  document.getElementById("challenge-title").textContent =
    `${challenger?.display_name || challenger?.username || "A friend"} challenged you`;
  document.getElementById("challenge-details").textContent =
    `Time control: ${match.time_control === 0 ? "Unlimited" : `${Math.floor(match.time_control / 60)} min`}`;
  document.getElementById("challenge-modal").classList.remove("hidden");
}

async function resumeCloudMatch() {
  if (!cloudUser) return;
  const userId = cloudUser.id;
  const { data: matches, error } = await supabase
    .from("matches")
    .select("*")
    .or(`white_id.eq.${userId},black_id.eq.${userId}`)
    .eq("status", "playing")
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  if (!matches?.length || cloudUser?.id !== userId) return;

  const match = matches[0];
  const opponentId = match.white_id === userId ? match.black_id : match.white_id;
  const { data: player, error: playerError } = await supabase
    .from("profiles")
    .select("username, display_name")
    .eq("id", opponentId)
    .maybeSingle();
  if (playerError) throw playerError;
  startCloudOnlineMatch(
    match,
    match.white_id === userId ? "w" : "b",
    player?.display_name || player?.username || "Friend"
  );
}

async function initializeCloudAuth() {
  supabase.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => {
      if (session?.user) {
        loadCloudAccount(session.user).catch(error => reportCloudError("Could not load online account", error));
      } else {
        stopCloudSession();
      }
    }, 0);
  });
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (data.session?.user) await loadCloudAccount(data.session.user);
}

async function signInToCloud(event) {
  event.preventDefault();
  const email = document.getElementById("cloud-email").value.trim();
  const password = document.getElementById("cloud-password").value;
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) reportCloudError("Could not log in", error);
  else document.getElementById("profile-modal").classList.add("hidden");
}

async function signUpToCloud() {
  if (!document.getElementById("cloud-auth-form").reportValidity()) return;
  const email = document.getElementById("cloud-email").value.trim();
  const password = document.getElementById("cloud-password").value;
  const username = document.getElementById("cloud-username").value.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    showToast("Username must be 3–20 letters, numbers, or underscores");
    return;
  }
  if (password.length < 8) {
    showToast("Password must contain at least 8 characters");
    return;
  }
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { username, display_name: username } }
  });
  if (error) {
    reportCloudError("Could not create account", error);
  } else if (!data.session) {
    showToast("Check your email to confirm the new account");
  } else {
    document.getElementById("profile-modal").classList.add("hidden");
  }
}

async function signOutFromCloud() {
  const { error } = await supabase.auth.signOut();
  if (error) reportCloudError("Could not log out", error);
  else document.getElementById("profile-modal").classList.add("hidden");
}

function handlePresenceData(connection, data) {
  if (data?.type === "challenge") {
    incomingChallenge = data;
    document.getElementById("challenge-title").textContent =
      `${data.fromName || "A friend"} challenged you`;
    document.getElementById("challenge-details").textContent =
      `Time control: ${data.time === 0 ? "Unlimited" : `${Math.floor(data.time / 60)} min`}`;
    document.getElementById("challenge-modal").classList.remove("hidden");
    challengePeerConnection = connection;
  }
  if (data?.type === "challenge-declined") {
    showToast(`${data.fromName || "Friend"} declined the challenge`);
  }
  if (data?.type === "challenge-accepted") {
    showToast("Challenge accepted — starting match");
  }
}

function openFriends() {
  if (!requireCloudAccount()) return;
  document.getElementById("friends-modal").classList.remove("hidden");
  renderFriends().catch(error => reportCloudError("Could not load friends", error));
  document.getElementById("friend-search-results").innerHTML = "";
  clearInterval(friendsRefreshTimer);
  friendsRefreshTimer = window.setInterval(() => {
    if (!document.getElementById("friends-modal").classList.contains("hidden")) {
      renderFriends().catch(error => reportCloudError("Could not refresh friends", error));
    }
  }, 10000);
}

async function renderFriends() {
  if (cloudUser) {
    await renderCloudFriends();
    return;
  }
  const list = document.getElementById("friends-list");
  list.innerHTML = "";
  const activeName = getActiveAccount().name;
  friends
    .filter(friend => friend.name !== activeName)
    .forEach(friend => {
      const card = document.createElement("div");
      card.className = "friend-card";
      card.innerHTML =
        `<div class="friend-avatar">${getInitials(friend.name)}</div>` +
        `<div><strong>${friend.name}</strong><small class="friend-status" data-friend="${friend.username}"><span class="presence-dot"></span>Checking...</small></div>` +
        `<div class="friend-actions"><button type="button" class="invite-button" disabled>Invite</button></div>`;
      const status = card.querySelector(".friend-status");
      const invite = card.querySelector(".invite-button");
      checkFriendPresence(friend, status, invite);
      list.appendChild(card);
    });
}

async function renderCloudFriends() {
  const userId = cloudUser.id;
  const { data: connections, error } = await supabase
    .from("friendships")
    .select("id, sender_id, recipient_id, status")
    .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`);
  if (error) throw error;

  const requests = connections.filter(row => row.status === "pending" && row.recipient_id === userId);
  const accepted = connections.filter(row => row.status === "accepted");
  const profileIds = [...new Set([
    ...requests.map(row => row.sender_id),
    ...accepted.map(row => row.sender_id === userId ? row.recipient_id : row.sender_id)
  ])];
  const profilesById = new Map();
  if (profileIds.length) {
    const { data: profiles, error: profileError } = await supabase
      .from("profiles")
      .select("id, username, display_name, last_seen_at")
      .in("id", profileIds);
    if (profileError) throw profileError;
    for (const profile of profiles) profilesById.set(profile.id, profile);
  }

  const requestsList = document.getElementById("friend-requests");
  requestsList.innerHTML = "";
  for (const request of requests) {
    const profile = profilesById.get(request.sender_id);
    if (!profile) continue;
    const card = createFriendCard(profile, "Wants to be your friend");
    const actions = card.querySelector(".friend-actions");
    const accept = document.createElement("button");
    accept.textContent = "Accept";
    accept.addEventListener("click", async () => {
      try {
        const { error: acceptError } = await supabase
          .from("friendships")
          .update({ status: "accepted" })
          .eq("id", request.id);
        if (acceptError) reportCloudError("Could not accept friend request", acceptError);
        else renderFriends().catch(error => reportCloudError("Could not refresh friends", error));
      } catch (acceptError) {
        reportCloudError("Could not accept friend request", acceptError);
      }
    });
    const decline = document.createElement("button");
    decline.textContent = "Decline";
    decline.className = "secondary-friend-action";
    decline.addEventListener("click", async () => {
      try {
        const { error: declineError } = await supabase
          .from("friendships")
          .update({ status: "declined" })
          .eq("id", request.id);
        if (declineError) reportCloudError("Could not decline friend request", declineError);
        else renderFriends().catch(error => reportCloudError("Could not refresh friends", error));
      } catch (declineError) {
        reportCloudError("Could not decline friend request", declineError);
      }
    });
    actions.append(accept, decline);
    requestsList.appendChild(card);
  }
  if (!requestsList.children.length) {
    requestsList.innerHTML = '<p class="move-placeholder">No pending friend requests</p>';
  }

  const friendsList = document.getElementById("friends-list");
  friendsList.innerHTML = "";
  for (const relation of accepted) {
    const friendId = relation.sender_id === userId ? relation.recipient_id : relation.sender_id;
    const profile = profilesById.get(friendId);
    if (!profile) continue;
    const lastSeen = profile.last_seen_at ? Date.parse(profile.last_seen_at) : 0;
    const isOnline = lastSeen > 0 && Date.now() - lastSeen < 30000;
    const card = createFriendCard(profile, isOnline ? "Online" : "Offline");
    const invite = document.createElement("button");
    invite.textContent = "Challenge";
    invite.disabled = !isOnline;
    invite.addEventListener("click", () => sendChallenge(profile));
    card.querySelector(".friend-actions").appendChild(invite);
    friendsList.appendChild(card);
  }
  if (!friendsList.children.length) {
    friendsList.innerHTML = '<p class="move-placeholder">Add friends by username to play together.</p>';
  }
}

function createFriendCard(profile, statusText) {
  const card = document.createElement("div");
  card.className = "friend-card";
  const avatar = document.createElement("div");
  avatar.className = "friend-avatar";
  avatar.textContent = getInitials(profile.display_name || profile.username);
  const details = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = profile.display_name || profile.username;
  const status = document.createElement("small");
  if (statusText === "Online" || statusText === "Offline") {
    const dot = document.createElement("span");
    dot.className = `presence-dot${statusText === "Online" ? " online" : ""}`;
    status.append(dot);
  }
  status.append(document.createTextNode(statusText));
  details.append(name, status);
  const actions = document.createElement("div");
  actions.className = "friend-actions";
  card.append(avatar, details, actions);
  return card;
}

async function searchCloudFriend(query) {
  if (!requireCloudAccount()) return;
  const username = query.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    showToast("Enter a username (3–20 letters, numbers, or underscores)");
    return;
  }
  const results = document.getElementById("friend-search-results");
  results.innerHTML = "";
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, username, display_name")
    .eq("username", username)
    .maybeSingle();
  if (error) throw error;
  if (!profile || profile.id === cloudUser.id) {
    results.innerHTML = '<p class="move-placeholder">No other player found with that username.</p>';
    return;
  }

  const { data: existing, error: relationError } = await supabase
    .from("friendships")
    .select("id, sender_id, recipient_id, status")
    .or(`sender_id.eq.${cloudUser.id},recipient_id.eq.${cloudUser.id}`);
  if (relationError) throw relationError;
  const relation = existing.find(row =>
    (row.sender_id === profile.id || row.recipient_id === profile.id)
  );
  const card = createFriendCard(profile, relation
    ? relation.status === "accepted"
      ? "Already friends"
      : relation.recipient_id === cloudUser.id
        ? "Sent you a request"
        : "Request pending"
    : `@${profile.username}`);
  const button = document.createElement("button");
  button.textContent = relation ? (relation.status === "accepted" ? "Friends" : "Pending") : "Add friend";
  button.disabled = Boolean(relation);
  button.addEventListener("click", async () => {
    const { error: requestError } = await supabase.from("friendships").insert({
      sender_id: cloudUser.id,
      recipient_id: profile.id
    });
    if (requestError) reportCloudError("Could not send friend request", requestError);
    else {
      showToast(`Friend request sent to ${profile.display_name || profile.username}`);
      searchCloudFriend(username).catch(error => reportCloudError("Could not refresh search", error));
    }
  });
  card.querySelector(".friend-actions").appendChild(button);
  results.appendChild(card);
}

function checkFriendPresence(friend, statusElement, inviteButton) {
  presenceChannel?.postMessage({ type: "presence-query" });
  const markOnline = () => {
    if (statusElement.innerHTML.includes("Online")) return;
    statusElement.innerHTML = '<span class="presence-dot online"></span>Online';
    inviteButton.disabled = false;
    inviteButton.onclick = () => sendChallenge(friend);
  };

  const refreshPresence = () => {
    presenceChannel?.postMessage({ type: "presence-query" });
    const broadcastSeen = presenceLastSeen.get(friend.name.toLowerCase());
    const storedSeen = Number(localStorage.getItem(`pawnly-presence-${friend.name.toLowerCase()}`) || 0);
    const lastSeen = Math.max(
      broadcastSeen || 0,
      storedSeen || 0
    );
    if (lastSeen && Date.now() - lastSeen < 15000) markOnline();
    else {
      statusElement.innerHTML = '<span class="presence-dot"></span>Offline';
      inviteButton.disabled = true;
    }
  };

  refreshPresence();
  const presenceTimer = window.setInterval(refreshPresence, 2000);
  statusElement.dataset.presenceTimer = String(presenceTimer);
  if (!window.Peer) return;
  const checker = new Peer();
  checker.on("open", () => {
    const connection = checker.connect(accountPresenceId(friend.name));
    let opened = false;
    connection.on("open", () => {
      opened = true;
      statusElement.innerHTML = '<span class="presence-dot online"></span>Online';
      inviteButton.disabled = false;
      inviteButton.addEventListener("click", () => sendChallenge(friend));
      connection.send({ type: "presence-check", name: getActiveAccount().name });
      window.setTimeout(() => checker.destroy(), 300);
    });
    connection.on("error", () => {
      if (!opened) {
        statusElement.innerHTML = '<span class="presence-dot"></span>Offline';
        inviteButton.disabled = true;
      }
    });
    window.setTimeout(() => {
      if (!opened) {
        statusElement.innerHTML = '<span class="presence-dot"></span>Offline';
        inviteButton.disabled = true;
        checker.destroy();
      }
    }, 1800);
  });
}

function sendChallenge(friend) {
  if (cloudUser) {
    createCloudChallenge(friend).catch(error => reportCloudError("Could not send challenge", error));
    return;
  }
  if (!window.Peer) return;
  const roomIdValue = Math.random().toString(36).slice(2, 8).toUpperCase();
  const sender = getActiveAccount();
  const challenge = {
    type: "challenge",
    roomId: roomIdValue,
    time: timeControl,
    fromName: sender.name,
    toName: friend.name
  };
  presenceChannel?.postMessage(challenge);

  const senderPeer = new Peer();
  senderPeer.on("open", () => {
    const connection = senderPeer.connect(accountPresenceId(friend.name));
    challengePeerConnection = connection;
    connection.on("open", () => {
      connection.send(challenge);
      showToast(`Challenge sent to ${friend.name}`);
      startChallengeHost(roomIdValue, timeControl, friend.name);
    });
    connection.on("data", data => handlePresenceData(connection, data));
  });
}

async function createCloudChallenge(friend) {
  if (!requireCloudAccount()) return;
  const { data: match, error } = await supabase
    .from("matches")
    .insert({
      white_id: cloudUser.id,
      black_id: friend.id,
      time_control: timeControl,
      white_clock: timeControl,
      black_clock: timeControl
    })
    .select("*")
    .single();
  if (error) throw error;

  currentCloudMatch = {
    ...match,
    opponentName: friend.display_name || friend.username
  };
  clearInterval(clockTimer);
  opponent = "online";
  onlineSide = "w";
  onlineOpponentName = currentCloudMatch.opponentName;
  flipped = false;
  gameStarted = false;
  gameConcluded = false;
  chess.reset();
  clocks = { w: timeControl, b: timeControl };
  document.getElementById("friends-modal").classList.add("hidden");
  document.getElementById("mode-title").textContent = "Online Match";
  document.getElementById("mode-subtitle").textContent = "Waiting for friend";
  updatePlayerRows();
  renderBoard();
  subscribeToMatch(match.id);
  showToast(`Challenge sent to ${onlineOpponentName}`);
}

function subscribeToMatch(matchId) {
  if (currentSubscribedMatchId === matchId) return;
  matchChannel?.unsubscribe();
  currentSubscribedMatchId = matchId;
  matchChannel = supabase
    .channel(`pawnly-match-${matchId}`)
    .on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: "matches",
      filter: `id=eq.${matchId}`
    }, payload => {
      const match = payload.new;
      if (match.status === "declined") {
        showToast("Your friend declined the challenge");
        currentCloudMatch = null;
        return;
      }
      if (match.status === "playing" && !gameStarted) {
        const opponentName = currentCloudMatch?.opponentName || incomingCloudMatch?.challenger?.display_name || "Friend";
        startCloudOnlineMatch(match, match.white_id === cloudUser.id ? "w" : "b", opponentName);
        return;
      }
      if (match.status === "playing" && match.fen !== chess.fen()) {
        applyCloudMatchPosition(match);
      }
      if (match.status === "finished" && !gameConcluded) {
        applyCloudMatchPosition(match);
        if (!resultRecorded) {
          recordGameResult(
            match.result === "draw"
              ? "draw"
              : match.winner_id === cloudUser.id
                ? "win"
                : "loss"
          );
        }
        gameConcluded = true;
        status.textContent = match.result === "draw"
          ? "Game over — draw"
          : `${match.winner_id === cloudUser.id ? "You win" : "Your friend wins"} — ${match.end_reason || "game finished"}`;
        clearInterval(clockTimer);
      }
    })
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "match_messages",
      filter: `match_id=eq.${matchId}`
    }, payload => {
      const isMine = payload.new.sender_id === cloudUser?.id;
      appendChatMessage(isMine ? "You" : onlineOpponentName, payload.new.content, payload.new.id);
    })
    .subscribe(status => {
      if (status === "CHANNEL_ERROR") showToast("Could not sync this game");
    });
}

function startCloudOnlineMatch(match, side, opponentName) {
  currentCloudMatch = match;
  opponent = "online";
  onlineSide = side;
  onlineOpponentName = opponentName || "Friend";
  timeControl = match.time_control;
  flipped = side === "b";
  chess.reset();
  if (match.fen && match.fen !== "start") chess.load(match.fen);
  selectedSquare = null;
  pendingPromotion = null;
  gameConcluded = false;
  resultRecorded = false;
  clocks = { w: match.white_clock, b: match.black_clock };
  gameStarted = true;
  document.getElementById("mode-title").textContent = "Online Match";
  document.getElementById("mode-subtitle").textContent =
    `${timeControl === 0 ? "Unlimited" : `${Math.floor(timeControl / 60)} min`} · Friend · ${side === "w" ? "White" : "Black"}`;
  document.getElementById("friends-modal").classList.add("hidden");
  subscribeToMatch(match.id);
  renderedChatIds.clear();
  document.getElementById("chat-messages").innerHTML = "";
  loadCloudChat(match.id).catch(error => reportCloudError("Could not load match chat", error));
  updatePlayerRows();
  startClock();
  renderBoard();
  showToast("Challenge accepted — game started");
}

async function loadCloudChat(matchId) {
  const { data: messages, error } = await supabase
    .from("match_messages")
    .select("id, sender_id, content")
    .eq("match_id", matchId)
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw error;
  for (const message of messages) {
    appendChatMessage(
      message.sender_id === cloudUser.id ? "You" : onlineOpponentName,
      message.content,
      message.id
    );
  }
}

function appendChatMessage(sender, text, messageId = null) {
  if (messageId && renderedChatIds.has(messageId)) return;
  if (messageId) renderedChatIds.add(messageId);
  const chatMessages = document.getElementById("chat-messages");
  const line = document.createElement("div");
  line.className = "chat-line";
  const name = document.createElement("strong");
  const content = document.createElement("span");
  name.textContent = sender;
  content.textContent = text;
  line.append(name, content);
  chatMessages.appendChild(line);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function applyCloudMatchPosition(match) {
  try {
    if (match.fen && match.fen !== "start" && match.fen !== chess.fen()) chess.load(match.fen);
    clocks = { w: match.white_clock, b: match.black_clock };
    selectedSquare = null;
    pendingPromotion = null;
    updateClocks();
    renderBoard();
  } catch (error) {
    reportCloudError("Could not sync the game position", error);
  }
}

async function syncCloudMatch() {
  if (!cloudUser || !currentCloudMatch || currentCloudMatch.status !== "playing") return;
  const winnerColor = chess.isCheckmate()
    ? chess.turn() === "w" ? "b" : "w"
    : null;
  const update = {
    fen: chess.fen(),
    turn: chess.turn(),
    white_clock: Math.ceil(clocks.w),
    black_clock: Math.ceil(clocks.b),
    status: chess.isGameOver() ? "finished" : "playing",
    result: chess.isGameOver() ? winnerColor ? winnerColor === "w" ? "white" : "black" : "draw" : null,
    winner_id: winnerColor
      ? winnerColor === "w" ? currentCloudMatch.white_id : currentCloudMatch.black_id
      : null,
    end_reason: chess.isCheckmate() ? "checkmate" : chess.isGameOver() ? "draw" : null,
    updated_at: new Date().toISOString()
  };
  const { error } = await supabase
    .from("matches")
    .update(update)
    .eq("id", currentCloudMatch.id);
  if (error) throw error;
  currentCloudMatch = { ...currentCloudMatch, ...update };
}

async function finishCloudMatch(winnerColor, reason) {
  if (!cloudUser || !currentCloudMatch) return;
  const update = {
    status: "finished",
    winner_id: winnerColor === "w" ? currentCloudMatch.white_id : currentCloudMatch.black_id,
    result: winnerColor === "w" ? "white" : "black",
    end_reason: reason,
    white_clock: Math.ceil(clocks.w),
    black_clock: Math.ceil(clocks.b),
    updated_at: new Date().toISOString()
  };
  const { error } = await supabase.from("matches").update(update).eq("id", currentCloudMatch.id);
  if (error) throw error;
  currentCloudMatch = { ...currentCloudMatch, ...update };
}

function startChallengeHost(room, seconds, opponentName = "Friend") {
  opponent = "online";
  onlineSide = "w";
  onlineOpponentName = opponentName;
  flipped = false;
  timeControl = seconds;
  chess.reset();
  gameConcluded = false;
  resultRecorded = false;
  clocks = { w: seconds, b: seconds };
  roomId = room;
  gameStarted = true;
  document.getElementById("friends-modal").classList.add("hidden");
  document.getElementById("mode-title").textContent = "Online Match";
  document.getElementById("mode-subtitle").textContent =
    `${seconds === 0 ? "Unlimited" : `${Math.floor(seconds / 60)} min`} · Friend`;
  updatePlayerRows();
  peer?.destroy();
  peer = new Peer(`pawnly-${room}`);
  peer.on("connection", connection => {
    peerConnection = connection;
    connection.on("open", () => connection.send({ type: "position", fen: chess.fen() }));
    connection.on("data", data => applyOnlinePosition(data));
  });
  startClock();
  renderBoard();
  showToast("Waiting for your friend...");
}

function startAcceptedChallenge(data, guest = true) {
  opponent = "online";
  onlineSide = guest ? "b" : "w";
  onlineOpponentName = data.fromName || "Friend";
  flipped = onlineSide === "b";
  timeControl = data.time ?? 600;
  chess.reset();
  gameConcluded = false;
  resultRecorded = false;
  clocks = { w: timeControl, b: timeControl };
  roomId = data.roomId;
  gameStarted = true;
  document.getElementById("challenge-modal").classList.add("hidden");
  document.getElementById("friends-modal").classList.add("hidden");
  document.getElementById("mode-title").textContent = "Online Match";
  document.getElementById("mode-subtitle").textContent =
    `${timeControl === 0 ? "Unlimited" : `${Math.floor(timeControl / 60)} min`} · Friend`;
  updatePlayerRows();
  if (guest) setupOnlineGuest();
  startClock();
  renderBoard();
}

function recordGameResult(result) {
  if (resultRecorded || opponent === "bot") return;
  resultRecorded = true;
  const account = getActiveAccount();
  if (!account) return;

  if (result === "win") {
    account.wins++;
    account.rating += 12;
  } else if (result === "loss") {
    account.losses++;
    account.rating -= 10;
  } else {
    account.draws++;
    account.rating += 2;
  }

  localStorage.setItem("pawnly-accounts", JSON.stringify(accounts));
  if (cloudUser && cloudAccount) {
    const cloudStats = {
      wins: cloudAccount.wins,
      losses: cloudAccount.losses,
      draws: cloudAccount.draws,
      rating: cloudAccount.rating
    };
    supabase.from("profiles").update(cloudStats).eq("id", cloudUser.id)
      .then(({ error }) => {
        if (error) reportCloudError("Could not save online stats", error);
      })
      .catch(error => reportCloudError("Could not save online stats", error));
  }
  renderActiveAccount();
}

function resetGame() {
  clearTimeout(botTimer);
  chess.reset();
  selectedSquare = null;
  pendingPromotion = null;
  botThinking = false;
  resultRecorded = false;
  gameConcluded = false;
  clocks = { w: timeControl, b: timeControl };
  gameStarted = true;
  promotionModal.classList.add("hidden");
  document.getElementById("mode-title").textContent = opponent === "bot" ? "Quick Play" : "Friend Match";
  document.getElementById("mode-subtitle").textContent =
    `${timeControl === 0 ? "Unlimited" : `${Math.floor(timeControl/60)} min`} · Casual`;
  document.getElementById("top-name").textContent = opponent === "bot" ? "Chess Bot" : "Friend";
  const botRatings = { easy: "800", medium: "1200", hard: "1600" };
  document.getElementById("top-rating").textContent = opponent === "bot"
    ? `${botRatings[botDifficulty]} · ${botDifficulty}`
    : "Casual";
  if (opponent === "online") setupOnlineHost();
  else updatePlayerRows();
  startClock();
  renderBoard();
}

function setupOnlineHost() {
  if (!window.Peer) {
    showToast("Online multiplayer could not load");
    return;
  }
  peer?.destroy();
  roomId = Math.random().toString(36).slice(2, 8).toUpperCase();
  onlineSide = "w";
  flipped = false;
  updatePlayerRows();
  const shareUrl = `${location.origin}${location.pathname}#room=${roomId}`;
  history.replaceState(null, "", `#room=${roomId}`);
  peer = new Peer(`pawnly-${roomId}`);

  peer.on("open", () => {
    navigator.clipboard?.writeText(shareUrl);
    showToast("Invite link copied");
  });
  peer.on("connection", connection => {
    peerConnection = connection;
    connection.on("open", () => {
      connection.send({ type: "position", fen: chess.fen() });
      showToast("Sergio's friend connected");
    });
    connection.on("data", data => applyOnlinePosition(data));
  });
  peer.on("error", error => showToast(error.type === "unavailable-id" ? "Room already in use" : "Could not create room"));
}

function setupOnlineGuest() {
  if (!window.Peer || !roomId) return;
  if (!peer) peer = new Peer();
  onlineSide = "b";
  opponent = "online";
  flipped = true;
  updatePlayerRows();
  document.getElementById("mode-title").textContent = "Online Match";
  document.getElementById("mode-subtitle").textContent = "Friend · Black";
  document.getElementById("top-name").textContent = onlineOpponentName;
  document.getElementById("top-rating").textContent = "White · Online";
  peer.on("open", () => {
    peerConnection = peer.connect(`pawnly-${roomId}`);
    peerConnection.on("open", () => showToast("Connected to friend"));
    peerConnection.on("data", data => applyOnlinePosition(data));
  });
  peer.on("error", () => showToast("Could not join room"));
}

function applyVisualSettings(save = false) {
  const boardThemes = {
    classic: ["#eeeed2", "#769656"],
    blue: ["#dce6ed", "#7190a8"],
    green: ["#e8edc9", "#6f9c58"],
    purple: ["#ddd0df", "#80648e"]
  };
  const pieceThemes = {
    classic: ["#fffdf4", "#252525"],
    gold: ["#ffe59a", "#8a6127"],
    silver: ["#eef3f4", "#697277"]
  };
  const board = boardThemes[boardTheme] || boardThemes.classic;
  const pieces = pieceThemes[pieceTheme] || pieceThemes.classic;
  document.documentElement.style.setProperty("--cream", board[0]);
  document.documentElement.style.setProperty("--brown", board[1]);
  document.documentElement.style.setProperty("--white-piece", pieces[0]);
  document.documentElement.style.setProperty("--black-piece", pieces[1]);
  if (save) {
    localStorage.setItem("pawnly-board-theme", boardTheme);
    localStorage.setItem("pawnly-piece-theme", pieceTheme);
  }
}

function applyOnlinePosition(data) {
  if (data?.type !== "position" || !data.fen) return;
  try {
    chess.load(data.fen);
    selectedSquare = null;
    pendingPromotion = null;
    renderBoard();
  } catch (error) {
    console.error(error);
  }
}

function playMoveSound() {
  if (!soundEnabled) return;
  try {
    const context = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 160;
    gain.gain.setValueAtTime(.035, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .06);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + .06);
  } catch {}
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.remove("hidden");
  window.setTimeout(() => toast.classList.add("hidden"), 2200);
}

const newGameModal = document.getElementById("new-game-modal");
document.getElementById("new-game").addEventListener("click", () => newGameModal.classList.remove("hidden"));
document.getElementById("modal-close").addEventListener("click", () => newGameModal.classList.add("hidden"));
newGameModal.addEventListener("click", event => {
  if (event.target === newGameModal) newGameModal.classList.add("hidden");
});

document.querySelectorAll(".choice-card").forEach(card => card.addEventListener("click", () => {
  document.querySelectorAll(".choice-card").forEach(item => item.classList.remove("selected"));
  card.classList.add("selected");
  opponent = card.dataset.opponent;
}));

document.querySelectorAll(".time-options button").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".time-options button").forEach(item => item.classList.remove("selected"));
  button.classList.add("selected");
  timeControl = Number(button.dataset.time);
}));

document.querySelectorAll(".difficulty-options button").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".difficulty-options button").forEach(item => item.classList.remove("selected"));
  button.classList.add("selected");
  botDifficulty = button.dataset.difficulty;
}));

document.getElementById("start-game").addEventListener("click", () => {
  newGameModal.classList.add("hidden");
  if (opponent === "online") {
    openFriends();
    return;
  }
  resetGame();
});

document.getElementById("undo-button").addEventListener("click", () => {
  if (!chess.history().length) return;
  clearTimeout(botTimer);
  chess.undo();
  if (opponent === "bot" && chess.turn() === "b") chess.undo();
  selectedSquare = null;
  botThinking = false;
  gameConcluded = false;
  resultRecorded = false;
  renderBoard();
  if (opponent === "online" && peerConnection?.open) {
    peerConnection.send({ type: "position", fen: chess.fen() });
  }
});

document.getElementById("flip-button").addEventListener("click", () => {
  flipped = !flipped;
  selectedSquare = null;
  updatePlayerRows();
  updateCapturedPieces();
  renderBoard();
});

document.getElementById("resign-button").addEventListener("click", () => {
  if (!gameStarted || gameConcluded || chess.isGameOver()) return;
  clearInterval(clockTimer);
  clearTimeout(botTimer);
  gameConcluded = true;
  status.textContent = `${opponent === "bot" ? "Chess Bot" : "Friend"} wins — resignation`;
  recordGameResult("loss");
  if (cloudUser && currentCloudMatch?.status === "playing") {
    const winner = onlineSide === "w" ? "b" : "w";
    finishCloudMatch(winner, "resignation").catch(error =>
      reportCloudError("Could not save resignation", error)
    );
  }
  showToast("You resigned");
});

document.querySelectorAll(".panel-tab").forEach(tab => tab.addEventListener("click", () => {
  document.querySelectorAll(".panel-tab").forEach(item => item.classList.remove("active"));
  tab.classList.add("active");
  document.getElementById("moves-panel").classList.toggle("hidden", tab.dataset.panel !== "moves");
  document.getElementById("chat-panel").classList.toggle("hidden", tab.dataset.panel !== "chat");
}));

document.getElementById("chat-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = document.getElementById("chat-input");
  const message = input.value.trim();
  if (!message) return;
  if (cloudUser && currentCloudMatch?.status === "playing") {
    try {
      const { error } = await supabase.from("match_messages").insert({
        match_id: currentCloudMatch.id,
        sender_id: cloudUser.id,
        content: message.slice(0, 300)
      });
      if (error) {
        reportCloudError("Could not send chat message", error);
        return;
      }
      input.value = "";
    } catch (error) {
      reportCloudError("Could not send chat message", error);
      return;
    }
    return;
  }
  const chatMessages = document.getElementById("chat-messages");
  appendChatMessage("You", message);
  input.value = "";
});

document.getElementById("sound-button").addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  showToast(soundEnabled ? "Sound on" : "Sound off");
});

document.getElementById("settings-button").addEventListener("click", () => {
  document.getElementById("settings-modal").classList.remove("hidden");
});

const settingsModal = document.getElementById("settings-modal");
document.getElementById("settings-modal-close").addEventListener("click", () => settingsModal.classList.add("hidden"));
settingsModal.addEventListener("click", event => {
  if (event.target === settingsModal) settingsModal.classList.add("hidden");
});

document.querySelectorAll("#board-themes .theme-option").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll("#board-themes .theme-option").forEach(item => item.classList.remove("selected"));
  button.classList.add("selected");
  boardTheme = button.dataset.theme;
  applyVisualSettings();
  setupPresence();
}));

document.querySelectorAll("#piece-themes .piece-option").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll("#piece-themes .piece-option").forEach(item => item.classList.remove("selected"));
  button.classList.add("selected");
  pieceTheme = button.dataset.pieces;
  applyVisualSettings();
}));

document.getElementById("apply-settings").addEventListener("click", () => {
  applyVisualSettings(true);
  settingsModal.classList.add("hidden");
  showToast("Appearance updated");
});

document.querySelectorAll(".nav-item[data-view]").forEach(item => item.addEventListener("click", () => {
  document.querySelectorAll(".nav-item[data-view]").forEach(nav => nav.classList.remove("active"));
  item.classList.add("active");
  if (item.dataset.view === "puzzles") openPuzzles();
  else if (item.dataset.view === "friends") openFriends();
  else if (item.dataset.view !== "play") showToast(`${item.textContent.trim()} is ready for the next update`);
}));

const profileModal = document.getElementById("profile-modal");
document.getElementById("profile-button").addEventListener("click", () => profileModal.classList.remove("hidden"));
document.getElementById("top-profile-button").addEventListener("click", () => profileModal.classList.remove("hidden"));
document.getElementById("profile-modal-close").addEventListener("click", () => profileModal.classList.add("hidden"));
document.getElementById("cloud-auth-form").addEventListener("submit", event => {
  signInToCloud(event).catch(error => reportCloudError("Could not log in", error));
});
document.getElementById("cloud-sign-up").addEventListener("click", () => {
  signUpToCloud().catch(error => reportCloudError("Could not create account", error));
});
document.getElementById("cloud-sign-out").addEventListener("click", () => {
  signOutFromCloud().catch(error => reportCloudError("Could not log out", error));
});
profileModal.addEventListener("click", event => {
  if (event.target === profileModal) profileModal.classList.add("hidden");
});

const friendsModal = document.getElementById("friends-modal");
document.getElementById("friends-modal-close").addEventListener("click", () => {
  friendsModal.classList.add("hidden");
  clearInterval(friendsRefreshTimer);
});
friendsModal.addEventListener("click", event => {
  if (event.target === friendsModal) {
    friendsModal.classList.add("hidden");
    clearInterval(friendsRefreshTimer);
  }
});

document.getElementById("friend-search-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = document.getElementById("friend-search");
  const query = input.value.trim();
  if (!query) return;
  try {
    await searchCloudFriend(query);
    input.value = "";
  } catch (error) {
    reportCloudError("Could not search players", error);
  }
});

document.getElementById("decline-challenge").addEventListener("click", () => {
  if (incomingCloudMatch) {
    const declined = incomingCloudMatch;
    incomingCloudMatch = null;
    document.getElementById("challenge-modal").classList.add("hidden");
    supabase.from("matches").update({ status: "declined" }).eq("id", declined.id)
      .then(({ error }) => {
        if (error) reportCloudError("Could not decline challenge", error);
      })
      .catch(error => reportCloudError("Could not decline challenge", error));
    return;
  }
  presenceChannel?.postMessage({
    type: "challenge-declined",
    fromName: getActiveAccount().name
  });
  if (challengePeerConnection?.open) {
    challengePeerConnection.send({
      type: "challenge-declined",
      fromName: getActiveAccount().name
    });
  }
  incomingChallenge = null;
  document.getElementById("challenge-modal").classList.add("hidden");
});

document.getElementById("accept-challenge").addEventListener("click", () => {
  if (incomingCloudMatch) {
    const challenge = incomingCloudMatch;
    supabase.from("matches")
      .update({ status: "playing", updated_at: new Date().toISOString() })
      .eq("id", challenge.id)
      .select("*")
      .single()
      .then(({ data: match, error }) => {
        if (error) {
          reportCloudError("Could not accept challenge", error);
          return;
        }
        incomingCloudMatch = null;
        document.getElementById("challenge-modal").classList.add("hidden");
        startCloudOnlineMatch(
          match,
          "b",
          challenge.challenger?.display_name || challenge.challenger?.username || "Friend"
        );
      })
      .catch(error => reportCloudError("Could not accept challenge", error));
    return;
  }
  if (!incomingChallenge) return;
  presenceChannel?.postMessage({
    type: "challenge-accepted",
    roomId: incomingChallenge.roomId,
    time: incomingChallenge.time,
    fromName: getActiveAccount().name
  });
  if (challengePeerConnection?.open) {
    challengePeerConnection.send({
      type: "challenge-accepted",
      roomId: incomingChallenge.roomId,
      time: incomingChallenge.time,
      fromName: getActiveAccount().name
    });
  }
  const accepted = incomingChallenge;
  incomingChallenge = null;
  startAcceptedChallenge(accepted, true);
});

const puzzleModal = document.getElementById("puzzle-modal");
const puzzleOptions = document.getElementById("puzzle-options");

function openPuzzles() {
  puzzleModal.classList.remove("hidden");
  puzzleActive = false;
  activePuzzle = null;
  document.getElementById("puzzle-score").textContent = puzzleSolved;
  renderPuzzleCards();
  document.getElementById("puzzle-board-status").textContent =
    activePuzzle ? "Find the best move" : "Choose a puzzle";
}

function renderPuzzleCards() {
  puzzleOptions.innerHTML = "";
  puzzles.forEach((puzzle, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `puzzle-card${activePuzzle === puzzle ? " active" : ""}`;
    button.innerHTML =
      `<span class="puzzle-card-icon">${puzzle.icon}</span>` +
      `<div><strong>${puzzle.title}</strong><small>${puzzle.subtitle}</small></div>` +
      `<span class="puzzle-rating">${puzzle.rating}</span>`;
    button.addEventListener("click", () => startPuzzle(index));
    puzzleOptions.appendChild(button);
  });
}

function startPuzzle(index) {
  activePuzzle = puzzles[index];
  puzzleActive = true;
  gameConcluded = false;
  puzzleStatus = `${activePuzzle.title} — find the best move`;
  chess.load(activePuzzle.fen);
  selectedSquare = null;
  pendingPromotion = null;
  puzzleModal.classList.add("hidden");
  status.textContent =
    `${activePuzzle.title} — find the best move`;
  renderPuzzleCards();
  renderBoard();
}

document.getElementById("puzzle-modal-close").addEventListener("click", () => {
  puzzleModal.classList.add("hidden");
  puzzleActive = false;
  activePuzzle = null;
  gameConcluded = false;
  puzzleStatus = "";
  chess.reset();
  renderBoard();
});
puzzleModal.addEventListener("click", event => {
  if (event.target === puzzleModal) {
    puzzleModal.classList.add("hidden");
    puzzleActive = false;
    activePuzzle = null;
    gameConcluded = false;
    puzzleStatus = "";
    chess.reset();
    renderBoard();
  }
});

document.getElementById("puzzle-hint").addEventListener("click", () => {
  if (!activePuzzle) {
    showToast("Choose a puzzle first");
    return;
  }
  puzzleStatus = `Hint: ${activePuzzle.hint}`;
  document.getElementById("puzzle-board-status").textContent = puzzleStatus;
});

document.getElementById("puzzle-reset").addEventListener("click", () => {
  if (!activePuzzle) {
    showToast("Choose a puzzle first");
    return;
  }
  chess.load(activePuzzle.fen);
  selectedSquare = null;
  puzzleStatus = `${activePuzzle.title} — find the best move`;
  document.getElementById("puzzle-board-status").textContent =
    `${activePuzzle.title} — find the best move`;
  renderBoard();
});

document.getElementById("create-account-form").addEventListener("submit", event => {
  event.preventDefault();
  const input = document.getElementById("account-name");
  const name = input.value.trim();
  if (!name) return;
  const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${Date.now().toString(36)}`;
  const account = { id, name, wins: 0, losses: 0, draws: 0, rating: 1200 };
  accounts.push(account);
  localStorage.setItem("pawnly-accounts", JSON.stringify(accounts));
  input.value = "";
  selectAccount(id);
  showToast(`${name}'s account created`);
});

applyVisualSettings();
document.querySelectorAll("#board-themes .theme-option").forEach(button => {
  button.classList.toggle("selected", button.dataset.theme === boardTheme);
});
document.querySelectorAll("#piece-themes .piece-option").forEach(button => {
  button.classList.toggle("selected", button.dataset.pieces === pieceTheme);
});
renderActiveAccount();

if (roomId) {
  opponent = "online";
  onlineSide = "b";
  gameStarted = true;
  clocks = { w: timeControl, b: timeControl };
  startClock();
  setupOnlineGuest();
  renderBoard();
} else {
  resetGame();
}

initializeCloudAuth().catch(error => reportCloudError("Could not connect to Supabase", error));
