/* ============================================================
 * 修仙放置游戏 · 腾讯云 CloudBase（云函数中转版）
 * ------------------------------------------------------------
 * 前端不再直连数据库：所有读写统一走云函数 gameServer
 *   app.callFunction({ name: 'gameServer', data: {...} })
 *
 * 前端与云函数约定的参数（建议 cloud function 支持以下 action）：
 *   get    : { action:'get',    collection, where?, orderBy?:{field,direction}, limit? }
 *   add    : { action:'add',    collection, data }
 *   update : { action:'update', collection, where, data }
 *   delete : { action:'delete', collection, where }
 *   count  : { action:'count',  collection, where? }
 * 云函数返回统一为：{ success: true, data: ... } / { success: false, message: '...' }
 *
 * 对外 API（window.XIUXIAN_ONLINE）保持不变：
 *   init / upload / forceUpload / fetchTop / fetchMyRank / publishWorldEvent /
 *   fetchWorldEvents / setNickname / register / login / cloudSave / cloudLoad /
 *   setAccountName / getAccountName / getPlayerId / getNickname / getStatus / isEnabled
 *
 * 设计要点：
 *  ① 保留匿名登录（callFunction 需要登录态）
 *  ② 匿名登录不可用时不再直连数据库，而是用一次 get 云函数探测可用性
 *  ③ 上传节流 60s，失败静默，不阻塞本地存档
 *  ④ 所有云端返回都做结构容错（数组 / {list} / {data} / {items} / 单文档）
 * ============================================================ */
