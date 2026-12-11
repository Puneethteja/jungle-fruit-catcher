class Player {
    constructor() {
        this.index = null;
        this.distance = 0;
        this.name = null;
        this.score = 0;
        this.lives = 3;
        this.combo = 0;
        this.maxCombo = 0;
    }

    getCount() {
        var playerCountRef = database.ref("playerCount");
        playerCountRef.on("value", (data) => {
            if (gameMode === "remote") return;
            var val = data.val();
            playerCount = val !== null && val !== undefined ? val : 0;
        });
    }

    updateCount(count) {
        database.ref("/").update({
            playerCount: count
        });
    }

    update() {
        if (!this.index) {
            return;
        }
        var playerIndex = "players/player" + this.index;
        database.ref(playerIndex).set({
            name: this.name,
            distance: this.distance,
            score: this.score,
            lives: this.lives,
            combo: this.combo,
            maxCombo: this.maxCombo
        });
    }

    static getPlayerInfo() {
        var playerInfoRef = database.ref("players");
        playerInfoRef.on("value", (data) => {
            if (gameMode === "remote") return;
            allPlayers = data.val();
        });
    }

    static resetAll() {
        return database.ref("/").set({
            gameState: 0,
            playerCount: 0,
            isBotMode: false,
            gameMode: "bot",
            botDifficulty: "normal",
            players: {}
        });
    }
}
