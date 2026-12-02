/* ============================================================
 * 修仙放置游戏 · 联机后端客户端（Trae FunctionWeb 版）
 * ------------------------------------------------------------
 * 已彻底废弃 CloudBase SDK / 腾讯云。
 * 唯一后端：Trae 免费 FunctionWeb 零依赖 Node.js
 * 所有请求：原生 fetch + Content-Type: text/plain（避开 CORS 预检）
 *
 * 后端 API（https://37n990xx5rpptbyxs7z.traesite.cn/api/*）：
 *   POST /api/register  {username, password}          → {ok, username}
 *   POST /api/login     {username, password}          → {ok, username, profile}
 *   POST /api/leaderboard/add  {username, nickname, realmName, combatPower, cultivation, daoHeart, ascensions}  → {ok}
 *   GET  /api/leaderboard/top?n=100                   → {ok, list:[{rank, username, nickname, realmName, combatPower, cultivation, daoHeart, ascensions}], total}
 *   GET  /api/leaderboard/rank?username=xxx           → {ok, rank, total, combatPower, realmName}
 *   POST /api/saveData  {username, saveData}          → {ok, savedAt}
 *   GET  /api/loadData?username=xxx                   → {ok, saveData, savedAt}
 *   POST /api/event     {username, nickname, realmName, eventType, content, combatPower} → {ok}
 *   GET  /api/events?n=50                             → {ok, list:[{...}], total}
 *   GET  /api/health                                  → {ok, version, users, leaderboard, uptime}
 *
 * 对外 API（window.XIUXIAN_ONLINE）保持与原 cloudbase-online.js 兼容：
 *   init / upload / forceUpload / fetchTop / fetchMyRank /
 *   publishWorldEvent / fetchWorldEvents /
 *   cloudSave / cloudLoad /
 *   register / login /
 *   setAccountName / getAccountName /
 *   getPlayerId / getNickname /
 *   getStatus / isEnabled
 *
 * ⚠️ 后端存储在 /tmp，FunctionWeb 重启/重部署会清空数据。
 *    本地存档 localStorage 仍是主备份，云端是跨设备同步补充。
 * ============================================================ */
