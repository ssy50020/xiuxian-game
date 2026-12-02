/* =============================================================
 * 修仙放置游戏 · 联机后端（Trae FunctionWeb 版，零依赖）
 * -------------------------------------------------------------
 * 运行：node server.js   端口由 PORT 环境变量决定
 * 存储：${TMPDIR:-/tmp}/xiuxian/users.json + leaderboard.json
 *       （FunctionWeb 重启会清空 /tmp，这是免费版限制，先跑起来）
 *
 * 所有响应都带 Access-Control-Allow-Origin: *，
 * 前端可以直接 fetch，不会被 CORS 拦截。
 * ============================================================= */

'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var PORT = parseInt(process.env.PORT || '8000', 10);
var DATA_DIR = process.env.TMPDIR ? path.join(process.env.TMPDIR, 'xiuxian') : '/tmp/xiuxian';
var USERS_FILE = path.join(DATA_DIR, 'users.json');
var RANK_FILE = path.join(DATA_DIR, 'leaderboard.json');
var EVENTS_FILE = path.join(DATA_DIR, 'events.json');

// ---------- 存储（文件 → 内存，写时同步落盘）----------
var users = {};          // { username: { passwordHash, createdAt, saveData, savedAt, realmName, combatPower, cultivation, daoHeart, ascensions } }
var leaderboard = [];    // 已按 combatPower desc 排好序的数组
var events = [];         // 全服播报，按 createdAt desc 排好序

function ensureDir() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
}

function loadUsers() {
  try {
    if (fs.existsSync(USERS_FILE)) {
      users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    }
  } catch (e) { console.error('[xiuxian] loadUsers fail:', e && e.message); users = {}; }
}

function loadRank() {
  try {
    if (fs.existsSync(RANK_FILE)) {
      leaderboard = JSON.parse(fs.readFileSync(RANK_FILE, 'utf8'));
      if (!Array.isArray(leaderboard)) leaderboard = [];
    }
  } catch (e) { console.error('[xiuxian] loadRank fail:', e && e.message); leaderboard = []; }
}

function loadEvents() {
  try {
    if (fs.existsSync(EVENTS_FILE)) {
      events = JSON.parse(fs.readFileSync(EVENTS_FILE, 'utf8'));
      if (!Array.isArray(events)) events = [];
    }
  } catch (e) { console.error('[xiuxian] loadEvents fail:', e && e.message); events = []; }
}

function saveUsers() { try { fs.writeFileSync(USERS_FILE, JSON.stringify(users), 'utf8'); } catch (e) {} }
function saveRank() { try { fs.writeFileSync(RANK_FILE, JSON.stringify(leaderboard), 'utf8'); } catch (e) {} }
function saveEvents() { try { fs.writeFileSync(EVENTS_FILE, JSON.stringify(events), 'utf8'); } catch (e) {} }

function init() {
  ensureDir();
  loadUsers();
  loadRank();
  loadEvents();
  console.log('[xiuxian] 后端启动，数据目录:', DATA_DIR,
              '| 用户数:', Object.keys(users).length,
              '| 排行榜条目:', leaderboard.length,
              '| 播报数:', events.length);
}

// ---------- 密码哈希（SHA-256，前端存 hash 后端也只存 hash）----------
function hashPassword(pw) {
  return crypto.createHash('sha256').update('xiuxian::' + String(pw)).digest('hex');
}

// ---------- CORS + 响应 ----------
var CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

function send(res, status, payload, extraHeaders) {
  var headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8'
  }, CORS_HEADERS, extraHeaders || {});
  res.writeHead(status, headers);
  res.end(JSON.stringify(payload));
}

// ---------- 解析请求体 ----------
function readBody(req) {
  return new Promise(function (resolve) {
    var chunks = [];
    var size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > 1 << 20) { resolve(null); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () {
      var raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); } catch (e) { resolve(null); }
    });
    req.on('error', function () { resolve(null); });
    // 超时保护
    setTimeout(function () { resolve(null); }, 15000);
  });
}

