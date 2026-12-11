var FC_FRUITS = [
    { idx: 0, points: 1, color: "#ff5c5c" },
    { idx: 1, points: 1, color: "#ffe14d" },
    { idx: 3, points: 1, color: "#ffa93a" },
    { idx: 2, points: 2, color: "#7bed9f" },
    { idx: 4, points: 3, color: "#ffd32a" }
];
var FC_POWERS = ["magnet", "double", "shield", "speed"];
var FC_POWER_META = {
    magnet: { label: "MAGNET!", color: "#c084fc" },
    double: { label: "2X SCORE!", color: "#facc15" },
    shield: { label: "SHIELD!", color: "#38bdf8" },
    speed: { label: "SPEED!", color: "#4ade80" }
};

class Game {
    constructor() {
        this.playerInfoListening = false;
        this.endSynced = false;
        this.hasShownEndOverlay = false;

        this.fallingItems = [];
        this.particles = [];
        this.popups = [];
        this.fireflies = [];

        this.nextItemId = 1;
        this.caughtItemIds = {};
        this.recentItems = [];
        this.localCaughtIds = {};

        this.level = 1;
        this.playFrames = 0;
        this.spawnTimer = 0;
        this.levelBannerTimer = 0;
        this.shakeTimer = 0;
        this.lastBotSync = 0;
        this.lastSimAt = Date.now();
        this.lastRemoteSyncAt = 0;
        this.lastSentDist = null;
        this.lastSentTilt = null;
        this.lastNetSentAt = 0;

        // Entity interpolation snapshot buffers (stores timestamped position updates)
        this.remoteSnapshots = {
            1: [{ t: Date.now(), d: 220, l: 0 }],
            2: [{ t: Date.now(), d: -220, l: 0 }]
        };

        this.p1State = this._defaultLocalState();
        this.p2State = this._defaultLocalState();
        this.p2LocalDistance = -220;
        this.p2LocalScore = 0;
        this.p2LocalLives = 3;
        this.p2LocalCombo = 0;
        this.p2LocalMaxCombo = 0;

        this.remoteDisconnected = false;
        this.remoteQuitBy = "";
        this._bgWorker = null;
        this._bgInterval = null;
        this._netTimer = null;

        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", () => this._onVisibilityChange());
        }
        if (typeof window !== "undefined") {
            window.addEventListener("blur", () => this._clearLocalInputs());
        }

