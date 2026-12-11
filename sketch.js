if (typeof p5 !== "undefined" && p5.prototype._updateTouchCoords) {
    (function () {
        var origUpdateTouchCoords = p5.prototype._updateTouchCoords;
        p5.prototype._updateTouchCoords = function (e) {
            if (!e || !e.touches) {
                return;
            }
            return origUpdateTouchCoords.call(this, e);
        };
    })();
}

var database;
var dbReady = false;
var isBotMode = false;
var gameMode = "bot";
var botDifficulty = "normal";
var isPaused = false;
var touchInput = { left: false, right: false, p2Left: false, p2Right: false };

var back_img;
var gameState = 0;
var playerCount = 0;
var allPlayers;
var score = 0;
var player, form, game;
var player1, player2;
var players;
var fruits;
var fruitGroup;
var fruit1_img, fruit2_img, fruit3_img, fruit4_img, fruit5_img;
var player_img;
var player1score = 0;
var player2score = 0;

function preload() {
    back_img = loadImage("images/jungle.jpg");
    player_img = loadImage("images/basket2.png");
    fruit1_img = loadImage("images/apple2.png");
    fruit2_img = loadImage("images/banana2.png");
    fruit3_img = loadImage("images/melon2.png");
    fruit4_img = loadImage("images/orange2.png");
    fruit5_img = loadImage("images/pineapple2.png");
    fruitGroup = new Group();
}

function setup() {
    var cnv = createCanvas(1000, 600);
    cnv.parent("game-stage");
    initGameDatabase().then(async (result) => {
        database = result.db;
        var hasInviteRoom = new URLSearchParams(window.location.search).has("room");
        if (!hasInviteRoom) {
            var stateSnap = await database.ref("gameState").once("value");
            if (stateSnap.exists() && stateSnap.val() !== 0) {
                await Player.resetAll();
            }
        }
        game = new Game();
        game.getState();
        await game.start();
        dbReady = true;
    });
}

function draw() {
    background(back_img);
    if (!dbReady || !game) {
        return;
    }
    if (gameState === 1) {
        game.play();
    } else if (gameState === 2) {
        game.end();
    }
}

function keyPressed() {
    if (document.activeElement && document.activeElement.tagName === "INPUT") {
        return;
    }
    if ((keyCode === 80 || keyCode === 27) && game && gameState === 1) {
        game.togglePause();
    }
}

function windowResized() {
    if (form) {
        form.positionElements();
    }
}