// ---------- 路由 ----------
var ROUTES = {
  // -------- 注册 --------
  '/api/register': function (body) {
    if (!body || typeof body !== 'object')
      return { ok: false, message: '请求体不是合法 JSON' };
    var username = String(body.username || '').trim();
    var password = String(body.password || '');
    if (!username || !password)
      return { ok: false, message: '道号和暗号都不能为空' };
    if (username.length < 2 || username.length > 24)
      return { ok: false, message: '道号需 2~24 字' };
    if (password.length < 4 || password.length > 64)
      return { ok: false, message: '暗号需 4~64 字' };
    if (users[username])
      return { ok: false, message: '道号【' + username + '】已被占用' };
    users[username] = {
      passwordHash: hashPassword(password),
      createdAt: Date.now(),
      realmName: '炼气',
      combatPower: 0,
      cultivation: 0,
      daoHeart: 0,
      ascensions: 0
    };
    saveUsers();
    console.log('[xiuxian] 新注册:', username);
    return { ok: true, username: username };
  },

  // -------- 登录 --------
  '/api/login': function (body) {
    if (!body || typeof body !== 'object')
      return { ok: false, message: '请求体不是合法 JSON' };
    var username = String(body.username || '').trim();
    var password = String(body.password || '');
    var u = users[username];
    if (!u) return { ok: false, message: '道号或暗号有误' };
    if (u.passwordHash !== hashPassword(password))
      return { ok: false, message: '道号或暗号有误' };
    return {
      ok: true,
      username: username,
      profile: {
        realmName: u.realmName,
        combatPower: u.combatPower,
        cultivation: u.cultivation,
        daoHeart: u.daoHeart,
        ascensions: u.ascensions
      }
    };
  },

  // -------- 上传排行榜 --------
  '/api/leaderboard/add': function (body) {
    if (!body || typeof body !== 'object')
      return { ok: false, message: '请求体不是合法 JSON' };
    var username = String(body.username || '').trim();
    if (!username || !users[username])
      return { ok: false, message: '请先登录' };
    var entry = {
      username: username,
      nickname: String(body.nickname || username).slice(0, 16),
      realmName: String(body.realmName || '炼气').slice(0, 16),
      combatPower: Number(body.combatPower || 0),
      cultivation: Number(body.cultivation || 0),
      daoHeart: Number(body.daoHeart || 0),
      ascensions: Number(body.ascensions || 0),
      updatedAt: Date.now()
    };
    // 每个 username 只留一条，按 updatedAt 替换
    var found = -1;
    for (var i = 0; i < leaderboard.length; i++) {
      if (leaderboard[i].username === username) { found = i; break; }
    }
    if (found >= 0) leaderboard.splice(found, 1);
    leaderboard.push(entry);
    // 按战力 desc 排序
    leaderboard.sort(function (a, b) {
      return (Number(b && b.combatPower) || 0) - (Number(a && a.combatPower) || 0);
    });
    // 同步更新 users 表中的最新数据
    var u = users[username];
    u.realmName = entry.realmName;
    u.combatPower = entry.combatPower;
    u.cultivation = entry.cultivation;
    u.daoHeart = entry.daoHeart;
    u.ascensions = entry.ascensions;
    saveUsers();
    saveRank();
    return { ok: true };
  },

  // -------- 拉排行榜 --------
  '/api/leaderboard/top': function (body, query) {
    var n = 100;
    if (query && query.n) {
      var p = parseInt(query.n, 10);
      if (!isNaN(p) && p > 0 && p <= 500) n = p;
    }
    var list = leaderboard.slice(0, n);
    // 排名
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      rows.push({
        rank: i + 1,
        username: d.username,
        nickname: d.nickname || d.username,
        realmName: d.realmName,
        combatPower: d.combatPower,
        cultivation: d.cultivation,
        daoHeart: d.daoHeart,
        ascensions: d.ascensions
      });
    }
    return { ok: true, list: rows, total: leaderboard.length };
  },

  // -------- 查个人排名 --------
  '/api/leaderboard/rank': function (body, query) {
    var username = '';
    if (query && query.username) username = String(query.username).trim();
    else if (body && body.username) username = String(body.username).trim();
    if (!username) return { ok: false, message: '缺少 username' };
    var idx = -1;
    for (var i = 0; i < leaderboard.length; i++) {
      if (leaderboard[i].username === username) { idx = i; break; }
    }
    if (idx < 0) return { ok: true, rank: null };
    var d = leaderboard[idx];
    return {
      ok: true,
      rank: idx + 1,
      total: leaderboard.length,
      combatPower: d.combatPower,
      realmName: d.realmName
    };
  },

  // -------- 云端存档（FunctionWeb 重启会丢，本地存档仍为主）--------
  '/api/saveData': function (body) {
    if (!body || typeof body !== 'object')
      return { ok: false, message: '请求体不是合法 JSON' };
    var username = String(body.username || '').trim();
    var u = users[username];
    if (!u) return { ok: false, message: '道号不存在' };
    u.saveData = body.saveData != null ? String(body.saveData) : '';
    u.savedAt = Date.now();
    saveUsers();
    return { ok: true, savedAt: u.savedAt };
  },
  '/api/loadData': function (body, query) {
    var username = '';
    if (query && query.username) username = String(query.username).trim();
    else if (body && body.username) username = String(body.username).trim();
    if (!username) return { ok: false, message: '缺少 username' };
    var u = users[username];
    if (!u) return { ok: false, message: '道号不存在' };
    return {
      ok: true,
      saveData: u.saveData || '',
      savedAt: Number(u.savedAt || 0)
    };
  },

  // -------- 全服播报 --------
  '/api/event': function (body) {
    if (!body || typeof body !== 'object')
      return { ok: false, message: '请求体不是合法 JSON' };
    var username = String(body.username || '').trim();
    if (!username || !users[username])
      return { ok: false, message: '请先登录' };
    var ev = {
      username: username,
      nickname: String(body.nickname || username).slice(0, 16),
      realmName: String(body.realmName || '').slice(0, 16),
      eventType: String(body.eventType || 'breakthrough').slice(0, 32),
      content: String(body.content || '').slice(0, 300),
      combatPower: Number(body.combatPower || 0),
      createdAt: Date.now()
    };
    events.unshift(ev);                  // 新的放前面
    if (events.length > 300) events.length = 300;   // 限长
    saveEvents();
    return { ok: true };
  },
  '/api/events': function (body, query) {
    var n = 20;
    if (query && query.n) {
      var p = parseInt(query.n, 10);
      if (!isNaN(p) && p > 0 && p <= 100) n = p;
    }
    return { ok: true, list: events.slice(0, n), total: events.length };
  },

  // -------- 健康检查（FunctionWeb 健康探针 + 快速测连通）--------
  '/api/health': function () {
    return {
      ok: true,
      version: '1.0',
      users: Object.keys(users).length,
      leaderboard: leaderboard.length,
      uptime: process.uptime()
    };
  }
};

