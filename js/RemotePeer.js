class RemotePeer {
    constructor() {
        this.peer = null;
        this.conn = null;
        this.isHost = false;
        this.roomCode = "";
        this._callbacks = {};
        this._connectTimer = null;
        this._heartbeatTimer = null;
        this._lastRxAt = 0;
        this._connectedOnce = false;

        window.addEventListener("pagehide", () => {
            if (this.conn && this.conn.open) {
                try {
                    this.conn.send({ t: "quit", reason: "closed" });
                } catch (e) {}
            }
        });
    }

    static generateCode() {
        var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var code = "";
        for (var i = 0; i < 5; i++) {
            code += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return code;
    }

    _peerOptions() {
        return {
            debug: 1,
            config: {
                iceServers: [
                    { urls: "stun:stun.l.google.com:19302" },
                    { urls: "stun:stun1.l.google.com:19302" },
                    { urls: "stun:stun2.l.google.com:19302" },
                    { urls: "stun:global.stun.twilio.com:3478" }
                ]
            }
        };
    }

    _ensurePeerLib() {
        if (typeof Peer === "undefined") {
            throw new Error("Online multiplayer library failed to load. Check your internet connection.");
        }
    }

    _clearTimers() {
        if (this._connectTimer) {
            clearTimeout(this._connectTimer);
            this._connectTimer = null;
        }
        if (this._heartbeatTimer) {
            clearInterval(this._heartbeatTimer);
            this._heartbeatTimer = null;
        }
    }

    _startHeartbeat() {
        if (this._heartbeatTimer) {
            clearInterval(this._heartbeatTimer);
        }
        this._lastRxAt = Date.now();
        this._heartbeatTimer = setInterval(() => {
            if (!this.conn || !this.conn.open) {
                return;
            }
            if (Date.now() - this._lastRxAt > 5000) {
                if (this._callbacks.onDisconnect) {
                    this._callbacks.onDisconnect("Connection lost.");
                }
                this.destroy();
                return;
            }
            try {
                this.conn.send({ t: "ping" });
            } catch (e) {}
        }, 1000);
    }

    _bindConn(conn, onOpenFn) {
        this.conn = conn;
        var openHandled = false;
        var fireOpen = () => {
            if (openHandled) return;
            openHandled = true;
            this._connectedOnce = true;
            this._clearTimers();
            this._startHeartbeat();
            if (onOpenFn) onOpenFn();
        };

        conn.on("data", (msg) => {
            this._lastRxAt = Date.now();
            if (msg && msg.t === "ping") {
                return;
            }
            if (msg && msg.t === "quit") {
                if (this._callbacks.onQuit) {
                    this._callbacks.onQuit(msg.who || "");
                } else if (this._callbacks.onDisconnect) {
                    this._callbacks.onDisconnect();
                }
                this.destroy();
                return;
            }
            if (this._callbacks.onData) {
                this._callbacks.onData(msg);
            }
        });

        conn.on("close", () => {
            this._clearTimers();
            if (this._callbacks.onDisconnect) {
                this._callbacks.onDisconnect();
            }
        });

        conn.on("error", (err) => {
            this._clearTimers();
            if (this._callbacks.onError) {
                this._callbacks.onError(err && err.message ? err.message : "Peer connection error.");
            }
        });

        if (conn.open) {
            fireOpen();
        } else {
            conn.on("open", fireOpen);
        }
    }

    createRoom(hostName, callbacks) {
        this.destroy();
        this._callbacks = callbacks || {};
        this.isHost = true;
        this._connectedOnce = false;

        try {
            this._ensurePeerLib();
        } catch (err) {
            if (this._callbacks.onError) this._callbacks.onError(err.message);
            return;
        }

        this.roomCode = RemotePeer.generateCode();
        this.peer = new Peer("fc2-" + this.roomCode, this._peerOptions());

        this._connectTimer = setTimeout(() => {
            if (!this.peer || !this.peer.open) {
                this.destroy();
                if (this._callbacks.onError) {
                    this._callbacks.onError("Could not reach matchmaking server. Please try again.");
                }
            }
        }, 12000);

        this.peer.on("open", () => {
            this._clearTimers();
            if (this._callbacks.onRoomReady) {
                this._callbacks.onRoomReady(this.roomCode);
            }
        });

        this.peer.on("connection", (conn) => {
            if (this.conn && this.conn.open) {
                conn.close();
                return;
            }
            this._bindConn(conn, () => {
                conn.send({ t: "welcome", hostName: hostName || "Player 1" });
                if (this._callbacks.onConnected) {
                    this._callbacks.onConnected();
                }
            });
        });

        this.peer.on("error", (err) => {
            this._clearTimers();
            var msg = "Online connection failed.";
            if (err && err.type === "unavailable-id") {
                msg = "Room code collision, please click Create Room again.";
            } else if (err && err.message) {
                msg = err.message;
            }
            if (this._callbacks.onError) {
                this._callbacks.onError(msg);
            }
        });
    }

    joinRoom(code, guestName, callbacks) {
        this.destroy();
        this._callbacks = callbacks || {};
        this.isHost = false;
        this._connectedOnce = false;

        var cleanCode = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (cleanCode.length < 4) {
            if (this._callbacks.onError) this._callbacks.onError("Enter a valid room code.");
            return;
        }
        this.roomCode = cleanCode;

        try {
            this._ensurePeerLib();
        } catch (err) {
            if (this._callbacks.onError) this._callbacks.onError(err.message);
            return;
        }

        this.peer = new Peer(this._peerOptions());

        this._connectTimer = setTimeout(() => {
            if (!this._connectedOnce) {
                this.destroy();
                if (this._callbacks.onError) {
                    this._callbacks.onError(
                        "Connection timed out. Ensure your friend kept the room open and try again."
                    );
                }
            }
        }, 12000);

        this.peer.on("open", () => {
            var conn = this.peer.connect("fc2-" + cleanCode, { serialization: "json" });
            this._bindConn(conn, () => {
                conn.send({ t: "join", guestName: guestName || "Player 2" });
                if (this._callbacks.onConnected) {
                    this._callbacks.onConnected();
                }
            });
        });

        this.peer.on("error", (err) => {
            this._clearTimers();
            var msg = "Could not join room.";
            if (err && err.type === "peer-unavailable") {
                msg = "Room \"" + cleanCode + "\" not found. Ask your friend to verify the code.";
            } else if (err && err.message) {
                msg = err.message;
            }
            if (this._callbacks.onError) {
                this._callbacks.onError(msg);
            }
        });
    }

    send(payload) {
        if (this.conn && this.conn.open) {
            try {
                this.conn.send(payload);
            } catch (e) {}
        }
    }

    quitAndDestroy(who) {
        if (this.conn && this.conn.open) {
            try {
                this.conn.send({ t: "quit", who: who || "" });
            } catch (e) {}
        }
        this.destroy();
    }

    destroy() {
        this._clearTimers();
        if (this.conn) {
            try { this.conn.close(); } catch (e) {}
            this.conn = null;
        }
        if (this.peer) {
            try { this.peer.destroy(); } catch (e) {}
            this.peer = null;
        }
        this._connectedOnce = false;
    }
}

var remotePeer = new RemotePeer();
