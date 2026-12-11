class LocalDataSnapshot {
    constructor(val) {
        this._val = val;
    }

    val() {
        if (this._val === undefined || this._val === null) {
            return null;
        }
        return JSON.parse(JSON.stringify(this._val));
    }

    exists() {
        return this._val !== null && this._val !== undefined;
    }
}

class LocalDatabaseRef {
    constructor(db, path) {
        this._db = db;
        this._path = db._normalizePath(path);
    }

    on(eventType, callback, cancelCallback) {
        if (eventType !== "value") {
            return callback;
        }
        this._db._subscribe(this._path, callback);
        return callback;
    }

    off(eventType, callback) {
        if (eventType === "value") {
            this._db._unsubscribe(this._path, callback);
        }
    }

    once(eventType) {
        if (eventType !== "value") {
            return Promise.resolve(new LocalDataSnapshot(null));
        }
        var snapshot = new LocalDataSnapshot(this._db._getAt(this._path));
        return Promise.resolve(snapshot);
    }

    set(value) {
        this._db._setAt(this._path, value);
        return Promise.resolve();
    }

    update(updates) {
        this._db._updateAt(this._path, updates);
        return Promise.resolve();
    }

    remove() {
        this._db._setAt(this._path, null);
        return Promise.resolve();
    }
}

class LocalDatabase {
    constructor(storageKey) {
        this._storageKey = storageKey || "fruit_catcher_db_v1";
        this._listeners = [];
        this._channel = typeof BroadcastChannel !== "undefined"
            ? new BroadcastChannel(this._storageKey)
            : null;

        if (!localStorage.getItem(this._storageKey)) {
            this._writeRoot({ gameState: 0, playerCount: 0, players: {} }, false);
        }

        if (this._channel) {
            this._channel.onmessage = () => {
                this._notifyAll();
            };
        }

        window.addEventListener("storage", (event) => {
            if (event.key === this._storageKey) {
                this._notifyAll();
            }
        });
    }

    ref(path) {
        return new LocalDatabaseRef(this, path || "/");
    }

    _normalizePath(path) {
        if (!path || path === "/") {
            return [];
        }
        return String(path)
            .split("/")
            .filter((part) => part.length > 0);
    }

    _readRoot() {
        try {
            var raw = localStorage.getItem(this._storageKey);
            if (!raw) {
                return { gameState: 0, playerCount: 0, players: {} };
            }
            var parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object"
                ? parsed
                : { gameState: 0, playerCount: 0, players: {} };
        } catch (err) {
            return { gameState: 0, playerCount: 0, players: {} };
        }
    }

    _writeRoot(data, broadcast) {
        localStorage.setItem(this._storageKey, JSON.stringify(data));
        if (broadcast) {
            this._notifyAll();
            if (this._channel) {
                this._channel.postMessage({ updatedAt: Date.now() });
            }
        }
    }

    _getAt(segments) {
        var current = this._readRoot();
        for (var i = 0; i < segments.length; i++) {
            if (current === null || current === undefined || typeof current !== "object") {
                return null;
            }
            current = current[segments[i]];
        }
        return current === undefined ? null : current;
    }

    _setAt(segments, value) {
        if (segments.length === 0) {
            this._writeRoot(value || {}, true);
            return;
        }
        var root = this._readRoot();
        var cursor = root;
        for (var i = 0; i < segments.length - 1; i++) {
            var key = segments[i];
            if (!cursor[key] || typeof cursor[key] !== "object") {
                cursor[key] = {};
            }
            cursor = cursor[key];
        }
        var leaf = segments[segments.length - 1];
        if (value === null || value === undefined) {
            delete cursor[leaf];
        } else {
            cursor[leaf] = JSON.parse(JSON.stringify(value));
        }
        this._writeRoot(root, true);
    }

    _updateAt(segments, updates) {
        var existing = this._getAt(segments);
        var target = existing && typeof existing === "object" ? existing : {};
        var keys = Object.keys(updates || {});
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            if (updates[k] === null || updates[k] === undefined) {
                delete target[k];
            } else {
                target[k] = JSON.parse(JSON.stringify(updates[k]));
            }
        }
        this._setAt(segments, target);
    }

    _subscribe(segments, callback) {
        this._listeners.push({ segments: segments, callback: callback });
        var snapshot = new LocalDataSnapshot(this._getAt(segments));
        Promise.resolve().then(() => callback(snapshot));
    }

    _unsubscribe(segments, callback) {
        var pathKey = segments.join("/");
        this._listeners = this._listeners.filter((item) => {
            if (item.segments.join("/") !== pathKey) {
                return true;
            }
            return callback ? item.callback !== callback : false;
        });
    }

    _notifyAll() {
        for (var i = 0; i < this._listeners.length; i++) {
            var item = this._listeners[i];
            var snapshot = new LocalDataSnapshot(this._getAt(item.segments));
            item.callback(snapshot);
        }
    }
}

async function initGameDatabase() {
    if (
        typeof firebase !== "undefined" &&
        typeof firebaseConfig !== "undefined" &&
        firebaseConfig.databaseURL &&
        firebaseConfig.databaseURL.indexOf("fruit-catcher-a7191-default-rtdb.firebaseio.com") === -1
    ) {
        try {
            var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
            var timeoutId = controller
                ? setTimeout(() => controller.abort(), 1500)
                : null;
            var res = await fetch(
                firebaseConfig.databaseURL.replace(/\/$/, "") + "/gameState.json",
                controller ? { signal: controller.signal } : undefined
            );
            if (timeoutId) {
                clearTimeout(timeoutId);
            }
            if (res.ok) {
                return { db: firebase.database(), mode: "firebase" };
            }
        } catch (err) {
            // Fall back to local browser database if Firebase is unreachable or denied.
        }
    }
    console.info("Using LocalDatabase (multi-tab local sync) because Firebase RTDB is unavailable or permission-denied.");
    return { db: new LocalDatabase("fruit_catcher_db_v1"), mode: "local" };
}