// ---------- URL query 解析 ----------
function parseQuery(url) {
  var q = {};
  var qm = url.indexOf('?');
  if (qm < 0) return { path: url, query: q };
  var path = url.slice(0, qm);
  var qs = url.slice(qm + 1);
  qs.split('&').forEach(function (kv) {
    if (!kv) return;
    var eq = kv.indexOf('=');
    var k, v;
    if (eq < 0) { k = decodeURIComponent(kv); v = ''; }
    else { k = decodeURIComponent(kv.slice(0, eq)); v = decodeURIComponent(kv.slice(eq + 1)); }
    q[k] = v;
  });
  return { path: path, query: q };
}

// ---------- 主服务器 ----------
var server = http.createServer(function (req, res) {
  // CORS 预检（OPTIONS 全放行）
  if (req.method === 'OPTIONS') {
    send(res, 200, { ok: true });
    return;
  }

  var parsed = parseQuery(req.url);
  var handler = ROUTES[parsed.path];

  if (!handler) {
    send(res, 404, { ok: false, message: '路由不存在: ' + parsed.path });
    return;
  }

  // GET 只允许只读接口；写操作必须 POST
  if (req.method === 'GET') {
    if (parsed.path !== '/api/health' &&
        parsed.path !== '/api/leaderboard/top' &&
        parsed.path !== '/api/leaderboard/rank' &&
        parsed.path !== '/api/loadData' &&
        parsed.path !== '/api/events') {
      send(res, 405, { ok: false, message: '此路由需用 POST' });
      return;
    }
    try {
      var out = handler({}, parsed.query);
      send(res, 200, out);
    } catch (e) {
      console.error('[xiuxian] route error', parsed.path, e && e.message);
      send(res, 500, { ok: false, message: '服务端异常' });
    }
    return;
  }

  if (req.method !== 'POST') {
    send(res, 405, { ok: false, message: '只支持 POST/GET/OPTIONS' });
    return;
  }

  readBody(req).then(function (body) {
    if (body === null) { send(res, 400, { ok: false, message: '请求体解析失败或过大' }); return; }
    try {
      var out2 = handler(body, parsed.query);
      send(res, 200, out2);
    } catch (e) {
      console.error('[xiuxian] route error', parsed.path, e && e.message);
      send(res, 500, { ok: false, message: '服务端异常' });
    }
  });
});

init();
server.listen(PORT, '0.0.0.0', function () {
  console.log('[xiuxian] 服务器启动成功 · 监听 0.0.0.0:' + PORT);
});