(function (global) {
  'use strict';

  var MOD = {};
  var COL_RANK = 'Leaderboard';
  var COL_EVENT = 'WorldEvents';
  var COL_USERS = 'Users';
  var CLOUD_FN = 'gameServer';

  var app = null;
  var enabled = false, online = true;
  var authMode = 'none';          // 'anonymous' | 'open'(探测可用) | 'none'
  var readyPromise = null;
  var pendingState = null;

  // ---------- localStorage 工具 ----------
  function lsGet(k, d) {
    try { var v = localStorage.getItem(k); return (v === null || v === '') ? d : v; } catch (e) { return d; }
  }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  // ---------- 本机稳定身份 ----------
  function getPlayerId() {
    var id = lsGet('xiuxian_idle_player_id', '');
    if (id) return id;
    var r = function () { return Math.random().toString(36).slice(2, 10); };
    id = r() + '-' + r() + '-' + r() + '-' + r();
    lsSet('xiuxian_idle_player_id', id);
    return id;
  }

  // ---------- 道号（登录账号） ----------
  var accountName = '';
  function getAccountName() {
    if (accountName) return accountName;
    accountName = lsGet('xiuxian_account_name_v1', '');
    return accountName;
  }
  function setAccountName(name) {
    accountName = String(name || '').trim().slice(0, 16);
    if (accountName) lsSet('xiuxian_account_name_v1', accountName);
    return accountName;
  }

  function getNickname() {
    var acc = getAccountName();
    if (acc) return acc.slice(0, 16);          // 登录后一律用道号
    var n = lsGet('xiuxian_idle_nickname', '');
    return n ? n.slice(0, 16) : '无名散修';
  }

  // ============================================================
  // 云函数调用层
  // ============================================================
  // 底层调用（不做 ensureReady，避免 init 内部递归）
  function rawCall(payload) {
    if (!app) return Promise.resolve({ success: false, message: '云函数未初始化' });
    return app.callFunction({ name: CLOUD_FN, data: payload }).then(function (res) {
      var r = res && res.result;
      if (r && typeof r === 'object') {
        if (typeof r.success === 'boolean') return r;   // 约定格式
        return { success: true, data: r };               // 容错：直接返回数据
      }
      return { success: false, message: '云函数返回为空' };
    }).catch(function (err) {
      var m = (err && (err.message || err.errMsg || err.code)) || '云函数调用失败';
      console.warn('[CloudBase] callFunction 失败:', m, '(SDK ' + sdkVersion() + ')');
      return { success: false, message: m };
    });
  }

  // 对外统一入口：等待登录就绪后调用云函数
  function callCloud(payload) {
    return ensureReady().then(function () {
      if (!enabled) return { success: false, message: '云端未连接' };
      return rawCall(payload);
    });
  }

  // 返回结构容错
  function resOk(r) { return !!r && r.success === true; }
  function asList(r) {
    if (!resOk(r)) return [];
    var d = r.data;
    if (Array.isArray(d)) return d;
    if (d && Array.isArray(d.list)) return d.list;
    if (d && Array.isArray(d.data)) return d.data;
    if (d && Array.isArray(d.items)) return d.items;
    if (d && Array.isArray(d.records)) return d.records;
    if (d && typeof d === 'object') return [d];
    return [];
  }
  function asDoc(r) {
    if (!resOk(r)) return null;
    var l = asList(r);
    if (l.length) return l[0];
    return (r.data && typeof r.data === 'object') ? r.data : null;
  }
  function sortDesc(list, field) {
    return list.slice().sort(function (a, b) {
      return (Number(b && b[field]) || 0) - (Number(a && a[field]) || 0);
    });
  }

  // ============================================================
  // 初始化（CloudBase JS SDK v3）
  // ------------------------------------------------------------
  // v3 写法：
  //   const app  = cloudbase.init({ env, region })
  //   const auth = app.auth({ persistence: 'local' })
  //   await auth.signInAnonymously({})        // 返回 { data, error }
  //   await app.callFunction({ name, data })  // 返回 { result }
  // 注意：v1 的 auth.anonymousAuthProvider().signIn() 在 v3 中已废弃，
  //       仅作为旧 SDK 的兜底分支保留。
  // ============================================================
  var authInstance = null;

  function sdkVersion() {
    try {
      if (typeof cloudbase !== 'undefined' && cloudbase.version) return cloudbase.version;
      if (app && app.version) return app.version;
    } catch (e) {}
    return 'unknown';
  }

  // 统一处理匿名登录返回：v3 是 { data, error }，v1 是 resolve/reject
  function normalizeAuthResult(ret, apiName) {
    return Promise.resolve(ret).then(function (res) {
      if (res && res.error) {
        var msg = (res.error && (res.error.message || res.error.code)) || '匿名登录失败';
        throw new Error(msg);
      }
      return res;
    }, function (err) {
      throw new Error((apiName || '匿名登录') + ' 失败：' +
        ((err && (err.message || err.errMsg || err.code)) || '未知错误'));
    });
  }

  // 匿名登录：优先 v3 API，失败/缺失才回退 v1
  function signInAnonymously() {
    var auth;
    try {
      auth = app.auth({ persistence: 'local' });
    } catch (e) {
      return Promise.reject(new Error('获取 auth 实例失败：' + (e && e.message)));
    }
    if (!auth) return Promise.reject(new Error('SDK 未返回 auth 实例'));
    authInstance = auth;

    if (typeof auth.signInAnonymously === 'function') {
      return normalizeAuthResult(auth.signInAnonymously({}), 'signInAnonymously');
    }
    if (typeof auth.anonymousAuthProvider === 'function') {
      // 旧 SDK（<=1.x）兜底
      return normalizeAuthResult(auth.anonymousAuthProvider().signIn(), 'anonymousAuthProvider');
    }
    return Promise.reject(new Error('当前 SDK 版本不支持匿名登录，请升级到 3.x'));
  }

  function init() {
    if (readyPromise) return readyPromise;
    if (typeof CLOUDBASE_ENABLED === 'undefined' || CLOUDBASE_ENABLED !== true) {
      return Promise.resolve(getStatus());
    }
    if (typeof cloudbase === 'undefined') {
      console.warn('[CloudBase] SDK 未加载 → 降级单机');
      return Promise.resolve(getStatus());
    }
    if (!CLOUDBASE_CONFIG || !CLOUDBASE_CONFIG.envId || String(CLOUDBASE_CONFIG.envId).indexOf('YOUR_') === 0) {
      console.warn('[CloudBase] 环境 ID 未填写 → 降级单机');
      return Promise.resolve(getStatus());
    }
    try {
      var initCfg = {
        env: CLOUDBASE_CONFIG.envId,
        timeout: CLOUDBASE_CONFIG.timeout || 15000
      };
      // PostgreSQL 版环境必须走正确地域，未配置时用云开发默认的上海
      if (CLOUDBASE_CONFIG.region) initCfg.region = CLOUDBASE_CONFIG.region;

      app = cloudbase.init(initCfg);   // 不再 app.database()，读写全走云函数
      console.log('[CloudBase] SDK 版本 =', sdkVersion(), '· env =', initCfg.env,
        '· region =', initCfg.region || '(default)');

      readyPromise = signInAnonymously().then(function () {
        enabled = true;
        authMode = 'anonymous';
        console.log('[CloudBase] 匿名登录成功 · 走云函数 gameServer · playerId=', getPlayerId());
        return getStatus();
      }).catch(function (err) {
        var msg = (err && (err.message || err)) || '匿名登录失败';
        console.warn('[CloudBase] 匿名登录失败:', msg, '/ SDK 版本:', sdkVersion());
        if (String(msg).indexOf('SDK_UPGRADE_REQUIRED') >= 0) {
          console.warn('[CloudBase] 环境要求更高版本 SDK，请确认 index.html 引用的是 3.x');
        }
        // 兜底：用一次 get 云函数探测是否可用
        return probeCloud().then(function (ok) {
          if (ok) {
            enabled = true;
            authMode = 'open';
            console.warn('[CloudBase] 匿名登录不可用，但云函数可调用 → 已启用');
          } else {
            console.warn('[CloudBase] 云函数不可调用，请开启匿名登录或检查 gameServer');
          }
          return getStatus();
        });
      }).then(function (st) {
        if (enabled && pendingState) {
          var s = pendingState; pendingState = null; upload(s, true);
        }
        return st;
      });
      return readyPromise;
    } catch (e) {
      console.warn('[CloudBase] 初始化失败 → 降级单机:', e && e.message);
      return Promise.resolve(getStatus());
    }
  }

  function ensureReady() { return readyPromise || init(); }

  function probeCloud() {
    if (!app) return Promise.resolve(false);
    return rawCall({ action: 'get', collection: COL_RANK, limit: 1 })
      .then(function (r) { return resOk(r); })
      .catch(function () { return false; });
  }

  // ============================================================
  // 排行榜上传
  // ============================================================
  var MIN_UPLOAD_MS = 60 * 1000;
  function lastMeta() {
    var t = parseInt(lsGet('xiuxian_idle_cb_last_upload', '0'), 10) || 0;
    return { t: t, s: lsGet('xiuxian_idle_cb_last_sig', '') };
  }
  function markUploaded(sig) {
    lsSet('xiuxian_idle_cb_last_upload', String(Date.now()));
    lsSet('xiuxian_idle_cb_last_sig', sig);
  }

  function buildRankPayload(state) {
    return {
      playerId:    getPlayerId(),
      nickname:    getNickname(),
      realmIndex:  Number(state.realmIndex || 0),
      realmName:   (global.REALMS && global.REALMS[state.realmIndex || 0] && global.REALMS[state.realmIndex || 0].name) || '炼气',
      cultivation: Number(state.cultivation || 0),
      combatPower: Number(state._cachedCombatPower || 0),
      stones:      Number(state.stones || 0),
      daoHeart:    Number(state.daoHeart || 0),
      ascensions:  Number(state.ascensions || 0)
    };
  }

  var uploading = false;
  function upsertRank(state) {
    if (!enabled) return Promise.resolve(false);
    if (uploading) return Promise.resolve(false);
    uploading = true;
    var payload = buildRankPayload(state);
    return callCloud({ action: 'get', collection: COL_RANK, where: { playerId: payload.playerId }, limit: 1 })
      .then(function (res) {
        var exist = asList(res);
        if (!resOk(res)) throw new Error(res && res.message || '查询失败');
        if (exist.length) {
          return callCloud({ action: 'update', collection: COL_RANK, where: { playerId: payload.playerId }, data: payload });
        }
        return callCloud({ action: 'add', collection: COL_RANK, data: payload });
      })
      .then(function (r) {
        uploading = false;
        if (!resOk(r)) console.warn('[CloudBase] 排行榜上传失败:', r && r.message);
        return resOk(r);
      })
      .catch(function (err) {
        uploading = false;
        console.warn('[CloudBase] 排行榜上传异常:', err && (err.message || err));
        return false;
      });
  }

  function upload(state, force) {
    if (!enabled) {
      if (readyPromise) pendingState = state;
      return { ok: false, reason: 'not-ready' };
    }
    var now = Date.now();
    var meta = lastMeta();
    var sig = JSON.stringify({
      ri: state.realmIndex || 0,
      cv: Math.floor(state.cultivation || 0),
      cp: Math.floor(state._cachedCombatPower || 0),
      st: Math.floor(state.stones || 0),
      asc: state.ascensions || 0,
      nh: getNickname()
    });
    if (!force && sig === meta.s && (now - meta.t) < MIN_UPLOAD_MS) {
      return { ok: false, reason: 'throttled' };
    }
    markUploaded(sig);
    upsertRank(state);
    return { ok: true };
  }
  function forceUpload(state) { return upload(state, true); }

  // ============================================================
  // 排行榜拉取
  // ============================================================
  function fetchTop(n) {
    if (!enabled) return Promise.resolve(null);
    n = Math.max(1, Math.min(100, n || 100));
    return callCloud({
      action: 'get',
      collection: COL_RANK,
      orderBy: { field: 'combatPower', direction: 'desc' },
      limit: n
    }).then(function (res) {
      if (!resOk(res)) return null;
      var raw = sortDesc(asList(res), 'combatPower');
      // 防御：若云函数不支持 where/去重，可能出现同一 playerId 多条 → 按战力取最高一条
      var seen = {}, dedup = [];
      for (var k = 0; k < raw.length; k++) {
        var pid = raw[k] && raw[k].playerId;
        if (pid && seen[pid]) continue;
        if (pid) seen[pid] = true;
        dedup.push(raw[k]);
      }
      var list = dedup.slice(0, n);
      var meId = getPlayerId();
      var rows = [], me = null;
      for (var i = 0; i < list.length; i++) {
        var d = list[i];
        var row = {
          rank: i + 1,
          playerId: d.playerId || '',
          nickname: d.nickname || '无名散修',
          realmName: d.realmName || '炼气',
          combatPower: Number(d.combatPower || 0),
          cultivation: Number(d.cultivation || 0),
          daoHeart: Number(d.daoHeart || 0)
        };
        rows.push(row);
        if (row.playerId === meId) me = row;
      }
      return { list: rows, me: me };
    }).catch(function () { return null; });
  }

  function fetchMyRank() {
    if (!enabled) return Promise.resolve(null);
    return callCloud({ action: 'get', collection: COL_RANK, where: { playerId: getPlayerId() }, limit: 1 })
      .then(function (res) {
        var doc = asDoc(res);
        if (!doc) return null;
        var cp = Number(doc.combatPower || 0);
        return callCloud({ action: 'count', collection: COL_RANK, where: { combatPower: { $gt: cp } } })
          .then(function (cres) {
            var total = 0;
            if (resOk(cres)) {
              if (typeof cres.data === 'number') total = cres.data;
              else if (cres.data && typeof cres.data.total === 'number') total = cres.data.total;
              else if (cres.data && typeof cres.data.count === 'number') total = cres.data.count;
            }
            return { rank: total + 1, combatPower: cp };
          });
      })
      .catch(function () { return null; });
  }

  // ============================================================
  // 全服播报
  // ============================================================
  function publishWorldEvent(state, realmName, eventType) {
    if (!enabled) return Promise.resolve(false);
    var type = eventType || 'breakthrough';
    var content;
    if (type === 'ascension') {
      content = '【' + getNickname() + '】飞升成功！第 ' + (state.ascensions || 1) +
        ' 次飞升，战力 ' + fmt(state._cachedCombatPower || 0) + '！';
    } else {
      content = '【' + getNickname() + '】成功突破至【' + (realmName || '未知') + '】境，战力 ' +
        fmt(state._cachedCombatPower || 0) + '！';
    }
    return callCloud({
      action: 'add',
      collection: COL_EVENT,
      data: {
        content: content,
        eventType: type,
        nickname: getNickname(),
        realmName: realmName || '',
        combatPower: Number(state._cachedCombatPower || 0),
        playerId: getPlayerId(),
        createdAt: Date.now()
      }
    }).then(function (r) {
      if (!resOk(r)) console.warn('[CloudBase] 播报写入失败:', r && r.message);
      return resOk(r);
    }).catch(function () { return false; });
  }

  function fetchWorldEvents(n) {
    if (!enabled) return Promise.resolve(null);
    n = Math.max(1, Math.min(50, n || 20));
    return callCloud({
      action: 'get',
      collection: COL_EVENT,
      orderBy: { field: 'createdAt', direction: 'desc' },
      limit: n
    }).then(function (res) {
      if (!resOk(res)) return null;
      var list = asList(res).slice().sort(function (a, b) {
        return (Number(b && b.createdAt) || toMs(b && b.createdAt)) - (Number(a && a.createdAt) || toMs(a && a.createdAt));
      });
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var d = list[i] || {};
        out.push({
          content: d.content || '',
          eventType: d.eventType || 'breakthrough',
          nickname: d.nickname || '',
          realmName: d.realmName || '',
          combatPower: Number(d.combatPower || 0),
          createdAt: toMs(d.createdAt)
        });
      }
      return out;
    }).catch(function () { return null; });
  }

  function toMs(v) {
    if (!v) return 0;
    if (v instanceof Date) return v.getTime();
    if (typeof v === 'number') return v;
    if (typeof v === 'string') return Date.parse(v) || 0;
    if (v.$date) return Number(v.$date) || 0;
    return 0;
  }

  function fmt(v) {
    v = Math.floor(Number(v) || 0);
    if (v >= 1e8) return (v / 1e8).toFixed(1) + '亿';
    if (v >= 1e4) return (v / 1e4).toFixed(1) + '万';
    return String(v);
  }

  // ============================================================
  // 昵称
  // ============================================================
  function setNickname(nick, state) {
    nick = String(nick || '').trim().slice(0, 16);
    if (!nick) return { ok: false, reason: 'empty' };
    if (getAccountName()) return { ok: false, reason: 'locked', nickname: getNickname() };
    lsSet('xiuxian_idle_nickname', nick);
    if (state) forceUpload(state);
    return { ok: true, nickname: nick };
  }

  // ============================================================
  // 账号系统（云函数中转 Users）
  // ============================================================
  function simpleHash(str) {
    var h1 = 5381, h2 = 52711, i, c;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      h1 = ((h1 << 5) + h1 + c) >>> 0;
      h2 = (((h2 << 5) + h2) ^ c) >>> 0;
    }
    return 'f' + h1.toString(16) + h2.toString(16);
  }

  function hashPassword(pw) {
    var raw = 'xiuxian::' + pw;
    var c = global.crypto, TE = global.TextEncoder;
    if (c && c.subtle && TE) {
      try {
        return c.subtle.digest('SHA-256', new TE().encode(raw)).then(function (buf) {
          var a = new Uint8Array(buf), s = '', i;
          for (i = 0; i < a.length; i++) s += ('0' + a[i].toString(16)).slice(-2);
          return s;
        }).catch(function () { return simpleHash(raw); });
      } catch (e) { /* 继续回退 */ }
    }
    return Promise.resolve(simpleHash(raw));
  }

  function offlineResult() {
    return { ok: false, reason: 'offline', message: '云端未连接，请检查网络或 CloudBase 配置' };
  }

  function register(username, password) {
    return ensureReady().then(function () {
      if (!enabled) return offlineResult();
      return callCloud({ action: 'get', collection: COL_USERS, where: { username: username }, limit: 1 })
        .then(function (res) {
          if (!resOk(res)) return { ok: false, reason: 'network', message: res && res.message || '查询失败' };
          if (asList(res).length) {
            return { ok: false, reason: 'exists', message: '道号【' + username + '】已被占用' };
          }
          return hashPassword(password).then(function (hash) {
            return callCloud({
              action: 'add',
              collection: COL_USERS,
              data: {
                username: username,
                passwordHash: hash,
                createdAt: Date.now(),
                saveData: '',
                savedAt: 0
              }
            }).then(function (r) {
              if (!resOk(r)) return { ok: false, reason: 'network', message: r && r.message || '注册失败' };
              setAccountName(username);
              return { ok: true, username: username };
            });
          });
        });
    }).catch(function (err) {
      console.warn('[CloudBase] 注册异常:', err && (err.message || err));
      return { ok: false, reason: 'network', message: '注册失败：' + ((err && err.message) || '网络异常') };
    });
  }

  function login(username, password) {
    return ensureReady().then(function () {
      if (!enabled) return offlineResult();
      return callCloud({ action: 'get', collection: COL_USERS, where: { username: username }, limit: 1 })
        .then(function (res) {
          if (!resOk(res)) return { ok: false, reason: 'network', message: res && res.message || '查询失败' };
          var doc = asDoc(res);
          if (!doc) return { ok: false, reason: 'nouser', message: '道号或暗号有误' };
          return hashPassword(password).then(function (hash) {
            if (doc.passwordHash !== hash) {
              return { ok: false, reason: 'badpass', message: '道号或暗号有误' };
            }
            setAccountName(username);
            return { ok: true, username: username };
          });
        });
    }).catch(function (err) {
      console.warn('[CloudBase] 登录异常:', err && (err.message || err));
      return { ok: false, reason: 'network', message: '登录失败：' + ((err && err.message) || '网络异常') };
    });
  }

  function cloudSave(username, json) {
    if (!enabled || !username) return Promise.resolve(false);
    return callCloud({
      action: 'update',
      collection: COL_USERS,
      where: { username: username },
      data: { saveData: json, savedAt: Date.now() }
    }).then(function (r) {
      if (!resOk(r)) console.warn('[CloudBase] 云端存档失败:', r && r.message);
      return resOk(r);
    }).catch(function () { return false; });
  }

  function cloudLoad(username) {
    if (!enabled || !username) return Promise.resolve(null);
    return callCloud({ action: 'get', collection: COL_USERS, where: { username: username }, limit: 1 })
      .then(function (res) {
        var doc = asDoc(res);
        if (!doc || !doc.saveData) return null;
        return { saveData: doc.saveData, savedAt: Number(doc.savedAt || 0) };
      })
      .catch(function () { return null; });
  }

  // ============================================================
  // 状态
  // ============================================================
  function getStatus() {
    var meta = lastMeta();
    return {
      enabled: enabled,
      online: online,
      authMode: authMode,
      playerId: getPlayerId(),
      nickname: getNickname(),
      lastUploadMs: meta.t,
      lastUploadAgoSec: meta.t ? Math.max(0, Math.floor((Date.now() - meta.t) / 1000)) : -1
    };
  }
  function isEnabled() { return enabled; }

  if (global.addEventListener) {
    global.addEventListener('online', function () { online = true; });
    global.addEventListener('offline', function () { online = false; });
  }

  MOD.init = init;
  MOD.callCloud = callCloud;                    // 对外暴露通用云函数调用
  MOD.upload = function (state) { return upload(state, false); };
  MOD.forceUpload = function (state) { return upload(state, true); };
  MOD.fetchTop = fetchTop;
  MOD.fetchMyRank = fetchMyRank;
  MOD.publishWorldEvent = publishWorldEvent;
  MOD.fetchWorldEvents = fetchWorldEvents;
  MOD.setNickname = setNickname;
  MOD.register = register;
  MOD.login = login;
  MOD.cloudSave = cloudSave;
  MOD.cloudLoad = cloudLoad;
  MOD.setAccountName = setAccountName;
  MOD.getAccountName = getAccountName;
  MOD.getPlayerId = getPlayerId;
  MOD.getNickname = getNickname;
  MOD.getStatus = getStatus;
  MOD.isEnabled = isEnabled;
  MOD.getSdkVersion = sdkVersion;

  global.XIUXIAN_ONLINE = MOD;
})(typeof window !== 'undefined' ? window : this);
