class SoundFX {
    constructor() {
        this.ctx = null;
        this.muted = localStorage.getItem("fruit_catcher_muted") === "true";
    }

    _ensureCtx() {
        if (this.muted) {
            return null;
        }
        if (!this.ctx) {
            var AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) {
                return null;
            }
            this.ctx = new AudioCtx();
        }
        if (this.ctx.state === "suspended") {
            this.ctx.resume().catch(() => {});
        }
        return this.ctx;
    }

    _tone(freq, duration, type, gainVal, delay) {
        var ctx = this._ensureCtx();
        if (!ctx) {
            return;
        }
        var start = ctx.currentTime + (delay || 0);
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = type || "sine";
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(gainVal || 0.12, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + duration);
    }

    toggleMute() {
        this.muted = !this.muted;
        localStorage.setItem("fruit_catcher_muted", String(this.muted));
        return this.muted;
    }

    playCatch(combo) {
        var pitchBoost = Math.min(combo || 1, 8) * 45;
        this._tone(480 + pitchBoost, 0.11, "triangle", 0.12, 0);
        this._tone(720 + pitchBoost, 0.13, "sine", 0.08, 0.04);
    }

    playGolden() {
        this._tone(660, 0.1, "sine", 0.12, 0);
        this._tone(880, 0.12, "sine", 0.12, 0.06);
        this._tone(1174, 0.22, "triangle", 0.14, 0.12);
    }

    playPowerup() {
        this._tone(440, 0.09, "triangle", 0.11, 0);
        this._tone(554, 0.09, "triangle", 0.11, 0.06);
        this._tone(659, 0.1, "triangle", 0.12, 0.12);
        this._tone(880, 0.18, "sine", 0.13, 0.18);
    }

    playBomb() {
        this._tone(150, 0.22, "sawtooth", 0.15, 0);
        this._tone(85, 0.3, "square", 0.12, 0.06);
    }

    playLevelUp() {
        this._tone(523, 0.1, "triangle", 0.11, 0);
        this._tone(659, 0.1, "triangle", 0.11, 0.09);
        this._tone(784, 0.1, "triangle", 0.12, 0.18);
        this._tone(1046, 0.24, "triangle", 0.13, 0.27);
    }

    playGameOver(won) {
        if (won) {
            this._tone(523, 0.12, "triangle", 0.12, 0);
            this._tone(659, 0.12, "triangle", 0.12, 0.11);
            this._tone(784, 0.12, "triangle", 0.12, 0.22);
            this._tone(1046, 0.32, "sine", 0.14, 0.33);
        } else {
            this._tone(392, 0.15, "sawtooth", 0.1, 0);
            this._tone(349, 0.15, "sawtooth", 0.1, 0.14);
            this._tone(294, 0.3, "sawtooth", 0.1, 0.28);
        }
    }
}

var soundFX = new SoundFX();
