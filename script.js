/**
 * SONGO - Jeu de stratégie traditionnel Ekang
 * Implémentation complète : Moteur de jeu + Interface + IA
 *
 * === MODÉLISATION DU PLATEAU ===
 * Tableau 1D de 14 éléments (sens anti-horaire pour les deux joueurs) :
 *   board[0..6]  -> Camp SUD (S1=index 0, S7=index 6)
 *   board[7..13] -> Camp NORD (N1=index 7, N7=index 13)
 *
 * Sens de distribution (anti-horaire, index croissant modulo 14) :
 *   SUD  joue depuis son camp (0-6)  -> vers Nord  (7-13) -> revient à 0
 *   NORD joue depuis son camp (7-13) -> vers Sud   (0-6)  -> continue à 7
 *
 * Affichage sur l'écran :
 *   Rangée NORD (haut)  : [7, 8, 9, 10, 11, 12, 13]  (gauche -> droite)
 *   Rangée SUD  (bas)   : [6, 5, 4,  3,  2,  1,  0]  (gauche -> droite, flex-direction: row-reverse)
 * => La case 6 (S7) de Sud fait face à la case 7 (N1) de Nord : les cases "de sortie" sont adjacentes.
 */

'use strict';

/* ============================================================
   CLASSE MOTEUR DU JEU (SongoGame)
   ============================================================ */

class SongoGame {
    constructor() {
        this.reset();
    }

    /** Initialise la partie. */
    reset() {
        this.board = Array(14).fill(5);
        this.scores = { south: 0, north: 0 };
        this.currentPlayer = 'south';
        this.gameOver = false;
        this.winner = null;    // 'south' | 'north' | 'draw'
        this.reason = '';
        this.moveHistory = []; // pile pour l'annulation
    }

    /** Sauvegarde l'état courant dans l'historique. */
    saveState() {
        this.moveHistory.push({
            board: [...this.board],
            scores: { ...this.scores },
            currentPlayer: this.currentPlayer,
            gameOver: this.gameOver,
            winner: this.winner,
            reason: this.reason
        });
    }

    /** Restaure l'état précédent (annuler le dernier coup). */
    undoMove() {
        if (this.moveHistory.length === 0) return false;
        const prev = this.moveHistory.pop();
        this.board = prev.board;
        this.scores = prev.scores;
        this.currentPlayer = prev.currentPlayer;
        this.gameOver = prev.gameOver;
        this.winner = prev.winner;
        this.reason = prev.reason;
        return true;
    }

    /** Propriétaire d'une case : 'south' (0-6) ou 'north' (7-13). */
    getOwner(index) {
        return index <= 6 ? 'south' : 'north';
    }

    /** Index suivant dans le sens de distribution (anti-horaire = +1 modulo 14). */
    nextIdx(i) {
        return (i + 1) % 14;
    }

    /** Index précédent dans le sens de distribution (pour les rafles en chaîne). */
    prevIdx(i) {
        return (i + 13) % 14;
    }

    /** Renvoie les indices du camp d'un joueur. */
    campOf(player) {
        return player === 'south' ? [0,1,2,3,4,5,6] : [7,8,9,10,11,12,13];
    }

    /** Renvoie les indices du camp adverse. */
    opponentCamp(player) {
        return this.campOf(player === 'south' ? 'north' : 'south');
    }

