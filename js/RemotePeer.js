class RemotePeer {
    constructor() {
        this.client = null;
        this.pc = null;
        this.dc = null;
        this.dcFast = null;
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
        this._pendingIce = [];
        this._brokers = [
            { prefix: "E", url: "wss://broker.emqx.io:8084/mqtt" },
            { prefix: "H", url: "wss://broker.hivemq.com:8884/mqtt" }
        ];

        window.addEventListener("pagehide", () => {
            this._sendQuitRaw("closed");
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

    hasFastP2P() {
        return Boolean((this.dcFast && this.dcFast.readyState === "open") || (this.dc && this.dc.readyState === "open"));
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

    _closeRtc() {
        this._pendingIce = [];
        if (this.dcFast) {
            try { this.dcFast.close(); } catch (e) {}
            this.dcFast = null;
        }
        if (this.dc) {
            try { this.dc.close(); } catch (e) {}
            this.dc = null;
        }
        if (this.pc) {
            try { this.pc.close(); } catch (e) {}
            this.pc = null;
        }
    }

    _bindDataChannel(dc, isFast) {
        if (isFast) {
            this.dcFast = dc;
        } else {
            this.dc = dc;
        }
        dc.onmessage = (evt) => {
            if (evt && typeof evt.data === "string") {
                this._dispatchMessage(evt.data);
            }
        };
        dc.onclose = () => {
            if (isFast && this.dcFast === dc) this.dcFast = null;
            if (!isFast && this.dc === dc) this.dc = null;
        };
        dc.onerror = () => {
            if (isFast && this.dcFast === dc) this.dcFast = null;
            if (!isFast && this.dc === dc) this.dc = null;
        };
    }

    _createPeerConnection() {
        if (typeof RTCPeerConnection === "undefined") {
            return null;
        }
        this._closeRtc();
        var pc = new RTCPeerConnection({
            iceServers: [
                { urls: "stun:stun.l.google.com:19302" },
                { urls: "stun:stun1.l.google.com:19302" }
            ]
        });
        this.pc = pc;
        pc.onicecandidate = (evt) => {
            if (evt.candidate) {
                this._publishMqtt({ t: "rtc_ice", c: evt.candidate });
            }
        };
        return pc;
    }

    async _startWebRtcOffer() {
        try {
            var pc = this._createPeerConnection();
            if (!pc) return;
            var dc = pc.createDataChannel("fc2-rel", { ordered: true });
            var dcFast = pc.createDataChannel("fc2-fast", { ordered: false, maxRetransmits: 0 });
            this._bindDataChannel(dc, false);
            this._bindDataChannel(dcFast, true);
            var offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            this._publishMqtt({ t: "rtc_offer", sdp: pc.localDescription });
        } catch (e) {
            this._closeRtc();
        }
    }

    async _handleRtcSignal(msg) {
        if (typeof RTCPeerConnection === "undefined") return;
        try {
            if (msg.t === "rtc_offer" && !this.isHost && msg.sdp) {
                var pc = this._createPeerConnection();
                if (!pc) return;
                pc.ondatachannel = (evt) => {
                    if (evt && evt.channel) {
                        this._bindDataChannel(evt.channel, evt.channel.label === "fc2-fast");
                    }
                };
                await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
                for (var i = 0; i < this._pendingIce.length; i++) {
                    try { await pc.addIceCandidate(new RTCIceCandidate(this._pendingIce[i])); } catch (e) {}
                }
                this._pendingIce = [];
                var answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                this._publishMqtt({ t: "rtc_answer", sdp: pc.localDescription });
            } else if (msg.t === "rtc_answer" && this.isHost && msg.sdp && this.pc) {
                await this.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
                for (var j = 0; j < this._pendingIce.length; j++) {
                    try { await this.pc.addIceCandidate(new RTCIceCandidate(this._pendingIce[j])); } catch (e) {}
                }
                this._pendingIce = [];
            } else if (msg.t === "rtc_ice" && msg.c) {
                if (this.pc && this.pc.remoteDescription) {
                    await this.pc.addIceCandidate(new RTCIceCandidate(msg.c));
                } else {
                    this._pendingIce.push(msg.c);
                }
            }
        } catch (e) {}
    }

    _startHeartbeat() {
        if (this._heartbeatTimer) {
            clearInterval(this._heartbeatTimer);
        }
        this._lastRxAt = Date.now();
        this._heartbeatTimer = setInterval(() => {
            if (!this._matched) {
                return;
            }
            if (Date.now() - this._lastRxAt > 6500) {
                var onDisc = this._callbacks.onDisconnect;
                this.destroy();
                if (onDisc) onDisc("Connection lost.");
                return;
            }
            this.send([9]);
        }, 1200);
    }

    _dispatchMessage(rawStr) {
        var msg;
        try {
            msg = JSON.parse(rawStr);
        } catch (e) {
            return;
        }
        if (!msg || typeof msg !== "object") return;

        this._lastRxAt = Date.now();
        if ((Array.isArray(msg) && msg[0] === 9) || msg.t === "ping") return;

        if (msg.t === "rtc_offer" || msg.t === "rtc_answer" || msg.t === "rtc_ice") {
            this._handleRtcSignal(msg);
            return;
        }

        if (this.isHost) {
            if (msg.t === "join") {
                if (!this._matched) {
                    this._matched = true;
                    this._guestSid = msg.sid || "";
                    if (this._callbacks.onData) {
                        this._callbacks.onData(msg);
                    }
                    this._publishMqtt({
                        t: "welcome",
                        hostName: this._localName || "Player 1",
                        sid: this._guestSid
                    });
                    this._startHeartbeat();
                    this._startWebRtcOffer();
                    if (this._callbacks.onConnected) {
                        this._callbacks.onConnected();
                    }
                } else if (msg.sid && msg.sid === this._guestSid) {
                    this._publishMqtt({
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
            this._dispatchMessage(payload.toString());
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
                    this._publishMqtt({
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

    _publishMqtt(payload) {
        if (this.client && this.client.connected && this._pubTopic) {
            try {
                this.client.publish(this._pubTopic, JSON.stringify(payload), { qos: 0 });
            } catch (e) {}
        }
    }

    send(payload) {
        if (this.dc && this.dc.readyState === "open") {
            try {
                this.dc.send(JSON.stringify(payload));
                return;
            } catch (e) {}
        }
        this._publishMqtt(payload);
    }

    sendFast(payload) {
        if (this.dcFast && this.dcFast.readyState === "open") {
            try {
                this.dcFast.send(JSON.stringify(payload));
                return;
            } catch (e) {}
        }
        if (this.dc && this.dc.readyState === "open") {
            try {
                this.dc.send(JSON.stringify(payload));
                return;
            } catch (e) {}
        }
        this._publishMqtt(payload);
    }

    _sendQuitRaw(who) {
        var pkt = JSON.stringify({ t: "quit", who: who || "" });
        if (this.dc && this.dc.readyState === "open") {
            try { this.dc.send(pkt); } catch (e) {}
        }
        if (this.client && this.client.connected && this._pubTopic) {
            try { this.client.publish(this._pubTopic, pkt, { qos: 0 }); } catch (e) {}
        }
    }

    quitAndDestroy(who) {
        this._sendQuitRaw(who);
        this.destroy();
    }

    destroy() {
        this._clearTimers();
        this._closeRtc();
        this._matched = false;
        if (this.client) {
            try { this.client.end(true); } catch (e) {}
            this.client = null;
        }
    }
}

var remotePeer = new RemotePeer();
