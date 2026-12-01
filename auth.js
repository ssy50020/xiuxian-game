/* ============================================================
 * 修仙放置游戏 · 登录 / 注册门禁
 * ------------------------------------------------------------
 * 默认：必须先输入道号 + 暗号才能进入游戏（账号存于 CloudBase Users 集合）
 * 隐藏测试开关：
 *   ① 网址加 ?guest=1  → 直接免登录进入
 *   ② 连续点击标题「修仙问道」7 次 → 显示「免登录测试」按钮
 * ============================================================ */
(function (global) {
  'use strict';

  var AUTH = {};
  var onDone = null;
  var busy = false;
  var LAST_ACCOUNT_KEY = 'xiuxian_last_account';
  var GUEST_KEY = 'xiuxian_guest_mode';

  function $(id) { return document.getElementById(id); }

  function setMsg(text, type) {
    var el = $('authMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'auth-msg' + (type ? ' is-' + type : '');
  }

  function setBusy(b) {
    busy = b;
    var l = $('authLoginBtn'), r = $('authRegisterBtn'), g = $('authGuestBtn');
    if (l) l.disabled = b;
    if (r) r.disabled = b;
    if (g) g.disabled = b;
  }

  function readInputs() {
    var acc = ($('authAccount') && $('authAccount').value || '').trim();
    var pwd = ($('authPassword') && $('authPassword').value || '');
    return { acc: acc, pwd: pwd };
  }

  function validate(acc, pwd) {
    if (!acc) return '请输入道号';
    if (acc.length < 2) return '道号至少 2 个字';
    if (acc.length > 12) return '道号最多 12 个字';
    if (!pwd) return '请输入暗号';
    if (pwd.length < 4) return '暗号至少 4 位';
    if (pwd.length > 32) return '暗号最多 32 位';
    return '';
  }

  function hasOnline() {
    return typeof global.XIUXIAN_ONLINE !== 'undefined';
  }

  // 登录/注册成功 → 淡出遮罩并启动游戏
  function finish(account, mode) {
    if (hasOnline()) {
      try { global.XIUXIAN_ONLINE.setAccountName(account); } catch (e) {}
    }
    if (mode !== 'guest') {
      try { localStorage.setItem(LAST_ACCOUNT_KEY, account); } catch (e) {}
    }
    try { localStorage.setItem(GUEST_KEY, mode === 'guest' ? '1' : '0'); } catch (e) {}

    var overlay = $('authOverlay');
    if (overlay) {
      overlay.classList.add('is-leaving');
      setTimeout(function () { overlay.hidden = true; }, 520);
    }
    document.body.classList.remove('auth-locked');

    if (typeof onDone === 'function') onDone(account, mode);
  }

  function doRegister() {
    if (busy) return;
    var v = readInputs();
    var err = validate(v.acc, v.pwd);
    if (err) { setMsg(err, 'warn'); return; }
    if (!hasOnline()) { setMsg('联机模块未加载，无法注册', 'warn'); return; }

    setBusy(true);
    setMsg('正在上禀仙庭……');
    global.XIUXIAN_ONLINE.init()
      .then(function () { return global.XIUXIAN_ONLINE.register(v.acc, v.pwd); })
      .then(function (res) {
        setBusy(false);
        if (!res || !res.ok) {
          setMsg((res && res.message) || '注册失败，请稍后再试', 'warn');
          return;
        }
        setMsg('道号【' + v.acc + '】已入仙册，正在登入……', 'ok');
        setTimeout(function () { finish(v.acc, 'account'); }, 650);
      })
      .catch(function (e) {
        setBusy(false);
        setMsg('注册失败：' + ((e && e.message) || '网络异常'), 'warn');
      });
  }

  function doLogin() {
    if (busy) return;
    var v = readInputs();
    var err = validate(v.acc, v.pwd);
    if (err) { setMsg(err, 'warn'); return; }
    if (!hasOnline()) { setMsg('联机模块未加载，无法登录', 'warn'); return; }

    setBusy(true);
    setMsg('正在核验道号……');
    global.XIUXIAN_ONLINE.init()
      .then(function () { return global.XIUXIAN_ONLINE.login(v.acc, v.pwd); })
      .then(function (res) {
        setBusy(false);
        if (!res || !res.ok) {
          setMsg((res && res.message) || '道号或暗号有误', 'warn');
          return;
        }
        setMsg('道号核验通过，正在入世……', 'ok');
        setTimeout(function () { finish(v.acc, 'account'); }, 450);
      })
      .catch(function (e) {
        setBusy(false);
        setMsg('登录失败：' + ((e && e.message) || '网络异常'), 'warn');
      });
  }

  function doGuest() {
    if (busy) return;
    var suffix = Math.random().toString(36).slice(2, 6);
    finish('游客' + suffix, 'guest');
  }

  function wire() {
    var loginBtn = $('authLoginBtn');
    var regBtn = $('authRegisterBtn');
    var guestBtn = $('authGuestBtn');
    var pwd = $('authPassword');
    var acc = $('authAccount');
    var title = $('authTitle');

    if (loginBtn) loginBtn.addEventListener('click', doLogin);
    if (regBtn) regBtn.addEventListener('click', doRegister);
    if (guestBtn) guestBtn.addEventListener('click', doGuest);

    if (pwd) {
      pwd.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') doLogin();
      });
    }
    if (acc) {
      acc.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && pwd) pwd.focus();
      });
    }

    // 隐藏开关 ①：连点标题 7 次
    if (title) {
      var clicks = 0;
      title.addEventListener('click', function () {
        if (++clicks >= 7 && guestBtn) {
          guestBtn.hidden = false;
          setMsg('已解锁免登录测试入口', 'ok');
          clicks = 0;
        }
      });
    }

    // 回填上次道号
    try {
      var last = localStorage.getItem(LAST_ACCOUNT_KEY);
      if (last && acc) acc.value = last;
    } catch (e) {}

    // 隐藏开关 ②：?guest=1
    try {
      var q = (location.search || '');
      if (/(^|[?&])guest=1(&|$)/.test(q)) {
        doGuest();
        return;
      }
    } catch (e) {}

    if (pwd) setTimeout(function () { try { pwd.focus(); } catch (e) {} }, 300);
  }

  // 由 main.js 在启动时调用，传入「登录成功后启动游戏」的回调
  AUTH.init = function (callback) {
    onDone = callback;
    wire();
  };

  AUTH.finish = finish;

  global.XIUXIAN_AUTH = AUTH;
})(typeof window !== 'undefined' ? window : this);