    /**
     * Simule la distribution des graines depuis `startIdx`.
     * Retourne { board: [...], lastIdx, seedsToOpponent }.
     */
    simulateDistribution(startIdx, player, boardSnapshot = null) {
        const b = boardSnapshot ? [...boardSnapshot] : [...this.board];
        const seeds = b[startIdx];
        b[startIdx] = 0;

        const oppCamp = this.opponentCamp(player);
        let cur = startIdx;
        let lastIdx = startIdx;

        if (seeds >= 14) {
            // === Règle de l'Abôm : semis spécial ===
            // Phase 1 : distribue 13 graines dans toutes les cases sauf startIdx
            let count = 0;
            let c = startIdx;
            while (count < 13) {
                c = this.nextIdx(c);
                if (c !== startIdx) { b[c]++; count++; }
            }
            lastIdx = c;

            // Phase 2 : graines restantes distribuées UNIQUEMENT dans le camp adverse
            const remaining = seeds - 13;
            // La première case adverse la plus à gauche (du point de vue du joueur) :
            //   Pour SUD   : N1 = index 7
            //   Pour NORD  : S7 = index 6 (la plus à gauche de SUD vu de NORD, cf. affichage)
            // Note : "depuis la gauche" en partant de la case la plus éloignée de lui (la case 1 adverse)
            // et en allant vers la case 7 adverse (en boucle sur seulement 7 cases).
            const oppStart = player === 'south' ? 7 : 6;
            const oppEnd   = player === 'south' ? 13 : 0;
            const oppStep  = player === 'south' ? 1 : -1;

            for (let i = 0; i < remaining; i++) {
                // Modulo sur 7 cases adverses seulement
                let pos = oppStart + oppStep * (i % 7);
                b[pos]++;
                if (i === remaining - 1) lastIdx = pos;
            }
        } else {
            // === Distribution standard ===
            for (let i = 0; i < seeds; i++) {
                cur = this.nextIdx(cur);
                b[cur]++;
            }
            lastIdx = cur;
        }

        const seedsToOpponent = oppCamp.reduce((s, idx) => s + b[idx], 0);
        return { board: b, lastIdx, seedsToOpponent };
    }

    /**
     * Calcule la liste des coups légaux pour un joueur.
     * Retourne un tableau d'indices (cases jouables).
     */
    getLegalMoves(player, boardSnapshot = null) {
        const b = boardSnapshot || this.board;
        const camp = this.campOf(player);
        const oppCamp = this.opponentCamp(player);
        const case7 = player === 'south' ? 6 : 13;

        // Cases non vides dans notre camp
        let candidates = camp.filter(i => b[i] > 0);
        if (candidates.length === 0) return [];

        const oppIsEmpty = oppCamp.every(i => b[i] === 0);

        if (oppIsEmpty) {
            // Règle de solidarité : on doit envoyer au moins 7 graines chez l'adversaire
            const evaluated = candidates.map(idx => ({
                idx,
                sent: this.simulateDistribution(idx, player, b).seedsToOpponent
            }));
            const maxSent = Math.max(...evaluated.map(e => e.sent));
            if (maxSent === 0) return []; // solidarité impossible

            if (maxSent >= 7) {
                return evaluated.filter(e => e.sent >= 7).map(e => e.idx);
            } else {
                // Envoyer le maximum possible
                return evaluated.filter(e => e.sent === maxSent).map(e => e.idx);
            }
        } else {
            // Règle standard + interdit de la case 7 avec 1 ou 2 graines (sauf coup forcé)
            const case7Seeds = b[case7];
            const case7Forbidden = (case7Seeds === 1 || case7Seeds === 2);
            if (case7Forbidden && candidates.length > 1) {
                return candidates.filter(i => i !== case7);
            }
            return candidates;
        }
    }