        for (var i = 0; i < 20; i++) {
            this.fireflies.push({
                x: Math.random() * 1000,
                y: Math.random() * 520,
                r: 1.8 + Math.random() * 2.4,
                vx: (Math.random() - 0.5) * 0.55,
                vy: (Math.random() - 0.5) * 0.35,
                phase: Math.random() * Math.PI * 2
            });
        }
    }

    _defaultLocalState() {
        return {
            shieldUntil: 0,
            magnetUntil: 0,
            doubleUntil: 0,
            speedUntil: 0,
            tilt: 0
        };
    }

    prepareNewMatch() {
        this.fallingItems = [];
        this.particles = [];
        this.popups = [];
        this.nextItemId = 1;
        this.caughtItemIds = {};
        this.recentItems = [];
        this.localCaughtIds = {};
        this.level = 1;
        this.playFrames = 0;
        this.spawnTimer = 0;
        this.levelBannerTimer = 0;
        this.shakeTimer = 0;
        this.lastSimAt = Date.now();
        this.lastRemoteSyncAt = 0;
        this.lastSentDist = null;
        this.lastSentTilt = null;
        this.lastNetSentAt = 0;
        var now = Date.now();
        this.remoteSnapshots = {
            1: [{ t: now, d: 220, l: 0 }],
            2: [{ t: now, d: -220, l: 0 }]
        };
        this.endSynced = false;
        this.hasShownEndOverlay = false;
        this.p1State = this._defaultLocalState();
        this.p2State = this._defaultLocalState();
        this.p2LocalDistance = -220;
        this.p2LocalScore = 0;
        this.p2LocalLives = 3;
        this.p2LocalCombo = 0;
        this.p2LocalMaxCombo = 0;
        this.remoteDisconnected = false;
        this.remoteQuitBy = "";
        this.stopBackgroundTicker();
        this.stopNetLoop();
        isPaused = false;
        if (form) {
            form.setPausedUI(false);
        }
    }

    togglePause() {
        if (gameState !== 1 || gameMode === "remote") {
            return;
        }
        isPaused = !isPaused;
        if (form) {
            form.setPausedUI(isPaused);
        }
    }

    _packBuffMask(pState, now) {
        return (
            (pState.shieldUntil > now ? 1 : 0) |
            (pState.magnetUntil > now ? 2 : 0) |
            (pState.doubleUntil > now ? 4 : 0) |
            (pState.speedUntil > now ? 8 : 0)
        );
    }

    _applyBuffMask(pState, mask, now) {
        pState.shieldUntil = (mask & 1) ? now + 14000 : 0;
        pState.magnetUntil = (mask & 2) ? now + 6500 : 0;
        pState.doubleUntil = (mask & 4) ? now + 7500 : 0;
        pState.speedUntil = (mask & 8) ? now + 6500 : 0;
    }

    _pushRemoteSnapshot(slot, dist, tilt) {
        var buf = this.remoteSnapshots[slot];
        if (!buf) {
            buf = [];
            this.remoteSnapshots[slot] = buf;
        }
        buf.push({ t: Date.now(), d: dist, l: tilt });
        if (buf.length > 8) {
            buf.shift();
        }
    }

    _sampleInterpolated(slot, now) {
        var buf = this.remoteSnapshots[slot];
        if (!buf || buf.length === 0) {
            return { d: slot === 1 ? 220 : -220, l: 0 };
        }
        if (buf.length === 1) {
            return { d: buf[0].d, l: buf[0].l };
        }
        var interpDelay = (typeof remotePeer !== "undefined" && remotePeer.hasFastP2P && remotePeer.hasFastP2P()) ? 34 : 75;
        var renderTime = now - interpDelay;

        // If renderTime is past the newest snapshot, hold newest (or extrapolate slightly)
        var newest = buf[buf.length - 1];
        if (renderTime >= newest.t) {
            return { d: newest.d, l: newest.l };
        }
        var oldest = buf[0];
        if (renderTime <= oldest.t) {
            return { d: oldest.d, l: oldest.l };
        }

        // Find the two bracketing snapshots and lerp cleanly between them
        for (var i = buf.length - 1; i >= 1; i--) {
            var s0 = buf[i - 1];
            var s1 = buf[i];
            if (renderTime >= s0.t && renderTime <= s1.t) {
                var span = s1.t - s0.t;
                var alpha = span > 0 ? (renderTime - s0.t) / span : 1;
                return {
                    d: s0.d + (s1.d - s0.d) * alpha,
                    l: s0.l + (s1.l - s0.l) * alpha
                };
            }
        }
        return { d: newest.d, l: newest.l };
    }

    // Decoupled 30 Hz network send loop (every 33ms, independent of frame rate)
    _ensureNetLoop() {
        if (this._netTimer || gameMode !== "remote" || gameState !== 1) {
            return;
        }
        this._netTimer = setInterval(() => {
            if (gameMode !== "remote" || gameState !== 1 || !player) {
                this.stopNetLoop();
                return;
            }
            var now = Date.now();
            var slot = remotePeer.isHost ? 1 : 2;
            var tilt = slot === 1 ? this.p1State.tilt : this.p2State.tilt;
            var d = Math.round(player.distance);
            var l = Math.round(tilt);
            if (d !== this.lastSentDist || l !== this.lastSentTilt || now - this.lastNetSentAt >= 150) {
                this.lastSentDist = d;
                this.lastSentTilt = l;
                this.lastNetSentAt = now;
                remotePeer.sendFast([0, slot, d, l]);
            }
        }, 33);
    }

    stopNetLoop() {
        if (this._netTimer) {
            clearInterval(this._netTimer);
            this._netTimer = null;
        }
    }

    handleRemoteHostMessage(msg) {
        if (!msg) return;
        if (Array.isArray(msg)) {
            if (msg[0] === 0 && msg[1] === 2) {
                var d = Number(msg[2]);
                if (!isNaN(d)) {
                    this._pushRemoteSnapshot(2, Math.max(-430, Math.min(430, d)), Number(msg[3]) || 0);
                }
            } else if (msg[0] === 2) {
                this._handleHostRemoteCatch(Number(msg[1]));
            }
            return;
        }
        if (typeof msg !== "object") return;
        if (msg.t === "join" && msg.guestName) {
            if (!allPlayers) allPlayers = {};
            if (!allPlayers.player2) allPlayers.player2 = {};
            allPlayers.player2.name = String(msg.guestName).slice(0, 14);
        }
    }

    _handleHostRemoteCatch(itemId) {
        if (!itemId || this.caughtItemIds[itemId] || gameState !== 1) {
            return;
        }
        var found = null;
        for (var i = 0; i < this.fallingItems.length; i++) {
            if (this.fallingItems[i].id === itemId) {
                found = this.fallingItems[i];
                this.fallingItems.splice(i, 1);
                break;
            }
        }
        if (!found) {
            for (var r = 0; r < this.recentItems.length; r++) {
                if (this.recentItems[r].id === itemId) {
                    found = this.recentItems[r];
                    this.recentItems.splice(r, 1);
                    break;
                }
            }
        }
        if (!found) {
            return;
        }
        this.caughtItemIds[itemId] = true;
        this._applyCatch(2, found);
    }

    handleRemoteGuestMessage(msg) {
        if (!msg) return;
        var now = Date.now();

        if (Array.isArray(msg)) {
            var op = msg[0];
            if (op === 0 && msg[1] === 1) {
                var d = Number(msg[2]);
                if (!isNaN(d)) {
                    this._pushRemoteSnapshot(1, Math.max(-430, Math.min(430, d)), Number(msg[3]) || 0);
                }
                return;
            }
            if (op === 1) {
                // [1, id, kindCode(0=fruit,1=bomb,2=power), subIdx, x, y, vy, spin, isGolden]
                var id = msg[1];
                if (this.localCaughtIds[id]) return;
                var kc = msg[2];
                var sub = msg[3];
                if (kc === 1) {
                    this.fallingItems.push({
                        id: id, kind: "bomb", x: msg[4], y: msg[5], vy: msg[6], size: 48, angle: 0, spin: msg[7]
                    });
                } else if (kc === 2) {
                    var pw = FC_POWERS[sub] || "shield";
                    this.fallingItems.push({
                        id: id, kind: "powerup", powerType: pw, x: msg[4], y: msg[5], vy: msg[6], size: 46, angle: 0, spin: msg[7]
                    });
                } else {
                    var fMeta = FC_FRUITS[sub] || FC_FRUITS[0];
                    var isG = Boolean(msg[8]);
                    this.fallingItems.push({
                        id: id,
                        kind: "fruit",
                        fruitIdx: fMeta.idx,
                        points: isG ? 5 : fMeta.points,
                        isGolden: isG,
                        color: isG ? "#ffd700" : fMeta.color,
                        x: msg[4],
                        y: msg[5],
                        vy: msg[6],
                        size: isG ? 54 : 48,
                        angle: 0,
                        spin: msg[7]
                    });
                }
                return;
            }
            if (op === 3) {
                // [3, id, slot, score, lives, combo, maxCombo, buffMask, fxCode, popX, popTxt, popColor]
                var remId = msg[1];
                for (var i = this.fallingItems.length - 1; i >= 0; i--) {
                    if (this.fallingItems[i].id === remId) {
                        this.fallingItems.splice(i, 1);
                        break;
                    }
                }
                if (!allPlayers) allPlayers = {};
                var sKey = msg[2] === 2 ? "player2" : "player1";
                if (!allPlayers[sKey]) allPlayers[sKey] = {};
                allPlayers[sKey].score = msg[3];
                allPlayers[sKey].lives = msg[4];
                allPlayers[sKey].combo = msg[5];
                allPlayers[sKey].maxCombo = msg[6];
                this._applyBuffMask(msg[2] === 2 ? this.p2State : this.p1State, msg[7], now);

                var fxCode = msg[8]; // 0=catch, 1=golden, 2=powerup, 3=bomb, 4=shield
                var skipLocal = msg[2] === 2 && this.localCaughtIds[remId];
                if (!skipLocal) {
                    if (fxCode === 0) soundFX.playCatch(msg[5] || 1);
                    else if (fxCode === 1) soundFX.playGolden();
                    else if (fxCode === 2 || fxCode === 4) soundFX.playPowerup();
                    else if (fxCode === 3) {
                        soundFX.playBomb();
                        this.shakeTimer = 14;
                    }
                    this._spawnParticles(msg[9], 495, msg[11], fxCode === 1 || fxCode === 3 ? 18 : 12);
                } else if (fxCode === 3) {
                    soundFX.playBomb();
                    this.shakeTimer = 14;
                    this._spawnParticles(msg[9], 495, "#ff4757", 18);
                }
                if (msg[10]) {
                    this._spawnPopup(msg[9], 455, msg[10], msg[11]);
                }
                return;
            }
            if (op === 4) {
                // [4, level, gameState, p1Sc, p1Lv, p1Cb, p1Mc, b1, p2Sc, p2Lv, p2Cb, p2Mc, b2]
                if (msg[1] > this.level) {
                    this.level = msg[1];
                    this.levelBannerTimer = 95;
                    soundFX.playLevelUp();
                } else {
                    this.level = msg[1];
                }
                if (!allPlayers) allPlayers = {};
                if (!allPlayers.player1) allPlayers.player1 = { name: "Host", distance: 220 };
                allPlayers.player1.score = msg[3];
                allPlayers.player1.lives = msg[4];
                allPlayers.player1.combo = msg[5];
                allPlayers.player1.maxCombo = msg[6];

                if (!allPlayers.player2) allPlayers.player2 = { name: "Player 2", distance: -220 };
                allPlayers.player2.score = msg[8];
                allPlayers.player2.lives = msg[9];
                allPlayers.player2.combo = msg[10];
                allPlayers.player2.maxCombo = msg[11];

                this._applyBuffMask(this.p1State, msg[7], now);
                this._applyBuffMask(this.p2State, msg[12], now);
                if (msg[2] === 2 && gameState !== 2) {
                    gameState = 2;
                }
                return;
            }
            if (op === 5) {
                if (msg[1] > this.level) {
                    this.level = msg[1];
                    this.levelBannerTimer = 95;
                    soundFX.playLevelUp();
                }
                return;
            }
            return;
        }

        if (typeof msg === "object" && msg.t === "welcome" && msg.hostName) {
            if (!allPlayers) allPlayers = {};
            if (!allPlayers.player1) allPlayers.player1 = {};
            allPlayers.player1.name = String(msg.hostName).slice(0, 14);
        }
    }

    handleRemoteDisconnect(who) {
        this.stopBackgroundTicker();
        this.stopNetLoop();
        if (this.remoteDisconnected) return;
        this.remoteDisconnected = true;
        this.remoteQuitBy = who || "";
        if (gameState === 2) {
            if (form && form.btnPlayAgain) {
                form.btnPlayAgain.classList.add("hidden");
            }
            if (form && form.gameoverWinner) {
                form.gameoverWinner.textContent =
                    (this.remoteQuitBy ? this.remoteQuitBy + " exited the match." : "Your friend exited the match.");
            }
            return;
        }
        gameState = 2;
    }

    _clearLocalInputs() {
        if (typeof touchInput !== "undefined") {
            touchInput.left = false;
            touchInput.right = false;
            touchInput.p2Left = false;
            touchInput.p2Right = false;
        }
        if (typeof document !== "undefined") {
            document.querySelectorAll(".touch-btn.pressed").forEach((b) => b.classList.remove("pressed"));
        }
        this.p1State.tilt = 0;
        this.p2State.tilt = 0;
    }

    _onVisibilityChange() {
        this._clearLocalInputs();
        if (typeof document !== "undefined" && document.hidden && gameMode === "remote" && remotePeer.isHost && gameState === 1) {
            this._startBackgroundTicker();
        } else {
            this.stopBackgroundTicker();
        }
    }

    _startBackgroundTicker() {
        if (this._bgWorker || this._bgInterval) return;
        this.lastSimAt = Date.now();
        if (typeof Worker !== "undefined" && typeof Blob !== "undefined") {
            try {
                var blob = new Blob(["setInterval(function(){postMessage(1);}, 33);"], { type: "application/javascript" });
                var url = URL.createObjectURL(blob);
                this._bgWorker = new Worker(url);
                this._bgWorker._blobUrl = url;
                this._bgWorker.onmessage = () => {
                    if (gameMode !== "remote" || !remotePeer.isHost || gameState !== 1) {
                        this.stopBackgroundTicker();
                        return;
                    }
                    this._stepHostSimulation(true);
                };
                return;
            } catch (e) {}
        }
        this._bgInterval = setInterval(() => {
            if (gameMode !== "remote" || !remotePeer.isHost || gameState !== 1) {
                this.stopBackgroundTicker();
                return;
            }
            this._stepHostSimulation(true);
        }, 33);
    }

    stopBackgroundTicker() {
        if (this._bgWorker) {
            try { this._bgWorker.terminate(); } catch (e) {}
            if (this._bgWorker._blobUrl) {
                try { URL.revokeObjectURL(this._bgWorker._blobUrl); } catch (e) {}
            }
            this._bgWorker = null;
        }
        if (this._bgInterval) {
            clearInterval(this._bgInterval);
            this._bgInterval = null;
        }
    }

    getState() {
        var prevState = gameState;
        database.ref("gameState").on("value", (data) => {
            if (gameMode === "remote") return;
            var nextState = data.val();
            if (nextState === null || nextState === undefined) {
                nextState = 0;
            }
            if ((prevState === 1 || prevState === 2) && nextState === 0) {
                window.location.reload();
                return;
            }
            prevState = nextState;
            gameState = nextState;
        });

        database.ref("isBotMode").on("value", (data) => {
            if (gameMode !== "remote") isBotMode = Boolean(data.val());
        });

        database.ref("gameMode").on("value", (data) => {
            if (gameMode !== "remote" && data.val()) {
                gameMode = data.val();
            }
        });

        database.ref("botDifficulty").on("value", (data) => {
            if (data.val()) {
                botDifficulty = data.val();
            }
        });
    }

    update(state) {
        if (gameMode === "remote") {
            gameState = state;
            return;
        }
        database.ref("/").update({
            gameState: state
        });
    }

    async start() {
        var stateSnap = await database.ref("gameState").once("value");
        if (stateSnap.exists()) {
            gameState = stateSnap.val();
        }

        player = new Player();
        var countSnap = await database.ref("playerCount").once("value");
        if (countSnap.exists()) {
            playerCount = countSnap.val();
        }
        player.getCount();

        if (!this.playerInfoListening) {
            Player.getPlayerInfo();
            this.playerInfoListening = true;
        }

        form = new Form();
        form.display();
        if (gameState === 1) {
            form.setPlayingUI(true);
        } else if (gameState === 2) {
            form.hide();
        }

        player1 = createSprite(280, 505);
        player1.addImage("player1", player_img);

        player2 = createSprite(720, 505);
        player2.addImage("player2", player_img);
        players = [player1, player2];
    }

    _spawnItem() {
        var itemId = this.nextItemId++;
        var r = Math.random();
        var bombChance = Math.min(0.11 + (this.level - 1) * 0.022, 0.25);
        var powerupChance = 0.11;
        var baseSpeed = 4.9 + (this.level - 1) * 0.72 + Math.random() * 1.4;
        var x = 65 + Math.random() * (width - 130);
        var item;
        var kindCode = 0;
        var subIdx = 0;

        if (r < bombChance) {
            kindCode = 1;
            item = {
                id: itemId,
                kind: "bomb",
                x: x,
                y: -30,
                vy: baseSpeed + 0.6,
                size: 48,
                angle: 0,
                spin: (Math.random() - 0.5) * 0.05
            };
        } else if (r < bombChance + powerupChance) {
            kindCode = 2;
            subIdx = Math.floor(Math.random() * FC_POWERS.length);
            item = {
                id: itemId,
                kind: "powerup",
                powerType: FC_POWERS[subIdx],
                x: x,
                y: -30,
                vy: baseSpeed * 0.9,
                size: 46,
                angle: 0,
                spin: 0.03
            };
        } else {
            var pickRoll = Math.random();
            if (pickRoll < 0.22) subIdx = 0;
            else if (pickRoll < 0.44) subIdx = 1;
            else if (pickRoll < 0.66) subIdx = 2;
            else if (pickRoll < 0.85) subIdx = 3;
            else subIdx = 4;

            var picked = FC_FRUITS[subIdx];
            var isGolden = Math.random() < 0.1;
            item = {
                id: itemId,
                kind: "fruit",
                fruitIdx: picked.idx,
                points: isGolden ? 5 : picked.points,
                isGolden: isGolden,
                color: isGolden ? "#ffd700" : picked.color,
                x: x,
                y: -30,
                vy: isGolden ? baseSpeed + 1.3 : baseSpeed,
                size: isGolden ? 54 : 48,
                angle: (Math.random() - 0.5) * 0.4,
                spin: (Math.random() - 0.5) * 0.04
            };
        }

        this.fallingItems.push(item);

        if (gameMode === "remote" && remotePeer.isHost) {
            remotePeer.send([
                1,
                item.id,
                kindCode,
                subIdx,
                Math.round(item.x),
                Math.round(item.y),
                Number(item.vy.toFixed(2)),
                Number((item.spin || 0).toFixed(3)),
                item.isGolden ? 1 : 0
            ]);
        }
    }

    _spawnParticles(x, y, colorHex, count) {
        for (var i = 0; i < (count || 12); i++) {
            var angle = Math.random() * Math.PI * 2;
            var speed = 1.6 + Math.random() * 4.2;
            this.particles.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 1.5,
                size: 4 + Math.random() * 5,
                color: colorHex,
                life: 28 + Math.floor(Math.random() * 14),
                maxLife: 42
            });
        }
    }

    _spawnPopup(x, y, textStr, colorHex) {
        this.popups.push({
            x: x,
            y: y,
            text: textStr,
            color: colorHex || "#ffffff",
            life: 45,
            maxLife: 45
        });
    }

    _getSlotStats(slot) {
        if (slot === 1) {
            return {
                score: player ? player.score : 0,
                lives: player ? player.lives : 3,
                combo: player ? player.combo : 0,
                maxCombo: player ? player.maxCombo : 0
            };
        }
        return {
            score: this.p2LocalScore,
            lives: this.p2LocalLives,
            combo: this.p2LocalCombo,
            maxCombo: this.p2LocalMaxCombo
        };
    }

    _commitSlotStats(slot, stats) {
        if (slot === 1) {
            if (player) {
                player.score = stats.score;
                player.lives = stats.lives;
                player.combo = stats.combo;
                player.maxCombo = stats.maxCombo;
            }
            if (gameMode === "remote") {
                if (!allPlayers) allPlayers = {};
                if (!allPlayers.player1) allPlayers.player1 = {};
                allPlayers.player1.score = stats.score;
                allPlayers.player1.lives = stats.lives;
                allPlayers.player1.combo = stats.combo;
                allPlayers.player1.maxCombo = stats.maxCombo;
            } else if (player) {
                player.update();
            }
            return;
        }

        this.p2LocalScore = stats.score;
        this.p2LocalLives = stats.lives;
        this.p2LocalCombo = stats.combo;
        this.p2LocalMaxCombo = stats.maxCombo;
        this._syncP2State();
    }

    _sendRemoveEvent(itemId, playerSlot, stats, pState, now, fxCode, popX, popTxt, popColor) {
        if (gameMode === "remote" && remotePeer.isHost) {
            remotePeer.send([
                3,
                itemId,
                playerSlot,
                stats.score,
                stats.lives,
                stats.combo,
                stats.maxCombo,
                this._packBuffMask(pState, now),
                fxCode,
                Math.round(popX),
                popTxt,
                popColor
            ]);
        }
    }

    _applyCatch(playerSlot, item) {
        var now = Date.now();
        var pState = playerSlot === 1 ? this.p1State : this.p2State;
        var basketX = playerSlot === 1 ? player1.x : player2.x;
        var stats = this._getSlotStats(playerSlot);

        if (item.kind === "bomb") {
            if (pState.shieldUntil > now) {
                pState.shieldUntil = 0;
                soundFX.playPowerup();
                this._spawnParticles(item.x, item.y, "#38bdf8", 16);
                this._spawnPopup(basketX, 455, "SHIELD!", "#38bdf8");
                this._sendRemoveEvent(item.id, playerSlot, stats, pState, now, 4, basketX, "SHIELD!", "#38bdf8");
                return;
            }
            this.shakeTimer = 14;
            soundFX.playBomb();
            this._spawnParticles(item.x, item.y, "#ff4757", 20);
            this._spawnPopup(basketX, 455, "BOOM! -1 ♥", "#ff6b81");

            stats.lives = Math.max(0, stats.lives - 1);
            stats.combo = 0;
            stats.score = Math.max(0, stats.score - 2);
            this._commitSlotStats(playerSlot, stats);
            this._sendRemoveEvent(item.id, playerSlot, stats, pState, now, 3, basketX, "BOOM! -1 ♥", "#ff6b81");
            return;
        }

        if (item.kind === "powerup") {
            soundFX.playPowerup();
            var pm = FC_POWER_META[item.powerType] || { label: "BOOST!", color: "#38bdf8" };
            if (item.powerType === "magnet") pState.magnetUntil = now + 6500;
            if (item.powerType === "double") pState.doubleUntil = now + 7500;
            if (item.powerType === "shield") pState.shieldUntil = now + 14000;
            if (item.powerType === "speed") pState.speedUntil = now + 6500;

            this._spawnParticles(item.x, item.y, pm.color, 16);
            this._spawnPopup(basketX, 455, pm.label, pm.color);
            this._sendRemoveEvent(item.id, playerSlot, stats, pState, now, 2, basketX, pm.label, pm.color);
            return;
        }

        var doubleMult = pState.doubleUntil > now ? 2 : 1;
        stats.combo += 1;
        if (stats.combo > stats.maxCombo) {
            stats.maxCombo = stats.combo;
        }
        var comboMult = stats.combo >= 6 ? 3 : (stats.combo >= 3 ? 2 : 1);
        var gained = (item.points || 1) * comboMult * doubleMult;
        stats.score += gained;
        this._commitSlotStats(playerSlot, stats);

        if (item.isGolden) soundFX.playGolden();
        else soundFX.playCatch(stats.combo);

        var tag = "+" + gained + (comboMult > 1 ? " (x" + comboMult + ")" : "");
        var popCol = item.isGolden ? "#ffd700" : (playerSlot === 1 ? "#ffffff" : "#fda4af");
        this._spawnParticles(item.x, item.y, item.color || "#ffd700", item.isGolden ? 20 : 12);
        this._spawnPopup(basketX, 455, tag, popCol);
        this._sendRemoveEvent(item.id, playerSlot, stats, pState, now, item.isGolden ? 1 : 0, basketX, tag, popCol);
    }

    _syncP2State() {
        var name = gameMode === "bot"
            ? "Bot"
            : (allPlayers && allPlayers.player2 && allPlayers.player2.name ? allPlayers.player2.name : "Player 2");
        var p2Obj = {
            name: name,
            distance: this.p2LocalDistance,
            score: this.p2LocalScore,
            lives: this.p2LocalLives,
            combo: this.p2LocalCombo,
            maxCombo: this.p2LocalMaxCombo
        };
        if (gameMode === "remote") {
            if (!allPlayers) allPlayers = {};
            allPlayers.player2 = p2Obj;
            return;
        }
        database.ref("players/player2").set(p2Obj);
    }

    _updateBot(dt) {
        var botX = 500 - this.p2LocalDistance;
        var speedMap = { easy: 5.5, normal: 8.2, hard: 10.6 };
        var botSpeed = (speedMap[botDifficulty] || 8.2) * dt;
        if (this.p2State.speedUntil > Date.now()) {
            botSpeed *= 1.35;
        }

        var bestTarget = null;
        var bestUtility = -9999;

        for (var i = 0; i < this.fallingItems.length; i++) {
            var it = this.fallingItems[i];
            if (it.y > 515) continue;

            if (it.kind === "bomb") {
                if (botDifficulty !== "easy" && it.y > 260 && Math.abs(it.x - botX) < 75) {
                    var fleeDir = it.x >= botX ? 1 : -1;
                    this.p2LocalDistance = Math.max(-430, Math.min(430, this.p2LocalDistance + fleeDir * botSpeed));
                    this.p2State.tilt = fleeDir === 1 ? -7 : 7;
                    this._throttleP2DbSync();
                    return;
                }
                continue;
            }

            var val = it.kind === "powerup" ? 4 : (it.isGolden ? 8 : it.points);
            var dist = Math.abs(it.x - botX);
            var urgency = it.y / 140;
            var utility = val * 40 + urgency * 30 - dist * (botDifficulty === "hard" ? 0.35 : 0.45);
            if (utility > bestUtility) {
                bestUtility = utility;
                bestTarget = it;
            }
        }

        if (bestTarget) {
            var diff = bestTarget.x - botX;
            if (Math.abs(diff) > 8) {
                var step = Math.min(botSpeed, Math.abs(diff));
                this.p2LocalDistance += diff > 0 ? -step : step;
                this.p2LocalDistance = Math.max(-430, Math.min(430, this.p2LocalDistance));
                this.p2State.tilt = diff > 0 ? 7 : -7;
            } else {
                this.p2State.tilt *= 0.7;
            }
        } else {
            this.p2State.tilt *= 0.8;
        }

        this._throttleP2DbSync();
    }

    _throttleP2DbSync() {
        var now = Date.now();
        if (now - this.lastBotSync > 55) {
            this.lastBotSync = now;
            this._syncP2State();
        }
    }

    _drawFireflies() {
        push();
        noStroke();
        for (var i = 0; i < this.fireflies.length; i++) {
            var f = this.fireflies[i];
            f.x += f.vx;
            f.y += f.vy;
            f.phase += 0.05;
            if (f.x < 0) f.x = width;
            if (f.x > width) f.x = 0;
            if (f.y < 0) f.y = 520;
            if (f.y > 520) f.y = 0;
            var alpha = 80 + Math.sin(f.phase) * 70;
            fill(210, 255, 130, alpha);
            ellipse(f.x, f.y, f.r * 2, f.r * 2);
        }
        pop();
    }

    _drawFallingItem(it) {
        push();
        translate(it.x, it.y);

        if (it.kind === "bomb") {
            var pulse = 1 + Math.sin(frameCount * 0.25) * 0.12;
            noStroke();
            fill(255, 60, 75, 65);
            ellipse(0, 0, it.size * 1.45 * pulse, it.size * 1.45 * pulse);

            fill(28, 32, 38);
            stroke(255, 95, 105);
            strokeWeight(2.5);
            ellipse(0, 2, it.size * 0.85, it.size * 0.85);

            stroke("#d97706");
            strokeWeight(3);
            line(8, -16, 16, -24);
            noStroke();
            fill("#fde047");
            ellipse(17, -25, 8 * pulse, 8 * pulse);

            fill("#ff4757");
            textAlign(CENTER, CENTER);
            textSize(18);
            textStyle(BOLD);
            text("✕", 0, 3);
        } else if (it.kind === "powerup") {
            var glow = 1 + Math.sin(frameCount * 0.16) * 0.12;
            var colMap = {
                magnet: [192, 132, 252],
                double: [250, 204, 21],
                shield: [56, 189, 248],
                speed: [74, 222, 128]
            };
            var iconMap = {
                magnet: "M",
                double: "2X",
                shield: "S",
                speed: "⚡"
            };
            var rgb = colMap[it.powerType] || [255, 255, 255];
            noStroke();
            fill(rgb[0], rgb[1], rgb[2], 70);
            ellipse(0, 0, it.size * 1.45 * glow, it.size * 1.45 * glow);

            fill(15, 23, 30, 230);
            stroke(rgb[0], rgb[1], rgb[2]);
            strokeWeight(3);
            ellipse(0, 0, it.size, it.size);

            noStroke();
            fill(rgb[0], rgb[1], rgb[2]);
            textAlign(CENTER, CENTER);
            textSize(18);
            textStyle(BOLD);
            text(iconMap[it.powerType], 0, 1);
        } else {
            var imgList = [fruit1_img, fruit2_img, fruit3_img, fruit4_img, fruit5_img];
            var fImg = it.img || imgList[it.fruitIdx || 0];
            if (it.isGolden) {
                var gPulse = 1 + Math.sin(frameCount * 0.2) * 0.15;
                noStroke();
                fill(255, 215, 0, 95);
                ellipse(0, 0, it.size * 1.55 * gPulse, it.size * 1.55 * gPulse);
            }
            rotate(it.angle || 0);
            imageMode(CENTER);
            image(fImg, 0, 0, it.size, it.size);
        }
        pop();
    }

    _drawBasket(sprite, pState, accentColor, label, isLocal) {
        if (!sprite || !sprite.visible) return;
        var now = Date.now();
        push();
        noStroke();
        fill(0, 0, 0, 95);
        ellipse(sprite.x, sprite.y + 42, 125, 22);

        if (pState.magnetUntil > now) {
            noFill();
            stroke(192, 132, 252, 180);
            strokeWeight(3);
            ellipse(sprite.x, sprite.y, 155 + Math.sin(frameCount * 0.2) * 14, 95);
        }
        if (pState.shieldUntil > now) {
            fill(56, 189, 248, 42);
            stroke(56, 189, 248, 210);
            strokeWeight(3);
            ellipse(sprite.x, sprite.y, 148, 105);
        }

        push();
        translate(sprite.x, sprite.y);
        rotate((pState.tilt || 0) * Math.PI / 180);
        imageMode(CENTER);
        image(player_img, 0, 0, 130, 82);
        noStroke();
        fill(accentColor);
        rectMode(CENTER);
        rect(0, -10, 76, 6, 3);
        pop();

        textAlign(CENTER, CENTER);
        textSize(17);
        textStyle(BOLD);
        var tw = textWidth(label) + 22;
        fill(10, 20, 15, 200);
        stroke(accentColor);
        strokeWeight(1.5);
        rectMode(CENTER);
        rect(sprite.x, sprite.y + 58, tw, 26, 13);

        noStroke();
        fill(isLocal ? "#fef08a" : "#ffffff");
        text(label, sprite.x, sprite.y + 58);
        pop();
    }

    _drawHUD(p1Name, p1Score, p1Lives, p1Combo, p2Name, p2Score, p2Lives, p2Combo) {
        var now = Date.now();
        push();
        fill(8, 18, 14, 200);
        stroke(56, 189, 248, 190);
        strokeWeight(1.5);
        rect(14, 14, 240, 72, 12);

        noStroke();
        fill("#38bdf8");
        textSize(15);
        textStyle(BOLD);
        text(p1Name + (p1Combo >= 3 ? " · x" + (p1Combo >= 6 ? 3 : 2) : ""), 26, 36);

        fill("#ffffff");
        textSize(25);
        text(p1Score + (gameMode === "solo" ? " pts" : " / 30"), 26, 67);

        fill("#ff6b81");
        textSize(17);
        var h1 = "";
        for (var a = 0; a < p1Lives; a++) h1 += "♥";
        text(h1 || "0♥", 180, 66);

        fill(8, 18, 14, 200);
        stroke(255, 208, 67, 175);
        strokeWeight(1.5);
        rect(width / 2 - 75, 14, 150, 48, 12);
        noStroke();
        fill("#ffd043");
        textAlign(CENTER, CENTER);
        textSize(17);
        text("LVL " + this.level, width / 2, 30);
        fill("#cbd5e1");
        textSize(12);
        if (gameMode === "solo") {
            var hs = Number(localStorage.getItem("fruit_catcher_highscore") || 0);
            text("BEST: " + Math.max(hs, p1Score), width / 2, 49);
        } else {
            text("GOAL: 30", width / 2, 49);
        }

        if (gameMode !== "solo") {
            textAlign(LEFT, BASELINE);
            fill(8, 18, 14, 200);
            stroke(251, 113, 133, 190);
            strokeWeight(1.5);
            rect(600, 14, 240, 72, 12);

            noStroke();
            fill("#fb7185");
            textSize(15);
            textStyle(BOLD);
            text(p2Name + (p2Combo >= 3 ? " · x" + (p2Combo >= 6 ? 3 : 2) : ""), 612, 36);

            fill("#ffffff");
            textSize(25);
            text(p2Score + " / 30", 612, 67);

            fill("#ff6b81");
            textSize(17);
            var h2 = "";
            for (var b = 0; b < p2Lives; b++) h2 += "♥";
            text(h2 || "0♥", 766, 66);
        }

        var localState = player && player.index === 2 ? this.p2State : this.p1State;
        var chipBaseX = player && player.index === 2 ? 600 : 14;
        var activeChips = [];
        if (localState.doubleUntil > now) activeChips.push({ t: "2X", c: "#facc15" });
        if (localState.magnetUntil > now) activeChips.push({ t: "MAGNET", c: "#c084fc" });
        if (localState.shieldUntil > now) activeChips.push({ t: "SHIELD", c: "#38bdf8" });
        if (localState.speedUntil > now) activeChips.push({ t: "SPEED", c: "#4ade80" });

        for (var c = 0; c < activeChips.length; c++) {
            var cx = chipBaseX + c * 84;
            fill(10, 20, 15, 215);
            stroke(activeChips[c].c);
            strokeWeight(1.5);
            rect(cx, 94, 78, 24, 999);
            noStroke();
            fill(activeChips[c].c);
            textAlign(CENTER, CENTER);
            textSize(12);
            text(activeChips[c].t, cx + 39, 106);
        }

        if (this.levelBannerTimer > 0) {
            this.levelBannerTimer -= 1;
            fill(10, 20, 15, 210);
            stroke("#ffd043");
            strokeWeight(2);
            rectMode(CENTER);
            rect(width / 2, 128, 220, 42, 12);
            noStroke();
            fill("#ffd043");
            textAlign(CENTER, CENTER);
            textSize(22);
            text("LEVEL " + this.level + "!", width / 2, 128);
            rectMode(CORNER);
        }
        pop();
    }

    _sendLightweightSync(now, forceSend) {
        if (!forceSend && now - this.lastRemoteSyncAt < 1400) {
            return;
        }
        this.lastRemoteSyncAt = now;
        var p1 = allPlayers && allPlayers.player1 ? allPlayers.player1 : {};
        var p2 = allPlayers && allPlayers.player2 ? allPlayers.player2 : {};
        remotePeer.send([
            4,
            this.level,
            gameState,
            p1.score || 0,
            typeof p1.lives === "number" ? p1.lives : 3,
            p1.combo || 0,
            p1.maxCombo || 0,
            this._packBuffMask(this.p1State, now),
            p2.score || 0,
            typeof p2.lives === "number" ? p2.lives : 3,
            p2.combo || 0,
            p2.maxCombo || 0,
            this._packBuffMask(this.p2State, now)
        ]);
    }

    _stepHostSimulation(isBgTick) {
        var now = Date.now();
        var dt = Math.min(3, Math.max(0.25, (now - this.lastSimAt) / 16.667));
        this.lastSimAt = now;
        this.playFrames += dt;

        if (gameMode === "remote") {
            this._ensureNetLoop();
        }

        var nextLevel = Math.min(8, 1 + Math.floor(this.playFrames / 900));
        if (nextLevel > this.level) {
            this.level = nextLevel;
            this.levelBannerTimer = 95;
            soundFX.playLevelUp();
            if (gameMode === "remote") {
                remotePeer.send([5, this.level]);
            }
        }

        if (!isBgTick) {
            var p1Speed = (this.p1State.speedUntil > now ? 15 : 10.5) * dt;
            var p1Right = gameMode === "local2p"
                ? (keyIsDown(68) || touchInput.right)
                : (keyIsDown(RIGHT_ARROW) || keyIsDown(68) || touchInput.right);
            var p1Left = gameMode === "local2p"
                ? (keyIsDown(65) || touchInput.left)
                : (keyIsDown(LEFT_ARROW) || keyIsDown(65) || touchInput.left);

            if (p1Right && player && player.index !== null) {
                player.distance = Math.max(-430, player.distance - p1Speed);
                this.p1State.tilt = 8;
                if (gameMode === "remote") allPlayers.player1.distance = player.distance;
                else player.update();
            } else if (p1Left && player && player.index !== null) {
                player.distance = Math.min(430, player.distance + p1Speed);
                this.p1State.tilt = -8;
                if (gameMode === "remote") allPlayers.player1.distance = player.distance;
                else player.update();
            } else {
                this.p1State.tilt *= 0.72;
            }
        } else {
            this.p1State.tilt *= 0.72;
        }

        if (player1 && player && player.index === 1) {
            player1.x = 500 - player.distance;
            player1.y = 505;
        }

        if (!isBgTick && gameMode === "local2p") {
            var p2Speed = (this.p2State.speedUntil > now ? 15 : 10.5) * dt;
            if (keyIsDown(RIGHT_ARROW) || touchInput.p2Right) {
                this.p2LocalDistance = Math.max(-430, this.p2LocalDistance - p2Speed);
                this.p2State.tilt = 8;
                this._throttleP2DbSync();
            } else if (keyIsDown(LEFT_ARROW) || touchInput.p2Left) {
                this.p2LocalDistance = Math.min(430, this.p2LocalDistance + p2Speed);
                this.p2State.tilt = -8;
                this._throttleP2DbSync();
            } else {
                this.p2State.tilt *= 0.72;
            }
        } else if (gameMode === "remote") {
            // Entity Interpolation between last two timestamped snapshots of Player 2
            var interpP2 = this._sampleInterpolated(2, now);
            this.p2LocalDistance = interpP2.d;
            this.p2State.tilt = interpP2.l;
            if (allPlayers && allPlayers.player2) {
                allPlayers.player2.distance = this.p2LocalDistance;
            }
        } else if (!isBgTick && isBotMode) {
            this._updateBot(dt);
        }

        if (gameMode !== "solo" && player2) {
            player2.visible = true;
            player2.x = 500 - this.p2LocalDistance;
            player2.y = 505;
        }

        var spawnInterval = Math.max(16, 34 - (this.level - 1) * 2.5);
        this.spawnTimer += dt;
        if (this.spawnTimer >= spawnInterval) {
            this.spawnTimer -= spawnInterval;
            this._spawnItem();
        }

        for (var i = this.fallingItems.length - 1; i >= 0; i--) {
            var it = this.fallingItems[i];
            it.y += it.vy * dt;
            it.angle += (it.spin || 0) * dt;

            if (it.kind !== "bomb") {
                if (this.p1State.magnetUntil > now && player1 && Math.hypot(player1.x - it.x, player1.y - it.y) < 230) {
                    it.x += (player1.x - it.x) * Math.min(0.2, 0.08 * dt);
                } else if (gameMode !== "solo" && this.p2State.magnetUntil > now && player2 && Math.hypot(player2.x - it.x, player2.y - it.y) < 230) {
                    it.x += (player2.x - it.x) * Math.min(0.2, 0.08 * dt);
                }
            }

            if (it.y > height + 35) {
                if (gameMode === "solo" && it.kind === "fruit" && player && player.combo > 0) {
                    player.combo = 0;
                    player.update();
                }
                if (gameMode === "remote") {
                    this.recentItems.push(it);
                    if (this.recentItems.length > 24) {
                        this.recentItems.shift();
                    }
                }
                this.fallingItems.splice(i, 1);
                continue;
            }

            var caught = false;
            if (player1 && Math.abs(it.x - player1.x) < 62 && Math.abs(it.y - (player1.y - 6)) < 42) {
                if (!this.caughtItemIds[it.id]) {
                    this.caughtItemIds[it.id] = true;
                    this._applyCatch(1, it);
                }
                caught = true;
            } else if (gameMode !== "solo" && player2 && player2.visible && Math.abs(it.x - player2.x) < 62 && Math.abs(it.y - (player2.y - 6)) < 42) {
                if (!this.caughtItemIds[it.id]) {
                    this.caughtItemIds[it.id] = true;
                    this._applyCatch(2, it);
                }
                caught = true;
            }

            if (caught) {
                this.fallingItems.splice(i, 1);
            }
        }

        var p1Score = allPlayers && allPlayers.player1 ? (allPlayers.player1.score || 0) : 0;
        var p1Lives = allPlayers && allPlayers.player1 && typeof allPlayers.player1.lives === "number" ? allPlayers.player1.lives : 3;
        var p2Score = allPlayers && allPlayers.player2 ? (allPlayers.player2.score || 0) : 0;
        var p2Lives = allPlayers && allPlayers.player2 && typeof allPlayers.player2.lives === "number" ? allPlayers.player2.lives : 3;

        var shouldEnd = false;
        if (gameMode === "solo") {
            if (p1Lives <= 0) shouldEnd = true;
        } else {
            if (p1Score >= 30 || p2Score >= 30 || p1Lives <= 0 || p2Lives <= 0) {
                shouldEnd = true;
            }
        }

        if (shouldEnd && !this.endSynced) {
            this.endSynced = true;
            this.update(2);
            this.stopBackgroundTicker();
            this.stopNetLoop();
        }

        if (gameMode === "remote") {
            this._sendLightweightSync(now, gameState === 2);
        }
    }

    play() {
        if (form) {
            form.setPlayingUI(true);
        }

        if (!this.playerInfoListening && gameMode !== "remote") {
            Player.getPlayerInfo();
            this.playerInfoListening = true;
        }

        var now = Date.now();
        var isRemoteGuest = gameMode === "remote" && !remotePeer.isHost;

        push();
        if (this.shakeTimer > 0 && !isPaused) {
            this.shakeTimer -= 1;
            translate((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
        }

        image(back_img, 0, 0, width, height);
        this._drawFireflies();

        if (allPlayers) {
            if (allPlayers.player1 && player1) {
                player1.visible = true;
                player1.x = 500 - (typeof allPlayers.player1.distance === "number" ? allPlayers.player1.distance : 0);
                player1.y = 505;
            }
            if (gameMode === "solo") {
                if (player2) player2.visible = false;
            } else if (allPlayers.player2 && player2) {
                player2.visible = true;
                player2.x = 500 - (typeof allPlayers.player2.distance === "number" ? allPlayers.player2.distance : 0);
                player2.y = 505;
            }
        }

        if (isRemoteGuest) {
            this._ensureNetLoop();
            var dt = Math.min(3, Math.max(0.25, (now - this.lastSimAt) / 16.667));
            this.lastSimAt = now;

            // Entity Interpolation between last two timestamped snapshots of Player 1
            if (allPlayers && allPlayers.player1) {
                var interpP1 = this._sampleInterpolated(1, now);
                allPlayers.player1.distance = interpP1.d;
                this.p1State.tilt = interpP1.l;
                if (player1) {
                    player1.x = 500 - interpP1.d;
                    player1.y = 505;
                }
            }

            // Client-Side Prediction: Guest moves own basket immediately upon input
            var gSpeed = (this.p2State.speedUntil > now ? 15 : 10.5) * dt;
            var gRight = keyIsDown(RIGHT_ARROW) || keyIsDown(68) || touchInput.right;
            var gLeft = keyIsDown(LEFT_ARROW) || keyIsDown(65) || touchInput.left;
            if (gRight && player) {
                player.distance = Math.max(-430, player.distance - gSpeed);
                this.p2State.tilt = 8;
            } else if (gLeft && player) {
                player.distance = Math.min(430, player.distance + gSpeed);
                this.p2State.tilt = -8;
            } else {
                this.p2State.tilt *= 0.72;
            }
            if (allPlayers && allPlayers.player2 && player) {
                allPlayers.player2.distance = player.distance;
                if (player2) {
                    player2.x = 500 - player.distance;
                    player2.y = 505;
                }
            }

            // Local 60 FPS dt-based item falling + instant catch detection
            for (var gi = this.fallingItems.length - 1; gi >= 0; gi--) {
                var gItem = this.fallingItems[gi];
                gItem.y += (gItem.vy || 0) * dt;
                gItem.angle = (gItem.angle || 0) + (gItem.spin || 0) * dt;

                if (gItem.kind !== "bomb") {
                    if (this.p2State.magnetUntil > now && player2 && Math.hypot(player2.x - gItem.x, player2.y - gItem.y) < 230) {
                        gItem.x += (player2.x - gItem.x) * Math.min(0.2, 0.08 * dt);
                    } else if (this.p1State.magnetUntil > now && player1 && Math.hypot(player1.x - gItem.x, player1.y - gItem.y) < 230) {
                        gItem.x += (player1.x - gItem.x) * Math.min(0.2, 0.08 * dt);
                    }
                }

                if (gItem.y > height + 40) {
                    this.fallingItems.splice(gi, 1);
                    continue;
                }

                if (gItem.id && !this.localCaughtIds[gItem.id] && player2 && Math.abs(gItem.x - player2.x) < 62 && Math.abs(gItem.y - (player2.y - 6)) < 42) {
                    this.localCaughtIds[gItem.id] = true;
                    if (gItem.kind === "fruit") {
                        if (gItem.isGolden) soundFX.playGolden();
                        else soundFX.playCatch((allPlayers.player2 ? allPlayers.player2.combo : 0) + 1);
                        this._spawnParticles(gItem.x, gItem.y, gItem.color || "#ffd700", gItem.isGolden ? 18 : 10);
                    } else if (gItem.kind === "powerup") {
                        soundFX.playPowerup();
                        this._spawnParticles(gItem.x, gItem.y, "#38bdf8", 14);
                    }
                    remotePeer.send([2, gItem.id]);
                    this.fallingItems.splice(gi, 1);
                }
            }
        } else if (!isPaused) {
            this._stepHostSimulation(false);
        } else {
            this.lastSimAt = now;
        }

        if (!isPaused) {
            for (var p = this.particles.length - 1; p >= 0; p--) {
                var pt = this.particles[p];
                pt.x += pt.vx;
                pt.y += pt.vy;
                pt.vy += 0.14;
                pt.life -= 1;
                if (pt.life <= 0) this.particles.splice(p, 1);
            }
            for (var u = this.popups.length - 1; u >= 0; u--) {
                var popItem = this.popups[u];
                popItem.y -= 1.2;
                popItem.life -= 1;
                if (popItem.life <= 0) this.popups.splice(u, 1);
            }
        }

        for (var d = 0; d < this.fallingItems.length; d++) {
            this._drawFallingItem(this.fallingItems[d]);
        }

        var p1Name = allPlayers && allPlayers.player1 && allPlayers.player1.name ? allPlayers.player1.name : "Player 1";
        var p2Name = allPlayers && allPlayers.player2 && allPlayers.player2.name ? allPlayers.player2.name : "Player 2";
        this._drawBasket(player1, this.p1State, "#38bdf8", p1Name, !player || player.index === 1);
        if (gameMode !== "solo") {
            this._drawBasket(player2, this.p2State, "#fb7185", p2Name, player && player.index === 2);
        }

        push();
        noStroke();
        for (var rp = 0; rp < this.particles.length; rp++) {
            var rpt = this.particles[rp];
            var col = color(rpt.color);
            col.setAlpha((rpt.life / rpt.maxLife) * 255);
            fill(col);
            ellipse(rpt.x, rpt.y, rpt.size, rpt.size);
        }
        pop();

        push();
        textAlign(CENTER, CENTER);
        textStyle(BOLD);
        for (var ru = 0; ru < this.popups.length; ru++) {
            var rpu = this.popups[ru];
            var pCol = color(rpu.color);
            pCol.setAlpha((rpu.life / rpu.maxLife) * 255);
            stroke(0, 0, 0, (rpu.life / rpu.maxLife) * 220);
            strokeWeight(3);
            fill(pCol);
            textSize(19);
            text(rpu.text, rpu.x, rpu.y);
        }
        pop();

        var p1Score = allPlayers && allPlayers.player1 ? (allPlayers.player1.score || 0) : 0;
        var p1Lives = allPlayers && allPlayers.player1 && typeof allPlayers.player1.lives === "number" ? allPlayers.player1.lives : 3;
        var p1Combo = allPlayers && allPlayers.player1 ? (allPlayers.player1.combo || 0) : 0;

        var p2Score = allPlayers && allPlayers.player2 ? (allPlayers.player2.score || 0) : 0;
        var p2Lives = allPlayers && allPlayers.player2 && typeof allPlayers.player2.lives === "number" ? allPlayers.player2.lives : 3;
        var p2Combo = allPlayers && allPlayers.player2 ? (allPlayers.player2.combo || 0) : 0;

        this._drawHUD(p1Name, p1Score, p1Lives, p1Combo, p2Name, p2Score, p2Lives, p2Combo);
        pop();
    }

    end() {
        this.stopBackgroundTicker();
        this.stopNetLoop();
        image(back_img, 0, 0, width, height);
        this._drawFireflies();

        if (this.hasShownEndOverlay) {
            return;
        }
        this.hasShownEndOverlay = true;

        if (this.remoteDisconnected) {
            soundFX.playGameOver(false);
            form.showGameOver({
                title: "GAME EXITED",
                winnerText: this.remoteQuitBy ? this.remoteQuitBy + " quit the game." : "Your friend left the game.",
                stats: [
                    { label: "Level Reached", value: this.level },
                    { label: "Status", value: "Match Ended" }
                ]
            });
            return;
        }

        var p1Name = allPlayers && allPlayers.player1 && allPlayers.player1.name ? allPlayers.player1.name : "Player 1";
        var p1Score = allPlayers && allPlayers.player1 ? (allPlayers.player1.score || 0) : 0;
        var p1MaxCombo = allPlayers && allPlayers.player1 ? (allPlayers.player1.maxCombo || 0) : 0;

        var p2Name = allPlayers && allPlayers.player2 && allPlayers.player2.name ? allPlayers.player2.name : "Player 2";
        var p2Score = allPlayers && allPlayers.player2 ? (allPlayers.player2.score || 0) : 0;
        var p2MaxCombo = allPlayers && allPlayers.player2 ? (allPlayers.player2.maxCombo || 0) : 0;
        var p2Lives = allPlayers && allPlayers.player2 && typeof allPlayers.player2.lives === "number" ? allPlayers.player2.lives : 3;
        var p1Lives = allPlayers && allPlayers.player1 && typeof allPlayers.player1.lives === "number" ? allPlayers.player1.lives : 3;

        if (gameMode === "solo") {
            var prevBest = Number(localStorage.getItem("fruit_catcher_highscore") || 0);
            var isNewBest = p1Score > prevBest;
            if (isNewBest) {
                localStorage.setItem("fruit_catcher_highscore", String(p1Score));
            }
            soundFX.playGameOver(isNewBest);
            form.showGameOver({
                title: isNewBest ? "NEW BEST!" : "GAME OVER",
                winnerText: p1Name + " scored " + p1Score + " points!",
                stats: [
                    { label: "Final Score", value: p1Score },
                    { label: "Best Score", value: Math.max(prevBest, p1Score) },
                    { label: "Level", value: this.level },
                    { label: "Max Combo", value: "x" + p1MaxCombo }
                ]
            });
            return;
        }

        var winnerText = "It's a Tie!";
        var localWon = false;
        if (p1Lives <= 0 && p2Lives > 0) {
            winnerText = p2Name + " Wins (KO)!";
            localWon = player && player.index === 2;
        } else if (p2Lives <= 0 && p1Lives > 0) {
            winnerText = p1Name + " Wins (KO)!";
            localWon = !player || player.index === 1;
        } else if (p1Score > p2Score) {
            winnerText = p1Name + " Wins!";
            localWon = !player || player.index === 1;
        } else if (p2Score > p1Score) {
            winnerText = p2Name + " Wins!";
            localWon = player && player.index === 2;
        }

        var shownMaxCombo = player && player.index === 2 ? p2MaxCombo : p1MaxCombo;
        soundFX.playGameOver(localWon);
        form.showGameOver({
            title: "GAME OVER",
            winnerText: winnerText,
            stats: [
                { label: p1Name, value: p1Score + " pts" },
                { label: p2Name, value: p2Score + " pts" },
                { label: "Level", value: this.level },
                { label: "Max Combo", value: "x" + shownMaxCombo }
            ]
        });
    }
}
