class Form {
    constructor() {
        this.menuOverlay = document.getElementById("menu-overlay");
        this.setupPanel = document.getElementById("setup-panel");
        this.invitePanel = document.getElementById("invite-panel");
        this.inviteCodeDisplay = document.getElementById("invite-code-display");
        this.inputInviteName = document.getElementById("input-invite-name");
        this.btnInviteJoin = document.getElementById("btn-invite-join");
        this.inviteStatus = document.getElementById("invite-status");
        this.btnInviteBack = document.getElementById("btn-invite-back");

        this.waitingPanel = document.getElementById("waiting-panel");
        this.roomCodeDisplay = document.getElementById("room-code-display");
        this.waitingSub = document.getElementById("waiting-sub");

        this.inputP1 = document.getElementById("input-p1");
        this.inputP2 = document.getElementById("input-p2");
        this.modeBtns = Array.from(document.querySelectorAll(".mode-btn"));
        this.botOptions = document.getElementById("bot-options");
        this.diffBtns = Array.from(document.querySelectorAll("[data-diff]"));
        this.friendOptions = document.getElementById("friend-options");
        this.friendTypeBtns = Array.from(document.querySelectorAll("[data-ftype]"));
        this.remoteRoomBox = document.getElementById("remote-room-box");
        this.remoteStatus = document.getElementById("remote-status");
        this.inputRoomCode = document.getElementById("input-room-code");

        this.btnCreateRoom = document.getElementById("btn-create-room");
        this.btnJoinRoom = document.getElementById("btn-join-room");
        this.btnCopyLink = document.getElementById("btn-copy-link");
        this.btnCancelRoom = document.getElementById("btn-cancel-room");
        this.btnPlay = document.getElementById("btn-play");
        this.modeHint = document.getElementById("mode-hint");

        this.btnSound = document.getElementById("btn-sound");
        this.btnPause = document.getElementById("btn-pause");
        this.btnReset = document.getElementById("btn-reset");

        this.pauseOverlay = document.getElementById("pause-overlay");
        this.btnResume = document.getElementById("btn-resume");
        this.btnPauseMenu = document.getElementById("btn-pause-menu");

        this.gameoverOverlay = document.getElementById("gameover-overlay");
        this.gameoverTitle = document.getElementById("gameover-title");
        this.gameoverWinner = document.getElementById("gameover-winner");
        this.gameoverStats = document.getElementById("gameover-stats");
        this.btnPlayAgain = document.getElementById("btn-play-again");
        this.btnMainMenu = document.getElementById("btn-main-menu");

        this.touchP2Pad = document.getElementById("touch-p2-pad");
        this.btnTouchLeft = document.getElementById("btn-touch-left");
        this.btnTouchRight = document.getElementById("btn-touch-right");
        this.btnTouchP2Left = document.getElementById("btn-touch-p2-left");
        this.btnTouchP2Right = document.getElementById("btn-touch-p2-right");

        this.selectedMode = "bot";
        this.selectedFriendType = "remote";
        this.selectedDiff = "normal";
        this.inviteCode = "";
        this.pendingGuestName = "";
        this.isConnecting = false;
        this._bound = false;
    }

    _syncSoundLabel() {
        this.btnSound.textContent = soundFX.muted ? "🔇" : "🔊";
    }

    _setStatus(el, msg, isError) {
        if (!el) return;
        if (!msg) {
            el.classList.add("hidden");
            el.textContent = "";
            return;
        }
        el.classList.remove("hidden");
        el.style.color = isError ? "#ff8a8a" : "#fde047";
        el.textContent = msg;
    }

    _setConnecting(busy) {
        this.isConnecting = busy;
        this.btnCreateRoom.disabled = busy;
        this.btnJoinRoom.disabled = busy;
        this.btnInviteJoin.disabled = busy;
    }