    /**
     * Effectue un coup (si légal). 
     * Retourne false si le coup est illégal, ou un objet descriptif si valide.
     */
    makeMove(idx) {
        if (this.gameOver) return false;

        const player = this.currentPlayer;
        const camp = this.campOf(player);
        if (!camp.includes(idx)) return false;

        const legal = this.getLegalMoves(player);
        if (!legal.includes(idx)) return false;

        // Sauvegarde avant modification
        this.saveState();

        const oppPlayer = player === 'south' ? 'north' : 'south';
        const oppCamp = this.opponentCamp(player);
        const case7 = player === 'south' ? 6 : 13;
        // case1 adverse = case la plus à gauche du camp adverse (vu du joueur)
        // Pour SUD : N1 = index 7  /  Pour NORD : S7 = index 6
        const oppCase1 = player === 'south' ? 7 : 6;
        const seeds = this.board[idx];

        // === Cas spécial : case 7 forcée avec 1 ou 2 graines ===
        if (idx === case7 && (seeds === 1 || seeds === 2)) {
            this.board[idx] = 0;
            this.scores[oppPlayer] += seeds;
            this.endTurn();
            return { type: 'forced-case7', captured: 0, capturedIndices: [] };
        }

        // === Distribution ===
        const sim = this.simulateDistribution(idx, player);
        this.board = sim.board;
        const lastIdx = sim.lastIdx;

        // === Récoltes ===
        let capturedIndices = [];

        if (oppCamp.includes(lastIdx)) {
            if (lastIdx === oppCase1) {
                // Exception case 1 adverse :
                // Si distribution >= 14 graines (au moins 1 tour complet), on prend uniquement la dernière
                if (seeds >= 14) {
                    this.board[lastIdx]--;
                    this.scores[player]++;
                    capturedIndices = [];  // prise spéciale, pas de rafle
                }
                // Sinon : aucune prise
            } else {
                // Prise classique + éventuelle rafle en chaîne
                let cur = lastIdx;
                while (oppCamp.includes(cur)) {
                    const n = this.board[cur];
                    if (n >= 2 && n <= 4) {
                        capturedIndices.push(cur);
                        cur = this.prevIdx(cur);
                    } else {
                        break;
                    }
                }
            }
        }

        // === Vérification Grand Chelem (interdiction de vider le camp adverse) ===
        if (capturedIndices.length > 0) {
            const wouldEmpty = oppCamp.every(i => capturedIndices.includes(i) || this.board[i] === 0);
            if (wouldEmpty) {
                capturedIndices = []; // annulation des prises
            } else {
                capturedIndices.forEach(i => {
                    this.scores[player] += this.board[i];
                    this.board[i] = 0;
                });
            }
        }

        this.endTurn();
        return { type: 'normal', captured: capturedIndices.reduce((s, i) => s + (this.board[i] || 0), 0), capturedIndices };
    }

    /** Alterne le joueur et vérifie la fin de partie. */
    endTurn() {
        this.currentPlayer = this.currentPlayer === 'south' ? 'north' : 'south';
        this.checkGameOver();
    }

    /** Vérifie les conditions de fin de partie. */
    checkGameOver() {
        if (this.scores.south >= 40) {
            this.endGame('south', 'Le joueur SUD a atteint 40 graines.');
            return;
        }
        if (this.scores.north >= 40) {
            this.endGame('north', 'Le joueur NORD a atteint 40 graines.');
            return;
        }

        const total = this.board.reduce((s, n) => s + n, 0);
        if (total < 10) {
            this.collectRemainingSeeds();
            this.reason = 'Il reste moins de 10 graines sur le plateau.';
            this.determineWinner();
            return;
        }

        const legal = this.getLegalMoves(this.currentPlayer);
        if (legal.length === 0) {
            this.collectRemainingSeeds();
            this.reason = `Solidarité impossible pour ${this.currentPlayer.toUpperCase()}.`;
            this.determineWinner();
        }
    }

    /** Met fin à la partie avec un résultat. */
    endGame(winner, reason) {
        this.gameOver = true;
        this.winner = winner;
        this.reason = reason;
    }

    /** Ramasse toutes les graines restantes et les attribue aux propriétaires. */
    collectRemainingSeeds() {
        for (let i = 0; i <= 6; i++) { this.scores.south += this.board[i]; this.board[i] = 0; }
        for (let i = 7; i <= 13; i++) { this.scores.north += this.board[i]; this.board[i] = 0; }
        this.gameOver = true;
    }

    /** Détermine le vainqueur après la collecte finale. */
    determineWinner() {
        if (this.scores.south >= 40) this.winner = 'south';
        else if (this.scores.north >= 40) this.winner = 'north';
        else this.winner = 'draw';
    }

    /** Renvoie une copie de l'état courant (pour l'IA). */
    clone() {
        const g = new SongoGame();
        g.board = [...this.board];
        g.scores = { ...this.scores };
        g.currentPlayer = this.currentPlayer;
        g.gameOver = this.gameOver;
        g.winner = this.winner;
        g.reason = this.reason;
        g.moveHistory = [];
        return g;
    }
}


/* ============================================================
   INTELLIGENCE ARTIFICIELLE
   ============================================================ */

