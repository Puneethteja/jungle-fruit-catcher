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

        this.p1State = this._defaultLocalState();
        this.p2State = this._defaultLocalState();
        this.p2LocalDistance = -220;
        this.p2LocalScore = 0;
        this.p2LocalLives = 3;
        this.p2LocalCombo = 0;
        this.p2LocalMaxCombo = 0;

        this.remoteGuestDir = 0;
        this.lastSentP2Pos = null;
        this.remoteSyncFrame = 0;
        this.remoteDisconnected = false;
        this.remoteQuitBy = "";
        this._bgWorker = null;
        this._bgInterval = null;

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
        this.endSynced = false;
        this.hasShownEndOverlay = false;
        this.p1State = this._defaultLocalState();
        this.p2State = this._defaultLocalState();
        this.p2LocalDistance = -220;
        this.p2LocalScore = 0;
        this.p2LocalLives = 3;
        this.p2LocalCombo = 0;
        this.p2LocalMaxCombo = 0;
        this.remoteGuestDir = 0;
        this.lastSentP2Pos = null;
        this.remoteSyncFrame = 0;
        this.remoteDisconnected = false;
        this.remoteQuitBy = "";
        this.stopBackgroundTicker();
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

    handleRemoteHostMessage(msg) {
        if (!msg || typeof msg !== "object") return;
        if (msg.t === "join" && msg.guestName) {
            if (!allPlayers) allPlayers = {};
            if (!allPlayers.player2) allPlayers.player2 = {};
            allPlayers.player2.name = String(msg.guestName).slice(0, 14);
        } else if (msg.t === "p2pos") {
            var d = Number(msg.distance);
            if (!isNaN(d)) {
                this.p2LocalDistance = Math.max(-430, Math.min(430, d));
                this.p2State.tilt = Number(msg.tilt) || 0;
                this._syncP2State();
            }
        } else if (msg.t === "p2catch") {
            this._handleHostRemoteCatch(Number(msg.itemId));
        } else if (msg.t === "input") {
            this.remoteGuestDir = Number(msg.dir) || 0;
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
        if (!msg || typeof msg !== "object") return;
        if (msg.t === "welcome" && msg.hostName) {
            if (!allPlayers) allPlayers = {};
            if (!allPlayers.player1) allPlayers.player1 = {};
            allPlayers.player1.name = String(msg.hostName).slice(0, 14);
        } else if (msg.t === "state") {
            var incoming = msg.items || [];
            this.fallingItems = incoming.filter((it) => !this.localCaughtIds[it.id]);
            this.level = msg.level || 1;
            if (!allPlayers) allPlayers = {};
            allPlayers.player1 = msg.p1;
            if (msg.p2) {
                var localDist = player && player.index === 2 ? player.distance : msg.p2.distance;
                allPlayers.player2 = {
                    name: msg.p2.name,
                    distance: localDist,
                    score: msg.p2.score,
                    lives: msg.p2.lives,
                    combo: msg.p2.combo,
                    maxCombo: msg.p2.maxCombo
                };
            }
            var now = Date.now();
            if (msg.p1Buffs) {
                this.p1State.shieldUntil = msg.p1Buffs.shield ? now + 500 : 0;
                this.p1State.magnetUntil = msg.p1Buffs.magnet ? now + 500 : 0;
                this.p1State.doubleUntil = msg.p1Buffs.double ? now + 500 : 0;
                this.p1State.speedUntil = msg.p1Buffs.speed ? now + 500 : 0;
                this.p1State.tilt = msg.p1Buffs.tilt || 0;
            }
            if (msg.p2Buffs) {
                this.p2State.shieldUntil = msg.p2Buffs.shield ? now + 500 : 0;
                this.p2State.magnetUntil = msg.p2Buffs.magnet ? now + 500 : 0;
                this.p2State.doubleUntil = msg.p2Buffs.double ? now + 500 : 0;
                this.p2State.speedUntil = msg.p2Buffs.speed ? now + 500 : 0;
            }
            if (msg.gameState === 2 && gameState !== 2) {
                gameState = 2;
            }
        } else if (msg.t === "fx") {
            if (msg.sound === "catch") soundFX.playCatch(msg.combo || 1);
            else if (msg.sound === "golden") soundFX.playGolden();
            else if (msg.sound === "powerup") soundFX.playPowerup();
            else if (msg.sound === "bomb") {
                soundFX.playBomb();
                this.shakeTimer = 14;
            } else if (msg.sound === "levelup") {
                soundFX.playLevelUp();
                this.levelBannerTimer = 95;
            }
            if (msg.popup) {
                this._spawnPopup(msg.popup.x, msg.popup.y, msg.popup.text, msg.popup.color);
            }
            if (msg.particle) {
                this._spawnParticles(msg.particle.x, msg.particle.y, msg.particle.color, msg.particle.count);
            }
        }
    }

    handleRemoteDisconnect(who) {
        this.stopBackgroundTicker();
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
        if (typeof Worker !== "undefined" && typeof Blob !== "undefined") {
            try {
                var blob = new Blob(["setInterval(function(){postMessage(1);}, 50);"], { type: "application/javascript" });
                var url = URL.createObjectURL(blob);
                this._bgWorker = new Worker(url);
                this._bgWorker._blobUrl = url;
                this._bgWorker.onmessage = () => {
                    if (gameMode !== "remote" || !remotePeer.isHost || gameState !== 1) {
                        this.stopBackgroundTicker();
                        return;
                    }
                    this._stepHostSimulation(3, true);
                };
                return;
            } catch (e) {}
        }
        this._bgInterval = setInterval(() => {
            if (gameMode !== "remote" || !remotePeer.isHost || gameState !== 1) {
                this.stopBackgroundTicker();
                return;
            }
            this._stepHostSimulation(3, true);
        }, 50);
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

        if (r < bombChance) {
            this.fallingItems.push({
                id: itemId,
                kind: "bomb",
                x: x,
                y: -30,
                vy: baseSpeed + 0.6,
                size: 48,
                angle: 0,
                spin: (Math.random() - 0.5) * 0.05
            });
            return;
        }

        if (r < bombChance + powerupChance) {
            var powers = ["magnet", "double", "shield", "speed"];
            var chosen = powers[Math.floor(Math.random() * powers.length)];
            this.fallingItems.push({
                id: itemId,
                kind: "powerup",
                powerType: chosen,
                x: x,
                y: -30,
                vy: baseSpeed * 0.9,
                size: 46,
                angle: 0,
                spin: 0.03
            });
            return;
        }

        var fruitMeta = [
            { idx: 0, points: 1, color: "#ff5c5c" },
            { idx: 1, points: 1, color: "#ffe14d" },
            { idx: 3, points: 1, color: "#ffa93a" },
            { idx: 2, points: 2, color: "#7bed9f" },
            { idx: 4, points: 3, color: "#ffd32a" }
        ];
        var pickRoll = Math.random();
        var picked;
        if (pickRoll < 0.22) picked = fruitMeta[0];
        else if (pickRoll < 0.44) picked = fruitMeta[1];
        else if (pickRoll < 0.66) picked = fruitMeta[2];
        else if (pickRoll < 0.85) picked = fruitMeta[3];
        else picked = fruitMeta[4];

        var isGolden = Math.random() < 0.1;
        this.fallingItems.push({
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
        });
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

    _emitRemoteFx(soundName, combo, popup, particle) {
        if (gameMode === "remote" && remotePeer.isHost) {
            remotePeer.send({
                t: "fx",
                sound: soundName,
                combo: combo || 1,
                popup: popup,
                particle: particle
            });
        }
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

    _applyCatch(playerSlot, item) {
        var now = Date.now();
        var pState = playerSlot === 1 ? this.p1State : this.p2State;
        var basketX = playerSlot === 1 ? player1.x : player2.x;
        var stats = this._getSlotStats(playerSlot);

        if (item.kind === "bomb") {
            if (pState.shieldUntil > now) {
                pState.shieldUntil = 0;
                soundFX.playPowerup();
                var shPop = { x: basketX, y: 455, text: "SHIELD!", color: "#38bdf8" };
                var shPart = { x: item.x, y: item.y, color: "#38bdf8", count: 16 };
                this._spawnParticles(shPart.x, shPart.y, shPart.color, shPart.count);
                this._spawnPopup(shPop.x, shPop.y, shPop.text, shPop.color);
                this._emitRemoteFx("powerup", 1, shPop, shPart);
                return;
            }
            this.shakeTimer = 14;
            soundFX.playBomb();
            var bPop = { x: basketX, y: 455, text: "BOOM! -1 ♥", color: "#ff6b81" };
            var bPart = { x: item.x, y: item.y, color: "#ff4757", count: 20 };
            this._spawnParticles(bPart.x, bPart.y, bPart.color, bPart.count);
            this._spawnPopup(bPop.x, bPop.y, bPop.text, bPop.color);
            this._emitRemoteFx("bomb", 1, bPop, bPart);

            stats.lives = Math.max(0, stats.lives - 1);
            stats.combo = 0;
            stats.score = Math.max(0, stats.score - 2);
            this._commitSlotStats(playerSlot, stats);
            return;
        }

        if (item.kind === "powerup") {
            soundFX.playPowerup();
            var labelMap = {
                magnet: "MAGNET!",
                double: "2X SCORE!",
                shield: "SHIELD!",
                speed: "SPEED!"
            };
            var colorMap = {
                magnet: "#c084fc",
                double: "#facc15",
                shield: "#38bdf8",
                speed: "#4ade80"
            };
            if (item.powerType === "magnet") pState.magnetUntil = now + 6500;
            if (item.powerType === "double") pState.doubleUntil = now + 7500;
            if (item.powerType === "shield") pState.shieldUntil = now + 14000;
            if (item.powerType === "speed") pState.speedUntil = now + 6500;

            var pwPop = { x: basketX, y: 455, text: labelMap[item.powerType], color: colorMap[item.powerType] };
            var pwPart = { x: item.x, y: item.y, color: colorMap[item.powerType], count: 16 };
            this._spawnParticles(pwPart.x, pwPart.y, pwPart.color, pwPart.count);
            this._spawnPopup(pwPop.x, pwPop.y, pwPop.text, pwPop.color);
            this._emitRemoteFx("powerup", 1, pwPop, pwPart);
            return;
        }

        // Fruit (identical rules for Player 1 and Player 2)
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
        var baseColor = playerSlot === 1 ? "#ffffff" : "#fda4af";
        var fPop = { x: basketX, y: 455, text: tag, color: item.isGolden ? "#ffd700" : baseColor };
        var fPart = { x: item.x, y: item.y, color: item.color || "#ffd700", count: item.isGolden ? 20 : 12 };
        this._spawnParticles(fPart.x, fPart.y, fPart.color, fPart.count);
        this._spawnPopup(fPop.x, fPop.y, fPop.text, fPop.color);
        this._emitRemoteFx(item.isGolden ? "golden" : "catch", stats.combo, fPop, fPart);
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

    _updateBot() {
        var botX = 500 - this.p2LocalDistance;
        var speedMap = { easy: 5.5, normal: 8.2, hard: 10.6 };
        var botSpeed = speedMap[botDifficulty] || 8.2;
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
        // Player 1 HUD (left: 14..254)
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

        // Center Level badge (425..575)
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

        // Player 2 HUD (right-center: 600..840, leaving 850+ clear for top-right controls)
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

        // Active power-up chips for local player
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

    _broadcastRemoteState(now, forceSend) {
        this.remoteSyncFrame += 1;
        if (!forceSend && this.remoteSyncFrame % 3 !== 0 && gameState !== 2) {
            return;
        }
        remotePeer.send({
            t: "state",
            level: this.level,
            gameState: gameState,
            items: this.fallingItems.map((it) => ({
                id: it.id,
                kind: it.kind,
                fruitIdx: it.fruitIdx,
                points: it.points,
                color: it.color,
                powerType: it.powerType,
                isGolden: it.isGolden,
                x: Math.round(it.x),
                y: Math.round(it.y),
                vy: Number((it.vy || 0).toFixed(2)),
                size: it.size,
                angle: Number((it.angle || 0).toFixed(3)),
                spin: Number((it.spin || 0).toFixed(3))
            })),
            p1: allPlayers && allPlayers.player1 ? allPlayers.player1 : null,
            p2: allPlayers && allPlayers.player2 ? allPlayers.player2 : null,
            p1Buffs: {
                shield: this.p1State.shieldUntil > now,
                magnet: this.p1State.magnetUntil > now,
                double: this.p1State.doubleUntil > now,
                speed: this.p1State.speedUntil > now,
                tilt: this.p1State.tilt
            },
            p2Buffs: {
                shield: this.p2State.shieldUntil > now,
                magnet: this.p2State.magnetUntil > now,
                double: this.p2State.doubleUntil > now,
                speed: this.p2State.speedUntil > now,
                tilt: this.p2State.tilt
            }
        });
    }

    _stepHostSimulation(frameStep, isBgTick) {
        var now = Date.now();
        this.playFrames += frameStep;

        var nextLevel = Math.min(8, 1 + Math.floor(this.playFrames / 900));
        if (nextLevel > this.level) {
            this.level = nextLevel;
            this.levelBannerTimer = 95;
            soundFX.playLevelUp();
            this._emitRemoteFx("levelup", 1, null, null);
        }

        if (!isBgTick) {
            var p1Speed = this.p1State.speedUntil > now ? 15 : 10.5;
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
            var p2Speed = this.p2State.speedUntil > now ? 15 : 10.5;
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
            var rSpeed = (this.p2State.speedUntil > now ? 15 : 10.5) * frameStep;
            if (this.remoteGuestDir > 0) {
                this.p2LocalDistance = Math.max(-430, this.p2LocalDistance - rSpeed);
                this.p2State.tilt = 8;
                this._syncP2State();
            } else if (this.remoteGuestDir < 0) {
                this.p2LocalDistance = Math.min(430, this.p2LocalDistance + rSpeed);
                this.p2State.tilt = -8;
                this._syncP2State();
            }
        } else if (!isBgTick && isBotMode) {
            this._updateBot();
        }

        if (gameMode !== "solo" && player2) {
            player2.visible = true;
            player2.x = 500 - this.p2LocalDistance;
            player2.y = 505;
        }

        var spawnInterval = Math.max(16, 34 - (this.level - 1) * 2.5);
        this.spawnTimer += frameStep;
        if (this.spawnTimer >= spawnInterval) {
            this.spawnTimer -= spawnInterval;
            this._spawnItem();
        }

        for (var i = this.fallingItems.length - 1; i >= 0; i--) {
            var it = this.fallingItems[i];
            it.y += it.vy * frameStep;
            it.angle += (it.spin || 0) * frameStep;

            if (it.kind !== "bomb") {
                if (this.p1State.magnetUntil > now && player1 && Math.hypot(player1.x - it.x, player1.y - it.y) < 230) {
                    it.x += (player1.x - it.x) * Math.min(0.2, 0.08 * frameStep);
                } else if (gameMode !== "solo" && this.p2State.magnetUntil > now && player2 && Math.hypot(player2.x - it.x, player2.y - it.y) < 230) {
                    it.x += (player2.x - it.x) * Math.min(0.2, 0.08 * frameStep);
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
        }

        if (gameMode === "remote") {
            this._broadcastRemoteState(now, isBgTick || gameState === 2);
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
            // Guest local movement prediction (identical speed/bounds to Player 1)
            var gSpeed = this.p2State.speedUntil > now ? 15 : 10.5;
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

            // Guest item interpolation, magnet pull, and immediate local catch detection
            for (var gi = this.fallingItems.length - 1; gi >= 0; gi--) {
                var gItem = this.fallingItems[gi];
                gItem.y += gItem.vy || 0;
                gItem.angle = (gItem.angle || 0) + (gItem.spin || 0);

                if (gItem.kind !== "bomb" && this.p2State.magnetUntil > now && player2 && Math.hypot(player2.x - gItem.x, player2.y - gItem.y) < 230) {
                    gItem.x += (player2.x - gItem.x) * 0.08;
                }

                if (gItem.id && !this.localCaughtIds[gItem.id] && player2 && Math.abs(gItem.x - player2.x) < 62 && Math.abs(gItem.y - (player2.y - 6)) < 42) {
                    this.localCaughtIds[gItem.id] = true;
                    remotePeer.send({ t: "p2catch", itemId: gItem.id });
                    this.fallingItems.splice(gi, 1);
                }
            }

            var posVal = player ? Math.round(player.distance) : -220;
            if (posVal !== this.lastSentP2Pos || frameCount % 4 === 0) {
                this.lastSentP2Pos = posVal;
                remotePeer.send({ t: "p2pos", distance: posVal, tilt: Math.round(this.p2State.tilt) });
            }
        } else if (!isPaused) {
            this._stepHostSimulation(1, false);
        }

        // Particles & popups (updated on both host & guest)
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

        // Render items
        for (var d = 0; d < this.fallingItems.length; d++) {
            this._drawFallingItem(this.fallingItems[d]);
        }

        // Render baskets
        var p1Name = allPlayers && allPlayers.player1 && allPlayers.player1.name ? allPlayers.player1.name : "Player 1";
        var p2Name = allPlayers && allPlayers.player2 && allPlayers.player2.name ? allPlayers.player2.name : "Player 2";
        this._drawBasket(player1, this.p1State, "#38bdf8", p1Name, !player || player.index === 1);
        if (gameMode !== "solo") {
            this._drawBasket(player2, this.p2State, "#fb7185", p2Name, player && player.index === 2);
        }

        // Render particles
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

        // Render floating popups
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
