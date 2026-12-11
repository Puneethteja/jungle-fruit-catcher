class RemotePeer {
    constructor() {
        this.client = null;
        this.isHost = false;
        this.roomCode = "";
        this._callbacks = {};
        this._connectTimer = null;
        this._retryTimer = null;
        this._heartbeatTimer = null;
        this._lastRxAt = 0;
        this._matched = false;
        this._sid = "";
        this._guestSid = "";
        this._pubTopic = "";
        this._subTopic = "";
        this._brokers = [
            { prefix: "E", url: "wss://broker.emqx.io:8084/mqtt" },
            { prefix: "H", url: "wss://broker.hivemq.com:8884/mqtt" }
        ];

        window.addEventListener("pagehide", () => {
            if (this.client && this.client.connected && this._pubTopic) {
                try {
                    this.client.publish(this._pubTopic, JSON.stringify({ t: "quit", reason: "closed" }));
                } catch (e) {}
            }
        });
    }

    static generateCode(prefix) {
        var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var code = prefix || "E";
        for (var i = 0; i < 4; i++) {
            code += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return code;
    }

    _ensureMqttLib() {
        if (typeof mqtt === "undefined") {
            throw new Error("Online multiplayer library failed to load. Check your internet connection.");
        }
    }

    _clearTimers() {
        if (this._connectTimer) {
            clearTimeout(this._connectTimer);
            this._connectTimer = null;
        }
        if (this._retryTimer) {
            clearInterval(this._retryTimer);
            this._retryTimer = null;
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
            if (!this.client || !this.client.connected || !this._matched) {
                return;
            }
            if (Date.now() - this._lastRxAt > 6000) {
                var onDisc = this._callbacks.onDisconnect;
                this.destroy();
                if (onDisc) onDisc("Connection lost.");
                return;
            }
            this.send({ t: "ping" });
        }, 1200);
    }

    _handleIncoming(rawStr) {
        var msg;
        try {
            msg = JSON.parse(rawStr);
        } catch (e) {
            return;
        }
        if (!msg || typeof msg !== "object") return;

        this._lastRxAt = Date.now();
        if (msg.t === "ping") return;

        if (this.isHost) {
            if (msg.t === "join") {
                if (!this._matched) {
                    this._matched = true;
                    this._guestSid = msg.sid || "";
                    if (this._callbacks.onData) {
                        this._callbacks.onData(msg);
                    }
                    this.send({
                        t: "welcome",
                        hostName: this._localName || "Player 1",
                        sid: this._guestSid
                    });
                    this._startHeartbeat();
                    if (this._callbacks.onConnected) {
                        this._callbacks.onConnected();
                    }
                } else if (msg.sid && msg.sid === this._guestSid) {
                    this.send({
                        t: "welcome",
                        hostName: this._localName || "Player 1",
                        sid: this._guestSid
                    });
                }
                return;
            }
        } else {
            if (msg.t === "welcome") {
                if (msg.sid && msg.sid !== this._sid) {
                    return;
                }
                if (!this._matched) {
                    this._matched = true;
                    this._clearTimers();
                    if (this._callbacks.onData) {
                        this._callbacks.onData(msg);
                    }
                    this._startHeartbeat();
                    if (this._callbacks.onConnected) {
                        this._callbacks.onConnected();
                    }
                }
                return;
            }
        }

        if (msg.t === "quit") {
            var onQuit = this._callbacks.onQuit;
            var onDisc = this._callbacks.onDisconnect;
            this.destroy();
            if (onQuit) onQuit(msg.who || "");
            else if (onDisc) onDisc();
            return;
        }

        if (this._callbacks.onData) {
            this._callbacks.onData(msg);
        }
    }

    _connectBroker(brokerIndex, code, localName, onBrokerReady, onBrokerFail) {
        var broker = this._brokers[brokerIndex] || this._brokers[0];
        this.roomCode = code;
        this._localName = localName;
        this._pubTopic = "fc2/room/" + code + (this.isHost ? "/h2g" : "/g2h");
        this._subTopic = "fc2/room/" + code + (this.isHost ? "/g2h" : "/h2g");

        var clientId = "fc2_" + (this.isHost ? "h_" : "g_") + Math.random().toString(36).slice(2, 10);
        var settled = false;

        var client = mqtt.connect(broker.url, {
            clientId: clientId,
            clean: true,
            forceNativeWebSocket: true,
            connectTimeout: 6000,
            reconnectPeriod: 2000,
            keepalive: 20,
            will: {
                topic: this._pubTopic,
                payload: JSON.stringify({ t: "quit", who: localName || "" }),
                qos: 0,
                retain: false
            }
        });
        this.client = client;

        var timeoutId = setTimeout(() => {
            if (!settled) {
                settled = true;
                try { client.end(true); } catch (e) {}
                onBrokerFail("Connection to relay timed out.");
            }
        }, 6500);

        client.on("connect", () => {
            client.subscribe(this._subTopic, { qos: 0 }, (err) => {
                if (settled) return;
                settled = true;
                clearTimeout(timeoutId);
                if (err) {
                    try { client.end(true); } catch (e) {}
                    onBrokerFail("Failed to subscribe to room.");
                    return;
                }
                onBrokerReady();
            });
        });

        client.on("message", (topic, payload) => {
            if (topic !== this._subTopic || this.client !== client) return;
            this._handleIncoming(payload.toString());
        });

        client.on("error", (err) => {
            if (!settled) {
                settled = true;
                clearTimeout(timeoutId);
                try { client.end(true); } catch (e) {}
                onBrokerFail(err && err.message ? err.message : "Relay error.");
            }
        });
    }

    createRoom(hostName, callbacks) {
        this.destroy();
        this._callbacks = callbacks || {};
        this.isHost = true;
        this._matched = false;

        try {
            this._ensureMqttLib();
        } catch (err) {
            if (this._callbacks.onError) this._callbacks.onError(err.message);
            return;
        }

        var tryBroker = (idx) => {
            var broker = this._brokers[idx];
            var code = RemotePeer.generateCode(broker.prefix);
            this._connectBroker(
                idx,
                code,
                hostName || "Player 1",
                () => {
                    if (this._callbacks.onRoomReady) {
                        this._callbacks.onRoomReady(code);
                    }
                },
                (errMsg) => {
                    if (idx + 1 < this._brokers.length) {
                        tryBroker(idx + 1);
                    } else if (this._callbacks.onError) {
                        this._callbacks.onError(errMsg || "Could not create online room.");
                    }
                }
            );
        };

        tryBroker(0);
    }

    joinRoom(code, guestName, callbacks) {
        this.destroy();
        this._callbacks = callbacks || {};
        this.isHost = false;
        this._matched = false;
        this._sid = Math.random().toString(36).slice(2, 10);

        var cleanCode = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (cleanCode.length < 4) {
            if (this._callbacks.onError) this._callbacks.onError("Enter a valid room code.");
            return;
        }

        try {
            this._ensureMqttLib();
        } catch (err) {
            if (this._callbacks.onError) this._callbacks.onError(err.message);
            return;
        }

        var brokerIdx = cleanCode.charAt(0) === "H" ? 1 : 0;

        this._connectBroker(
            brokerIdx,
            cleanCode,
            guestName || "Player 2",
            () => {
                var sendJoin = () => {
                    this.send({
                        t: "join",
                        guestName: guestName || "Player 2",
                        sid: this._sid
                    });
                };
                sendJoin();
                this._retryTimer = setInterval(sendJoin, 800);
                this._connectTimer = setTimeout(() => {
                    if (!this._matched) {
                        this.destroy();
                        if (this._callbacks.onError) {
                            this._callbacks.onError(
                                "Room \"" + cleanCode + "\" not found or host is offline. Check the code and try again."
                            );
                        }
                    }
                }, 7000);
            },
            (errMsg) => {
                this.destroy();
                if (this._callbacks.onError) {
                    this._callbacks.onError(errMsg || "Could not reach online relay.");
                }
            }
        );
    }

    send(payload) {
        if (this.client && this.client.connected && this._pubTopic) {
            try {
                this.client.publish(this._pubTopic, JSON.stringify(payload), { qos: 0 });
            } catch (e) {}
        }
    }

    quitAndDestroy(who) {
        if (this.client && this.client.connected && this._pubTopic) {
            try {
                this.client.publish(this._pubTopic, JSON.stringify({ t: "quit", who: who || "" }), { qos: 0 });
            } catch (e) {}
        }
        this.destroy();
    }

    destroy() {
        this._clearTimers();
        this._matched = false;
        if (this.client) {
            try { this.client.end(true); } catch (e) {}
            this.client = null;
        }
    }
}

var remotePeer = new RemotePeer();