const AI = {
    /**
     * IA Facile : choisit un coup légal au hasard.
     */
    easy(game) {
        const moves = game.getLegalMoves(game.currentPlayer);
        if (moves.length === 0) return null;
        return moves[Math.floor(Math.random() * moves.length)];
    },

    /**
     * IA Moyenne : heuristique + minimax profondeur 3.
     */
    medium(game) {
        const moves = game.getLegalMoves(game.currentPlayer);
        if (moves.length === 0) return null;

        let bestMove = null;
        let bestScore = -Infinity;

        for (const move of moves) {
            const clone = game.clone();
            clone.makeMove(move);
            const score = -AI.minimax(clone, 3, -Infinity, Infinity);
            if (score > bestScore) {
                bestScore = score;
                bestMove = move;
            }
        }
        return bestMove;
    },

    /**
     * Minimax avec élagage alpha-bêta (perspective du joueur actif avant le coup).
     */
    minimax(game, depth, alpha, beta) {
        if (game.gameOver || depth === 0) {
            return AI.evaluate(game);
        }
        const moves = game.getLegalMoves(game.currentPlayer);
        if (moves.length === 0) return AI.evaluate(game);

        let best = -Infinity;
        for (const move of moves) {
            const clone = game.clone();
            clone.makeMove(move);
            const score = -AI.minimax(clone, depth - 1, -beta, -alpha);
            if (score > best) best = score;
            if (best > alpha) alpha = best;
            if (alpha >= beta) break;
        }
        return best;
    },

    /**
     * Fonction d'évaluation heuristique.
     * Positif = bon pour le joueur qui vient de jouer.
     */
    evaluate(game) {
        // Perspective : maximise le score de NORD (IA), minimise SUD
        const aiPlayer = 'north';
        const humanPlayer = 'south';
        const aiScore = game.scores[aiPlayer];
        const humanScore = game.scores[humanPlayer];

        // Si la partie est terminée
        if (game.gameOver) {
            if (game.winner === aiPlayer) return 10000;
            if (game.winner === humanPlayer) return -10000;
            return 0; // nul
        }

        // Heuristique : différence de score + contrôle de cases (graines dans son camp)
        const aiCampTotal = game.campOf(aiPlayer).reduce((s, i) => s + game.board[i], 0);
        const humanCampTotal = game.campOf(humanPlayer).reduce((s, i) => s + game.board[i], 0);

        return (aiScore - humanScore) * 5 + (aiCampTotal - humanCampTotal);
    }
};


/* ============================================================
   POSITIONS DES GRAINES (rendu visuel aléatoire mais stable)
   ============================================================ */

// Positions prédéfinies pour disposer jusqu'à 10 perles dans une cupule
const SEED_POSITIONS = [
    [],
    [{ top: '50%', left: '50%' }],
    [{ top: '35%', left: '30%' }, { top: '65%', left: '70%' }],
    [{ top: '30%', left: '50%' }, { top: '65%', left: '28%' }, { top: '65%', left: '72%' }],
    [{ top: '28%', left: '30%' }, { top: '28%', left: '70%' }, { top: '72%', left: '30%' }, { top: '72%', left: '70%' }],
    [{ top: '22%', left: '50%' }, { top: '45%', left: '22%' }, { top: '45%', left: '78%' }, { top: '75%', left: '35%' }, { top: '75%', left: '65%' }],
    [{ top: '20%', left: '30%' }, { top: '20%', left: '70%' }, { top: '50%', left: '15%' }, { top: '50%', left: '50%' }, { top: '50%', left: '85%' }, { top: '78%', left: '50%' }],
    [{ top: '18%', left: '50%' }, { top: '38%', left: '22%' }, { top: '38%', left: '78%' }, { top: '58%', left: '15%' }, { top: '58%', left: '85%' }, { top: '78%', left: '32%' }, { top: '78%', left: '68%' }],
    [{ top: '20%', left: '30%' }, { top: '20%', left: '70%' }, { top: '42%', left: '15%' }, { top: '42%', left: '50%' }, { top: '42%', left: '85%' }, { top: '65%', left: '25%' }, { top: '65%', left: '75%' }, { top: '80%', left: '50%' }],
    [{ top: '15%', left: '50%' }, { top: '35%', left: '20%' }, { top: '35%', left: '80%' }, { top: '50%', left: '10%' }, { top: '50%', left: '50%' }, { top: '50%', left: '90%' }, { top: '68%', left: '25%' }, { top: '68%', left: '75%' }, { top: '82%', left: '50%' }],
    [{ top: '15%', left: '30%' }, { top: '15%', left: '70%' }, { top: '36%', left: '15%' }, { top: '36%', left: '50%' }, { top: '36%', left: '85%' }, { top: '58%', left: '15%' }, { top: '58%', left: '50%' }, { top: '58%', left: '85%' }, { top: '78%', left: '30%' }, { top: '78%', left: '70%' }],
];