(function (global) {
  'use strict';

  var MOD = {};
  var API_URL = 'https://37n990xx5rpptbyxs7z.traesite.cn/api';
  var FETCH_TIMEOUT_MS = 12000;

  var enabled = false;      // init 探测到后端可达后变为 true
  var authMode = 'http';
  var readyPromise = null;
  var accountName = '';

  // ---------- localStorage 工具 ----------
  function lsGet(k, d) {
    try { var v = localStorage.getItem(k); return (v === null || v === '') ? d : v; } catch (e) { return d; }
  }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  // ---------- 本机稳定身份 ----------
  // 给每个 username 生成一个稳定的 playerId（纯哈希，不可反推），
  // 让 main.js 里 row.playerId === XIUXIAN_ONLINE.getPlayerId() 的比较仍能对得上。
  var CACHED_PLAYER_ID = '';
  function getPlayerId() {
    if (CACHED_PLAYER_ID) return CACHED_PLAYER_ID;
    var name = getAccountName();
    if (name) {
      // username 的稳定 hash → 替代 CloudBase 时代的匿名 playerId
      var h = 5381, i;
      for (i = 0; i < name.length; i++) { h = ((h << 5) + h + name.charCodeAt(i)) >>> 0; }
      CACHED_PLAYER_ID = 'p_' + h.toString(16);
    } else {
      CACHED_PLAYER_ID = lsGet('xiuxian_idle_player_id', '') ||
        'p_' + Math.random().toString(36).slice(2, 10);
      lsSet('xiuxian_idle_player_id', CACHED_PLAYER_ID);
    }
    return CACHED_PLAYER_ID;
  }

  function getAccountName() {
    if (accountName) return accountName;
    accountName = lsGet('xiuxian_account_name_v2', '');
    return accountName;
  }
  function setAccountName(name) {
    accountName = String(name || '').trim().slice(0, 24);
    CACHED_PLAYER_ID = '';   // 换账号 → playerId 也要变
    if (accountName) lsSet('xiuxian_account_name_v2', accountName);
    return accountName;
  }
  function getNickname() {
    var acc = getAccountName();
    if (acc) return acc.slice(0, 16);
    var n = lsGet('xiuxian_idle_nickname', '');
    return n ? n.slice(0, 16) : '无名散修';
  }

  // ============================================================
  //  底层 fetch（text/plain 头 + 12s 超时 + 失败降级）
  // ============================================================
  function rawCall(path, opts) {
    opts = opts || {};
    var url = API_URL + path;
    var timeout = FETCH_TIMEOUT_MS;
    var ctrl = null, timer = null;
    var fetchOpts = {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'text/plain' }
    };
    if (opts.body != null) fetchOpts.body = JSON.stringify(opts.body);
    if (typeof AbortController !== 'undefined') {
      ctrl = new AbortController();
      fetchOpts.signal = ctrl.signal;
      timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeout);
    }
    return fetch(url, fetchOpts).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.text().then(function (text) {
        var json = null;
        try { json = text ? JSON.parse(text) : null; } catch (e) {}
        if (!res.ok) {
          console.warn('[xiuxian] HTTP ' + res.status, path, text);
          return { ok: false, message: (json && json.message) || ('HTTP ' + res.status) };
        }
        return json || { ok: true };
      });
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      var m = (err && (err.name === 'AbortError' ? '请求超时' : err.message)) || '网络请求失败';
      if (err && err.name === 'TypeError' && /failed to fetch/i.test(String(m))) {
        m = '云端不可达（FunctionWeb 可能刚重启 / 跨域被浏览器拦截）：' + m;
      }
      console.warn('[xiuxian] fetch 失败', path, m);
      return { ok: false, message: m };
    });
  }

  // ============================================================
  //  初始化（探测后端 health）
  // ============================================================
  function init() {
    if (readyPromise) return readyPromise;
    if (typeof fetch === 'undefined') {
      console.warn('[xiuxian] 浏览器不支持 fetch → 降级单机');
      return Promise.resolve(getStatus());
    }
    readyPromise = rawCall('/health').then(function (r) {
      if (r && r.ok) {
        enabled = true;
        console.log('[xiuxian] 联机后端已连通 · ' + API_URL +
          ' · 在线用户 ' + (r.users || 0) +
          ' · 排行榜 ' + (r.leaderboard || 0));
      } else {
        console.warn('[xiuxian] 联机后端不可用:', (r && r.message) || '请稍后再试');
        enabled = false;
      }
      return getStatus();
    });
    return readyPromise;
  }

  // ============================================================
  //  账号：注册 / 登录
  // ============================================================
  function register(username, password) {
    return ensureReady().then(function () {
      if (!enabled) return { ok: false, message: '联机后端不可用' };
      return rawCall('/register', { method: 'POST', body: { username: username, password: password } })
        .then(function (r) {
          if (!r.ok) return { ok: false, reason: 'network', message: r.message || '注册失败' };
          setAccountName(username);
          return { ok: true, username: username };
        });
    }).catch(function (e) {
      return { ok: false, reason: 'network', message: '注册失败：' + ((e && e.message) || '网络异常') };
    });
  }

  function login(username, password) {
    return ensureReady().then(function () {
      if (!enabled) return { ok: false, message: '联机后端不可用' };
      return rawCall('/login', { method: 'POST', body: { username: username, password: password } })
        .then(function (r) {
          if (!r.ok) return { ok: false, reason: 'network', message: r.message || '登录失败' };
          setAccountName(username);
          return { ok: true, username: username };
        });
    }).catch(function (e) {
      return { ok: false, reason: 'network', message: '登录失败：' + ((e && e.message) || '网络异常') };
    });
  }

  // ============================================================
  //  云端存档（跨设备同步用，重启可能丢）
  // ============================================================
  function cloudSave(username, json) {
    if (!enabled || !username) return Promise.resolve(false);
    return rawCall('/saveData', { method: 'POST', body: { username: username, saveData: json } })
      .then(function (r) {
        if (!r.ok) console.warn('[xiuxian] 云端存档失败:', r.message);
        return !!r.ok;
      }).catch(function () { return false; });
  }

  function cloudLoad(username) {
    if (!enabled || !username) return Promise.resolve(null);
    return rawCall('/loadData?username=' + encodeURIComponent(username))
      .then(function (r) {
        if (!r.ok || !r.saveData) return null;
        return { saveData: r.saveData, savedAt: Number(r.savedAt || 0) };
      }).catch(function () { return null; });
  }

  // ============================================================
  //  排行榜：上传 + 拉榜
  // ============================================================
  var MIN_UPLOAD_MS = 60 * 1000;
  var lastUploadMeta = null;   // { t: Date.now, sig: String }
  function lastMeta() {
    if (lastUploadMeta) return lastUploadMeta;
    try { lastUploadMeta = { t: parseInt(localStorage.getItem('xiuxian_last_upload_t') || '0', 10) || 0,
                             s: localStorage.getItem('xiuxian_last_upload_sig') || '' }; } catch (e) { lastUploadMeta = { t: 0, s: '' }; }
    return lastUploadMeta;
  }
  function markUploaded(sig) {
    lastUploadMeta = { t: Date.now(), s: sig };
    try { localStorage.setItem('xiuxian_last_upload_t', String(lastUploadMeta.t));
          localStorage.setItem('xiuxian_last_upload_sig', sig); } catch (e) {}
  }

  function upsertRank(state) {
    var payload = {
      username: getAccountName() || getNickname(),
      nickname: getNickname(),
      realmName: (global.REALMS && global.REALMS[state.realmIndex || 0] && global.REALMS[state.realmIndex || 0].name) || '炼气',
      combatPower: Number(state._cachedCombatPower || 0),
      cultivation: Number(state.cultivation || 0),
      daoHeart: Number(state.daoHeart || 0),
      ascensions: Number(state.ascensions || 0)
    };
    return rawCall('/leaderboard/add', { method: 'POST', body: payload })
      .then(function (r) {
        if (!r.ok) console.warn('[xiuxian] 排行榜上传失败:', r.message);
        return !!r.ok;
      }).catch(function () { return false; });
  }

  function upload(state, force) {
    if (!enabled || !getAccountName()) return { ok: false, reason: !enabled ? 'offline' : 'no-account' };
    var now = Date.now();
    var sig = JSON.stringify({
      ri: state.realmIndex || 0,
      cv: Math.floor(state.cultivation || 0),
      cp: Math.floor(state._cachedCombatPower || 0),
      st: Math.floor(state.stones || 0),
      asc: state.ascensions || 0
    });
    var m = lastMeta();
    if (!force && sig === m.s && (now - m.t) < MIN_UPLOAD_MS) return { ok: false, reason: 'throttled' };
    markUploaded(sig);
    upsertRank(state);   // fire-and-forget
    return { ok: true };
  }
  function forceUpload(state) { return upload(state, true); }

  function fetchTop(n) {
    if (!enabled) return Promise.resolve(null);
    n = Math.max(1, Math.min(500, n || 100));
    return rawCall('/leaderboard/top?n=' + n).then(function (r) {
      if (!r.ok || !Array.isArray(r.list)) return null;
      // 后端给的 rank 是稳定序号；同时补 playerId（前端渲染依赖）
      var list = r.list.map(function (d, i) {
        var h = 5381;
        for (var j = 0; j < d.username.length; j++) { h = ((h << 5) + h + d.username.charCodeAt(j)) >>> 0; }
        return {
          rank: i + 1,
          playerId: 'p_' + h.toString(16),
          username: d.username,
          nickname: d.nickname || d.username,
          realmName: d.realmName || '炼气',
          combatPower: Number(d.combatPower || 0),
          cultivation: Number(d.cultivation || 0),
          daoHeart: Number(d.daoHeart || 0),
          ascensions: Number(d.ascensions || 0)
        };
      });
      var meId = getPlayerId();
      var me = null;
      for (var k = 0; k < list.length; k++) { if (list[k].playerId === meId) { me = list[k]; break; } }
      return { list: list, me: me };
    }).catch(function () { return null; });
  }

  function fetchMyRank() {
    if (!enabled || !getAccountName()) return Promise.resolve(null);
    return rawCall('/leaderboard/rank?username=' + encodeURIComponent(getAccountName())).then(function (r) {
      if (!r.ok || r.rank == null) return null;
      return { rank: r.rank, combatPower: Number(r.combatPower || 0) };
    }).catch(function () { return null; });
  }

  // ============================================================
  //  全服播报
  // ============================================================
  function fmt(v) {
    v = Math.floor(Number(v) || 0);
    if (v >= 1e8) return (v / 1e8).toFixed(1) + '亿';
    if (v >= 1e4) return (v / 1e4).toFixed(1) + '万';
    return String(v);
  }

  function publishWorldEvent(state, realmName, eventType) {
    if (!enabled || !getAccountName()) return Promise.resolve(false);
    var type = eventType || 'breakthrough';
    var content;
    if (type === 'ascension') {
      content = '【' + getNickname() + '】飞升成功！第 ' + (state.ascensions || 1) +
        ' 次飞升，战力 ' + fmt(state._cachedCombatPower || 0) + '！';
    } else {
      content = '【' + getNickname() + '】成功突破至【' + (realmName || '未知') + '】境，战力 ' +
        fmt(state._cachedCombatPower || 0) + '！';
    }
    return rawCall('/event', {
      method: 'POST',
      body: {
        username: getAccountName(),
        nickname: getNickname(),
        realmName: realmName || '',
        eventType: type,
        content: content,
        combatPower: Number(state._cachedCombatPower || 0)
      }
    }).then(function (r) {
      if (!r.ok) console.warn('[xiuxian] 播报写入失败:', r.message);
      return !!r.ok;
    }).catch(function () { return false; });
  }

  function fetchWorldEvents(n) {
    if (!enabled) return Promise.resolve(null);
    n = Math.max(1, Math.min(100, n || 20));
    return rawCall('/events?n=' + n).then(function (r) {
      if (!r.ok || !Array.isArray(r.list)) return null;
      return r.list.map(function (d) {
        return {
          content: d.content || '',
          eventType: d.eventType || 'breakthrough',
          nickname: d.nickname || d.username || '',
          realmName: d.realmName || '',
          combatPower: Number(d.combatPower || 0),
          createdAt: Number(d.createdAt || 0)
        };
      });
    }).catch(function () { return null; });
  }

  // ============================================================
  //  昵称（现在 username=道号，固定用道号当昵称）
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
  //  状态 & 全局
  // ============================================================
  function getStatus() {
    var m = lastMeta();
    return {
      enabled: enabled,
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      authMode: authMode,
      playerId: getPlayerId(),
      nickname: getNickname(),
      lastUploadMs: m.t,
      lastUploadAgoSec: m.t ? Math.max(0, Math.floor((Date.now() - m.t) / 1000)) : -1
    };
  }
  function isEnabled() { return enabled; }

  function ensureReady() { return readyPromise || init(); }

  // 暴露到全局
  MOD.init = init;
  MOD.upload = function (state) { return upload(state, false); };
  MOD.forceUpload = forceUpload;
  MOD.fetchTop = fetchTop;
  MOD.fetchMyRank = fetchMyRank;
  MOD.publishWorldEvent = publishWorldEvent;
  MOD.fetchWorldEvents = fetchWorldEvents;
  MOD.cloudSave = cloudSave;
  MOD.cloudLoad = cloudLoad;
  MOD.register = register;
  MOD.login = login;
  MOD.setAccountName = setAccountName;
  MOD.getAccountName = getAccountName;
  MOD.getPlayerId = getPlayerId;
  MOD.getNickname = getNickname;
  MOD.setNickname = setNickname;
  MOD.getStatus = getStatus;
  MOD.isEnabled = isEnabled;

  global.XIUXIAN_ONLINE = MOD;
})(typeof window !== 'undefined' ? window : this);