    _updateModeUI() {
        this.modeBtns.forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.mode === this.selectedMode);
        });
        this.diffBtns.forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.diff === this.selectedDiff);
        });
        this.friendTypeBtns.forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.ftype === this.selectedFriendType);
        });

        this.botOptions.classList.toggle("hidden", this.selectedMode !== "bot");
        this.friendOptions.classList.toggle("hidden", this.selectedMode !== "friend");

        var isLocalFriend = this.selectedMode === "friend" && this.selectedFriendType === "local2p";
        var isRemoteFriend = this.selectedMode === "friend" && this.selectedFriendType === "remote";

        this.inputP2.classList.toggle("hidden", !isLocalFriend);
        this.remoteRoomBox.classList.toggle("hidden", !isRemoteFriend);
        this.btnPlay.classList.toggle("hidden", isRemoteFriend);

        if (!isRemoteFriend) {
            this._setStatus(this.remoteStatus, "");
        }

        if (this.selectedMode === "bot") {
            this.modeHint.textContent = "Race the Bot to 30 pts! Dodge 💣 bombs & grab power-ups.";
        } else if (this.selectedMode === "solo") {
            this.modeHint.textContent = "3 lives, rising speed & combos! Beat your High Score.";
        } else if (isLocalFriend) {
            this.modeHint.textContent = "P1: A/D or left pad  ·  P2: ←/→ or right pad  ·  First to 30 wins!";
        } else {
            this.modeHint.textContent = "Create a room or enter your friend's code to play from anywhere!";
        }
    }

    showMenu() {
        this.menuOverlay.classList.remove("hidden");
        this.pauseOverlay.classList.add("hidden");
        this.gameoverOverlay.classList.add("hidden");
        this.btnPause.classList.add("hidden");
        this.touchP2Pad.classList.add("hidden");
        this.waitingPanel.classList.add("hidden");
        this._setConnecting(false);

        if (this.inviteCode) {
            this.setupPanel.classList.add("hidden");
            this.invitePanel.classList.remove("hidden");
            this.inviteCodeDisplay.textContent = this.inviteCode;
            this._setStatus(this.inviteStatus, "");
        } else {
            this.invitePanel.classList.add("hidden");
            this.setupPanel.classList.remove("hidden");
            this._updateModeUI();
        }
    }

    hide() {
        this.menuOverlay.classList.add("hidden");
    }

    setPlayingUI(playing) {
        this.btnPause.classList.toggle("hidden", !playing || gameMode === "remote");
        this.touchP2Pad.classList.toggle("hidden", !(playing && gameMode === "local2p"));
        if (playing) {
            this.menuOverlay.classList.add("hidden");
            this.gameoverOverlay.classList.add("hidden");
        }
    }

    setPausedUI(paused) {
        this.pauseOverlay.classList.toggle("hidden", !paused);
        this.btnPause.textContent = paused ? "▶" : "⏸";
    }

    showGameOver(summary) {
        this.setPlayingUI(false);
        this.pauseOverlay.classList.add("hidden");
        this.gameoverOverlay.classList.remove("hidden");

        this.gameoverTitle.textContent = summary.title || "GAME OVER";
        this.gameoverWinner.textContent = summary.winnerText || "";
        this.btnPlayAgain.classList.toggle("hidden", gameMode === "remote" && Boolean(game && game.remoteDisconnected));

        this.gameoverStats.innerHTML = summary.stats.map((item) => {
            return (
                '<div class="stat-box">' +
                '<div class="stat-label">' + item.label + "</div>" +
                '<div class="stat-value">' + item.value + "</div>" +
                "</div>"
            );
        }).join("");
    }

    positionElements() {
        // Handled responsively via CSS.
    }

    _bindHoldButton(btn, onChange) {
        if (!btn) return;
        var setHeld = (held, e) => {
            if (e) e.preventDefault();
            btn.classList.toggle("pressed", held);
            onChange(held);
        };
        btn.addEventListener("pointerdown", (e) => {
            if (btn.setPointerCapture) {
                try { btn.setPointerCapture(e.pointerId); } catch (err) {}
            }
            setHeld(true, e);
        });
        btn.addEventListener("pointerup", (e) => setHeld(false, e));
        btn.addEventListener("pointercancel", (e) => setHeld(false, e));
        btn.addEventListener("lostpointercapture", () => setHeld(false));
        btn.addEventListener("contextmenu", (e) => e.preventDefault());
    }

    display() {
        this._syncSoundLabel();

        var params = new URLSearchParams(window.location.search);
        var urlRoom = params.get("room");
        if (urlRoom) {
            this.inviteCode = urlRoom.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
            this.selectedMode = "friend";
            this.selectedFriendType = "remote";
            this.inputRoomCode.value = this.inviteCode;
        }

        this.showMenu();

        if (this._bound) {
            return;
        }
        this._bound = true;

        this._bindHoldButton(this.btnTouchLeft, (held) => { touchInput.left = held; });
        this._bindHoldButton(this.btnTouchRight, (held) => { touchInput.right = held; });
        this._bindHoldButton(this.btnTouchP2Left, (held) => { touchInput.p2Left = held; });
        this._bindHoldButton(this.btnTouchP2Right, (held) => { touchInput.p2Right = held; });

        this.modeBtns.forEach((btn) => {
            btn.addEventListener("click", () => {
                this.selectedMode = btn.dataset.mode;
                this._updateModeUI();
            });
        });

        this.diffBtns.forEach((btn) => {
            btn.addEventListener("click", () => {
                this.selectedDiff = btn.dataset.diff;
                this._updateModeUI();
            });
        });

        this.friendTypeBtns.forEach((btn) => {
            btn.addEventListener("click", () => {
                this.selectedFriendType = btn.dataset.ftype;
                this._updateModeUI();
            });
        });

        this.btnSound.addEventListener("click", () => {
            soundFX.toggleMute();
            this._syncSoundLabel();
        });

        this.btnPause.addEventListener("click", () => {
            if (game && gameState === 1) {
                game.togglePause();
            }
        });

        this.btnResume.addEventListener("click", () => {
            if (game && isPaused) {
                game.togglePause();
            }
        });

        var resetToMenu = async () => {
            if (game && game.stopBackgroundTicker) {
                game.stopBackgroundTicker();
            }
            remotePeer.quitAndDestroy(player && player.name ? player.name : "");
            await Player.resetAll();
            if (window.location.search) {
                window.history.replaceState({}, "", window.location.pathname);
            }
            window.location.reload();
        };

        this.btnPauseMenu.addEventListener("click", resetToMenu);
        this.btnReset.addEventListener("click", resetToMenu);
        this.btnMainMenu.addEventListener("click", resetToMenu);

        this.btnPlayAgain.addEventListener("click", async () => {
            if (gameMode === "remote") {
                if (remotePeer.isHost) {
                    remotePeer.send({ t: "rematch_start", hostName: player.name || "Player 1" });
                    this._startRemoteHostMatch(player.name || "Player 1");
                } else {
                    remotePeer.send({ t: "rematch_req" });
                    this.gameoverWinner.textContent = "Starting rematch with host...";
                }
                return;
            }
            await this._startLocalMatch();
        });

        this.btnPlay.addEventListener("click", async () => {
            await this._startLocalMatch();
        });

        this.btnCreateRoom.addEventListener("click", () => {
            this._handleCreateRoom();
        });

        this.btnJoinRoom.addEventListener("click", () => {
            this._handleJoinRoom(this.inputRoomCode.value, this.inputP1.value, this.remoteStatus);
        });

        this.btnInviteJoin.addEventListener("click", () => {
            this._handleJoinRoom(this.inviteCode, this.inputInviteName.value, this.inviteStatus);
        });

        this.btnInviteBack.addEventListener("click", () => {
            this.inviteCode = "";
            if (window.location.search) {
                window.history.replaceState({}, "", window.location.pathname);
            }
            this.showMenu();
        });

        this.btnCopyLink.addEventListener("click", () => {
            var inviteUrl = window.location.origin + window.location.pathname + "?room=" + remotePeer.roomCode;
            var isLocal = window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(inviteUrl).then(() => {
                    this.btnCopyLink.textContent = "✓ Link Copied!";
                    if (isLocal) {
                        this.waitingSub.textContent = "Copied! (Note: localhost links only work on this PC; host online for another device.)";
                    }
                    setTimeout(() => { this.btnCopyLink.textContent = "📋 Copy Invite Link"; }, 1800);
                }).catch(() => {
                    this.waitingSub.textContent = "Share link: " + inviteUrl;
                });
            } else {
                this.waitingSub.textContent = "Share link: " + inviteUrl;
            }
        });

        this.btnCancelRoom.addEventListener("click", () => {
            remotePeer.destroy();
            this.pendingGuestName = "";
            gameMode = this.selectedMode === "bot" ? "bot" : (this.selectedMode === "solo" ? "solo" : "local2p");
            this.showMenu();
        });
    }

    _handleCreateRoom() {
        if (this.isConnecting) return;
        this._setConnecting(true);
        gameMode = "remote";
        var hostName = (this.inputP1.value || "").trim() || "Player 1";
        this.pendingGuestName = "";
        this._setStatus(this.remoteStatus, "Creating room...", false);

        remotePeer.createRoom(hostName, {
            onRoomReady: (code) => {
                this._setConnecting(false);
                this._setStatus(this.remoteStatus, "");
                this.setupPanel.classList.add("hidden");
                this.invitePanel.classList.add("hidden");
                this.waitingPanel.classList.remove("hidden");
                this.roomCodeDisplay.textContent = code;
                this.waitingSub.textContent = "Waiting for friend to join...";
            },
            onConnected: () => {
                this._setConnecting(false);
                this.waitingSub.textContent = "Friend connected! Starting match...";
                this._startRemoteHostMatch(hostName);
            },
            onData: (msg) => {
                if (msg && msg.t === "join" && msg.guestName) {
                    this.pendingGuestName = String(msg.guestName).slice(0, 14);
                }
                if (msg && msg.t === "rematch_req") {
                    remotePeer.send({ t: "rematch_start", hostName: hostName });
                    this._startRemoteHostMatch(hostName);
                    return;
                }
                if (game) game.handleRemoteHostMessage(msg);
            },
            onQuit: (who) => {
                if (game) game.handleRemoteDisconnect(who);
            },
            onDisconnect: () => {
                if ((gameState === 1 || gameState === 2) && game) {
                    game.handleRemoteDisconnect("");
                }
            },
            onError: (errMsg) => {
                this._setConnecting(false);
                this.waitingPanel.classList.add("hidden");
                this.setupPanel.classList.remove("hidden");
                this._setStatus(this.remoteStatus, errMsg, true);
            }
        });
    }

    _handleJoinRoom(rawCode, rawName, statusEl) {
        if (this.isConnecting) return;
        var guestName = (rawName || "").trim() || "Player 2";
        var code = String(rawCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (code.length < 4) {
            this._setStatus(statusEl, "Enter a valid room code.", true);
            return;
        }

        this._setConnecting(true);
        gameMode = "remote";
        this._setStatus(statusEl, "Connecting to room " + code + "...", false);

        remotePeer.joinRoom(code, guestName, {
            onConnected: () => {
                this._setConnecting(false);
                this._setStatus(statusEl, "");
                this._startRemoteGuestMatch(guestName);
            },
            onData: (msg) => {
                if (msg && msg.t === "rematch_start") {
                    this._startRemoteGuestMatch(guestName);
                    if (msg.hostName && allPlayers && allPlayers.player1) {
                        allPlayers.player1.name = String(msg.hostName).slice(0, 14);
                    }
                    return;
                }
                if (game) game.handleRemoteGuestMessage(msg);
            },
            onQuit: (who) => {
                if (game) game.handleRemoteDisconnect(who);
            },
            onDisconnect: () => {
                if ((gameState === 1 || gameState === 2) && game) {
                    game.handleRemoteDisconnect("");
                }
            },
            onError: (errMsg) => {
                this._setConnecting(false);
                this._setStatus(statusEl, errMsg, true);
            }
        });
    }

    _startRemoteHostMatch(hostName) {
        if (game) game.prepareNewMatch();
        gameMode = "remote";
        isBotMode = false;
        player.index = 1;
        player.name = hostName;
        player.distance = 220;
        player.score = 0;
        player.lives = 3;
        player.combo = 0;
        player.maxCombo = 0;

        var gName = this.pendingGuestName || "Friend";
        allPlayers = {
            player1: { name: hostName, distance: 220, score: 0, lives: 3, combo: 0, maxCombo: 0 },
            player2: { name: gName, distance: -220, score: 0, lives: 3, combo: 0, maxCombo: 0 }
        };
        gameState = 1;
        this.setPlayingUI(true);
        remotePeer.send({ t: "welcome", hostName: hostName });
    }

    _startRemoteGuestMatch(guestName) {
        if (game) game.prepareNewMatch();
        gameMode = "remote";
        isBotMode = false;
        player.index = 2;
        player.name = guestName;
        player.distance = -220;
        player.score = 0;
        player.lives = 3;
        player.combo = 0;
        player.maxCombo = 0;

        var existingHostName = allPlayers && allPlayers.player1 && allPlayers.player1.name
            ? allPlayers.player1.name
            : "Host";
        allPlayers = {
            player1: { name: existingHostName, distance: 220, score: 0, lives: 3, combo: 0, maxCombo: 0 },
            player2: { name: guestName, distance: -220, score: 0, lives: 3, combo: 0, maxCombo: 0 }
        };
        gameState = 1;
        this.setPlayingUI(true);
    }

    async _startLocalMatch() {
        var p1Name = (this.inputP1.value || "").trim() || "Player 1";
        var p2Name = (this.inputP2.value || "").trim() || "Player 2";

        if (game) {
            game.prepareNewMatch();
        }

        if (this.selectedMode === "solo") {
            gameMode = "solo";
            isBotMode = false;
            player.index = 1;
            player.name = p1Name;
            player.distance = 0;
            player.score = 0;
            player.lives = 3;
            player.combo = 0;
            player.maxCombo = 0;

            await database.ref("/").set({
                gameState: 1,
                playerCount: 1,
                isBotMode: false,
                gameMode: "solo",
                botDifficulty: "normal",
                players: {
                    player1: {
                        name: p1Name,
                        distance: 0,
                        score: 0,
                        lives: 3,
                        combo: 0,
                        maxCombo: 0
                    }
                }
            });
            return;
        }

        if (this.selectedMode === "bot") {
            gameMode = "bot";
            botDifficulty = this.selectedDiff;
            isBotMode = true;
            player.index = 1;
            player.name = p1Name;
            player.distance = 220;
            player.score = 0;
            player.lives = 3;
            player.combo = 0;
            player.maxCombo = 0;

            await database.ref("/").set({
                gameState: 1,
                playerCount: 2,
                isBotMode: true,
                gameMode: "bot",
                botDifficulty: botDifficulty,
                players: {
                    player1: {
                        name: p1Name,
                        distance: 220,
                        score: 0,
                        lives: 3,
                        combo: 0,
                        maxCombo: 0
                    },
                    player2: {
                        name: "Bot",
                        distance: -220,
                        score: 0,
                        lives: 3,
                        combo: 0,
                        maxCombo: 0
                    }
                }
            });
            return;
        }

        gameMode = "local2p";
        isBotMode = false;
        player.index = 1;
        player.name = p1Name;
        player.distance = 220;
        player.score = 0;
        player.lives = 3;
        player.combo = 0;
        player.maxCombo = 0;

        await database.ref("/").set({
            gameState: 1,
            playerCount: 2,
            isBotMode: false,
            gameMode: "local2p",
            botDifficulty: "normal",
            players: {
                player1: {
                    name: p1Name,
                    distance: 220,
                    score: 0,
                    lives: 3,
                    combo: 0,
                    maxCombo: 0
                },
                player2: {
                    name: p2Name,
                    distance: -220,
                    score: 0,
                    lives: 3,
                    combo: 0,
                    maxCombo: 0
                }
            }
        });
    }
}