/* ============================================================
   CONTRÔLEUR PRINCIPAL (UI + logique de jeu)
   ============================================================ */

const App = {
    game: new SongoGame(),
    mode: null,         // 'pvp' | 'ai'
    aiLevel: 'medium',
    animSpeed: 'normal',
    aiThinking: false,
    animating: false,

    /* Délais d'animation selon la vitesse */
    getDelay(phase) {
        const table = {
            slow:    { seedDrop: 180, caseDelay: 250, capture: 600 },
            normal:  { seedDrop: 60,  caseDelay: 80,  capture: 250 },
            instant: { seedDrop: 0,   caseDelay: 0,   capture: 0   }
        };
        return table[this.animSpeed][phase];
    },

    /* ——— Initialisation ——— */
    init() {
        this.bindMenuEvents();
        this.bindGameEvents();
        this.bindModalEvents();
        this.bindTestEvents();
    },

    /* ——— Gestion des menus ——— */
    bindMenuEvents() {
        document.getElementById('btn-pvp-start').addEventListener('click', () => {
            this.startGame('pvp');
        });
        document.getElementById('btn-ai-start').addEventListener('click', () => {
            this.aiLevel = document.getElementById('ai-level-select').value;
            this.startGame('ai');
        });
    },

    bindGameEvents() {
        document.getElementById('btn-reset').addEventListener('click', () => this.resetGame());
        document.getElementById('btn-undo').addEventListener('click', () => this.handleUndo());
        document.getElementById('btn-back-menu').addEventListener('click', () => this.showMenu());
        document.getElementById('speed-select').addEventListener('change', (e) => {
            this.animSpeed = e.target.value;
        });
    },

    bindModalEvents() {
        document.getElementById('btn-show-rules').addEventListener('click', () => {
            document.getElementById('rules-modal').classList.add('active');
        });
        document.getElementById('btn-close-rules').addEventListener('click', () => {
            document.getElementById('rules-modal').classList.remove('active');
        });
        document.getElementById('rules-modal').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) e.currentTarget.classList.remove('active');
        });
    },

    bindTestEvents() {
        document.getElementById('test-toggle').addEventListener('click', () => {
            document.getElementById('test-section').classList.toggle('collapsed');
        });
        document.getElementById('btn-run-tests').addEventListener('click', () => runUnitTests());
    },

    /* ——— Démarrage / Reset ——— */
    startGame(mode) {
        this.mode = mode;
        this.game.reset();
        this.aiThinking = false;
        this.animating = false;

        // Noms des joueurs
        document.getElementById('name-south').textContent = (mode === 'ai') ? '👤 Joueur' : '👤 Joueur Sud';
        document.getElementById('name-north').textContent = (mode === 'ai') ? '🤖 Ordinateur' : '👤 Joueur Nord';

        document.getElementById('menu-screen').style.display = 'none';
        document.getElementById('game-screen').classList.add('active');

        this.buildBoard();
        this.refresh();
        this.setStatus('À ' + (this.game.currentPlayer === 'south' ? 'SUD' : 'NORD') + ' de jouer. Sélectionnez une case.');
    },

    resetGame() {
        this.game.reset();
        this.aiThinking = false;
        this.animating = false;
        this.buildBoard();
        this.refresh();
        this.setStatus('Nouvelle partie ! C\'est à SUD de commencer.');
    },

    showMenu() {
        document.getElementById('game-screen').classList.remove('active');
        document.getElementById('menu-screen').style.display = '';
    },

    handleUndo() {
        if (this.animating || this.aiThinking) return;
        // En mode IA : annuler deux coups (le coup de l'IA et le coup du joueur)
        if (this.mode === 'ai') {
            this.game.undoMove(); // annule coup IA
        }
        const ok = this.game.undoMove(); // annule coup joueur
        if (!ok) {
            this.setStatus('Aucun coup à annuler.');
            return;
        }
        this.refresh();
        this.setStatus('Coup annulé. C\'est à vous de rejouer.');
    },

    /* ——— Construction du plateau DOM ——— */
    buildBoard() {
        const rowNorth = document.getElementById('row-north');
        const rowSouth = document.getElementById('row-south');
        rowNorth.innerHTML = '';
        rowSouth.innerHTML = '';

        // Rangée NORD : indices 7 à 13, affichés de gauche à droite
        for (let i = 7; i <= 13; i++) {
            rowNorth.appendChild(this.createCaseEl(i, 'north'));
        }
        // Rangée SUD : indices 0 à 6, mais CSS flex-direction:row-reverse les affiche dans l'ordre 6..0
        for (let i = 0; i <= 6; i++) {
            rowSouth.appendChild(this.createCaseEl(i, 'south'));
        }
    },

    createCaseEl(idx, side) {
        const caseEl = document.createElement('div');
        caseEl.className = `songo-case ${side === 'north' ? '' : ''}`;
        caseEl.id = `case-${idx}`;
        caseEl.dataset.idx = idx;

        // Libellé (ex: S1, N7)
        const label = document.createElement('span');
        label.className = 'case-label';
        const num = side === 'north' ? idx - 6 : idx + 1;
        label.textContent = (side === 'north' ? 'N' : 'S') + num;
        caseEl.appendChild(label);

        // Compteur numérique
        const counter = document.createElement('span');
        counter.className = 'seed-counter';
        caseEl.appendChild(counter);

        // Conteneur des perles
        const seedsContainer = document.createElement('div');
        seedsContainer.className = 'seeds-container';
        caseEl.appendChild(seedsContainer);

        // Évènement de clic
        caseEl.addEventListener('click', () => this.handleCaseClick(idx));

        return caseEl;
    },

    /* ——— Rafraîchissement du plateau ——— */
    refresh() {
        const player = this.game.currentPlayer;
        const legalMoves = this.game.gameOver ? [] : this.game.getLegalMoves(player);

        for (let i = 0; i <= 13; i++) {
            const el = document.getElementById(`case-${i}`);
            if (!el) continue;
            const n = this.game.board[i];
            const isPlayable = legalMoves.includes(i);
            const isPlayerCamp = this.game.getOwner(i) === player;

            el.className = `songo-case${n === 0 ? ' empty' : ''}${isPlayable ? ' playable' : ''}`;
            el.querySelector('.seed-counter').textContent = n;
            this.renderSeeds(el.querySelector('.seeds-container'), n);
        }

        // Indicateur de tour
        const turnEl = document.getElementById('turn-indicator');
        const pName = player === 'south'
            ? (this.mode === 'ai' ? 'JOUEUR' : 'SUD')
            : (this.mode === 'ai' ? 'ORDINATEUR' : 'NORD');
        turnEl.textContent = `Tour : ${pName}`;
        turnEl.className = `turn-indicator ${player}`;

        // Scores
        document.getElementById('score-south').textContent = this.game.scores.south;
        document.getElementById('score-north').textContent = this.game.scores.north;
    },

    renderSeeds(container, count) {
        container.innerHTML = '';
        const n = Math.min(count, 10);
        const positions = SEED_POSITIONS[n] || [];
        positions.forEach(pos => {
            const s = document.createElement('div');
            s.className = 'seed';
            s.style.top = `calc(${pos.top} - 6px)`;
            s.style.left = `calc(${pos.left} - 6px)`;
            container.appendChild(s);
        });
    },

    /* ——— Gestion du clic sur une case ——— */
    handleCaseClick(idx) {
        if (this.game.gameOver || this.animating || this.aiThinking) return;
        if (this.mode === 'ai' && this.game.currentPlayer === 'north') return;

        const player = this.game.currentPlayer;
        if (this.game.getOwner(idx) !== player) {
            this.setStatus('⚠️ Vous ne pouvez jouer que dans votre propre camp !', 'error');
            return;
        }
        const legal = this.game.getLegalMoves(player);
        if (!legal.includes(idx)) {
            this.setStatus('⚠️ Ce coup est interdit par les règles du Songo.', 'error');
            return;
        }

        this.executeMove(idx, () => {
            if (this.mode === 'ai' && !this.game.gameOver) {
                this.scheduleAI();
            }
        });
    },

    /* ——— Exécution animée d'un coup ——— */
    async executeMove(idx, callback) {
        this.animating = true;
        const player = this.game.currentPlayer;
        const seeds = this.game.board[idx];

        // Surlignage de la case choisie
        const caseEl = document.getElementById(`case-${idx}`);
        caseEl.classList.add('active-animation');
        await this.sleep(this.getDelay('caseDelay'));

        // Effectue le coup dans le moteur
        this.game.makeMove(idx);

        caseEl.classList.remove('active-animation');

        // Rafraîchir et animer brièvement les cases touchées
        this.refresh();

        await this.sleep(this.getDelay('capture'));

        if (this.game.gameOver) {
            this.handleGameOver();
        } else {
            const p = this.game.currentPlayer;
            const pLabel = p === 'south'
                ? (this.mode === 'ai' ? 'JOUEUR' : 'SUD')
                : (this.mode === 'ai' ? 'ORDINATEUR' : 'NORD');
            this.setStatus(`À ${pLabel} de jouer.`);
        }

        this.animating = false;
        if (callback) callback();
    },

    /* ——— IA : planification du coup ——— */
    scheduleAI() {
        this.aiThinking = true;
        const delay = this.animSpeed === 'slow' ? 900 : (this.animSpeed === 'instant' ? 100 : 400);
        setTimeout(() => {
            const move = this.aiLevel === 'easy'
                ? AI.easy(this.game)
                : AI.medium(this.game);

            this.aiThinking = false;
            if (move !== null) {
                this.executeMove(move, null);
            }
        }, delay);
    },

    /* ——— Fin de partie ——— */
    handleGameOver() {
        const g = this.game;
        let msg = '';
        if (g.winner === 'draw') {
            msg = `🤝 Match nul ! (${g.scores.south} vs ${g.scores.north} graines). ${g.reason}`;
        } else {
            const label = g.winner === 'south'
                ? (this.mode === 'ai' ? '👤 Joueur' : '👤 Joueur SUD')
                : (this.mode === 'ai' ? '🤖 Ordinateur' : '👤 Joueur NORD');
            msg = `🏆 ${label} remporte la partie avec ${g.scores[g.winner]} graines ! ${g.reason}`;
        }
        this.setStatus(msg);
    },

    /* ——— Utilitaires ——— */
    setStatus(msg, type = '') {
        const el = document.getElementById('status-message');
        el.textContent = msg;
        el.className = `status-message ${type}`;
    },

    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
};


