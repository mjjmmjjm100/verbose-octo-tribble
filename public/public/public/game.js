const APP_ID = "9a0e8094-c6ad-4eb9-adba-9dcb7d8857ba";
const EV_STATE = 1;
const EV_SHOOT = 2;
const EV_HIT = 3;
const EV_TANK = 4;
const EV_DESTROY_TANK = 5;
const EV_KILL = 6;

function loadScript(list, cb) {
  let i = 0;
  function next() {
    if (i >= list.length) { alert("依赖加载失败，请检查网络"); return; }
    const s = document.createElement('script');
    s.src = list[i++];
    s.onload = cb;
    s.onerror = next;
    document.head.appendChild(s);
  }
  next();
}

loadScript([
  "https://cdn.jsdelivr.net/npm/three@0.150.1/build/three.min.js",
  "https://unpkg.com/three@0.150.1/build/three.min.js"
], () => {
  loadScript([
    "https://cdn.jsdelivr.net/gh/PhotonEngine/Photon-Javascript-Sdk@master/Photon-Javascript_SDK.min.js",
    "https://fastly.jsdelivr.net/gh/PhotonEngine/Photon-Javascript-Sdk@master/Photon-Javascript_SDK.min.js",
    "https://unpkg.com/photon-websocket@4.1.5/Photon-Javascript_SDK.min.js"
  ], init);
});

const WEAPON_LIST = {
  infantry: [
    { name:'步枪', mag:30, fireRate:0.12, reloadTime:1.8, dmgPlayer:25, dmgTank:5, bulletCls:'bullet' },
    { name:'狙击枪', mag:5, fireRate:1.1, reloadTime:2.2, dmgPlayer:90, dmgTank:10, bulletCls:'bullet' }
  ],
  at: [
    { name:'RPG', mag:2, fireRate:1.0, reloadTime:2.8, dmgPlayer:80, dmgTank:120, bulletCls:'at' }
  ],
  tanker: [
    { name:'冲锋枪', mag:25, fireRate:0.1, reloadTime:1.5, dmgPlayer:20, dmgTank:5, bulletCls:'bullet' }
  ]
};
const TANK_WEAPON = { name:'坦克炮', mag:4, fireRate:1.5, reloadTime:2.5, dmgPlayer:100, dmgTank:80, bulletCls:'tank' };

let scene, camera, renderer, clock;
let photonClient = null;
let myActorNr = 0;
let roomCode = "";
let connected = false;

const me = {
  name: "",
  team: "red",
  cls: "infantry",
  x: -15, y: 0, z: 0,
  yaw: 0, pitch: 0,
  hp: 100,
  alive: true,
  inTank: null,
  fireCooldown: 0
};

let weaponIndex = 0;
let ammo = 30;
let reloading = false;
let reloadTimer = 0;
let reloadDuration = 0;
let recoil = 0;
let gunGroup = null;

const remotePlayers = new Map();
const tanks = new Map();
const bullets = [];

let joyX = 0, joyY = 0;
let lookPointerId = null, lastLookX = 0, lastLookY = 0;
let joyPointerId = null, joyCenterX = 0, joyCenterY = 0;

const loginScreen = document.getElementById('loginScreen');
const lobbyScreen = document.getElementById('lobbyScreen');
const hud = document.getElementById('hud');
const respawnBox = document.getElementById('respawnBox');
const statusMsg = document.getElementById('statusMsg');
const roomTip = document.getElementById('roomTip');
const topinfo = document.getElementById('topinfo');
const killlog = document.getElementById('killlog');
const joystick = document.getElementById('joystick');
const stick = document.getElementById('stick');

let memoryAccount = null;

document.getElementById('loginBtn').onclick = () => {
  const u = document.getElementById('usernameInput').value.trim();
  const p = document.getElementById('passwordInput').value.trim();
  if (u.length < 2 || p.length < 3) {
    statusMsg.textContent = "用户名至少2位，密码至少3位";
    return;
  }
  let saved = memoryAccount;
  try {
    saved = JSON.parse(localStorage.getItem('fpsAccount') || 'null') || memoryAccount;
  } catch(e) {}
  if (saved && saved.username === u && saved.password !== p) {
    statusMsg.textContent = "密码错误";
    return;
  }
  memoryAccount = { username: u, password: p };
  try {
    localStorage.setItem('fpsAccount', JSON.stringify(memoryAccount));
  } catch(e) {}
  me.name = u;
  loginScreen.classList.add('hidden');
  lobbyScreen.classList.remove('hidden');
};

(function autoFill() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('fpsAccount') || 'null');
  } catch(e) {}
  if (saved) {
    document.getElementById('usernameInput').value = saved.username;
    document.getElementById('passwordInput').value = saved.password;
  }
})();

let lobbyClass = 'infantry';
document.querySelectorAll('#classRow .class-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#classRow .class-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    lobbyClass = btn.dataset.cls;
  };
});

let respawnClass = 'infantry';
document.querySelectorAll('#respawnClassRow .class-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#respawnClassRow .class-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    respawnClass = btn.dataset.cls;
  };
});

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

document.getElementById('createRoomBtn').onclick = () => {
  if (!me.name) return;
  roomCode = makeRoomCode();
  roomTip.textContent = "正在创建房间...";
  connectPhoton(true, roomCode);
};

document.getElementById('joinRoomBtn').onclick = () => {
  if (!me.name) return;
  const code = document.getElementById('roomCodeInput').value.trim().toUpperCase();
  if (co