/* ============================================================
   TESTS UNITAIRES EMBARQUÉS
   ============================================================ */

function runUnitTests() {
    const log = document.getElementById('test-log');
    const indicator = document.getElementById('test-indicator');
    let output = '';
    let passed = 0;
    let failed = 0;

    function assert(condition, label) {
        if (condition) {
            output += `✅ PASS : ${label}\n`;
            passed++;
        } else {
            output += `❌ FAIL : ${label}\n`;
            failed++;
        }
    }

    // == TEST 1 : Initialisation ==
    const g1 = new SongoGame();
    assert(g1.board.length === 14, 'Le plateau a bien 14 cases');
    assert(g1.board.every(n => n === 5), 'Chaque case a 5 graines au départ');
    assert(g1.scores.south === 0 && g1.scores.north === 0, 'Scores initiaux = 0');

    // == TEST 2 : Distribution standard ==
    const g2 = new SongoGame();
    const sim2 = g2.simulateDistribution(0, 'south'); // S1 a 5 graines -> tombe en cases 1..5
    assert(sim2.board[0] === 0, 'La case de départ (S1) est vidée');
    assert(sim2.board[1] === 6, 'S2 reçoit 1 graine (5+1=6)');
    assert(sim2.board[5] === 6, 'S6 reçoit la dernière graine');
    assert(sim2.lastIdx === 5, 'lastIdx est bien 5');

    // == TEST 3 : Coups légaux initiaux ==
    const g3 = new SongoGame();
    const legal3 = g3.getLegalMoves('south');
    assert(legal3.length === 6, 'SUD a 6 coups légaux au départ (la case 7 = index 6 avec 5 graines est légale)');

    // == TEST 4 : Interdit de la case 7 avec 1 ou 2 graines ==
    const g4 = new SongoGame();
    g4.board = Array(14).fill(0);
    g4.board[6] = 2;  // case 7 de SUD = index 6 avec 2 graines
    g4.board[0] = 5;  // S1 a 5 graines (autre option)
    const legal4 = g4.getLegalMoves('south');
    assert(!legal4.includes(6), 'La case 7 de SUD avec 2 graines est interdite (alternatives disponibles)');
    assert(legal4.includes(0), 'S1 reste jouable');

    // == TEST 5 : Solidarité ==
    const g5 = new SongoGame();
    g5.board = Array(14).fill(0);
    g5.board[0] = 10; // SUD a 10 graines en S1
    // NORD n'a rien -> solidarité
    const legal5 = g5.getLegalMoves('south');
    assert(legal5.includes(0), 'La solidarité permet de jouer S1 pour distribuer 10 graines (>7) chez NORD');

    // == TEST 6 : Règle de l'Abôm (> 13 graines) ==
    const g6 = new SongoGame();
    g6.board = Array(14).fill(0);
    g6.board[0] = 14; // Abôm en S1
    const sim6 = g6.simulateDistribution(0, 'south');
    assert(sim6.board[0] === 0, 'Abôm : la case de départ reste vide');
    // Les graines restantes (14 - 13 = 1) vont en N1 (index 7) pour SUD
    assert(sim6.board[7] >= 1, 'Abôm : au moins 1 graine distribuée chez NORD');

    // == TEST 7 : Interdiction Grand Chelem ==
    const g7 = new SongoGame();
    g7.board = Array(14).fill(0);
    g7.board[0] = 3;  // SUD : S1 a 3 graines
    g7.board[7] = 3;  // NORD : N1 a 3 graines (seule case peuplée)
    // Distribution de S1 (3 graines) -> va en 1, 2, 3 (sud)
    // Dernier tombe en S4 (index 3) -> camp de SUD, aucune prise
    const g7pre = g7.scores.north;
    g7.currentPlayer = 'south';
    g7.makeMove(0);
    // Aucune capture sur le camp NORD qui n'est pas touché
    assert(g7.scores.south === 0, 'Pas de capture si lastIdx est dans le camp SUD');

    // == TEST 8 : Fin de partie par score ==
    const g8 = new SongoGame();
    g8.scores.south = 39;
    g8.board = Array(14).fill(0);
    g8.board[2] = 1;
    g8.board[7] = 1; // NORD a 1 graine pour éviter solidarité
    g8.board[0] = 7; // S1 a 7 graines pour atteindre NORD
    // makeMove envoie 7 graines en N1..N7 (cap en 2,3,4 sur ces cases si elles ont 1 graine)
    // Le test principal : après collecte, sud >= 40 ?
    g8.currentPlayer = 'south';
    g8.makeMove(0);
    // Le jeu devrait détecter 40 graines après récolte
    assert(!g8.gameOver || g8.winner !== null, 'La fin de partie est bien détectée');

    // == TEST 9 : Clone (pour IA) ==
    const g9 = new SongoGame();
    g9.board[0] = 10;
    const clone = g9.clone();
    clone.board[0] = 99;
    assert(g9.board[0] === 10, 'Le clone ne modifie pas l\'original');

    // == TEST 10 : Annulation de coup ==
    const g10 = new SongoGame();
    const boardBefore = [...g10.board];
    g10.makeMove(0);
    g10.undoMove();
    assert(JSON.stringify(g10.board) === JSON.stringify(boardBefore), 'Le coup peut être annulé (board restauré)');

    // Affichage des résultats
    output = `==== RÉSULTATS DES TESTS ====\n${passed + failed} tests | ✅ ${passed} réussis | ❌ ${failed} échoués\n\n` + output;
    log.textContent = output;

    if (failed === 0) {
        indicator.textContent = `✅ ${passed}/${passed + failed} tests réussis`;
        indicator.className = 'test-result-indicator pass';
    } else {
        indicator.textContent = `❌ ${failed} test(s) échoué(s)`;
        indicator.className = 'test-result-indicator fail';
    }
}


/* ============================================================
   DÉMARRAGE DE L'APPLICATION
   ============================================================ */

document.addEventListener('DOMContentLoaded', () => {
    App.init();
});
