(function () {
  'use strict';

  var SAVE_KEY = 'xiuxian_idle_save_v3';
  var LEGACY_SAVE_KEY_V2 = 'xiuxian_idle_save_v2';
  var LEGACY_SAVE_KEY_V1 = 'xiuxian_idle_save_v1';
  var currentAccount = '';            // 当前登录道号（登录后由 auth.js 传入）
  var lastCloudBackupAt = 0;          // 云端存档备份节流
  function saveKeyForAccount(acc) {
    return acc ? (SAVE_KEY + '::' + acc) : SAVE_KEY;
  }
  function isGuestAccount(acc) {
    return String(acc || '').indexOf('游客') === 0;   // 免登录测试账号不做云端备份
  }
  var CURRENT_SCHEMA = 7;
  var CURRENT_APP_VERSION = '1.2';
  var SAVE_INTERVAL = 10000;
  var TICK_INTERVAL = 1000;
  var MAX_OFFLINE_SECONDS = 8 * 60 * 60;
  var OFFLINE_EFFICIENCY = 0.8;
  var MAX_LOGS = 20;
  var TOAST_DURATION = 3200;

  var CONFIG = (typeof window !== 'undefined' && window.XIANXIA_CONFIG) || {
    eventInterval: { min: 120000, max: 300000 },
    ASCENSION: { unlockRealm: '金丹', cultivationRequired: 5000, soulPointsPerAscension: 20, soulPointsPerTierBonus: 5 },
    EVENTS: [], TECHNIQUES: [], PILLS: [], BEASTS: [], ACHIEVEMENTS: [], TALENTS: []
  };

  var ACTIONS = {
    meditate: { name: '打坐', cultivation: 2, stones: 0 },
    gather:   { name: '采药', cultivation: 0, stones: 1 },
    train:    { name: '历练', cultivation: 1, stones: 0.5 }
  };

  var REALMS = [
    { name: '炼气', required: 100,  rate: 0.9, multiplier: 1 },
    { name: '筑基', required: 500,  rate: 0.7, multiplier: 1.5 },
    { name: '金丹', required: 2000, rate: 0.5, multiplier: 2.2 },
    { name: '元婴', required: null, rate: null, multiplier: 2.2 }
  ];

  // ====== 状态 ======
  var state = {
    cultivation: 0,
    stones: 0,
    realmIndex: 0,
    action: 'meditate',
    // 功法系统
    techniqueId: 'none',
    pillBreakthroughRateBonus: 0,
    pillBreakthroughGuard: false,

    // ====== 神识 & 功法新机制（CURRENT_SCHEMA=7 新增）======
    shenliMax: 10,            // 神识上限（初始 10；镇妖塔/突破/悟道茶 可永久提升）
    ownedTechniques: [],      // 已学会功法 id 数组（永久，飞升保留；洗点清空）
    totalTechniquePaidStones: 0,  // 所有已买功法累计灵石价（洗点返还时用，永久累计）

    // 灵兽与成就
    ownedBeasts: {},
    unlockedAchievements: [],
    maxStonesEver: 0,
    playTimeMs: 0,
    flags: {
      firstBreakthroughDone: false,
      pillPurchased: false,
      ownAnyBeast: false,
      anyBeastMaxed: false,
      techniqueNonBase: false,
      talentOwned: false
    },

    // 道心 / 正邪值（临时，飞升会重置）
    daoHeart: 0,                    // -100 至 +100；正=正道，负=魔道
    unlockedSpecialTechniques: [],  // 特殊功法 id（跨轮回不保留，每次根据 daoHeart 重算解锁）

    // 飞升 / 天赋（跨轮回永久）
    soulPoints: 0,
    ascensionCount: 0,
    unlockedTalents: [],  // talent id 数组

    // 法宝（临时，飞升会清）
    inventory: [],                 // [{ uid, id }]
    equippedTreasures: [],         // 法宝 uid 数组，最多 3 个，顺序 = 装备槽顺序

    // 秘境探索（临时）
    secretExploring: false,
    secretEndsAt: 0,
    secretLastResult: null,        // { time, treasures:[], cultivation, stones }

    // 历练掉落计时（临时）
    trainDropAccumulator: 0,

    // 洞天福地 / 灵田种植（临时，飞升清空）
    // 每块田: { herbId: string|null, plantedAt: number, harvestAt: number }
    gardens: null,        // 启动时根据 CONFIG.GARDEN.slots 初始化

    // 因果轮回
    heavyInjuryUntil: 0,  // 非零表示处于重伤恢复中（时间戳）
    pastDaoHeart: 0,      // 上一世道心（仅飞升后保留，用于转生开局剧情）

    // 丹炉 / 炼器
    materials: {},                    // { materialId: count }，如 { herb_juling: 3, core_t1: 1 }
    craftProficiency: 0,              // 炼器熟练度
    crafting: null,                   // 当前炼制任务 { recipeId, startedAt, endsAt }，null=无

    // 仙缘 / NPC 好感度（跨飞升轮回永久保留）
    // npcs: [{ id, affection, storyDone50, storyDone100, married }]
    npcs: null,                        // 启动时 ensureAffectionArray 初始化
    marriedNpc: null,                  // 当前道侣 id（最多 1 位）
    trainNpcAccumulator: 0,            // 历练触发 NPC 偶遇累计

    // 残卷 / 真相（跨飞升轮回永久保留）
    // fragments: { volume_tian: 2, volume_di: 0, ... }  每卷已收集碎片数量
    fragments: null,                   // 启动时 ensureFragments 初始化
    unlockedVolumes: {},               // { volume_tian: true, ... } 已解锁（读过剧情+获得永久buff）
    endgameChoice: null,               // null | 'submit' | 'rebel_final' | 'rebel_mid'
    rebelMode: false,                  // 是否处于"逆命模式"
    rebelPower: 0,                     // 逆命之力 0~100
    // 永久终局标记（跨所有轮回保留，一旦达成即不可撤销）
    hasTruthSeeker: false,              // "天道之眼"——顺从天道获得
    hasRebelOvercomer: false,           // "逆命者"——逆天飞升获得

    // ====== 永久累计数据（跨飞升轮回保留）======
    signinStreak: 0,           // 当前连续签到天数（跨轮回保留）
    lastSigninDate: null,      // 上次签到日期 yyyy-mm-dd（null = 从未签到）
    totalBattleKills: 0,       // 累计击败妖兽数（镇妖塔 + 秘境战斗）

    lastSaveTs: 0,
    logs: []
  };

  // ====== 配置 → 映射表 ======
  var TECHNIQUE_MAP = {}, PILL_MAP = {}, BEAST_MAP = {}, ACHIEVEMENT_MAP = {}, TALENT_MAP = {}, TREASURE_MAP = {}, SPECIAL_TECHNIQUE_MAP = {}, HERB_MAP = {}, RECIPE_MAP = {}, MATERIAL_MAP = {}, NPC_MAP = {}, NPC_STORY_MAP = {}, FRAGMENT_MAP = {};
  var DAO_HEART_CONFIG = CONFIG.DAO_HEART_CONFIG || { unlockRighteousMin: 80, unlockEvilMax: -80, yieldBonusPerUnit: 0.004, maxAbsDaoHeart: 100 };
  var BREAKTHROUGH_BRANCHES = CONFIG.BREAKTHROUGH_BRANCHES || {};
  var FRAGMENT_DROP_CONFIG = CONFIG.FRAGMENT_DROP || {};
  var ENDGAME_CONFIG = CONFIG.ENDGAME || {};
  var TRIBULATION_CONFIG = CONFIG.TRIBULATION || { durationMs: 10000, initialShield: 100, shieldOnClick: 6, clickCooldownMs: 40, failCultivationPct: 0.30 };

  function rebuildConfigMaps() {
    TECHNIQUE_MAP = {};
    (CONFIG.TECHNIQUES || []).forEach(function (t) { TECHNIQUE_MAP[t.id] = t; });

    PILL_MAP = {};
    (CONFIG.PILLS || []).forEach(function (p) { PILL_MAP[p.id] = p; });

    BEAST_MAP = {};
    (CONFIG.BEASTS || []).forEach(function (b) { BEAST_MAP[b.id] = b; });

    ACHIEVEMENT_MAP = {};
    (CONFIG.ACHIEVEMENTS || []).forEach(function (a) { ACHIEVEMENT_MAP[a.id] = a; });

    TALENT_MAP = {};
    (CONFIG.TALENTS || []).forEach(function (t) { TALENT_MAP[t.id] = t; });

    TREASURE_MAP = {};
    (CONFIG.TREASURES || []).forEach(function (t) { TREASURE_MAP[t.id] = t; });

    SPECIAL_TECHNIQUE_MAP = {};
    (CONFIG.SPECIAL_TECHNIQUES || []).forEach(function (t) { SPECIAL_TECHNIQUE_MAP[t.id] = t; });

    HERB_MAP = {};
    (CONFIG.HERBS || []).forEach(function (h) { HERB_MAP[h.id] = h; });

    RECIPE_MAP = {};
    (CONFIG.RECIPES || []).forEach(function (r) { RECIPE_MAP[r.id] = r; });

    MATERIAL_MAP = {};
    (CONFIG.MATERIALS || []).forEach(function (m) { MATERIAL_MAP[m.id] = m; });

    NPC_MAP = {};
    (CONFIG.NPCS || []).forEach(function (n) { NPC_MAP[n.id] = n; });

    NPC_STORY_MAP = {};
    if (CONFIG.NPC_STORY) {
      for (var sk in CONFIG.NPC_STORY) { NPC_STORY_MAP[sk] = CONFIG.NPC_STORY[sk]; }
    }

    FRAGMENT_MAP = {};
    (CONFIG.FRAGMENTS || []).forEach(function (f) { FRAGMENT_MAP[f.id] = f; });
  }

  // 根据当前道心返回当前可用的功法（基础 + 已解锁特殊）
  function availableTechniques() {
    var list = (CONFIG.TECHNIQUES || []).slice();
    var specials = (CONFIG.SPECIAL_TECHNIQUES || []).filter(function (t) {
      if (t.unlockMin !== undefined) return state.daoHeart >= t.unlockMin;
      if (t.unlockMax !== undefined) return state.daoHeart <= t.unlockMax;
      return false;
    });
    return list.concat(specials);
  }
  function isSpecialTechnique(id) { return !!SPECIAL_TECHNIQUE_MAP[id]; }
  rebuildConfigMaps();

  // ====== 天赋聚合 ======
  // 汇总已解锁天赋的效果，返回 effect 值合并后的对象
  function collectTalentEffects() {
    var out = {
      initialCult: 0,
      initialStones: 0,
      initialRealm: 0,
      yieldCult: 0, yieldStones: 0,
      meditateBoost: 0, gatherBoost: 0,
      trainBoostCult: 0, trainBoostStones: 0,
      breakthroughBonus: 0,
      offlineEffBoost: 0
    };
    var initialRealmSet = false;
    for (var i = 0; i < state.unlockedTalents.length; i++) {
      var t = TALENT_MAP[state.unlockedTalents[i]];
      if (!t || !t.effect) continue;
      var e = t.effect;
      for (var key in e) {
        if (key === 'initialRealm') {
          out.initialRealm = Math.max(out.initialRealm, e[key]);
          initialRealmSet = true;
        } else if (out[key] !== undefined) {
          out[key] += e[key];
        }
      }
    }
    if (!initialRealmSet) out.initialRealm = 0;
    return out;
  }

  // ====== 成就检查函数注册表 ======
  // 不在 config 里存函数，避免 localStorage 序列化失败；
  // config 里存 checkId，这里按 id 找函数并运行
  var CHECKS = {
    'cultivation>=': function (id) {
      var n = Number(id.split('>=')[1]); if (isNaN(n)) return false;
      return state.cultivation >= n;
    },
    'maxStones>=': function (id) {
      var n = Number(id.split('>=')[1]); if (isNaN(n)) return false;
      return state.maxStonesEver >= n;
    },
    'reachRealm:': function (id) {
      var name = id.split(':')[1];
      var current = REALMS[state.realmIndex];
      return current && current.name === name;
    },
    'playMinutes>=': function (id) {
      var n = Number(id.split('>=')[1]); if (isNaN(n)) return false;
      return state.playTimeMs / 60000 >= n;
    },
    'logs>=': function (id) {
      var n = Number(id.split('>=')[1]); if (isNaN(n)) return false;
      return state.logs.length >= n;
    },
    'firstBreakthrough': function () { return state.flags.firstBreakthroughDone; },
    'techniqueSelected': function () { return state.flags.techniqueNonBase; },
    'pillPurchased': function () { return state.flags.pillPurchased; },
    'ownAtLeastOneBeast': function () { return state.flags.ownAnyBeast; },
    'anyBeastFullLevel': function () { return state.flags.anyBeastMaxed; },
    'talentOwned': function () { return state.unlockedTalents.length > 0 || state.flags.talentOwned; },
    'ascension>=': function (id) {
      var n = Number(id.split('>=')[1]); if (isNaN(n)) return false;
      return state.ascensionCount >= n;
    },
    'treasureOwned': function () { return state.inventory.length > 0 || state.flags.treasureOwned; },
    'treasureEquipped>=': function (id) {
      var n = Number(id.split('>=')[1]); if (isNaN(n)) return false;
      return state.equippedTreasures.length >= n;
    },
    'combatPower>=': function (id) {
      var n = Number(id.split('>=')[1]); if (isNaN(n)) return false;
      return computeCombatPower() >= n;
    },
    'secretVisits>=': function (id) {
      var n = Number(id.split('>=')[1]); if (isNaN(n)) return false;
      return state.flags.secretVisits >= n;
    },
    'inventory>=': function (id) {
      var n = Number(id.split('>=')[1]); if (isNaN(n)) return false;
      return state.inventory.length >= n;
    }
  };

  // ====== 工具函数 ======
  var round1 = function (v) { return Math.round(v * 10) / 10; };
  var clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
  var formatNumber = function (v) {
    var r = round1(v);
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  };

  var currentRealm = function () { return REALMS[state.realmIndex] || REALMS[0]; };
  var nextRealm = function ()   { return REALMS[state.realmIndex + 1] || null; };

  var currentTechnique = function () {
    if (!state.techniqueId || state.techniqueId === 'none') return null;
    return TECHNIQUE_MAP[state.techniqueId] || null;
  };

  // ====== 灵兽对行动的加成计算 ======
  // 返回 { meditate: { cultivationMul, stonesMul }, gather: {...}, train: {...} }
  function beastBonuses() {
    var bonuses = {
      meditate: { cultivationMul: 1, stonesMul: 1 },
      gather:   { cultivationMul: 1, stonesMul: 1 },
      train:    { cultivationMul: 1, stonesMul: 1 }
    };
    var ids = Object.keys(state.ownedBeasts);
    for (var i = 0; i < ids.length; i++) {
      var b = BEAST_MAP[ids[i]];
      if (!b) continue;
      var lv = (state.ownedBeasts[ids[i]] && state.ownedBeasts[ids[i]].level) || 1;
      var perLevel = (b.effect && b.effect.perLevel) || 0;
      var adders = b.effect && b.effect.applyTo;
      if (!adders) continue;
      for (var j = 0; j < adders.length; j++) {
        var a = adders[j];
        if (bonuses[a.action]) {
          bonuses[a.action][a.stat === 'cultivation' ? 'cultivationMul' : 'stonesMul'] += perLevel * lv;
        }
      }
    }
    return bonuses;
  }

  function perSecondRates() {
    var action = ACTIONS[state.action] || ACTIONS.meditate;
    var realmMul = currentRealm().multiplier;
    var tech = currentTechnique();
    var techCult = tech ? (tech.cultivationMul || 1) : 1;
    var techStone = tech ? (tech.stonesMul || 1) : 1;
    var bb = beastBonuses()[state.action];
    var cult = action.cultivation * realmMul * techCult * bb.cultivationMul;
    var stones = action.stones * realmMul * techStone * bb.stonesMul;

    // 天赋叠乘（per action type）
    var tfx = collectTalentEffects();
    var actionCultBoost = 1 + (tfx.yieldCult || 0);
    var actionStoneBoost = 1 + (tfx.yieldStones || 0);

    if (state.action === 'meditate')      { actionCultBoost *= 1 + (tfx.meditateBoost || 0); }
    if (state.action === 'gather')        { actionStoneBoost *= 1 + (tfx.gatherBoost || 0); }
    if (state.action === 'train') {
      actionCultBoost  *= 1 + (tfx.trainBoostCult  || 0);
      actionStoneBoost *= 1 + (tfx.trainBoostStones || 0);
    }

    // 法宝 yield 加成
    var tfx2 = treasureBonuses();
    actionCultBoost  *= 1 + (tfx2.yieldCultivation || 0);
    actionStoneBoost *= 1 + (tfx2.yieldStones || 0);

    // 道心加成：正道(正 daoHeart) 历练灵石加成；魔道(负 daoHeart) 打坐修为加成
    var da = clamp(state.daoHeart, -DAO_HEART_CONFIG.maxAbsDaoHeart, DAO_HEART_CONFIG.maxAbsDaoHeart);
    if (da > 0) {
      if (state.action === 'train') actionStoneBoost *= 1 + da * DAO_HEART_CONFIG.yieldBonusPerUnit;
    } else if (da < 0) {
      if (state.action === 'meditate') actionCultBoost *= 1 + (-da) * DAO_HEART_CONFIG.yieldBonusPerUnit;
    }

    // 道侣加成
    var sp = spouseBonuses();
    if (state.action === 'meditate')      { actionCultBoost *= sp.meditateMul; }
    if (state.action === 'train') {
      actionCultBoost  *= sp.trainCultMul;
      actionStoneBoost *= sp.trainStoneMul;
    }

    // 残卷 + 逆命 + 永久终局 buff
    var fb = fragmentBonuses();
    actionCultBoost *= fb.cultMul;
    if (state.action === 'meditate')      { actionCultBoost *= fb.meditateMul; }
    if (state.action === 'train') {
      actionCultBoost  *= fb.trainCultMul;
      actionStoneBoost *= fb.trainStoneMul;
    }

    // 宗门加成：职位挂机倍率 + 宗门功法残页
    if (state.sectId) {
      var rankMul = 1.0;
      var currentRank = SECT_RANKS[0];
      for (var rk = SECT_RANKS.length - 1; rk >= 0; rk--) {
        if (state.sectContrib >= SECT_RANKS[rk].need) { currentRank = SECT_RANKS[rk]; break; }
      }
      rankMul = currentRank.cultMul || 1.0;
      actionCultBoost *= rankMul;
      if (state.hasTechniqueVirtuous) {
        actionCultBoost *= 1.08;
        actionStoneBoost *= 1.05;
      }
      if (state.hasTechniqueEvil && state.action === 'meditate') {
        actionCultBoost *= 1.15;
      }
    }

    return {
      cultivation: round1(cult * actionCultBoost),
      stones:      round1(stones * actionStoneBoost)
    };
  }

  // ====== 法宝聚合 ======
  // 汇总已装备法宝的 yield / combat 加成
  function treasureBonuses() {
    var out = { yieldCultivation: 0, yieldStones: 0, combat: 0 };
    var uid;
    for (var i = 0; i < state.equippedTreasures.length; i++) {
      uid = state.equippedTreasures[i];
      var inst = findTreasureByUid(uid);
      if (!inst) continue;
      var def = TREASURE_MAP[inst.id];
      if (!def || !def.effect) continue;
      if (typeof def.effect.yieldCultivation === 'number') out.yieldCultivation += def.effect.yieldCultivation;
      if (typeof def.effect.yieldStones === 'number')     out.yieldStones += def.effect.yieldStones;
      if (typeof def.effect.combat === 'number')          out.combat += def.effect.combat;
    }
    // 仙魂点也转化为部分战力（每 50 仙魂 +5）
    out.combat += Math.floor(state.soulPoints / 50) * 5;
    // 飞升次数也转化战力
    out.combat += state.ascensionCount * 3;
    return out;
  }
  function computeCombatPower() {
    var tb = treasureBonuses();
    var base = tb.combat;
    // 境界加成：每境 ×30 基础战力
    base += state.realmIndex * 30;
    // 仙魂点 / 2 + 飞升次数 × 5
    base += Math.floor(state.soulPoints / 2) + state.ascensionCount * 5;
    // 残卷 + 逆命 + 永久终局 combat bonus
    var fb = fragmentBonuses();
    base = Math.round(base * (1 + (fb.combatBonus || 0)));
    return Math.max(1, base);
  }
  function findTreasureByUid(uid) {
    if (!uid) return null;
    for (var i = 0; i < state.inventory.length; i++) {
      if (state.inventory[i].uid === uid) return state.inventory[i];
    }
    return null;
  }
  function inventoryHasTreasure(uid) { return !!findTreasureByUid(uid); }

  function effectiveOfflineEfficiency() {
    var tfx = collectTalentEffects();
    return round1(OFFLINE_EFFICIENCY * (1 + (tfx.offlineEffBoost || 0)));
  }

  // 道侣加成聚合（当前仅一位）
  function spouseBonuses() {
    var out = { breakthroughBonus: 0, meditateMul: 1, trainCultMul: 1, trainStoneMul: 1 };
    if (!state.marriedNpc) return out;
    var def = NPC_MAP[state.marriedNpc];
    if (!def || !def.buff) return out;
    var b = def.buff;
    if (b.kind === 'breakthroughBonus') out.breakthroughBonus = b.value || 0;
    else if (b.kind === 'meditateMul') out.meditateMul = 1 + (b.value || 0);
    else if (b.kind === 'trainMul') {
      // 历练 buff 同时影响修为 & 灵石（trainCultMul 为主，灵石稍低一档）
      out.trainCultMul = 1 + (b.value || 0);
      // 师尊 buff 单字段；妖女单字段；师妹 buff 同时修+灵石——约定 value 默认只加修为，再根据 NPC id 附加灵石
      if (state.marriedNpc === 'npc_sister') out.trainStoneMul = 1 + 0.15;
    }
    return out;
  }

  // 残卷 + 逆命 + 永久终局 buff 聚合
  function fragmentBonuses() {
    var out = {
      cultMul: 1, meditateMul: 1, trainCultMul: 1, trainStoneMul: 1,
      breakthroughBonus: 0, combatBonus: 0,
      offlineEffBoost: 0, rebelAllMul: 1
    };
    // 四卷已解锁的永久 buff（跨所有轮回永久生效）
    if (Array.isArray(CONFIG.FRAGMENTS)) {
      for (var i = 0; i < CONFIG.FRAGMENTS.length; i++) {
        var f = CONFIG.FRAGMENTS[i];
        if (!state.unlockedVolumes[f.id]) continue;
        var b = f.buff;
        if (!b) continue;
        if (b.kind === 'cultMul')        out.cultMul *= (1 + (b.value || 0));
        else if (b.kind === 'meditateMul')       out.meditateMul *= (1 + (b.value || 0));
        else if (b.kind === 'breakthroughBonus') out.breakthroughBonus += (b.value || 0);
        else if (b.kind === 'combatBonus')       out.combatBonus += (b.value || 0);
      }
    }
    // 逆命模式 buff（临时，飞升重置 rebelMode → 退出）
    if (state.rebelMode && ENDGAME_CONFIG.rebel) {
      var rb = ENDGAME_CONFIG.rebel.buffs || {};
      // rebel buff 用加法方式叠乘到现有 multiplier（简化）
      out.meditateMul *= rb.meditateMul || 1;
      out.trainCultMul *= rb.trainCultMul || 1;
      out.trainStoneMul *= rb.trainStoneMul || 1;
      out.combatBonus += (rb.combatBonus || 0);
      // 逆命模式 → 突破必定成功（用极大值占位，getEffectiveBreakthroughRate 内处理）
      out.rebelAllMul = 1;
    }
    // 永久终局标记（跨所有轮回）
    if (state.hasRebelOvercomer) {
      // "逆命者"：所有挂机速率 +25%，突破必定成功（rebel breakthroughBonus 用 10 兜底）
      out.cultMul *= 1.25;
      out.meditateMul *= 1.25;
      out.trainCultMul *= 1.25;
      out.trainStoneMul *= 1.25;
      out.breakthroughBonus += 10;
    }
    return out;
  }

  // 突破有效成功率（含天赋 + 丹药 + 道侣 + 残卷 + 逆命）
  function getEffectiveBreakthroughRate() {
    var realm = currentRealm();
    var tfx = collectTalentEffects();
    var sp = spouseBonuses();
    var fb = fragmentBonuses();
    var baseRate = (typeof realm.rate === 'number') ? realm.rate : 0;
    var rate = baseRate
      + (tfx.breakthroughBonus || 0)
      + state.pillBreakthroughRateBonus
      + (sp.breakthroughBonus || 0)
      + (fb.breakthroughBonus || 0);
    // 逆命模式 / 逆命者 永久标记：突破必定成功（封顶 1）
    if (state.rebelMode || state.hasRebelOvercomer) rate = 1;
    return Math.min(1, Math.max(0, rate));
  }

  // ====== DOM 引用 ======
  var els = {
    cultivation: document.getElementById('cultivation'),
    stones: document.getElementById('stones'),
    realm: document.getElementById('realm'),
    topCultBarFill: document.getElementById('topCultBarFill'),
    actionGrid: document.getElementById('actionGrid'),
    techniqueGrid: document.getElementById('techniqueGrid'),
    shenliUsed: document.getElementById('shenliUsed'),
    shenliMax: document.getElementById('shenliMax'),
    ownedTechniqueCount: document.getElementById('ownedTechniqueCount'),
    washTechniquesBtn: document.getElementById('washTechniquesBtn'),
    shopGrid: document.getElementById('shopGrid'),
    breakthroughBuffs: document.getElementById('breakthroughBuffs'),
    breakthroughPath: document.getElementById('breakthroughPath'),
    rateTag: document.getElementById('rateTag'),
    breakthroughHint: document.getElementById('breakthroughHint'),
    breakthroughBtn: document.getElementById('breakthroughBtn'),
    bottomNav: document.querySelector('.bottom-nav'),

    modal: document.getElementById('breakthroughModal'),
    modalIcon: document.getElementById('modalIcon'),
    modalTitle: document.getElementById('modalTitle'),
    modalText: document.getElementById('modalText'),
    modalClose: document.getElementById('modalClose'),

    offlineModal: document.getElementById('offlineModal'),
    offlineText: document.getElementById('offlineText'),
    offlineClaim: document.getElementById('offlineClaim'),

    eventModal: document.getElementById('eventModal'),
    eventText: document.getElementById('eventText'),
    eventChoices: document.getElementById('eventChoices'),

    logList: document.getElementById('logList'),

    // 新增
    beastList: document.getElementById('beastList'),
    achList: document.getElementById('achList'),
    achBadge: document.getElementById('achBadge'),
    achCount: document.getElementById('achCount'),
    achTotal: document.getElementById('achTotal'),
    toastStack: document.getElementById('toastStack'),

    // 飞升 / 天赋
    soulBadge: document.getElementById('soulBadge'),
    soulCount: document.getElementById('soulCount'),
    soulHint: document.getElementById('soulHint'),
    ascensionCountTag: document.getElementById('ascensionCountTag'),
    ascensionBtn: document.getElementById('ascensionBtn'),
    talentList: document.getElementById('talentList'),
    ascensionModal: document.getElementById('ascensionModal'),
    ascensionSouls: document.getElementById('ascensionSouls'),
    ascensionCountLabel: document.getElementById('ascensionCountLabel'),
    ascensionInitialRealm: document.getElementById('ascensionInitialRealm'),
    ascensionInitialCult: document.getElementById('ascensionInitialCult'),
    ascensionInitialStones: document.getElementById('ascensionInitialStones'),
    ascensionConfirm: document.getElementById('ascensionConfirm'),
    ascensionClose: document.getElementById('ascensionClose'),

    // 法宝 / 秘境
    combatPower: document.getElementById('combatPower'),
    daoHeart: document.getElementById('daoHeart'),
    daoPolarity: document.getElementById('daoPolarity'),
    equipCountTag: document.getElementById('equipCountTag'),
    equipSlots: document.getElementById('equipSlots'),
    treasureList: document.getElementById('treasureList'),
    invCount: document.getElementById('invCount'),
    invMax: document.getElementById('invMax'),
    treasureCombatPower: document.getElementById('treasureCombatPower'),
    secretCost: document.getElementById('secretCost'),
    secretDuration: document.getElementById('secretDuration'),
    secretProgressFill: document.getElementById('secretProgressFill'),
    secretProgressLabel: document.getElementById('secretProgressLabel'),
    secretBtn: document.getElementById('secretBtn'),
    secretLast: document.getElementById('secretLast'),

    // 主线剧情
    storyModal: document.getElementById('storyModal'),
    storyTitle: document.getElementById('storyTitle'),
    storyBody: document.getElementById('storyBody'),
    storyContinue: document.getElementById('storyContinue'),
    storyCloseX: document.getElementById('storyCloseX'),

    // 战斗
    battleModal: document.getElementById('battleModal'),
    battleIcon: document.getElementById('battleIcon'),
    battleTitle: document.getElementById('battleTitle'),
    battleYouPower: document.getElementById('battleYouPower'),
    battleMonName: document.getElementById('battleMonName'),
    battleMonTier: document.getElementById('battleMonTier'),
    battleMonPower: document.getElementById('battleMonPower'),
    battleLog: document.getElementById('battleLog'),
    battleClose: document.getElementById('battleClose'),

    // 福地 / 灵田
    gardenGrid: document.getElementById('gardenGrid'),
    gardenModal: document.getElementById('gardenModal'),
    gardenHerbList: document.getElementById('gardenHerbList'),
    gardenCancel: document.getElementById('gardenCancel'),
    gardenModalTitle: document.getElementById('gardenModalTitle'),

    // 丹炉 / 炼器
    craftProfVal: document.getElementById('craftProfVal'),
    craftProfFill: document.getElementById('craftProfFill'),
    craftMaxRate: document.getElementById('craftMaxRate'),
    craftActive: document.getElementById('craftActive'),
    craftActiveName: document.getElementById('craftActiveName'),
    craftActiveRemain: document.getElementById('craftActiveRemain'),
    craftProgressFill: document.getElementById('craftProgressFill'),
    materialGrid: document.getElementById('materialGrid'),
    recipeList: document.getElementById('recipeList'),

    // 仙缘 / NPC
    npcList: document.getElementById('npcList'),
    npcModal: document.getElementById('npcModal'),
    npcModalHead: document.getElementById('npcModalHead'),
    npcModalText: document.getElementById('npcModalText'),
    npcModalAffection: document.getElementById('npcModalAffection'),
    npcModalActions: document.getElementById('npcModalActions'),
    spouseBanner: document.getElementById('spouseBanner'),

    // 真相 / 残卷
    volumeList: document.getElementById('volumeList'),
    endgameFlagBanner: document.getElementById('endgameFlagBanner'),
    rebelPanel: document.getElementById('rebelPanel'),
    rebelPowerFill: document.getElementById('rebelPowerFill'),
    rebelPowerVal: document.getElementById('rebelPowerVal'),
    volumeModal: document.getElementById('volumeModal'),
    volStoryEmoji: document.getElementById('volStoryEmoji'),
    volStoryTitle: document.getElementById('volStoryTitle'),
    volStoryBody: document.getElementById('volStoryBody'),
    volStoryBuff: document.getElementById('volStoryBuff'),
    volStoryClose: document.getElementById('volStoryClose'),

    // 飞升 终局选项
    ascEndgameChoice: document.getElementById('ascEndgameChoice'),
    ascTextNormal: document.getElementById('ascTextNormal'),
    ascActionsNormal: document.getElementById('ascActionsNormal'),
    ascActionsEndgame: document.getElementById('ascActionsEndgame'),
    ascActionsRebelFinal: document.getElementById('ascActionsRebelFinal'),
    ascensionClose2: document.getElementById('ascensionClose2'),
    ascensionSubmit: document.getElementById('ascensionSubmit'),
    ascensionRebel: document.getElementById('ascensionRebel'),
    ascensionRebelFinal: document.getElementById('ascensionRebelFinal'),

    // 天劫小游戏
    tribulationModal: document.getElementById('tribulationModal'),
    tribulationSky: document.getElementById('tribulationSky'),
    tribCountdown: document.getElementById('tribCountdown'),
    tribTargetRealm: document.getElementById('tribTargetRealm'),
    tribHint: document.getElementById('tribHint'),
    tribShieldFill: document.getElementById('tribShieldFill'),
    tribShieldText: document.getElementById('tribShieldText'),
    tribChargeBtn: document.getElementById('tribChargeBtn'),
    tribGuardTag: document.getElementById('tribGuardTag'),
    tribResult: document.getElementById('tribResult'),
    tribResultIcon: document.getElementById('tribResultIcon'),
    tribResultText: document.getElementById('tribResultText'),

    // 宗门系统
    sectJoinCard: document.getElementById('sectJoinCard'),
    sectJoinGrid: document.getElementById('sectJoinGrid'),
    sectJoinedCard: document.getElementById('sectJoinedCard'),
    sectEmoji: document.getElementById('sectEmoji'),
    sectName: document.getElementById('sectName'),
    sectTagline: document.getElementById('sectTagline'),
    sectRankBadge: document.getElementById('sectRankBadge'),
    sectContribTotal: document.getElementById('sectContribTotal'),
    sectContribAvail: document.getElementById('sectContribAvail'),
    sectRankFill: document.getElementById('sectRankFill'),
    sectRankText: document.getElementById('sectRankText'),
    sectTaskCard: document.getElementById('sectTaskCard'),
    sectDailyRefreshHint: document.getElementById('sectDailyRefreshHint'),
    sectTaskList: document.getElementById('sectTaskList'),
    sectShopCard: document.getElementById('sectShopCard'),
    sectShopGrid: document.getElementById('sectShopGrid'),

    // 镇妖塔
    towerEntry: document.getElementById('towerEntry'),
    towerEntrySub: document.getElementById('towerEntrySub'),
    towerModal: document.getElementById('towerModal'),
    towerMyPower: document.getElementById('towerMyPower'),
    towerClearedCount: document.getElementById('towerClearedCount'),
    towerSweepBtn: document.getElementById('towerSweepBtn'),
    towerNextFloor: document.getElementById('towerNextFloor'),
    towerMonsterEmoji: document.getElementById('towerMonsterEmoji'),
    towerMonsterName: document.getElementById('towerMonsterName'),
    towerMonsterPower: document.getElementById('towerMonsterPower'),
    towerFloorGrid: document.getElementById('towerFloorGrid'),
    towerChallengeBtn: document.getElementById('towerChallengeBtn'),
    towerResult: document.getElementById('towerResult'),
    towerClose: document.getElementById('towerClose'),

    // 法宝强化/洗练
    refineModal: document.getElementById('refineModal'),
    refineClose: document.getElementById('refineClose'),
    refineTreasureList: document.getElementById('refineTreasureList'),
    refineDetail: document.getElementById('refineDetail'),
    refineEntryList: document.getElementById('refineEntryList'),
    refineGradeText: document.getElementById('refineGradeText'),
    refineGradeFill: document.getElementById('refineGradeFill'),
    refineCurCombat: document.getElementById('refineCurCombat'),
    refineNextCombat: document.getElementById('refineNextCombat'),
    refineSuccessRate: document.getElementById('refineSuccessRate'),
    refineStonesCost: document.getElementById('refineStonesCost'),
    refineReinforceCost: document.getElementById('refineReinforceCost'),
    refineDropRow: document.getElementById('refineDropRow'),
    refineGuardCost: document.getElementById('refineGuardCost'),
    refineUseGuardTalisman: document.getElementById('refineUseGuardTalisman'),
    refineBtn: document.getElementById('refineBtn'),
    washBtn: document.getElementById('washBtn'),
    refineResultRow: document.getElementById('refineResultRow'),
    refineEntryQColor: null,  // stub

    // 因果轮回：重伤 / 结局 / 转生
    injuryBanner: document.getElementById('injuryBanner'),
    injuryTime: document.getElementById('injuryTime'),
    injuryFill: document.getElementById('injuryFill'),
    endingModal: document.getElementById('endingModal'),
    endingTitle: document.getElementById('endingTitle'),
    endingStory: document.getElementById('endingStory'),
    endingContinue: document.getElementById('endingContinue'),
    rebirthModal: document.getElementById('rebirthModal'),
    rebirthTitle: document.getElementById('rebirthTitle'),
    rebirthIdentity: document.getElementById('rebirthIdentity'),
    rebirthStory: document.getElementById('rebirthStory'),
    rebirthContinue: document.getElementById('rebirthContinue'),

    // ====== 新增：每日签到 ======
    signinModal: document.getElementById('signinModal'),
    signinStreakVal: document.getElementById('signinStreakVal'),
    signinWeekGrid: document.getElementById('signinWeekGrid'),
    signinStones: document.getElementById('signinStones'),
    signinTickets: document.getElementById('signinTickets'),
    signinClaimBtn: document.getElementById('signinClaimBtn'),
    signinCloseBtn: document.getElementById('signinCloseBtn'),

    // ====== 新增：数据概览 ======
    overviewBtn: document.getElementById('overviewBtn'),
    overviewModal: document.getElementById('overviewModal'),
    overviewPower: document.getElementById('overviewPower'),
    overviewRealm: document.getElementById('overviewRealm'),
    overviewDao: document.getElementById('overviewDao'),
    overviewPlaytime: document.getElementById('overviewPlaytime'),
    overviewKills: document.getElementById('overviewKills'),
    overviewAscensions: document.getElementById('overviewAscensions'),
    overviewTower: document.getElementById('overviewTower'),
    overviewFragments: document.getElementById('overviewFragments'),
    overviewClose: document.getElementById('overviewClose'),

    // ====== 新增：排行榜 / 全服播报 ======
    leaderboardBtn: document.getElementById('leaderboardBtn'),
    leaderboardModal: document.getElementById('leaderboardModal'),
    leaderboardClose: document.getElementById('leaderboardClose'),
    leaderboardStatus: document.getElementById('leaderboardStatus'),
    leaderboardNickInput: document.getElementById('leaderboardNickInput'),
    leaderboardSaveNick: document.getElementById('leaderboardSaveNick'),
    leaderboardRefresh: document.getElementById('leaderboardRefresh'),
    leaderboardSwitch: document.getElementById('leaderboardSwitch'),
    leaderboardMine: document.getElementById('leaderboardMine'),
    leaderboardList: document.getElementById('leaderboardList'),
    leaderboardTabs: document.getElementById('leaderboardTabs'),
    leaderboardRankBar: document.getElementById('leaderboardRankBar'),
    leaderboardWorldList: document.getElementById('leaderboardWorldList'),
    worldTicker: document.getElementById('worldTicker'),
    worldTickerText: document.getElementById('worldTickerText'),

    // ====== 新增：镇妖塔 page + 机缘入口 ======
    towerPageSub: document.getElementById('towerPageSub'),
    towerPageEnter: document.getElementById('towerPageEnter'),
    sectFateEntry: document.getElementById('sectFateEntry')
  };

  // 剧情配置
  var STORY = (CONFIG && CONFIG.STORY) || null;
  var typingTimerId = null;
  var typingText = '';
  var typingIndex = 0;
  var typingOnClose = null;   // 打字关闭后回调（用于衔接突破成功弹窗）
  var typingMandatory = false; // 开场/突破剧情 = 必须点继续；其他 = 可点遮罩或 X 关闭

  // ====== Web Audio API 打字音效 ======
  var audioCtx = null;
  function ensureAudioCtx() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch (e) { audioCtx = null; }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      try { audioCtx.resume(); } catch (e) {}
    }
    return audioCtx;
  }
  function playTypingTick() {
    var ac = CONFIG.AUDIO;
    if (!ac || !ac.enableTyping) return;
    var ctx = ensureAudioCtx();
    if (!ctx) return;
    try {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = ac.typingFreq || 520;
      var v = ac.volume !== undefined ? ac.volume : 0.07;
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(v, ctx.currentTime + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (ac.typingMs || 18) / 1000);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + (ac.typingMs || 18) / 1000 + 0.02);
    } catch (e) { /* 静默失败 */ }
  }

  // ====== 数字滚动动画 ======
  var displayedCultivation = 0;
  var displayedStones = 0;
  var cultivationRolling = false;
  var stonesRolling = false;
  function rollNumber(current, target, durationMs, el, spikingClass, setRollingFlagFn) {
    if (!el) return;
    if (target === current) { el.textContent = formatNumber(target); return; }
    setRollingFlagFn(true);
    var start = performance.now();
    var startVal = current;
    function step(now) {
      var t = Math.min(1, (now - start) / durationMs);
      var eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
      var val = startVal + (target - startVal) * eased;
      el.textContent = formatNumber(Math.round(val * 10) / 10);
      if (t >= 1) {
        el.textContent = formatNumber(target);
        setRollingFlagFn(false);
      } else {
        requestAnimationFrame(step);
      }
    }
    el.classList.add(spikingClass || 'stat-value--spiking');
    setTimeout(function () { el.classList.remove('stat-value--spiking'); }, durationMs + 40);
    requestAnimationFrame(step);
  }

  // ====== 日志 ======
  function addLog(text, kind) {
    if (!text) return;
    if (kind !== 'good' && kind !== 'bad') kind = 'neutral';
    state.logs.push({ t: Date.now(), text: text, kind: kind });
    if (state.logs.length > MAX_LOGS) state.logs.splice(0, state.logs.length - MAX_LOGS);
    renderLogs();
  }

  function formatLogTime(ts) {
    var d = new Date(ts);
    return String(d.getHours()).padStart(2, '0') + ':' +
           String(d.getMinutes()).padStart(2, '0') + ':' +
           String(d.getSeconds()).padStart(2, '0');
  }

  function renderLogs() {
    if (!els.logList) return;
    els.logList.innerHTML = '';
    var frag = document.createDocumentFragment();
    for (var i = state.logs.length - 1; i >= 0; i--) {
      var entry = state.logs[i];
      var li = document.createElement('li');
      li.className = 'log-item is-' + (entry.kind || 'neutral');
      var time = document.createElement('span');
      time.className = 'log-time';
      time.textContent = formatLogTime(entry.t);
      var body = document.createElement('span');
      body.className = 'log-text';
      body.textContent = entry.text;
      li.appendChild(time);
      li.appendChild(body);
      frag.appendChild(li);
    }
    els.logList.appendChild(frag);
  }

  // ====== Toast 系统（不阻挡操作） ======
  var _toastTimers = [];
  function showToast(title, text, iconHtml) {
    if (!els.toastStack) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML =
      '<div class="toast-icon">' + (iconHtml || '✦') + '</div>' +
      '<div class="toast-body">' +
        '<div class="toast-title"></div>' +
        '<div class="toast-text"></div>' +
      '</div>';
    el.querySelector('.toast-title').textContent = title || '成就达成';
    el.querySelector('.toast-text').textContent = text || '';
    els.toastStack.appendChild(el);
    var t = setTimeout(function () {
      el.classList.add('is-leaving');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 280);
    }, TOAST_DURATION);
    _toastTimers.push(t);
  }

  // ====== 成就检查 ======
  function unlockAchievement(achId) {
    if (state.unlockedAchievements.indexOf(achId) >= 0) return;
    var ach = ACHIEVEMENT_MAP[achId];
    if (!ach) return;
    state.unlockedAchievements.push(achId);

    // 发奖励
    var rewardText = [];
    if (ach.reward && typeof ach.reward.stones === 'number' && ach.reward.stones > 0) {
      state.stones = round1(state.stones + ach.reward.stones);
      rewardText.push('灵石 +' + ach.reward.stones);
    }
    if (ach.reward && ach.reward.title) {
      rewardText.push('称号「' + ach.reward.title + '」');
    }

    // Toast
    showToast('✦ ' + ach.name + ' ✦', ach.desc + ' · 奖励：' + (rewardText.join('，') || '无'), '✦');

    // 日志
    addLog('成就达成：' + ach.name + '（' + ach.desc + '）' +
      (rewardText.length ? '，获得 ' + rewardText.join('，') : ''), 'good');

    renderAchievements();
    render();
    save();
  }

  function checkAllAchievements() {
    var all = CONFIG.ACHIEVEMENTS || [];
    for (var i = 0; i < all.length; i++) {
      var a = all[i];
      if (state.unlockedAchievements.indexOf(a.id) >= 0) continue;
      var fn = null, key = '';
      // 支持前缀：'xxx>=', 'xxx:', 或完整 id
      for (var prefix in CHECKS) {
        if (a.checkId.indexOf(prefix) === 0) { fn = CHECKS[prefix]; key = a.checkId; break; }
      }
      if (!fn) { fn = CHECKS[a.checkId]; key = a.checkId; }
      if (!fn) continue;
      var ok = fn(key);
      if (ok) unlockAchievement(a.id);
    }
  }

  // ====== 灵兽购买/喂食 ======
  function buyBeast(beastId) {
    var b = BEAST_MAP[beastId]; if (!b) return;
    if (state.ownedBeasts[beastId]) return;
    if (state.stones < b.price) return;
    state.stones = round1(state.stones - b.price);
    state.ownedBeasts[beastId] = { level: 1 };
    state.flags.ownAnyBeast = true;
    addLog('购入 ' + b.emoji + b.name + '，自动上阵', 'good');
    render(); save();
  }

  function feedBeast(beastId) {
    var b = BEAST_MAP[beastId]; if (!b) return;
    var owned = state.ownedBeasts[beastId]; if (!owned) return;
    if (owned.level >= b.maxLevel) return;
    if (state.stones < b.feedStones) return;
    state.stones = round1(state.stones - b.feedStones);
    owned.level += 1;
    addLog('喂食 ' + b.emoji + b.name + '，升至 Lv' + owned.level, 'good');
    if (owned.level >= b.maxLevel) state.flags.anyBeastMaxed = true;
    render(); save();
  }

  // ====== 灵兽 UI 渲染 ======
  function renderBeasts() {
    if (!els.beastList) return;
    els.beastList.innerHTML = '';
    var beasts = CONFIG.BEASTS || [];
    if (!beasts.length) return;
    var frag = document.createDocumentFragment();

    for (var i = 0; i < beasts.length; i++) {
      var b = beasts[i];
      var owned = state.ownedBeasts[b.id];
      var isOwned = !!owned;
      var isMaxed = isOwned && owned.level >= b.maxLevel;

      var card = document.createElement('div');
      card.className = 'beast-card' + (isOwned ? ' is-owned' : '');

      card.innerHTML =
        '<div class="beast-emoji">' + b.emoji + '</div>' +
        '<div class="beast-name">' + b.name + '</div>' +
        '<div class="beast-level">' +
          (isOwned ? 'Lv' + owned.level + (isMaxed ? ' 已满级' : ' / ' + b.maxLevel) : '尚未入手') +
        '</div>' +
        '<div class="beast-effect">' + b.desc + '</div>' +
        '<div class="beast-effect">' +
          (b.effect && b.effect.applyTo && b.effect.applyTo.length
            ? b.effect.applyTo.map(function (a) {
                var actName = ACTIONS[a.action] ? ACTIONS[a.action].name : a.action;
                var statName = a.stat === 'cultivation' ? '修为' : '灵石';
                var plus = ((b.effect.perLevel * 100) * (isOwned ? owned.level : 1)).toFixed(0);
                return actName + ' ' + statName + ' +' + plus + '%';
              }).join(' · ')
            : '无'
          ) +
        '</div>';

      if (!isOwned) {
        var buyBtn = document.createElement('button');
        buyBtn.type = 'button';
        buyBtn.className = 'beast-action';
        buyBtn.textContent = '购入 ' + b.price + '灵石';
        buyBtn.disabled = state.stones < b.price;
        buyBtn.setAttribute('data-buy', b.id);
        card.appendChild(buyBtn);
      } else if (!isMaxed) {
        var feedBtn = document.createElement('button');
        feedBtn.type = 'button';
        feedBtn.className = 'beast-action beast-feed-btn';
        feedBtn.textContent = '喂食 ' + b.feedStones + '灵石';
        feedBtn.disabled = state.stones < b.feedStones;
        feedBtn.setAttribute('data-feed', b.id);
        card.appendChild(feedBtn);
      } else {
        var maxTag = document.createElement('div');
        maxTag.style.cssText = 'font-size:10px;color:#4F6B58;font-weight:700;letter-spacing:1px;';
        maxTag.textContent = '✦ 通灵 ✦';
        card.appendChild(maxTag);
      }

      frag.appendChild(card);
    }

    els.beastList.appendChild(frag);
  }

  // ====== 成就 UI 渲染 ======
  function renderAchievements() {
    if (!els.achList) return;
    var all = CONFIG.ACHIEVEMENTS || [];
    els.achList.innerHTML = '';
    var doneCount = 0;

    if (els.achTotal) els.achTotal.textContent = String(all.length);
    if (els.achBadge) els.achBadge.textContent = '0';

    var frag = document.createDocumentFragment();
    for (var i = 0; i < all.length; i++) {
      var a = all[i];
      var unlocked = state.unlockedAchievements.indexOf(a.id) >= 0;
      if (unlocked) doneCount++;

      var li = document.createElement('li');
      li.className = 'ach-item' + (unlocked ? ' is-done' : '');
      var rewardText = [];
      if (a.reward && a.reward.stones) rewardText.push('+' + a.reward.stones + '灵石');
      if (a.reward && a.reward.title) rewardText.push('称号');
      li.innerHTML =
        '<div class="ach-icon">' + (unlocked ? '✓' : '·') + '</div>' +
        '<div class="ach-body">' +
          '<div class="ach-name"></div>' +
          '<div class="ach-desc"></div>' +
        '</div>' +
        '<div class="ach-reward">' + (rewardText.length ? rewardText.join('\n') : '—') + '</div>';
      li.querySelector('.ach-name').textContent = a.name;
      li.querySelector('.ach-desc').textContent = a.desc;
      frag.appendChild(li);
    }
    els.achList.appendChild(frag);
    if (els.achCount) els.achCount.textContent = String(doneCount);
    if (els.achBadge) els.achBadge.textContent = String(doneCount);
  }

  // ====== 功法渲染（含动态特殊功法）======
  function renderTechniques() {
    // 神识条
    if (els.shenliUsed) els.shenliUsed.textContent = shenliUsed();
    if (els.shenliMax) els.shenliMax.textContent = state.shenliMax;
    if (els.ownedTechniqueCount) els.ownedTechniqueCount.textContent = (state.ownedTechniques || []).length;

    if (!els.techniqueGrid) return;
    var html = '';
    // "无"始终在
    html += '<button class="technique-btn' + (state.techniqueId === 'none' ? ' is-active' : '') + '" type="button" data-action="equip" data-tech="none">' +
      '<span class="technique-name">无</span><span class="technique-gain">基础 · 不占神识</span></button>';

    var list = CONFIG.TECHNIQUES || [];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      var owned = state.ownedTechniques.indexOf(t.id) !== -1;
      var active = state.techniqueId === t.id;
      html += '<button class="technique-btn' + (active ? ' is-active' : '') + (owned ? ' is-owned' : '') + '" type="button" data-action="' + (owned ? 'equip' : 'buy') + '" data-tech="' + t.id + '">' +
        '<span class="technique-name">' + t.name + '</span>' +
        '<span class="technique-gain">修为 ×' + t.cultivationMul + ' · 灵石 ×' + t.stonesMul + '</span>' +
        '<span class="technique-cost">🧠 ' + (t.shenliCost || 0) + ' · 💰 ' + (t.price || 0) + '</span>' +
        (active ? '<span class="technique-badge">已装备</span>' :
          owned ? '<span class="technique-badge technique-badge--owned">已学会</span>' :
                  '<span class="technique-badge technique-badge--buy">点击购买</span>') +
      '</button>';
    }
    // 特殊功法：保持道心解锁机制（不花钱）
    var availableSpecials = (CONFIG.SPECIAL_TECHNIQUES || []).filter(function (t) {
      if (t.unlockMin !== undefined) return state.daoHeart >= t.unlockMin;
      if (t.unlockMax !== undefined) return state.daoHeart <= t.unlockMax;
      return false;
    });
    for (var j = 0; j < availableSpecials.length; j++) {
      var sp = availableSpecials[j];
      var tag = sp.kind === 'righteous' ? '【正道】' : sp.kind === 'evil' ? '【魔道】' : '【异道】';
      var spActive = state.techniqueId === sp.id;
      html += '<button class="technique-btn technique-btn--special' + (spActive ? ' is-active' : '') + '" type="button" data-action="equip" data-tech="' + sp.id + '">' +
        '<span class="technique-name">' + tag + sp.name + '</span>' +
        '<span class="technique-gain">修为 ×' + sp.cultivationMul + ' · 灵石 ×' + sp.stonesMul + '</span>' +
        '<span class="technique-badge technique-badge--special">道心解锁</span>' +
      '</button>';
    }

    els.techniqueGrid.innerHTML = html;
  }

  // ====== 主渲染（扩展版） ======
  function render() {
    var realm = currentRealm();

    // 功法 grid 先重建（道心变化会解锁/隐藏特殊功法）
    renderTechniques();

    // 修为/灵石数字滚动动画：变化小时直接跳帧，变化大时用 easeOutCubic 滚动
    if (state.cultivation !== displayedCultivation) {
      var cultDelta = state.cultivation - displayedCultivation;
      var durCult = Math.min(900, Math.max(120, Math.abs(cultDelta) * 4));
      rollNumber(displayedCultivation, state.cultivation, durCult, els.cultivation, 'stat-value--spiking', function (v) { cultivationRolling = v; });
      displayedCultivation = state.cultivation;
    } else {
      els.cultivation.textContent = formatNumber(state.cultivation);
    }
    if (state.stones !== displayedStones) {
      var stoneDelta = state.stones - displayedStones;
      var durStone = Math.min(900, Math.max(120, Math.abs(stoneDelta) * 3));
      rollNumber(displayedStones, state.stones, durStone, els.stones, 'stat-value--spiking', function (v) { stonesRolling = v; });
      displayedStones = state.stones;
    } else {
      els.stones.textContent = formatNumber(state.stones);
    }
    els.realm.textContent = realm.name;
    // 顶部修为进度条
    if (els.topCultBarFill) {
      var curIdx = state.realmIndex || 0;
      var curR = REALMS[curIdx] || REALMS[0];
      var nextR = REALMS[curIdx + 1];
      var reqFrom = curR.required || 0;
      var reqTo = nextR ? (nextR.required || reqFrom) : reqFrom;
      var span = Math.max(1, reqTo - reqFrom);
      var pct = Math.max(0, Math.min(100, Math.round((state.cultivation - reqFrom) / span * 100)));
      els.topCultBarFill.style.width = pct + '%';
    }

    // 道心 + 极性徽章
    if (els.daoHeart) els.daoHeart.textContent = String(state.daoHeart);
    if (els.daoPolarity) {
      els.daoPolarity.classList.remove('stat-polarity--neutral', 'stat-polarity--righteous', 'stat-polarity--evil');
      if (state.daoHeart > 0) { els.daoPolarity.classList.add('stat-polarity--righteous'); els.daoPolarity.textContent = '正道'; }
      else if (state.daoHeart < 0) { els.daoPolarity.classList.add('stat-polarity--evil'); els.daoPolarity.textContent = '魔道'; }
      else { els.daoPolarity.classList.add('stat-polarity--neutral'); els.daoPolarity.textContent = '中立'; }
    }

    // 历史最高灵石
    if (state.stones > state.maxStonesEver) state.maxStonesEver = state.stones;

    // 行动选中态
    var buttons = els.actionGrid.querySelectorAll('.action-btn');
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      var active = btn.getAttribute('data-action') === state.action;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    // 功法选中态已由 renderTechniques() 重建时处理

    // 商店禁用状态
    var pills = CONFIG.PILLS || [];
    var pillBtns = els.shopGrid.querySelectorAll('.pill-btn');
    for (var k = 0; k < pillBtns.length; k++) {
      var pb = pillBtns[k];
      var pid = pb.getAttribute('data-pill');
      var pill = PILL_MAP[pid];
      if (pill) pb.disabled = state.stones < pill.price;
    }

    // 突破 Buff 状态
    var buffs = [];
    if (state.pillBreakthroughRateBonus > 0) buffs.push('破境+' + Math.round(state.pillBreakthroughRateBonus * 100) + '%');
    if (state.pillBreakthroughGuard) buffs.push('护心已备');
    els.breakthroughBuffs.textContent = buffs.length ? '· ' + buffs.join(' · ') : '';

    // 突破面板
    var next = nextRealm();
    if (next) {
      var ready = state.cultivation >= realm.required;
      els.breakthroughPath.textContent = realm.name + ' → ' + next.name;

      var effectiveRate = getEffectiveBreakthroughRate();
      els.rateTag.textContent = '成功率 ' + Math.round(effectiveRate * 100) + '%';
      els.rateTag.style.display = '';

      var rates = perSecondRates();
      els.breakthroughHint.textContent =
        '修为 ' + formatNumber(Math.min(state.cultivation, realm.required)) +
        ' / ' + realm.required +
        ' · 修为 ' + formatNumber(rates.cultivation) + '/秒 灵石 ' + formatNumber(rates.stones) + '/秒';
      els.breakthroughBtn.textContent = '突破';
      els.breakthroughBtn.disabled = !ready;
    } else {
      els.breakthroughPath.textContent = '已至' + realm.name;
      els.rateTag.style.display = 'none';
      els.breakthroughHint.textContent = '当前最高境界 · 收益 ×' + realm.multiplier;
      els.breakthroughBtn.textContent = '圆满';
      els.breakthroughBtn.disabled = true;
    }

    renderLogs();
    renderBeasts();
    renderAchievements();
    renderTalents();
    renderAscensionUI();
    renderTreasures();
    renderSecret();
    renderGarden();
    renderCraft();
    renderAffection();
    renderFragments();
    renderSect();
    renderTower();
  }

  // ====== 飞升 UI ======
  function renderAscensionUI() {
    var asc = CONFIG.ASCENSION || {};
    var unlockRealm = asc.unlockRealm || '金丹';
    var unlockIdx = 0;
    for (var i = 0; i < REALMS.length; i++) if (REALMS[i].name === unlockRealm) { unlockIdx = i; break; }

    var canUnlock = state.realmIndex >= unlockIdx;
    var neededCult = asc.cultivationRequired || 5000;
    var ready = canUnlock && state.cultivation >= neededCult;

    // soul point badge + talent hint
    if (els.soulBadge) {
      els.soulBadge.style.display = (state.soulPoints > 0 || canUnlock) ? '' : 'none';
    }
    if (els.soulCount) els.soulCount.textContent = state.soulPoints;
    if (els.soulHint) els.soulHint.textContent = state.soulPoints;
    if (els.ascensionCountTag) {
      els.ascensionCountTag.textContent = state.ascensionCount > 0 ? '✦ 飞升×' + state.ascensionCount : '';
    }

    if (!els.ascensionBtn) return;
    if (!canUnlock) {
      els.ascensionBtn.style.display = 'none';
      return;
    }
    els.ascensionBtn.style.display = '';
    els.ascensionBtn.disabled = !ready;
    var nextSouls = (asc.soulPointsPerAscension || 20) + state.ascensionCount * (asc.soulPointsPerTierBonus || 5);
    els.ascensionBtn.textContent = ready
      ? '飞升 (+' + nextSouls + ' 仙魂)'
      : '修为不足 ' + formatNumber(state.cultivation) + ' / ' + neededCult;
  }

  // ====== 天赋面板 ======
  function renderTalents() {
    if (!els.talentList) return;
    els.talentList.innerHTML = '';
    var all = CONFIG.TALENTS || [];
    var frag = document.createDocumentFragment();
    for (var i = 0; i < all.length; i++) {
      var t = all[i];
      var owned = state.unlockedTalents.indexOf(t.id) >= 0;

      var li = document.createElement('li');
      li.className = 'ach-item' + (owned ? ' is-done' : '');

      var priceText = owned ? '✓ 已解锁' : ('购买 ' + t.price + ' 仙魂');
      var disabled = !owned && state.soulPoints < t.price;

      li.innerHTML =
        '<div class="ach-icon">' + (owned ? '✦' : '·') + '</div>' +
        '<div class="ach-body">' +
          '<div class="ach-name"></div>' +
          '<div class="ach-desc"></div>' +
        '</div>' +
        '<button class="talent-buy" type="button"></button>';

      li.querySelector('.ach-name').textContent = t.name;
      li.querySelector('.ach-desc').textContent = t.desc;
      var buyBtn = li.querySelector('.talent-buy');
      buyBtn.textContent = priceText;
      buyBtn.disabled = owned || disabled;
      if (owned) buyBtn.classList.add('is-owned');
      (function (tid, isOwned) {
        buyBtn.addEventListener('click', function () {
          if (isOwned) return;
          buyTalent(tid);
        });
      })(t.id, owned);

      frag.appendChild(li);
    }
    els.talentList.appendChild(frag);
  }

  // ====== 法宝 / 秘境 UI ======
  function pickRandomTreasure() {
    var rates = CONFIG.TREASURE_DROP_RATES || { tier1: 0.7, tier2: 0.26, tier3: 0.04 };
    var r = Math.random();
    var tier;
    if (r < rates.tier3) tier = 3;
    else if (r < rates.tier3 + rates.tier2) tier = 2;
    else tier = 1;
    var candidates = (CONFIG.TREASURES || []).filter(function (t) { return t.tier === tier; });
    if (candidates.length === 0) candidates = CONFIG.TREASURES || [];
    var chosen = candidates[Math.floor(Math.random() * candidates.length)];
    return chosen ? chosen.id : null;
  }

  function createTreasureInstance(defId) {
    var maxInv = (CONFIG.SECRET_REALM && CONFIG.SECRET_REALM.maxInventorySize) || 24;
    if (state.inventory.length >= maxInv) {
      showToast('⚠ 背包已满', '无法再拾取法宝，请先去秘境装备或卸载。');
      return null;
    }
    var inst = {
      uid: 'uid_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
      id: defId,
      refine: 0,          // 强化等级 0~10
      entries: null       // 词条数组（null = 未洗练；首次强化≥+3 才获得词条，或主动洗练）
    };
    // 30% 概率新掉落自带一条词条
    if (Math.random() < 0.30) inst.entries = [pickRandomRefineEntry()];
    state.inventory.push(inst);
    return inst;
  }

  // ========== 法宝强化 / 洗练 ==========

  var REFINE_Q_MAP = (function () {
    var out = {};
    var q = CONFIG.REFINE_QUALITY || {};
    for (var k in q) out[k] = q[k];
    return out;
  })();

  var REFINE_ENTRY_MAP = {};
  (CONFIG.REFINE_ENTRIES || []).forEach(function (e) { REFINE_ENTRY_MAP[e.id] = e; });

  function pickRandomRefineEntry() {
    var entries = CONFIG.REFINE_ENTRIES || [];
    if (!entries.length) return null;
    var pool = [];
    entries.forEach(function (e) {
      var w = (REFINE_Q_MAP[e.quality] && REFINE_Q_MAP[e.quality].weight) || 10;
      for (var k = 0; k < w; k++) pool.push(e);
    });
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function ensureTreasureRefineDefaults(inst) {
    if (!inst) return;
    if (typeof inst.refine !== 'number' || isNaN(inst.refine) || inst.refine < 0) inst.refine = 0;
    if (inst.refine > 10) inst.refine = 10;
    if (!Array.isArray(inst.entries) && inst.entries !== null) { inst.entries = null; }
  }

  function treasureEffectiveCombat(inst) {
    var def = TREASURE_MAP[inst.id];
    if (!def) return 0;
    var base = (def.effect && typeof def.effect.combat === 'number') ? def.effect.combat : 0;
    var cfg = CONFIG.REFINE_CONFIG || {};
    var mul = 1 + inst.refine * (cfg.combatPctPerLevel || 0);
    return Math.round(base * mul);
  }

  // 重写 treasureBonuses：叠加强化与词条
  function treasureBonuses() {
    var out = { yieldCultivation: 0, yieldStones: 0, combat: 0,
                meditateMul: 1, trainCultMul: 1, trainStoneMul: 1,
                breakthroughBonus: 0, harvestCritBonus: 0, combatBonus: 0, secretStoneMul: 1 };
    var uid;
    for (var i = 0; i < state.equippedTreasures.length; i++) {
      uid = state.equippedTreasures[i];
      var inst = findTreasureByUid(uid);
      if (!inst) continue;
      var def = TREASURE_MAP[inst.id];
      if (!def) continue;
      // 强化后的战力
      out.combat += treasureEffectiveCombat(inst);
      // 基础词条
      if (def.effect) {
        if (typeof def.effect.yieldCultivation === 'number') out.yieldCultivation += def.effect.yieldCultivation;
        if (typeof def.effect.yieldStones === 'number')     out.yieldStones += def.effect.yieldStones;
      }
      // 洗练词条
      if (Array.isArray(inst.entries)) {
        inst.entries.forEach(function (entry) {
          if (!entry) return;
          var v = entry.value;
          switch (entry.kind) {
            case 'yieldCultivation': out.yieldCultivation += v; break;
            case 'yieldStones':      out.yieldStones += v; break;
            case 'combatBonus':      out.combatBonus += v; break;
            case 'trainCultMul':     out.trainCultMul *= (1 + v); break;
            case 'trainStoneMul':    out.trainStoneMul *= (1 + v); break;
            case 'secretStoneMul':   out.secretStoneMul *= (1 + v); break;
            case 'breakthroughBonus': out.breakthroughBonus += v; break;
            case 'harvestCritBonus': out.harvestCritBonus += v; break;
            case 'allYield':
              out.yieldCultivation += v; out.yieldStones += v; break;
          }
        });
      }
    }
    // 仙魂点也转化为部分战力
    out.combat += Math.floor(state.soulPoints / 50) * 5;
    // 飞升次数也转化战力
    out.combat += state.ascensionCount * 3;
    return out;
  }

  // 打开 / 关闭 强化弹窗
  function openRefineModal() {
    renderRefineTreasureList();
    if (els.refineModal) {
      els.refineModal.classList.add('is-open');
      els.refineModal.setAttribute('aria-hidden', 'false');
    }
  }
  function closeRefineModal() {
    if (els.refineModal) {
      els.refineModal.classList.remove('is-open');
      els.refineModal.setAttribute('aria-hidden', 'true');
    }
  }

  var REFINE_SELECTED_UID = null;

  function renderRefineTreasureList() {
    if (!els.refineTreasureList) return;
    els.refineTreasureList.innerHTML = '';
    var equippedSlots = ['equipMainhand', 'equipOffhand', 'equipBody', 'equipNeck', 'equipRing'];
    var slotLabels = ['主手', '副手', '上衣', '项链', '戒指'];

    // 先装备槽
    equippedSlots.forEach(function (slot, idx) {
      var uid = state.equippedTreasures[idx];
      var inst = uid ? findTreasureByUid(uid) : null;
      var card = document.createElement('div');
      card.className = 'refine-treasure-card' + (uid && inst && uid === REFINE_SELECTED_UID ? ' is-selected' : '') + (!inst ? ' is-empty' : '');
      if (inst) {
        var def = TREASURE_MAP[inst.id];
        var plus = inst.refine > 0 ? '<div class="refine-plus-badge' + (inst.refine >= 7 ? ' high' : (inst.refine >= 9 ? ' supreme' : '')) + '">+' + inst.refine + '</div>' : '';
        var entriesHtml = '';
        if (Array.isArray(inst.entries)) {
          inst.entries.forEach(function (e) {
            var q = REFINE_Q_MAP[e.quality] || REFINE_Q_MAP.common;
            entriesHtml += '<span class="refine-entry-chip" style="color:' + q.color + ';background:' + q.bg + '">' + q.label + ' ' + e.name + '</span>';
          });
        }
        card.innerHTML = '<div class="refine-treasure-emoji">' + (def ? def.emoji || '🗡' : '🗡') + plus + '</div>' +
          '<div class="refine-treasure-info">' +
            '<div class="refine-treasure-name">' + (def ? def.name : '?') + '</div>' +
            '<div class="refine-treasure-sub">' + slotLabels[idx] + ' · ' + formatNumber(treasureEffectiveCombat(inst)) + ' 战力' + (plus ? ' · 强化+' + inst.refine : '') + '</div>' +
            '<div class="refine-treasure-entries">' + (entriesHtml || '<span style="font-size:9px;color:#A67B4F">未洗练 · 洗练 1/3 词条</span>') + '</div>' +
          '</div>';
        card.addEventListener('click', function () { REFINE_SELECTED_UID = inst.uid; renderRefineTreasureList(); renderRefineDetail(); });
      } else {
        card.innerHTML = '<div class="refine-treasure-emoji" style="background:rgba(166,123,79,0.12);border-color:rgba(166,123,79,0.25)">—</div>' +
          '<div class="refine-treasure-info">' +
            '<div class="refine-treasure-name" style="color:#A67B4F">' + slotLabels[idx] + '（空置）</div>' +
          '</div>';
      }
      els.refineTreasureList.appendChild(card);
    });

    // 背包法宝
    state.inventory.forEach(function (inst) {
      if (state.equippedTreasures.indexOf(inst.uid) >= 0) return;
      var def = TREASURE_MAP[inst.id];
      var plus = inst.refine > 0 ? '<div class="refine-plus-badge">+' + inst.refine + '</div>' : '';
      var card = document.createElement('div');
      card.className = 'refine-treasure-card' + (inst.uid === REFINE_SELECTED_UID ? ' is-selected' : '');
      card.innerHTML = '<div class="refine-treasure-emoji">' + (def ? def.emoji || '🗡' : '🗡') + plus + '</div>' +
        '<div class="refine-treasure-info">' +
          '<div class="refine-treasure-name">' + (def ? def.name : '?') + '（背）</div>' +
          '<div class="refine-treasure-sub">' + formatNumber(treasureEffectiveCombat(inst)) + ' 战力 · 强化+' + inst.refine + '</div>' +
        '</div>';
      card.addEventListener('click', function () { REFINE_SELECTED_UID = inst.uid; renderRefineTreasureList(); renderRefineDetail(); });
      els.refineTreasureList.appendChild(card);
    });

    // 空状态
    if (!state.inventory.length && state.equippedTreasures.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'refine-empty-list';
      empty.textContent = '（尚未持有任何法宝）';
      els.refineTreasureList.appendChild(empty);
    }

    if (!REFINE_SELECTED_UID) {
      REFINE_SELECTED_UID = null;
      if (els.refineDetail) els.refineDetail.hidden = true;
    }
  }

  function renderRefineDetail() {
    if (!els.refineDetail) return;
    if (!REFINE_SELECTED_UID) { els.refineDetail.hidden = true; return; }
    var inst = findTreasureByUid(REFINE_SELECTED_UID);
    if (!inst) { els.refineDetail.hidden = true; return; }
    var def = TREASURE_MAP[inst.id];
    if (!def) { els.refineDetail.hidden = true; return; }

    els.refineDetail.hidden = false;
    var cfg = CONFIG.REFINE_CONFIG || {};
    var curCombat = treasureEffectiveCombat(inst);
    var curLevel = inst.refine;
    var nextLevel = curLevel + 1;
    var maxLevel = cfg.maxLevel || 10;
    var nextCombat = nextLevel <= maxLevel
      ? Math.round((def.effect && def.effect.combat || 0) * (1 + nextLevel * (cfg.combatPctPerLevel || 0)))
      : curCombat;
    var rate = (cfg.successByLevel && cfg.successByLevel[curLevel] != null) ? cfg.successByLevel[curLevel] : 1.0;
    var stonesCost = (cfg.stonesByLevel && cfg.stonesByLevel[curLevel]) || 0;
    var reinforceCost = (cfg.reinforceStoneByLevel && cfg.reinforceStoneByLevel[curLevel]) || 0;

    // 词条
    if (els.refineEntryList) {
      els.refineEntryList.innerHTML = '';
      if (Array.isArray(inst.entries) && inst.entries.length) {
        inst.entries.forEach(function (e) {
          var q = REFINE_Q_MAP[e.quality] || REFINE_Q_MAP.common;
          var row = document.createElement('div');
          row.className = 'refine-entry-row';
          row.style.color = q.color;
          row.style.background = q.bg;
          row.style.borderColor = q.color;
          row.innerHTML = '<span class="refine-entry-q" style="color:' + q.color + ';background:rgba(255,255,255,0.7)">' + q.label + '</span>' +
            '<span class="refine-entry-emoji">' + e.emoji + '</span>' +
            '<span class="refine-entry-name">' + e.name + '</span>' +
            '<span class="refine-entry-val">+' + Math.round(e.value * 100) + '%</span>';
          els.refineEntryList.appendChild(row);
        });
      } else {
        var hint = document.createElement('div');
        hint.className = 'refine-entry-row';
        hint.innerHTML = '<span class="refine-entry-name" style="color:#A67B4F">（未洗练 · 每次洗练随机 1-2 条词条）</span>';
        els.refineEntryList.appendChild(hint);
      }
    }

    // 强化区
    if (els.refineGradeText) els.refineGradeText.textContent = '+' + curLevel + ' / +' + maxLevel;
    if (els.refineGradeFill) els.refineGradeFill.style.width = (curLevel / maxLevel * 100) + '%';
    if (els.refineCurCombat) els.refineCurCombat.textContent = formatNumber(curCombat);
    if (els.refineNextCombat) els.refineNextCombat.textContent = nextLevel <= maxLevel ? formatNumber(nextCombat) : '—';
    if (els.refineSuccessRate) els.refineSuccessRate.textContent = (rate * 100).toFixed(0) + '%';
    if (els.refineStonesCost) {
      var haveStones = Math.floor(state.stones);
      els.refineStonesCost.textContent = formatNumber(stonesCost) + ' (持有 ' + formatNumber(haveStones) + ')';
      els.refineStonesCost.style.color = haveStones >= stonesCost ? '#3D2F1A' : '#C22E2E';
    }
    if (els.refineReinforceCost) {
      var haveReinforce = state.materials['reinforce_stone'] || 0;
      els.refineReinforceCost.textContent = reinforceCost + ' (持有 ' + haveReinforce + ')';
      els.refineReinforceCost.style.color = haveReinforce >= reinforceCost ? '#3D2F1A' : '#C22E2E';
    }
    // 下一级掉级提示
    if (els.refineDropRow) {
      els.refineDropRow.hidden = !(nextLevel >= (cfg.failDropLevelStart || 7) && nextLevel <= maxLevel);
    }
    if (els.refineGuardCost) {
      var g = cfg.guardTalismanPerLevel ? cfg.guardTalismanPerLevel(nextLevel) : nextLevel;
      els.refineGuardCost.textContent = g;
    }

    // 结果清除
    if (els.refineResultRow) { els.refineResultRow.hidden = true; els.refineResultRow.classList.remove('is-success', 'is-fail'); }

    // 按钮禁用
    if (els.refineBtn) {
      els.refineBtn.disabled = nextLevel > maxLevel;
      els.refineBtn.textContent = nextLevel > maxLevel ? '已满级' : '⚒ 强化';
    }
    if (els.washBtn) {
      var washCost = cfg.washStoneCost || 3;
      var washHave = state.materials['wash_stone'] || 0;
      els.washBtn.disabled = washHave < washCost;
      els.washBtn.textContent = '✦ 洗练（-洗练石 ' + washCost + ' · 持有 ' + washHave + '）';
    }
  }

  function doRefine() {
    if (!REFINE_SELECTED_UID) return;
    var inst = findTreasureByUid(REFINE_SELECTED_UID);
    if (!inst) return;
    var cfg = CONFIG.REFINE_CONFIG || {};
    var curLevel = inst.refine;
    var nextLevel = curLevel + 1;
    var maxLevel = cfg.maxLevel || 10;
    if (nextLevel > maxLevel) { showToast('已满级', '+10 封顶', '🏆'); return; }

    var stonesCost = (cfg.stonesByLevel && cfg.stonesByLevel[curLevel]) || 0;
    var reinforceCost = (cfg.reinforceStoneByLevel && cfg.reinforceStoneByLevel[curLevel]) || 0;
    var haveStones = Math.floor(state.stones);
    var haveReinforce = state.materials['reinforce_stone'] || 0;
    if (haveStones < stonesCost) { showToast('灵石不足', '需要 ' + stonesCost, '💰'); return; }
    if (haveReinforce < reinforceCost) { showToast('强化石不足', '需要 ' + reinforceCost, '💎'); return; }

    // 护心符
    var useGuard = els.refineUseGuardTalisman && els.refineUseGuardTalisman.checked;
    var guardNeed = cfg.guardTalismanPerLevel ? cfg.guardTalismanPerLevel(nextLevel) : nextLevel;
    if (useGuard) {
      var haveGuard = state.materials['guard_talisman'] || 0;
      if (haveGuard < guardNeed) { showToast('护心符不足', '需要 ' + guardNeed, '🛡'); return; }
      state.materials['guard_talisman'] -= guardNeed;
    }

    // 扣费
    state.stones -= stonesCost;
    state.materials['reinforce_stone'] = haveReinforce - reinforceCost;

    // 判定
    var rate = (cfg.successByLevel && cfg.successByLevel[curLevel] != null) ? cfg.successByLevel[curLevel] : 1.0;
    var roll = Math.random();
    var res = els.refineResultRow;
    if (roll < rate) {
      inst.refine = nextLevel;
      addLog('✦ 法宝强化成功 · +' + curLevel + ' → +' + nextLevel + '，战力 ' + formatNumber(treasureEffectiveCombat(inst)), 'good');
      showToast('⚒ 强化成功', '+1', '✨');
      if (res) { res.hidden = false; res.classList.add('is-success'); res.textContent = '强化成功！ +' + curLevel + ' → +' + nextLevel + '  战力 ' + formatNumber(treasureEffectiveCombat(inst)); }
    } else {
      var dropStart = cfg.failDropLevelStart || 7;
      if (nextLevel >= dropStart && !useGuard) {
        if (inst.refine > 0) inst.refine--;
        addLog('✦ 法宝强化失败 · 等级 -1，当前 +' + inst.refine + '（+7 以上失败掉级）', 'bad');
        showToast('⚒ 强化失败', '等级 -1', '💥');
        if (res) { res.hidden = false; res.classList.add('is-fail'); res.textContent = '强化失败！等级 -1，当前 +' + inst.refine + (useGuard ? '（护心符已防住）' : ''); }
      } else {
        addLog('✦ 法宝强化失败 · 等级不变，当前 +' + inst.refine, 'bad');
        showToast('⚒ 强化失败', '等级不变', '💥');
        if (res) { res.hidden = false; res.classList.add('is-fail'); res.textContent = useGuard ? '强化失败，但护心符防止了掉级' : '强化失败！等级保持 +' + inst.refine; }
      }
    }
    renderRefineTreasureList();
    renderRefineDetail();
    render();
    save();
  }

  function doWash() {
    if (!REFINE_SELECTED_UID) return;
    var inst = findTreasureByUid(REFINE_SELECTED_UID);
    if (!inst) return;
    var cfg = CONFIG.REFINE_CONFIG || {};
    var cost = cfg.washStoneCost || 3;
    var have = state.materials['wash_stone'] || 0;
    if (have < cost) { showToast('洗练石不足', '需要 ' + cost, '🧴'); return; }
    state.materials['wash_stone'] = have - cost;

    // 1~2 条词条，概率由 refines 越高越多
    var count = 1;
    if (inst.refine >= 5 && Math.random() < 0.5) count = 2;
    var newEntries = [];
    for (var i = 0; i < count; i++) {
      var e = pickRandomRefineEntry();
      if (e) newEntries.push(e);
    }
    inst.entries = newEntries.length ? newEntries : null;
    var qualityNames = { common:'凡', rare:'灵', epic:'仙', legend:'神' };
    var resText = '洗练出 ' + newEntries.map(function (e) { return (qualityNames[e.quality] || '?') + '·' + e.name + '(+' + Math.round(e.value * 100) + '%)'; }).join('，');
    addLog('✦ 法宝洗练 · ' + resText, 'good');
    showToast('✦ 洗练完成', count + ' 条词条', '✨');
    if (els.refineResultRow) { els.refineResultRow.hidden = false; els.refineResultRow.classList.add('is-success'); els.refineResultRow.textContent = resText; }
    renderRefineTreasureList();
    renderRefineDetail();
    render();
    save();
  }

  // ====== 因果轮回：重伤 / 飞升结局 / 转生开局 ======

  var HEAVY_INJURY_CONFIG = CONFIG.DOA_HEAVY_INJURY || {};
  var DAOHEART_TH = CONFIG.DAOHEART_THRESHOLDS || {};
  var ENDINGS = CONFIG.ASCENSION_ENDINGS || {};
  var REBIRTH_OPENINGS = CONFIG.REBIRTH_OPENINGS || {};

  function setHeavyInjury(reason) {
    if (!HEAVY_INJURY_CONFIG.recoverMs) return;
    if (state.heavyInjuryUntil > Date.now()) return;  // 已有重伤，不叠加
    state.heavyInjuryUntil = Date.now() + HEAVY_INJURY_CONFIG.recoverMs;
    // 修为归零（不伤害角色其他进度）
    state.cultivation = 0;
    addLog('💥 重伤 · ' + (reason || HEAVY_INJURY_CONFIG.log) + '（修为归零，需闭关恢复）', 'bad');
    showToast('💥 重伤', reason || '修为归零，闭关 5 分钟', '💥');
  }

  function isRecoveringFromInjury() {
    return state.heavyInjuryUntil > Date.now();
  }

  function updateHeavyInjuryBanner() {
    if (!isRecoveringFromInjury()) {
      state.heavyInjuryUntil = 0;
      if (els.injuryBanner) els.injuryBanner.hidden = true;
      return;
    }
    var now = Date.now();
    var remain = Math.max(0, state.heavyInjuryUntil - now);
    if (els.injuryBanner) {
      els.injuryBanner.hidden = false;
      if (els.injuryTime) {
        var s = Math.ceil(remain / 1000);
        var m = Math.floor(s / 60), ss = s % 60;
        els.injuryTime.textContent = m + ':' + (ss < 10 ? '0' : '') + ss;
      }
      if (els.injuryFill) {
        var total = HEAVY_INJURY_CONFIG.recoverMs;
        var elapsed = Math.max(0, total - remain);
        els.injuryFill.style.width = Math.min(100, elapsed / total * 100) + '%';
      }
    }
  }

  // tick 每秒调用：打坐时恢复加速
  function tickHeavyInjury() {
    if (!isRecoveringFromInjury()) return;
    var now = Date.now();
    var mul = (state.action === 'meditate' && HEAVY_INJURY_CONFIG.recoverPerSecMul) || 1;
    state.heavyInjuryUntil -= 1000 * (mul - 1);  // 加速恢复 = 缩短剩余时间
    if (state.heavyInjuryUntil <= now) {
      state.heavyInjuryUntil = 0;
      addLog('✦ 重伤恢复 · 道基稳固，可以继续修炼', 'good');
      showToast('✦ 重伤痊愈', '道基稳固', '✨');
    }
  }

  // 选择结局分支（按道心）
  function pickEndingTone(daoHeart) {
    if (daoHeart > (DAOHEART_TH.daoRighteous || 50)) return 'righteous';
    if (daoHeart < (DAOHEART_TH.daoEvil || -50)) return 'evil';
    return 'neutral';
  }

  function pickRebirthTone(prevDaoHeart) {
    // 转生时用"上一世"道心决定身份
    return pickEndingTone(prevDaoHeart);
  }

  function openEndingModal(tone) {
    var ending = ENDINGS[tone] || ENDINGS.neutral;
    if (els.endingTitle) els.endingTitle.textContent = ending.title;
    var storyHtml = (ending.story || []).map(function (line) { return '<p>' + line + '</p>'; }).join('');
    if (els.endingStory) els.endingStory.innerHTML = storyHtml;
    var card = els.endingModal.querySelector('.modal-card');
    if (card) {
      card.classList.remove('ending-tone-righteous', 'ending-tone-evil', 'ending-tone-neutral');
      card.classList.add('ending-tone-' + (ending.tone || 'neutral'));
    }
    var btn = els.endingContinue;
    if (btn) {
      btn.classList.remove('tone-righteous', 'tone-evil', 'tone-neutral');
      btn.classList.add('tone-' + (ending.tone || 'neutral'));
    }
    els.endingModal.classList.add('is-open');
    els.endingModal.setAttribute('aria-hidden', 'false');
  }

  function closeEndingModal() {
    if (els.endingModal) {
      els.endingModal.classList.remove('is-open');
      els.endingModal.setAttribute('aria-hidden', 'true');
    }
  }

  function openRebirthModal(tone) {
    var op = REBIRTH_OPENINGS[tone] || REBIRTH_OPENINGS.neutral;
    if (els.rebirthTitle) els.rebirthTitle.textContent = op.title;
    if (els.rebirthIdentity) els.rebirthIdentity.textContent = '📌 起始身份：' + op.identity;
    var storyHtml = (op.story || []).map(function (line) { return '<p>' + line + '</p>'; }).join('');
    if (els.rebirthStory) els.rebirthStory.innerHTML = storyHtml;
    var card = els.rebirthModal.querySelector('.modal-card');
    if (card) {
      card.classList.remove('ending-tone-righteous', 'ending-tone-evil', 'ending-tone-neutral');
      card.classList.add('ending-tone-' + (op.tone || 'neutral'));
    }
    var btn = els.rebirthContinue;
    if (btn) {
      btn.classList.remove('tone-righteous', 'tone-evil', 'tone-neutral');
      btn.classList.add('tone-' + (op.tone || 'neutral'));
    }
    els.rebirthModal.classList.add('is-open');
    els.rebirthModal.setAttribute('aria-hidden', 'false');
  }

  function closeRebirthModal() {
    if (els.rebirthModal) {
      els.rebirthModal.classList.remove('is-open');
      els.rebirthModal.setAttribute('aria-hidden', 'true');
    }
    state.pastDaoHeart = 0;  // 消费掉
  }

  // ====== 妖兽战斗 ======
  function pickRandomMonster() {
    var weights = CONFIG.MONSTER_TIER_WEIGHTS || { normal: 0.7, elite: 0.25, boss: 0.05 };
    var r = Math.random();
    var tier;
    if (r < weights.boss) tier = 'boss';
    else if (r < weights.boss + weights.elite) tier = 'elite';
    else tier = 'normal';
    var list = (CONFIG.MONSTERS || []).filter(function (m) { return m.tier === tier; });
    if (!list.length) list = CONFIG.MONSTERS.slice();
    var base = list[Math.floor(Math.random() * list.length)];
    // 战力 = 境界指数 × realmMul + 基础战力
    var rm = base.realmMul || [1, 1.5];
    var realmPower = 30 + state.realmIndex * 60;  // 炼气≈30, 筑基≈90, 金丹≈150, 元婴≈210
    var pow = Math.round(realmPower * (rm[0] + Math.random() * (rm[1] - rm[0])));
    return { def: base, power: pow };
  }

  function tierLabel(tier) { return tier === 'boss' ? '首领' : tier === 'elite' ? '精英' : '普通'; }

  function runSecretBattle() {
    var picked = pickRandomMonster();
    var mon = picked.def;
    var monPower = picked.power;
    var youPower = computeCombatPower();

    // 境界压制：高境界对低境界额外 +15% 战力
    // (这里简化为战力比计算时给你方 + 境界差 × 10)
    var realmBonus = 0;
    // 反过来妖兽境界压制：高层玩家遭遇 boss 时 boss 战力 × 1.1~1.2
    // 此处已通过 realmMul 控制

    var logs = [];
    logs.push('<p class="bl-info">你踏入秘境深处，一阵腥风扑面而来…</p>');
    logs.push('<p class="bl-info">你遭遇了【' + mon.emoji + mon.name + '】（战力：' + monPower + ' · ' + tierLabel(mon.tier) + '）。</p>');
    logs.push('<p class="bl-info">你的战力：' + youPower + (state.equippedTreasures.length ? '，祭出' + formatTreasureNames() : '') + '。</p>');

    // 数值计算：实际战力 = youPower + 随机(-5%~+10%)，monPower + 随机(-5%~+5%)
    var youFinal = Math.round(youPower * (0.95 + Math.random() * 0.15));
    var monFinal = Math.round(monPower * (0.95 + Math.random() * 0.10));
    // 道心影响：正道打 boss 有轻微加成；魔道打 elite 有轻微加成
    var da = state.daoHeart;
    if (da > 50 && mon.tier === 'boss') youFinal = Math.round(youFinal * 1.08);
    else if (da < -50 && mon.tier === 'elite') youFinal = Math.round(youFinal * 1.08);

    logs.push('<p class="bl-info">—— 交锋 ——</p>');

    var win = youFinal >= monFinal;
    // 道心分支描述
    var actVerb, winVerb, loseVerb;
    if (da >= 40) { actVerb = '浩然正气激荡'; winVerb = '将其镇压'; loseVerb = '被魔气反噬'; }
    else if (da <= -40) { actVerb = '杀意外泄'; winVerb = '将其吞噬'; loseVerb = '被其重创'; }
    else { actVerb = '祭出法宝'; winVerb = '将其斩杀'; loseVerb = '不敌败走'; }

    if (win) {
      logs.push('<p class="bl-good">' + actVerb + '，' + winVerb + '【' + mon.name + '】！</p>');
    } else {
      logs.push('<p class="bl-bad">' + actVerb + '，' + loseVerb + '，狼狈退走…</p>');
    }

    // 奖励/惩罚
    var res = { win: win, mon: mon, monPower: monPower, treasures: [], cultivationDelta: 0, stonesDelta: 0, titleSuffix: '' };
    if (win) {
      var baseMul = mon.tier === 'boss' ? 1 : mon.tier === 'elite' ? 0.8 : 0.5;
      var cultGain = Math.round(mon.baseCult * baseMul * (0.8 + Math.random() * 0.5));
      var stoneGain = Math.round(mon.baseStones * baseMul * (0.8 + Math.random() * 0.5));
      state.cultivation = round1(state.cultivation + cultGain);
      state.stones = round1(state.stones + stoneGain);
      logs.push('<p class="bl-good">获得修为 +' + cultGain + '，灵石 +' + stoneGain + '。</p>');
      res.cultivationDelta = cultGain; res.stonesDelta = stoneGain;
      // 法宝掉落
      if (Math.random() < mon.treasureDrop) {
        var tid = pickRandomTreasure();
        var inst = createTreasureInstance(tid);
        if (inst) {
          var def = TREASURE_MAP[tid];
          logs.push('<p class="bl-good">妖兽尸骸中浮现出一件法宝——' + (def ? def.emoji + def.name : '') + '！</p>');
          res.treasures.push({ uid: inst.uid, id: inst.id });
        }
      }
      // 妖兽内丹掉落（炼丹/炼器材料）
      var coreDrops = dropInnerCoresForTier(mon.tier);
      if (coreDrops && coreDrops.length) {
        var coreNames = [];
        for (var ci = 0; ci < coreDrops.length; ci++) {
          addMaterial(coreDrops[ci], 1);
          var mdef = MATERIAL_MAP[coreDrops[ci]];
          coreNames.push(mdef ? mdef.emoji + mdef.name : coreDrops[ci]);
        }
        logs.push('<p class="bl-good">妖兽内丹：' + coreNames.join('、') + '。</p>');
        addLog('秘境战斗 · 获得内丹 ' + coreNames.join('、'), 'good');
      }
      res.titleSuffix = ' · 胜';
      addLog('秘境战斗 · 胜【' + mon.name + '】· 修为 +' + cultGain + ' · 灵石 +' + stoneGain, 'good');
      // 累计击败妖兽数
      state.totalBattleKills = Math.max(0, Math.floor(state.totalBattleKills || 0) + 1);
      // 宗门任务推进：历练伏妖
      addSectTaskProgress('train_kill', 1);
      // 残卷：秘境胜利（按 tier 概率）
      var fragVid = dropFragmentFromSource('secretWin', mon.tier);
      if (fragVid) addLog('✦ 妖兽残骸中散上古残卷碎片……', 'neutral');
      // 逆命之力：boss +15
      if (state.rebelMode && mon.tier === 'boss') addRebelPower((ENDGAME_CONFIG.rebel && ENDGAME_CONFIG.rebel.rebelPowerGainOnBossWin) || 15);
      // 掉种子：胜利 30% 概率
      if (Math.random() < 0.30) {
        var seedChoices = ['seed_juling', 'seed_tiegu', 'seed_xisui'];
        var pickSeed = seedChoices[Math.floor(Math.random() * seedChoices.length)];
        addMaterial(pickSeed, 1);
        var seedDef = MATERIAL_MAP[pickSeed] || {};
        addLog('🌱 秘境战斗中拾得 ' + (seedDef.emoji || '') + (seedDef.name || pickSeed) + ' ×1', 'good');
      }
    } else {
      var cultLoss = Math.round(state.cultivation * mon.loseCultPct);
      if (cultLoss > state.cultivation) cultLoss = state.cultivation;
      state.cultivation = round1(state.cultivation - cultLoss);
      logs.push('<p class="bl-bad">修为损失 ' + cultLoss + '，需静养恢复。</p>');
      res.cultivationDelta = -cultLoss;
      res.titleSuffix = ' · 败';
      addLog('秘境战斗 · 败于【' + mon.name + '】· 修为 -' + cultLoss, 'bad');
    }

    // 渲染弹窗
    if (els.battleTitle) els.battleTitle.textContent = (win ? '⚔ 妖兽退散' : '⚔ 险象环生') + res.titleSuffix;
    if (els.battleIcon) els.battleIcon.textContent = win ? '🗡' : '💥';
    if (els.battleYouPower) els.battleYouPower.textContent = String(youFinal);
    if (els.battleMonName) els.battleMonName.textContent = mon.emoji + mon.name;
    if (els.battleMonTier) { els.battleMonTier.textContent = tierLabel(mon.tier); els.battleMonTier.setAttribute('data-tier', mon.tier); }
    if (els.battleMonPower) els.battleMonPower.textContent = String(monFinal);
    if (els.battleLog) els.battleLog.innerHTML = logs.join('');
    if (els.battleClose) { els.battleClose.disabled = false; els.battleClose.textContent = win ? '凯旋而归' : '包扎退走'; }

    // 打开弹窗
    if (els.battleModal) {
      els.battleModal.classList.add('is-open');
      els.battleModal.setAttribute('aria-hidden', 'false');
    }

    render(); checkAllAchievements(); save();
  }

  function closeBattleModal() {
    if (!els.battleModal) return;
    els.battleModal.classList.remove('is-open');
    els.battleModal.setAttribute('aria-hidden', 'true');
    if (els.battleClose) els.battleClose.disabled = true;
  }

  function formatTreasureNames() {
    var names = [];
    for (var i = 0; i < state.equippedTreasures.length; i++) {
      var uid = state.equippedTreasures[i];
      var inst = findTreasureByUid(uid);
      if (!inst) continue;
      var def = TREASURE_MAP[inst.id];
      if (def) names.push(def.emoji + def.name);
    }
    return names.join('、');
  }

  function dropTreasureFrom(source) {
    var tid = pickRandomTreasure();
    if (!tid) return null;
    var inst = createTreasureInstance(tid);
    if (!inst) return null;
    var def = TREASURE_MAP[tid];
    addLog('获得法宝：' + def.emoji + def.name + '（' + (source || '机缘') + '）', 'good');
    showToast('🎁 法宝得手', def.emoji + def.name + ' — ' + def.desc, '🎁');
    return inst;
  }

  function equipTreasure(uid, slot) {
    // 先确保 uid 在背包里（也允许从已装备状态重装备到另一个槽）
    var inst = findTreasureByUid(uid);
    if (!inst) return;
    ensureTreasureRefineDefaults(inst);
    var maxSlots = (CONFIG.SECRET_REALM && CONFIG.SECRET_REALM.equipmentSlots) || 3;
    if (state.equippedTreasures.length >= maxSlots && state.equippedTreasures.indexOf(uid) < 0) return;

    // 如果已装备在别的槽，先卸下
    var oldIdx = state.equippedTreasures.indexOf(uid);
    if (oldIdx >= 0) state.equippedTreasures.splice(oldIdx, 1);

    if (typeof slot === 'number' && slot >= 0 && slot < maxSlots) {
      // 插到指定槽（先把那个槽的挪到最后或如果被填先卸下？更简单：按顺序填）
      state.equippedTreasures.push(uid);
    } else {
      state.equippedTreasures.push(uid);
    }
    // 保证最多 3 件
    if (state.equippedTreasures.length > maxSlots) state.equippedTreasures = state.equippedTreasures.slice(0, maxSlots);

    var def = TREASURE_MAP[inst.id];
    addLog('装备法宝：' + def.emoji + def.name, 'good');
    render(); checkAllAchievements(); save();
  }
  function unequipTreasure(uid) {
    var idx = state.equippedTreasures.indexOf(uid);
    if (idx < 0) return;
    state.equippedTreasures.splice(idx, 1);
    var inst = findTreasureByUid(uid);
    var def = inst ? TREASURE_MAP[inst.id] : null;
    if (def) addLog('卸下法宝：' + def.emoji + def.name);
    render(); checkAllAchievements(); save();
  }

  function renderTreasures() {
    // 战力
    if (els.combatPower) els.combatPower.textContent = formatNumber(computeCombatPower());

    // 装备槽
    if (els.equipSlots) {
      var slotNodes = els.equipSlots.querySelectorAll('.equip-slot');
      var maxSlots = (CONFIG.SECRET_REALM && CONFIG.SECRET_REALM.equipmentSlots) || 3;
      // 先清空
      slotNodes.forEach(function (n) {
        n.className = 'equip-slot empty';
        n.textContent = '未装备';
      });
      for (var i = 0; i < Math.min(maxSlots, state.equippedTreasures.length); i++) {
        var uid = state.equippedTreasures[i];
        var inst = findTreasureByUid(uid);
        if (!inst) continue;
        var def = TREASURE_MAP[inst.id];
        if (!def) continue;
        var slotEl = slotNodes[i];
        slotEl.className = 'equip-slot tier-' + def.tier;
        slotEl.innerHTML =
          '<span class="equip-slot-icon">' + def.emoji + '</span>' +
          '<span class="equip-slot-name">' + def.name + '</span>';
        (function (u) { slotEl.addEventListener('click', function () { unequipTreasure(u); }); })(uid);
      }
    }
    if (els.equipCountTag) {
      var maxSlots2 = (CONFIG.SECRET_REALM && CONFIG.SECRET_REALM.equipmentSlots) || 3;
      els.equipCountTag.textContent = state.equippedTreasures.length + '/' + maxSlots2;
    }

    // 背包
    if (els.invCount) els.invCount.textContent = state.inventory.length;
    if (els.invMax) {
      var maxInv = (CONFIG.SECRET_REALM && CONFIG.SECRET_REALM.maxInventorySize) || 24;
      els.invMax.textContent = maxInv;
    }
    if (els.treasureCombatPower) els.treasureCombatPower.textContent = formatNumber(computeCombatPower());

    if (els.treasureList) {
      var frag = document.createDocumentFragment();
      // 展示所有背包法宝（含已装备的）
      var seen = {};
      // 先已装备（高亮）
      var ordered = state.inventory.slice();
      ordered.sort(function (a, b) {
        var ea = state.equippedTreasures.indexOf(a.uid) >= 0 ? 0 : 1;
        var eb = state.equippedTreasures.indexOf(b.uid) >= 0 ? 0 : 1;
        if (ea !== eb) return ea - eb;
        var da = TREASURE_MAP[a.id] || {};
        var db = TREASURE_MAP[b.id] || {};
        return (db.tier || 1) - (da.tier || 1);
      });

      if (ordered.length === 0) {
        var empty = document.createElement('div');
        empty.style.cssText = 'grid-column:1/-1;text-align:center;font-size:11px;color:#A39B89;padding:10px 0;';
        empty.textContent = '行囊空空 · 历练与秘境皆可寻宝';
        frag.appendChild(empty);
      } else {
        for (var k = 0; k < ordered.length; k++) {
          if (seen[ordered[k].uid]) continue;
          seen[ordered[k].uid] = true;
          (function (inst) {
            var def = TREASURE_MAP[inst.id];
            if (!def) return;
            var isEquipped = state.equippedTreasures.indexOf(inst.uid) >= 0;
            var slotCount = state.equippedTreasures.length;
            var canEquip = !isEquipped && slotCount < ((CONFIG.SECRET_REALM && CONFIG.SECRET_REALM.equipmentSlots) || 3);

            var card = document.createElement('div');
            card.className = 'treasure-card' + (isEquipped ? ' is-owned' : '');
            card.innerHTML =
              '<span class="treasure-icon">' + def.emoji + '</span>' +
              '<span class="treasure-name">' + def.name + '</span>' +
              '<span class="treasure-tier treasure-tier-' + def.tier + '">' + (['', '凡品', '灵品', '仙品'][def.tier] || '') + '</span>' +
              '<span class="treasure-effect">' + describeTreasureEffect(def) + '</span>' +
              '<button class="treasure-btn" type="button"></button>';
            var btn = card.querySelector('.treasure-btn');
            if (isEquipped) {
              btn.textContent = '卸下';
              btn.classList.add('is-unequip');
              btn.addEventListener('click', function () { unequipTreasure(inst.uid); });
            } else {
              btn.textContent = '装备';
              btn.disabled = !canEquip;
              btn.addEventListener('click', function () { equipTreasure(inst.uid); });
            }
            frag.appendChild(card);
          })(ordered[k]);
        }
      }
      els.treasureList.innerHTML = '';
      els.treasureList.appendChild(frag);
    }
  }

  function describeTreasureEffect(def) {
    var e = def.effect || {};
    var texts = [];
    if (e.combat) texts.push('战力 +' + e.combat);
    if (e.yieldCultivation) texts.push('修为 +' + Math.round(e.yieldCultivation * 100) + '%');
    if (e.yieldStones) texts.push('灵石 +' + Math.round(e.yieldStones * 100) + '%');
    return texts.length ? texts.join(' · ') : (def.desc || '');
  }

  // ====== 秘境探索 ======
  var secretProgressTick = null;
  function startSecretExploration() {
    var sec = CONFIG.SECRET_REALM || {};
    if (state.secretExploring) return;
    var cost = sec.costStones || 50;
    if (state.stones < cost) {
      showToast('灵石不足', '探索需要 ' + cost + ' 灵石');
      return;
    }
    state.stones -= cost;
    state.secretExploring = true;
    state.secretEndsAt = Date.now() + (sec.durationMs || 8000);
    state.secretLastResult = null;
    addLog('踏入' + sec.name + '…（消耗 ' + cost + ' 灵石）');
    render();

    if (secretProgressTick) clearInterval(secretProgressTick);
    secretProgressTick = setInterval(function () {
      var elapsed = Date.now();
      var remain = state.secretEndsAt - elapsed;
      var total = sec.durationMs || 8000;
      var pct = Math.min(100, Math.max(0, 100 * (1 - remain / total)));
      if (els.secretProgressFill) els.secretProgressFill.style.width = pct + '%';
      if (els.secretProgressLabel) {
        if (remain > 0) els.secretProgressLabel.textContent = '探索中… ' + Math.ceil(remain / 1000) + 's';
        else els.secretProgressLabel.textContent = '探索中…';
      }
      if (remain <= 0) finishSecretExploration();
    }, 100);
  }

  function finishSecretExploration() {
    if (secretProgressTick) { clearInterval(secretProgressTick); secretProgressTick = null; }
    state.secretExploring = false;
    var sec = CONFIG.SECRET_REALM || {};
    var reward = sec.reward || {};

    // 秘境探索 50% 概率触发妖兽遭遇战；战斗胜利额外奖励叠加，失败损失修为
    var battleChance = sec.battleChance !== undefined ? sec.battleChance : 0.5;
    var triggeredBattle = Math.random() < battleChance;

    // 必掉至少 1 件法宝
    var treasures = [];
    var guaranteed = reward.treasureGuarantee !== false;
    if (guaranteed || Math.random() < 0.35) {
      var tid = pickRandomTreasure();
      var inst = createTreasureInstance(tid);
      if (inst) treasures.push({ uid: inst.uid, id: inst.id });
      else treasures.push(null);  // 背包满则不给
    }

    // 修为奖励（按境界浮动）
    var maxIdx = 3;
    var tierKey = (state.realmIndex >= maxIdx - 1) ? 'tier3Cultivation' : (state.realmIndex >= 1 ? 'tier2Cultivation' : 'tier1Cultivation');
    var baseCult = reward[tierKey] || 300;
    var gainedCult = Math.round(baseCult * (0.85 + Math.random() * 0.3));
    state.cultivation += gainedCult;

    // 小概率灵石
    var gainedStones = Math.round(30 + Math.random() * 120);
    state.stones += gainedStones;

    state.secretLastResult = {
      time: Date.now(),
      treasures: treasures.filter(Boolean),
      cultivation: gainedCult,
      stones: gainedStones,
      triggeredBattle: triggeredBattle
    };

    // 统计
    state.flags.secretVisits = (state.flags.secretVisits || 0) + 1;
    if (state.inventory.length > 0) state.flags.treasureOwned = true;

    // 日志（基础）
    var treasureNames = treasures.filter(Boolean).map(function (t) { var d = TREASURE_MAP[t.id]; return d ? d.emoji + d.name : ''; }).join('、');
    addLog('秘境归来 · 修为 +' + gainedCult + ' · 灵石 +' + gainedStones + (treasureNames ? ' · 获法宝 ' + treasureNames : ''), 'good');

    // Toast 结果（基础部分；战斗结果会另开战斗弹窗）
    var toastText = '修为 +' + gainedCult + ' · 灵石 +' + gainedStones;
    if (treasureNames) toastText += ' · ' + treasureNames;
    showToast('🗺 秘境归来', toastText, '🗺');

    if (triggeredBattle) runSecretBattle();

    render(); checkAllAchievements(); save();
  }

  function renderSecret() {
    var sec = CONFIG.SECRET_REALM || {};
    if (els.secretCost) els.secretCost.textContent = sec.costStones || 50;
    if (els.secretDuration) els.secretDuration.textContent = Math.round((sec.durationMs || 8000) / 1000);

    if (state.secretExploring) {
      if (els.secretBtn) { els.secretBtn.disabled = true; els.secretBtn.textContent = '探索中…'; }
    } else {
      if (els.secretBtn) {
        els.secretBtn.disabled = state.stones < (sec.costStones || 50);
        els.secretBtn.textContent = '探索 ' + (sec.name || '秘境');
      }
      if (els.secretProgressFill) {
        els.secretProgressFill.style.width = '0%';
        els.secretProgressFill.classList.remove('is-done');
      }
      if (els.secretProgressLabel) els.secretProgressLabel.textContent = '准备探索…';
    }

    if (els.secretLast) {
      var r = state.secretLastResult;
      if (r) {
        var names = r.treasures.map(function (t) { var d = TREASURE_MAP[t.id]; return d ? d.emoji + d.name : ''; }).filter(Boolean).join('、');
        var txt = '修为 +' + r.cultivation + ' · 灵石 +' + r.stones;
        if (names) txt += ' · 获 ' + names;
        els.secretLast.textContent = txt;
        els.secretLast.style.display = '';
        els.secretLast.className = 'secret-last';
      } else {
        els.secretLast.style.display = 'none';
      }
    }
  }

  function buyTalent(talentId) {
    var t = TALENT_MAP[talentId]; if (!t) return;
    if (state.unlockedTalents.indexOf(talentId) >= 0) return;
    if (state.soulPoints < t.price) return;
    state.soulPoints -= t.price;
    state.unlockedTalents.push(talentId);
    state.flags.talentOwned = true;
    addLog('解锁天赋：' + t.name + '（' + t.desc + '）', 'good');
    showToast('✦ 天赋觉醒', t.name + ' — ' + t.desc, '✦');
    render(); checkAllAchievements(); save();
  }

  // ====== 飞升 / 转生 ======
  function computeAscensionSoulPoints() {
    var asc = CONFIG.ASCENSION || {};
    var base = asc.soulPointsPerAscension || 20;
    var tier = asc.soulPointsPerTierBonus || 5;
    return base + state.ascensionCount * tier;
  }
  function computeAscensionInitialState() {
    var tfx = collectTalentEffects();
    var t_realm = tfx.initialRealm || 0;
    return {
      cultivation: tfx.initialCult || 0,
      stones: tfx.initialStones || 0,
      realmIndex: Math.min(t_realm, REALMS.length - 1)
    };
  }

  function tryAscension() {
    var asc = CONFIG.ASCENSION || {};
    var unlockRealm = asc.unlockRealm || '金丹';
    var unlockIdx = 0;
    for (var i = 0; i < REALMS.length; i++) if (REALMS[i].name === unlockRealm) { unlockIdx = i; break; }
    if (state.realmIndex < unlockIdx) return;
    var needed = asc.cultivationRequired || 5000;
    if (state.cultivation < needed) return;

    var nextSouls = computeAscensionSoulPoints();
    openAscensionModal(nextSouls);
  }

  // ====== 残卷核心函数 ======

  function addFragment(volId, count) {
    if (!state.fragments) state.fragments = {};
    if (!state.fragments[volId]) state.fragments[volId] = 0;
    state.fragments[volId] += count;
  }
  function pickVolumeToDrop() {
    if (!CONFIG.FRAGMENTS || CONFIG.FRAGMENTS.length === 0) return null;
    var candidates = CONFIG.FRAGMENTS.filter(function (f) {
      var need = f.fragmentsNeeded || 5;
      return (state.fragments[f.id] || 0) < need;
    });
    if (candidates.length === 0) candidates = CONFIG.FRAGMENTS.slice();
    candidates.sort(function (a, b) { return (state.fragments[a.id] || 0) - (state.fragments[b.id] || 0); });
    var top = candidates.slice(0, Math.min(2, candidates.length));
    return top[Math.floor(Math.random() * top.length)].id;
  }
  function dropFragmentFromSource(source, tier) {
    var cfg = FRAGMENT_DROP_CONFIG || {};
    var chance = 0;
    if (source === 'secretWin') {
      var sw = cfg.secretWin || { base: 0.35, eliteBonus: 0.15, bossBonus: 0.25 };
      chance = (sw.base || 0.35);
      if (tier === 'elite') chance += (sw.eliteBonus || 0);
      else if (tier === 'boss') chance += (sw.bossBonus || 0);
      if (state.rebelMode && ENDGAME_CONFIG.rebel && ENDGAME_CONFIG.rebel.secretAlwaysDropFragment) chance = 1;
    } else if (source === 'breakthrough') {
      chance = cfg.breakthrough || 0.55;
    } else if (source === 'eventTrigger') {
      chance = cfg.eventTrigger || 0.15;
    }
    chance = Math.min(0.95, chance + state.ascensionCount * (cfg.ascensionBonus || 0.10));
    if (Math.random() >= chance) return null;
    var vid = pickVolumeToDrop(); if (!vid) return null;
    addFragment(vid, 1);
    checkAndUnlockVolume(vid);
    return vid;
  }
  function checkAndUnlockVolume(volId) {
    if (state.unlockedVolumes[volId]) return false;
    var f = FRAGMENT_MAP[volId]; if (!f) return false;
    var need = f.fragmentsNeeded || 5;
    if (state.rebelMode && ENDGAME_CONFIG.rebel && ENDGAME_CONFIG.rebel.rebelFragmentsNeededBonus) {
      need += ENDGAME_CONFIG.rebel.rebelFragmentsNeededBonus;
    }
    if ((state.fragments[volId] || 0) < need) return false;
    state.unlockedVolumes[volId] = true;
    addLog('✦ 残卷 ' + f.tier + ' 集齐！上古残卷·' + f.tier + ' 浮出水面……', 'good');
    showToast('✦ 残卷集齐 ✦', f.tier + ' 卷已解锁，点击「真相」阅读真相', '✦');
    openVolumeModal(volId);
    renderFragments();
    return true;
  }
  function ensureFragments() {
    if (!state.fragments || typeof state.fragments !== 'object') {
      state.fragments = {};
      (CONFIG.FRAGMENTS || []).forEach(function (f) { state.fragments[f.id] = 0; });
    }
    if (!state.unlockedVolumes || typeof state.unlockedVolumes !== 'object') state.unlockedVolumes = {};
    (CONFIG.FRAGMENTS || []).forEach(function (f) { if (state.fragments[f.id] === undefined) state.fragments[f.id] = 0; });
  }
  function openVolumeModal(volId) {
    var f = FRAGMENT_MAP[volId]; if (!f || !els.volumeModal) return;
    if (els.volStoryEmoji) els.volStoryEmoji.textContent = f.emoji || '📖';
    if (els.volStoryTitle) els.volStoryTitle.textContent = f.name || '上古残卷';
    if (els.volStoryBody) els.volStoryBody.textContent = f.story || '';
    if (els.volStoryBuff && f.buff) {
      els.volStoryBuff.textContent = '★ ' + (f.buff.label || '永久属性加成') + ' （永久生效）';
    } else if (els.volStoryBuff) els.volStoryBuff.textContent = '★ 永久属性加成';
    els.volumeModal.classList.add('is-open'); els.volumeModal.setAttribute('aria-hidden', 'false');
  }
  function closeVolumeModal() {
    if (!els.volumeModal) return;
    els.volumeModal.classList.remove('is-open'); els.volumeModal.setAttribute('aria-hidden', 'true');
  }
  function renderFragments() {
    if (!els.volumeList || !CONFIG.FRAGMENTS) return;
    els.volumeList.innerHTML = '';
    for (var i = 0; i < CONFIG.FRAGMENTS.length; i++) {
      var f = CONFIG.FRAGMENTS[i];
      var count = state.fragments[f.id] || 0;
      var unlocked = !!state.unlockedVolumes[f.id];
      var totalNeed = f.fragmentsNeeded || 5;
      if (state.rebelMode && ENDGAME_CONFIG.rebel && ENDGAME_CONFIG.rebel.rebelFragmentsNeededBonus) {
        totalNeed += ENDGAME_CONFIG.rebel.rebelFragmentsNeededBonus;
      }
      var pct = Math.min(100, Math.round((count / totalNeed) * 100));
      var card = document.createElement('div');
      card.className = 'volume-card' + (unlocked ? ' is-unlocked' : '') + (count > 0 ? '' : ' is-empty');
      card.setAttribute('data-vol-id', f.id);
      card.innerHTML =
        '<span class="volume-card-tag">' + f.tier + '</span>' +
        '<div class="volume-card-head">' +
          '<div class="volume-card-emoji">' + (f.emoji || '📖') + '</div>' +
          '<div><div class="volume-card-title">' + f.name + '</div>' +
               '<div class="volume-card-sub">' + (unlocked ? '已解锁 · ' + (f.buff ? f.buff.label : '') : '未解锁') + '</div></div>' +
        '</div>' +
        '<div class="volume-card-progress"><div class="volume-card-progress-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="volume-card-count">' + count + ' / ' + totalNeed + '</div>' +
        '<div class="volume-card-buff">' + (f.buff ? ('★ ' + f.buff.label) : '') + '</div>';
      card.addEventListener('click', function () {
        var vid = this.getAttribute('data-vol-id');
        var def = FRAGMENT_MAP[vid];
        if (!def) return;
        if (state.unlockedVolumes[vid]) openVolumeModal(vid);
        else {
          var c = state.fragments[vid] || 0;
          showToast('残卷·' + def.tier, '还需 ' + (def.fragmentsNeeded - c) + ' 片碎片', '📖');
        }
      });
      els.volumeList.appendChild(card);
    }
    if (els.endgameFlagBanner) {
      var msgs = [];
      if (state.hasTruthSeeker) msgs.push('✦ 永久天赋·天道之眼 ✦ 仙魂 ×1.5');
      if (state.hasRebelOvercomer) msgs.push('⚔ 永久天赋·逆命者 ⚔ 挂机+25% · 突破必成 · 仙魂×2');
      els.endgameFlagBanner.hidden = msgs.length === 0;
      els.endgameFlagBanner.textContent = msgs.join('　|　');
    }
    if (els.rebelPanel) {
      var needPow = (ENDGAME_CONFIG.rebel && ENDGAME_CONFIG.rebel.rebelPowerNeeded) || 100;
      els.rebelPanel.hidden = !state.rebelMode;
      if (state.rebelMode) {
        if (els.rebelPowerFill) els.rebelPowerFill.style.width = Math.min(100, Math.round((state.rebelPower || 0) / needPow * 100)) + '%';
        if (els.rebelPowerVal) els.rebelPowerVal.textContent = (state.rebelPower || 0) + ' / ' + needPow;
      }
    }
    if (ascensionModalOpen) updateAscensionModalForEndgame();
  }
  function addRebelPower(delta) {
    if (!state.rebelMode) return;
    var cap = (ENDGAME_CONFIG.rebel && ENDGAME_CONFIG.rebel.rebelPowerNeeded) || 100;
    state.rebelPower = Math.min(cap, (state.rebelPower || 0) + delta);
  }

  var ascensionModalOpen = false;
  function openAscensionModal(gainedSouls) {
    ascensionModalOpen = true;
    var nextInit = computeAscensionInitialState();
    var nextRealmName = REALMS[nextInit.realmIndex] ? REALMS[nextInit.realmIndex].name : '炼气';
    if (els.ascensionCountLabel) els.ascensionCountLabel.textContent = state.ascensionCount;
    if (els.ascensionSouls) els.ascensionSouls.textContent = '✦ ' + gainedSouls;
    if (els.ascensionInitialRealm) els.ascensionInitialRealm.textContent = nextRealmName;
    if (els.ascensionInitialCult) els.ascensionInitialCult.textContent = nextInit.cultivation;
    if (els.ascensionInitialStones) els.ascensionInitialStones.textContent = nextInit.stones;
    if (els.ascensionModal) {
      els.ascensionModal.classList.add('is-open');
      els.ascensionModal.setAttribute('aria-hidden', 'false');
    }
    updateAscensionModalForEndgame();
    if (els.ascensionConfirm) els.ascensionConfirm.focus();
  }
  function closeAscensionModal() {
    ascensionModalOpen = false;
    els.ascensionModal.classList.remove('is-open');
    els.ascensionModal.setAttribute('aria-hidden', 'true');
  }
  function updateAscensionModalForEndgame() {
    var unlockedCount = countUnlockedVolumes();
    var collectedAllNormal = allVolumesCollected();  // 普通模式下 4×5 = 20 片
    var collectedAllRebel = false;
    if (state.rebelMode && ENDGAME_CONFIG.rebel) {
      // 逆命模式需要多一轮
      var ok = true;
      (CONFIG.FRAGMENTS || []).forEach(function (f) {
        var need = (f.fragmentsNeeded || 5) + ENDGAME_CONFIG.rebel.rebelFragmentsNeededBonus;
        if ((state.fragments[f.id] || 0) < need) ok = false;
      });
      collectedAllRebel = ok;
    }

    // 1) 逆命最终飞升按钮
    if (els.ascActionsRebelFinal) {
      var canRebelFinal = state.rebelMode && collectedAllRebel && (state.rebelPower || 0) >= (ENDGAME_CONFIG.rebel ? (ENDGAME_CONFIG.rebel.rebelPowerNeeded || 100) : 100);
      els.ascActionsRebelFinal.hidden = !canRebelFinal;
    }
    // 2) 终局选择面板（4 卷读完 + 非逆命）
    var showEndgame = !state.rebelMode && unlockedCount >= (ENDGAME_CONFIG.requiredVolumes || 4);
    if (els.ascEndgameChoice) els.ascEndgameChoice.hidden = !showEndgame;
    if (els.ascActionsEndgame) els.ascActionsEndgame.hidden = !showEndgame;
    if (els.ascTextNormal) els.ascTextNormal.hidden = showEndgame;
    if (els.ascActionsNormal) els.ascActionsNormal.hidden = showEndgame;
  }

  // 是否集齐四卷
  function allVolumesCollected() {
    if (!CONFIG.FRAGMENTS) return false;
    for (var i = 0; i < CONFIG.FRAGMENTS.length; i++) {
      var f = CONFIG.FRAGMENTS[i];
      // 每卷需要收集 (fragmentsNeeded + rebelFragmentsNeededBonus if rebelMode) 片才"集齐"
      var need = f.fragmentsNeeded || 5;
      if (state.rebelMode && ENDGAME_CONFIG.rebel && ENDGAME_CONFIG.rebel.rebelFragmentsNeededBonus) {
        need += ENDGAME_CONFIG.rebel.rebelFragmentsNeededBonus;
      }
      if ((state.fragments[f.id] || 0) < need) return false;
    }
    return true;
  }
  function countUnlockedVolumes() {
    var c = 0;
    if (CONFIG.FRAGMENTS) {
      for (var i = 0; i < CONFIG.FRAGMENTS.length; i++) if (state.unlockedVolumes[CONFIG.FRAGMENTS[i].id]) c++;
    }
    return c;
  }

  // 确认飞升：根据 endgameChoice 和 rebelMode 分别走不同分支
  function confirmAscension(choice) {
    choice = choice || (state.rebelMode ? 'rebel' : null);
    var gained = computeAscensionSoulPoints();

    // 终局：顺从天道 —— 先叠 soul bonus + 永久标记
    if (choice === 'submit' && allVolumesCollected() && countUnlockedVolumes() >= 4) {
      var sub = ENDGAME_CONFIG.submit || {};
      gained = Math.round(gained * (1 + (sub.soulBonus || 0)));
      state.hasTruthSeeker = true;
      state.endgameChoice = 'submit';
      addLog('✦ 顺从天道 ✦ 你选择了接受飞升。仙魂额外 +25%，获得永久天赋——天道之眼。', 'good');
      showToast('✦ 顺从天道 ✦', '仙魂 +' + gained + '，天道之眼天赋已激活', '✦');
    }
    // 逆命飞升（终极形态）—— 需要 rebelMode + 四卷额外 + rebelPower=100
    else if (choice === 'rebel_final' && state.rebelMode) {
      var rb = ENDGAME_CONFIG.rebel || {};
      if (allVolumesCollected() && (state.rebelPower || 0) >= (rb.rebelPowerNeeded || 100)) {
        gained = Math.round(gained * (rb.finalSoulMult || 5));
        state.hasRebelOvercomer = true;
        state.endgameChoice = 'rebel_final';
        addLog('⚔ 逆天飞升 ⚔ 你亲手打破了天道的枷锁！仙魂 ×5，获得永久天赋——逆命者！', 'good');
        showToast('⚔ 逆天飞升 ⚔', '仙魂 +' + gained + '，逆命者天赋已激活', '⚔');
      }
    }
    // 飞升进入逆命模式（拒绝正常飞升，保留当前轮回状态 + 开启 rebelMode）
    else if (choice === 'enter_rebel' && !state.rebelMode && countUnlockedVolumes() >= 4) {
      state.rebelMode = true;
      state.endgameChoice = 'enter_rebel';
      addLog('⚔ 逆天而行 ⚔ 你拒绝了飞升。轮回继续，但你已看清了天道的真面目。挂机速率大幅提升，突破必定成功。', 'good');
      showToast('⚔ 逆天而行 ⚔', '轮回延续，逆命之力已开启', '⚔');
      // 关闭弹窗，不清轮回状态（保持当前境界/修为，继续游玩）
      closeAscensionModal();
      render(); checkAllAchievements(); save();
      return;
    }

    state.soulPoints += gained;
    state.ascensionCount += 1;
    state.lastAscensionSouls = gained;  // 用于日志/提示

    var nextInit = computeAscensionInitialState();
    state.cultivation = nextInit.cultivation;
    state.stones = nextInit.stones;
    state.realmIndex = nextInit.realmIndex;

    // 清空当前轮回临时状态
    state.action = 'meditate';
    state.techniqueId = 'none';
    state.pillBreakthroughRateBonus = 0;
    state.pillBreakthroughGuard = false;
    state.ownedBeasts = {};
    state.inventory = [];
    state.equippedTreasures = [];
    state.secretExploring = false;
    state.secretEndsAt = 0;
    state.trainDropAccumulator = 0;
    state.secretLastResult = null;
    state.gardens = null;
    state.materials = {};
    state.crafting = null;
    state.trainNpcAccumulator = 0;
    // 因果轮回：先存上一世道心，再清零（用于飞升结局分支 + 转生开局身份）
    state.pastDaoHeart = state.daoHeart;
    state.daoHeart = 0;
    // 重伤状态属于当前轮回——飞升重置
    state.heavyInjuryUntil = 0;
    state.unlockedSpecialTechniques = [];
    // 逆命模式 / 逆命之力 属于当前轮回——飞升重置
    state.rebelMode = false;
    state.rebelPower = 0;
    state.endgameChoice = null;
    // 注意：fragments / unlockedVolumes / npcs / marriedNpc 都永久保留
    // 宗门：sectId / sectContrib / sectContribSpent / boughtSectShopItemIds / hasTechnique* / craftBonusPct 永久保留
    //       sectTaskProgress / sectTaskClaimed 是"当前日常"——飞升时重置
    state.sectTaskProgress = {};
    state.sectTaskClaimed = {};
    state.sectTasksRefreshedAt = Date.now();   // 新一轮日常从飞升时起算

    // 逆命者/天道之眼 永久标记已在上方写好

    // 飞升：立即 force 上传最新状态到云端（重开轮回是大事件）
    try { state._cachedCombatPower = computeCombatPower(); if (XIUXIAN_ONLINE && XIUXIAN_ONLINE.isEnabled()) XIUXIAN_ONLINE.forceUpload(state); } catch (e) {}
    // 全服播报：飞升
    try {
      if (XIUXIAN_ONLINE && XIUXIAN_ONLINE.isEnabled()) {
        XIUXIAN_ONLINE.publishWorldEvent(state, '飞升', 'ascension').then(function () { try { refreshWorldTicker(); } catch (e2) {} });
      }
    } catch (e) {}

    closeAscensionModal();
    addLog('飞升成功！累计飞升 ' + state.ascensionCount + ' 次，获得仙魂 +' + gained +
      '。转世入' + REALMS[state.realmIndex].name + '境', 'good');

    // 因果轮回：按道心分支弹飞升结局
    var tone = pickEndingTone(state.pastDaoHeart || 0);
    openEndingModal(tone);
  }

  // ====== 离线收益 ======
  function computeOfflineReward(lastTs, nowTs) {
    if (!lastTs || lastTs <= 0) return null;
    if (nowTs <= lastTs) return null;
    if (lastTs > nowTs + 60000) return null;
    var elapsedSec = Math.floor((nowTs - lastTs) / 1000);
    if (elapsedSec < 60) return null;
    elapsedSec = Math.min(elapsedSec, MAX_OFFLINE_SECONDS);
    var rates = perSecondRates();
    var eff = effectiveOfflineEfficiency();
    var cultGain = round1(elapsedSec * rates.cultivation * eff);
    var stoneGain = round1(elapsedSec * rates.stones * eff);
    if (cultGain <= 0 && stoneGain <= 0) return null;
    return { seconds: elapsedSec, cultivation: cultGain, stones: stoneGain };
  }

  function formatSeconds(total) {
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var parts = [];
    if (h) parts.push(h + '小时');
    if (m) parts.push(m + '分钟');
    return parts.join('');
  }

  function openOfflineModal(reward) {
    pendingOffline = reward;
    var text = '道友已游历 ' + formatSeconds(reward.seconds) + '，山中弟子代为修炼，带回：';
    if (reward.cultivation > 0) text += '\n· 修为 +' + formatNumber(reward.cultivation);
    if (reward.stones > 0) text += '\n· 灵石 +' + formatNumber(reward.stones);
    text += '\n（离线效率 ×0.8）';
    els.offlineText.textContent = text;
    els.offlineModal.classList.add('is-open');
    els.offlineModal.setAttribute('aria-hidden', 'false');
    els.offlineClaim.focus();
  }
  function closeOfflineModal() {
    els.offlineModal.classList.remove('is-open');
    els.offlineModal.setAttribute('aria-hidden', 'true');
    pendingOffline = null;
  }
  var pendingOffline = null;

  function claimOfflineReward() {
    if (!pendingOffline) return;
    var reward = pendingOffline;
    state.cultivation = round1(state.cultivation + reward.cultivation);
    state.stones = round1(state.stones + reward.stones);
    addLog('道友游历归来，收获修为 +' + formatNumber(reward.cultivation) +
      '，灵石 +' + formatNumber(reward.stones), 'good');
    pendingOffline = null;
    closeOfflineModal();
    render();
    checkAllAchievements();
    save();
  }

  // ====== 随机事件 ======
  var eventTimerId = null;
  function hasAnyModalOpen() {
    return (
      (els.storyModal && els.storyModal.classList.contains('is-open')) ||
      els.modal.classList.contains('is-open') ||
      els.offlineModal.classList.contains('is-open') ||
      els.eventModal.classList.contains('is-open') ||
      (ascensionModalOpen || (els.ascensionModal && els.ascensionModal.classList.contains('is-open')))
    );
  }
  function scheduleNextEvent() {
    if (eventTimerId) { clearTimeout(eventTimerId); eventTimerId = null; }
    var interval = CONFIG.eventInterval;
    if (!interval) return;
    var delay = interval.min + Math.random() * (interval.max - interval.min);
    eventTimerId = setTimeout(function () {
      eventTimerId = null;
      if (hasAnyModalOpen()) { scheduleNextEventWithDelay(5000); return; }
      triggerRandomEvent();
    }, delay);
  }
  function scheduleNextEventWithDelay(delay) {
    if (eventTimerId) clearTimeout(eventTimerId);
    eventTimerId = setTimeout(function () {
      eventTimerId = null;
      if (hasAnyModalOpen()) { scheduleNextEventWithDelay(5000); return; }
      triggerRandomEvent();
    }, delay);
  }
  function pickRandomEvent() {
    var events = CONFIG.EVENTS;
    if (!events || events.length === 0) return null;
    return events[Math.floor(Math.random() * events.length)];
  }
  function openEventModal(eventObj) {
    els.eventText.textContent = eventObj.text;
    els.eventChoices.innerHTML = '';
    for (var i = 0; i < eventObj.options.length; i++) {
      var opt = eventObj.options[i];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'event-choice';
      btn.textContent = opt.label;
      (function (o) {
        btn.addEventListener('click', function () { handleEventChoice(eventObj, o); });
      })(opt);
      els.eventChoices.appendChild(btn);
    }
    els.eventModal.classList.add('is-open');
    els.eventModal.setAttribute('aria-hidden', 'false');
    var first = els.eventChoices.querySelector('.event-choice');
    if (first) first.focus();
  }
  function closeEventModal() {
    els.eventModal.classList.remove('is-open');
    els.eventModal.setAttribute('aria-hidden', 'true');
  }
  function handleEventChoice(eventObj, option) {
    var eff = option.effect || {};
    var cultDelta = Number(eff.cultivation) || 0;
    var stoneDelta = Number(eff.stones) || 0;
    var daoDelta = Number(eff.daoHeart) || 0;
    var startCult = state.cultivation;
    var startStone = state.stones;
    var startDao = state.daoHeart;
    state.cultivation = round1(Math.max(0, state.cultivation + cultDelta));
    state.stones = round1(Math.max(0, state.stones + stoneDelta));
    state.daoHeart = clamp(state.daoHeart + daoDelta, -DAO_HEART_CONFIG.maxAbsDaoHeart, DAO_HEART_CONFIG.maxAbsDaoHeart);
    var kind = 'neutral';
    if (cultDelta < 0 || stoneDelta < 0 || daoDelta < -5) kind = 'bad';
    else if (cultDelta > 0 || stoneDelta > 0 || daoDelta > 5) kind = 'good';
    var summary = '【' + eventObj.id + '】选择「' + option.label + '」';
    var parts = [];
    var dC = state.cultivation - startCult;
    var dS = state.stones - startStone;
    var dD = state.daoHeart - startDao;
    if (dC !== 0) parts.push('修为 ' + (dC > 0 ? '+' : '') + formatNumber(dC));
    if (dS !== 0) parts.push('灵石 ' + (dS > 0 ? '+' : '') + formatNumber(dS));
    if (dD !== 0) parts.push('道心 ' + (dD > 0 ? '+' : '') + (dD).toFixed(0));
    addLog(summary + '：' + (parts.length ? parts.join('，') : '无变化'), kind);
    closeEventModal();

    // 随机事件有概率附法宝掉落
    var evChance = CONFIG.EVENT_TREASURE_DROP_CHANCE || 0.15;
    if (Math.random() < evChance) dropTreasureFrom('机缘');

    render();
    checkAllAchievements();
    save();
    scheduleNextEvent();
  }
  function triggerRandomEvent() {
    // 20% 概率改为 NPC 偶遇事件（替换随机事件）
    var enc = CONFIG.NPC_ENCOUNTER || {};
    if (Math.random() < (enc.eventInsertChance || 0.20)) {
      if (triggerNpcEncounter()) { scheduleNextEvent(); return; }  // NPC 事件已消费本次机会
    }
    // 随机事件有概率掉落残卷碎片
    var fragVid = dropFragmentFromSource('eventTrigger');
    if (fragVid) addLog('✦ 一阵怪风卷来一片残卷碎片……', 'neutral');
    var ev = pickRandomEvent();
    if (!ev) { scheduleNextEvent(); return; }
    openEventModal(ev);
  }

  // ====== tick / save / load ======
  function tick() {
    var rates = perSecondRates();
    state.cultivation = round1(state.cultivation + rates.cultivation);
    state.stones = round1(state.stones + rates.stones);
    state.playTimeMs += TICK_INTERVAL;

    // 历练 periodic treasure drop + NPC encounter
    if (state.action === 'train') {
      state.trainDropAccumulator += TICK_INTERVAL;
      state.trainNpcAccumulator += TICK_INTERVAL;
      var need = CONFIG.TRAIN_TREASURE_DROP_INTERVAL_MS || 15000;
      var chance = CONFIG.TRAIN_TREASURE_DROP_CHANCE || 0.04;
      if (state.trainDropAccumulator >= need) {
        state.trainDropAccumulator = 0;
        if (Math.random() < chance) dropTreasureFrom('历练');
      }
      var enc = CONFIG.NPC_ENCOUNTER || {};
      if (state.trainNpcAccumulator >= (enc.trainIntervalMs || 20000)) {
        state.trainNpcAccumulator = 0;
        if (!hasAnyModalOpen() && Math.random() < (enc.trainChance || 0.18)) {
          triggerNpcEncounter();
        }
      }
    }

    render();
    checkAllAchievements();

    // 福地 / 灵田生长推进 + 虫害/干旱判定 + 成熟状态刷新
    tickGardenIssues();
    renderGarden();

    // 因果轮回：重伤恢复
    tickHeavyInjury();
    updateHeavyInjuryBanner();
    // 丹炉 / 炼制推进
    updateCraft();

    // 宗门：打坐每秒推进 meditate_sec 任务（每 10 秒算 10 秒，每秒都加也行）
    if (state.sectId && state.action === 'meditate') {
      addSectTaskProgress('meditate_sec', 1);
    }
    // 宗门：每日任务刷新
    checkDailyTaskRefresh();
  }

  function save() {
    if (!gameBooted) return;   // 未登录不写档，避免覆盖旧存档
    try {
      state.lastSaveTs = Date.now();
      // 把最新战力塞给 leaderboard 用的 payload（buildPayload 读 _cachedCombatPower）
      try { state._cachedCombatPower = computeCombatPower(); } catch (e) {}
      var envelope = {
        __schema: CURRENT_SCHEMA,
        __appVersion: CURRENT_APP_VERSION,
        __account: currentAccount || '',
        __savedAt: state.lastSaveTs,
        state: state
      };
      localStorage.setItem(saveKeyForAccount(currentAccount), JSON.stringify(envelope));
      // 云端存档备份（每 60s 最多一次，避免刷爆请求量）
      if (currentAccount && !isGuestAccount(currentAccount) &&
          typeof XIUXIAN_ONLINE !== 'undefined' && XIUXIAN_ONLINE.isEnabled()) {
        var now = Date.now();
        if (now - lastCloudBackupAt > 60000) {
          lastCloudBackupAt = now;
          try { XIUXIAN_ONLINE.cloudSave(currentAccount, JSON.stringify(envelope)); } catch (e) {}
        }
      }
    } catch (err) {}
    // 节流推云端（30s 最多一次，境界/飞升变化会 force 立即推）
    try { if (typeof XIUXIAN_ONLINE !== 'undefined' && XIUXIAN_ONLINE.isEnabled()) XIUXIAN_ONLINE.upload(state); } catch (e) {}
  }

  // 存档版本迁移：用结构化 merge
  var DEFAULT_STATE = {
    cultivation: 0, stones: 0, realmIndex: 0, action: 'meditate', techniqueId: 'none',
    pillBreakthroughRateBonus: 0, pillBreakthroughGuard: false,

    // 神识 & 功法新机制 (CURRENT_SCHEMA=7)
    shenliMax: 10,
    ownedTechniques: [],
    totalTechniquePaidStones: 0,

    ownedBeasts: {}, unlockedAchievements: [], maxStonesEver: 0, playTimeMs: 0,
    flags: { firstBreakthroughDone: false, pillPurchased: false, ownAnyBeast: false, anyBeastMaxed: false, techniqueNonBase: false, talentOwned: false, treasureOwned: false, secretVisits: 0, storyOpened: false },
    daoHeart: 0, unlockedSpecialTechniques: [],
    soulPoints: 0, ascensionCount: 0, unlockedTalents: [],
    inventory: [], equippedTreasures: [],
    secretExploring: false, secretEndsAt: 0, secretLastResult: null,
    trainDropAccumulator: 0,
    gardens: null,
    materials: {}, craftProficiency: 0, crafting: null,
    npcs: null, marriedNpc: null, trainNpcAccumulator: 0,
    fragments: null, unlockedVolumes: {}, endgameChoice: null,
    rebelMode: false, rebelPower: 0,
    hasTruthSeeker: false, hasRebelOvercomer: false,

    // 永久累计数据（跨飞升轮回保留）
    signinStreak: 0,
    lastSigninDate: null,
    totalBattleKills: 0,

    lastSaveTs: 0, logs: [],

    // 宗门系统（sectId / 贡献 / 任务 / 永久效果）
    sectId: null, sectContrib: 0, sectContribSpent: 0,
    sectTaskProgress: {}, sectTaskClaimed: {}, sectTasksRefreshedAt: 0,
    boughtSectShopItemIds: {},
    hasTechniqueVirtuous: false, hasTechniqueEvil: false, craftBonusPct: 0,

    // 镇妖塔
    towerCleared: 0,         // 最高已通关层数（0 = 未通关）
    towerLastSweepAt: 0      // 上次扫荡时间戳
  };

  function load() {
    var raw;
    var primaryKey = saveKeyForAccount(currentAccount);
    var LEGACY_KEYS = [primaryKey];
    // 免登录测试号：独立存档，不碰真实账号的旧档
    if (currentAccount && !isGuestAccount(currentAccount)) {
      // 已登录但该道号还没有存档 → 允许继承升级前的单机存档（仅一次）
      LEGACY_KEYS.push(SAVE_KEY, LEGACY_SAVE_KEY_V2, LEGACY_SAVE_KEY_V1);
    }
    var parsed = null, savedState = null, schemaVersion = 0;

    for (var ki = 0; ki < LEGACY_KEYS.length; ki++) {
      try { raw = localStorage.getItem(LEGACY_KEYS[ki]); } catch (err) { raw = null; }
      if (!raw) continue;
      try { parsed = JSON.parse(raw); } catch (err) { raw = null; continue; }
      if (!parsed || typeof parsed !== 'object') continue;

      // v3/v2 envelope 结构
      if (typeof parsed.__schema === 'number' && parsed.state && typeof parsed.state === 'object') {
        savedState = parsed.state;
        schemaVersion = parsed.__schema;
      } else if (parsed.cultivation !== undefined || parsed.stones !== undefined) {
        savedState = parsed;
        schemaVersion = parsed.__schema || (ki === 0 ? 2 : 1);
      }

      if (savedState) {
        // 清理旧键（保留当前道号自己的存档）
        if (LEGACY_KEYS[ki] !== primaryKey) {
          try { localStorage.removeItem(LEGACY_KEYS[ki]); } catch (e) {}
        }
        break;
      }
    }

    if (!savedState) return;

    // ---- 统一进入 schema-agnostic 合并逻辑 ----
    state.cultivation = (typeof savedState.cultivation === 'number' && savedState.cultivation >= 0) ? savedState.cultivation : DEFAULT_STATE.cultivation;
    state.stones = (typeof savedState.stones === 'number' && savedState.stones >= 0) ? savedState.stones : DEFAULT_STATE.stones;

    var index = -1;
    if (typeof savedState.realmIndex === 'number') { index = Math.floor(savedState.realmIndex); }
    else if (typeof savedState.realm === 'string') {
      for (var i = 0; i < REALMS.length; i++) if (REALMS[i].name === savedState.realm) { index = i; break; }
    }
    state.realmIndex = (index >= 0 && index < REALMS.length) ? index : 0;

    state.action = (savedState.action && ACTIONS[savedState.action]) ? savedState.action : DEFAULT_STATE.action;
    state.techniqueId = (savedState.techniqueId === 'none' || (savedState.techniqueId && TECHNIQUE_MAP[savedState.techniqueId]))
      ? savedState.techniqueId : DEFAULT_STATE.techniqueId;
    state.pillBreakthroughRateBonus = (typeof savedState.pillBreakthroughRateBonus === 'number' && savedState.pillBreakthroughRateBonus >= 0)
      ? savedState.pillBreakthroughRateBonus : 0;
    state.pillBreakthroughGuard = (typeof savedState.pillBreakthroughGuard === 'boolean') ? savedState.pillBreakthroughGuard : false;

    state.ownedBeasts = (savedState.ownedBeasts && typeof savedState.ownedBeasts === 'object') ? savedState.ownedBeasts : {};
    state.unlockedAchievements = Array.isArray(savedState.unlockedAchievements) ? savedState.unlockedAchievements : [];
    state.maxStonesEver = (typeof savedState.maxStonesEver === 'number' && savedState.maxStonesEver >= 0) ? savedState.maxStonesEver : state.stones;
    state.playTimeMs = (typeof savedState.playTimeMs === 'number' && savedState.playTimeMs >= 0) ? savedState.playTimeMs : 0;

    state.soulPoints = (typeof savedState.soulPoints === 'number' && savedState.soulPoints >= 0) ? savedState.soulPoints : 0;
    state.ascensionCount = (typeof savedState.ascensionCount === 'number' && savedState.ascensionCount >= 0) ? savedState.ascensionCount : 0;
    state.unlockedTalents = Array.isArray(savedState.unlockedTalents) ? savedState.unlockedTalents : [];

    // 道心
    if (typeof savedState.daoHeart === 'number') {
      state.daoHeart = clamp(savedState.daoHeart, -DAO_HEART_CONFIG.maxAbsDaoHeart, DAO_HEART_CONFIG.maxAbsDaoHeart);
    } else {
      state.daoHeart = 0;
    }
    state.unlockedSpecialTechniques = Array.isArray(savedState.unlockedSpecialTechniques) ? savedState.unlockedSpecialTechniques : [];

    // v3: 法宝 + 秘境
    state.inventory = Array.isArray(savedState.inventory) ? savedState.inventory.slice(0, 24) : [];
    state.equippedTreasures = Array.isArray(savedState.equippedTreasures) ? savedState.equippedTreasures.slice(0, 3) : [];
    // 确保已装备的 uid 都在 inventory 里
    state.equippedTreasures = state.equippedTreasures.filter(function (u) {
      for (var k = 0; k < state.inventory.length; k++) if (state.inventory[k].uid === u) return true;
      return false;
    });

    // 法宝实例字段补齐：强化/洗练
    state.inventory.forEach(function (inst) { ensureTreasureRefineDefaults(inst); });

    state.secretExploring = (typeof savedState.secretExploring === 'boolean') ? savedState.secretExploring : false;
    state.secretEndsAt = (typeof savedState.secretEndsAt === 'number' && savedState.secretEndsAt > 0) ? savedState.secretEndsAt : 0;
    state.secretLastResult = savedState.secretLastResult && typeof savedState.secretLastResult === 'object' ? savedState.secretLastResult : null;
    state.trainDropAccumulator = (typeof savedState.trainDropAccumulator === 'number' && savedState.trainDropAccumulator >= 0) ? savedState.trainDropAccumulator : 0;

    // v4: 洞天福地 / 灵田种植
    var cfgGarden = CONFIG.GARDEN || { slots: 4 };
    var slots = cfgGarden.slots || 4;
    if (Array.isArray(savedState.gardens)) {
      state.gardens = [];
      for (var gi = 0; gi < slots; gi++) {
        var g = savedState.gardens[gi];
        if (g && typeof g === 'object') {
          state.gardens.push({
            herbId: (typeof g.herbId === 'string') ? g.herbId : null,
            plantedAt: (typeof g.plantedAt === 'number' && g.plantedAt >= 0) ? g.plantedAt : 0,
            harvestAt: (typeof g.harvestAt === 'number' && g.harvestAt >= 0) ? g.harvestAt : 0,
            issue: (g.issue && typeof g.issue === 'object') ? { type: g.issue.type, startedAt: g.issue.startedAt } : { type: null, startedAt: 0 }
          });
        } else {
          state.gardens.push({ herbId: null, plantedAt: 0, harvestAt: 0, issue: { type: null, startedAt: 0 } });
        }
      }
    } else {
      state.gardens = null;  // ensureGarden() 会在启动时初始化
    }

    // v5: 丹炉 / 炼器
    if (savedState.materials && typeof savedState.materials === 'object' && !Array.isArray(savedState.materials)) {
      var mats = {};
      for (var mk in savedState.materials) {
        var mv = savedState.materials[mk];
        if (typeof mv === 'number' && mv >= 0) mats[mk] = Math.floor(mv);
      }
      state.materials = mats;
    } else {
      state.materials = {};
    }
    state.craftProficiency = (typeof savedState.craftProficiency === 'number' && savedState.craftProficiency >= 0)
      ? Math.floor(savedState.craftProficiency) : 0;
    if (savedState.crafting && typeof savedState.crafting === 'object') {
      state.crafting = {
        recipeId: (typeof savedState.crafting.recipeId === 'string') ? savedState.crafting.recipeId : null,
        startedAt: (typeof savedState.crafting.startedAt === 'number' && savedState.crafting.startedAt > 0) ? savedState.crafting.startedAt : 0,
        endsAt: (typeof savedState.crafting.endsAt === 'number' && savedState.crafting.endsAt > 0) ? savedState.crafting.endsAt : 0
      };
      // recipeId 非法则清空
      if (!state.crafting.recipeId || !RECIPE_MAP[state.crafting.recipeId]) state.crafting = null;
    } else {
      state.crafting = null;
    }

    // v6: 仙缘 / NPC 好感度（跨轮回永久保留）
    var allNpcIds = Object.keys(NPC_MAP);
    var npcs = [];
    if (Array.isArray(savedState.npcs)) {
      // { id, affection, storyDone50, storyDone100, married }
      for (var ni = 0; ni < allNpcIds.length; ni++) {
        var nid = allNpcIds[ni];
        var hit = null;
        for (var nj = 0; nj < savedState.npcs.length; nj++) {
          var s = savedState.npcs[nj];
          if (s && s.id === nid) { hit = s; break; }
        }
        npcs.push({
          id: nid,
          affection: hit && typeof hit.affection === 'number' ? Math.max(0, Math.min(100, Math.floor(hit.affection))) : 0,
          storyDone50: !!(hit && hit.storyDone50),
          storyDone100: !!(hit && hit.storyDone100),
          married: !!(hit && hit.married)
        });
      }
    } else {
      // 旧档：从 marriedNpc 推断或全新
      for (var nk = 0; nk < allNpcIds.length; nk++) {
        npcs.push({ id: allNpcIds[nk], affection: 0, storyDone50: false, storyDone100: false, married: false });
      }
    }
    state.npcs = npcs;

    if (typeof savedState.marriedNpc === 'string' && NPC_MAP[savedState.marriedNpc]) {
      state.marriedNpc = savedState.marriedNpc;
      // 同步 married flag
      for (var nm = 0; nm < state.npcs.length; nm++) {
        if (state.npcs[nm].id === savedState.marriedNpc) state.npcs[nm].married = true;
      }
    } else {
      state.marriedNpc = null;
      // 如果数组里有 married=true 的 NPC，选第一位为道侣（数据修复）
      for (var no = 0; no < state.npcs.length; no++) {
        if (state.npcs[no].married) { state.marriedNpc = state.npcs[no].id; break; }
      }
    }
    state.trainNpcAccumulator = 0;

    // v7: 残卷 / 真相 / 逆天终局（跨轮回永久保留）
    state.fragments = {};
    (CONFIG.FRAGMENTS || []).forEach(function (f) { state.fragments[f.id] = 0; });
    if (savedState.fragments && typeof savedState.fragments === 'object') {
      for (var fid in savedState.fragments) {
        if (typeof savedState.fragments[fid] === 'number' && state.fragments[fid] !== undefined) {
          state.fragments[fid] = Math.max(0, Math.floor(savedState.fragments[fid]));
        }
      }
    }
    if (savedState.unlockedVolumes && typeof savedState.unlockedVolumes === 'object') {
      state.unlockedVolumes = {};
      (CONFIG.FRAGMENTS || []).forEach(function (f) {
        state.unlockedVolumes[f.id] = !!savedState.unlockedVolumes[f.id];
      });
    } else {
      state.unlockedVolumes = {};
    }
    state.endgameChoice = null;  // 每次新轮回重置
    // rebelMode / rebelPower 是"当前轮回的状态"——飞升清空 rebelMode，保留 rebelPower 其实没意义，也重置
    state.rebelMode = false;
    state.rebelPower = 0;
    // 永久终局标记：只有 confirmAscension 触发 submit/rebel_final 才设置，跨所有轮回永久
    state.hasTruthSeeker = !!savedState.hasTruthSeeker;
    state.hasRebelOvercomer = !!savedState.hasRebelOvercomer;

    // ====== 宗门系统迁移 ======
    if (savedState.sectId) {
      state.sectId = savedState.sectId;
      var sectDef = CONFIG.SECTS.find(function (s) { return s.id === savedState.sectId; });
      if (!sectDef) state.sectId = null;
    }
    state.sectContrib = Math.max(0, Math.floor(savedState.sectContrib || 0));
    state.sectContribSpent = Math.max(0, Math.floor(savedState.sectContribSpent || 0));
    state.hasTechniqueVirtuous = !!savedState.hasTechniqueVirtuous;
    state.hasTechniqueEvil = !!savedState.hasTechniqueEvil;
    state.craftBonusPct = Math.max(0, Math.floor(savedState.craftBonusPct || 0));
    if (savedState.boughtSectShopItemIds && typeof savedState.boughtSectShopItemIds === 'object') {
      state.boughtSectShopItemIds = savedState.boughtSectShopItemIds;
    }
    // 日常任务重置状态（每日自然刷新；无 savedState 就给初始值）
    state.sectTaskProgress = (savedState.sectTaskProgress && typeof savedState.sectTaskProgress === 'object') ? savedState.sectTaskProgress : {};
    state.sectTaskClaimed  = (savedState.sectTaskClaimed  && typeof savedState.sectTaskClaimed  === 'object') ? savedState.sectTaskClaimed  : {};
    state.sectTasksRefreshedAt = savedState.sectTasksRefreshedAt || Date.now();

    // 镇妖塔
    state.towerCleared = Math.max(0, Math.floor(savedState.towerCleared || 0));
    state.towerLastSweepAt = Math.max(0, Math.floor(savedState.towerLastSweepAt || 0));

    // 永久累计数据（CURRENT_SCHEMA=6 新增）
    state.signinStreak = Math.max(0, Math.floor(savedState.signinStreak || 0));
    state.lastSigninDate = (typeof savedState.lastSigninDate === 'string' && savedState.lastSigninDate.length > 0) ? savedState.lastSigninDate : null;
    state.totalBattleKills = Math.max(0, Math.floor(savedState.totalBattleKills || 0));

    // 神识 & 功法新机制（CURRENT_SCHEMA=7 新增，永久保留）
    state.shenliMax = Math.max(10, Math.floor(savedState.shenliMax || 10));
    if (Array.isArray(savedState.ownedTechniques)) {
      state.ownedTechniques = savedState.ownedTechniques.filter(function (id) { return TECHNIQUE_MAP[id] || SPECIAL_TECHNIQUE_MAP[id]; });
    } else {
      state.ownedTechniques = [];
    }
    state.totalTechniquePaidStones = Math.max(0, Math.floor(savedState.totalTechniquePaidStones || 0));
    // techniqueId 强制在 ownedTechniques 里（或 none）
    if (state.techniqueId && state.techniqueId !== 'none' && state.ownedTechniques.indexOf(state.techniqueId) === -1) {
      state.techniqueId = 'none';
    }

    state.flags = Object.assign({}, DEFAULT_STATE.flags, savedState.flags || {});
    if (Object.keys(state.ownedBeasts).length > 0) state.flags.ownAnyBeast = true;
    if (state.techniqueId !== 'none') state.flags.techniqueNonBase = true;
    if (state.unlockedTalents.length > 0) state.flags.talentOwned = true;
    if (state.inventory.length > 0) state.flags.treasureOwned = true;

    state.lastSaveTs = (typeof savedState.lastSaveTs === 'number' && savedState.lastSaveTs > 0) ? savedState.lastSaveTs : 0;

    if (Array.isArray(savedState.logs)) {
      state.logs = [];
      for (var j = 0; j < savedState.logs.length; j++) {
        var l = savedState.logs[j];
        if (l && typeof l === 'object' && typeof l.t === 'number' && typeof l.text === 'string') {
          state.logs.push({
            t: l.t,
            text: l.text.slice(0, 120),
            kind: (l.kind === 'good' || l.kind === 'bad') ? l.kind : 'neutral'
          });
        }
      }
      if (state.logs.length > MAX_LOGS) state.logs = state.logs.slice(state.logs.length - MAX_LOGS);
    }

    // 迁移后立刻以新版格式回写一次，确保玩家下次打开拿到 v2
    if (schemaVersion !== CURRENT_SCHEMA) {
      save();
    }
  }

  // ====== 行动 / 功法 / 丹药 ======
  function selectAction(id) {
    if (!ACTIONS[id] || id === state.action) return;
    state.action = id;
    render();
  }
  function shenliUsed() {
    if (!state.techniqueId || state.techniqueId === 'none') return 0;
    var t = TECHNIQUE_MAP[state.techniqueId];
    if (!t) return 0;
    return t.shenliCost || 0;
  }
  function selectTechnique(id) {
    if (!id) return;
    if (state.techniqueId === id) return;
    var isSpecial = !!SPECIAL_TECHNIQUE_MAP[id];
    if (id !== 'none' && !TECHNIQUE_MAP[id] && !isSpecial) return;

    // 非特殊功法：必须已学会（花钱买过或洗点返还的）
    if (id !== 'none' && TECHNIQUE_MAP[id]) {
      if (state.ownedTechniques.indexOf(id) === -1) {
        showToast('尚未学会', '请先在商行购买此功法', '📖');
        return;
      }
      // 神识检查
      var t = TECHNIQUE_MAP[id];
      var cost = t.shenliCost || 0;
      if (cost > state.shenliMax) {
        showToast('神识不足', t.name + ' 占用神识 ' + cost + '，当前上限仅 ' + state.shenliMax, '🧠');
        return;
      }
    }

    state.techniqueId = id;
    if (id !== 'none') state.flags.techniqueNonBase = true;

    // 特殊功法切换时微调道心
    var name, daoDelta = 0;
    if (id === 'none') name = '无';
    else if (TECHNIQUE_MAP[id]) name = TECHNIQUE_MAP[id].name;
    else {
      var sp = SPECIAL_TECHNIQUE_MAP[id];
      name = sp.name;
      if (sp.daoHeartBonus) daoDelta = sp.daoHeartBonus;
      if (sp.daoHeartPenalty) daoDelta = sp.daoHeartPenalty;
    }
    if (daoDelta !== 0) {
      state.daoHeart = clamp(state.daoHeart + daoDelta, -DAO_HEART_CONFIG.maxAbsDaoHeart, DAO_HEART_CONFIG.maxAbsDaoHeart);
    }

    addLog('切换功法：' + name + (daoDelta ? '（道心 ' + (daoDelta > 0 ? '+' : '') + daoDelta + '）' : ''), daoDelta > 0 ? 'good' : daoDelta < 0 ? 'bad' : 'neutral');
    render(); checkAllAchievements(); save();
  }

  // ====== 功法：购买 / 洗点 ======
  function buyTechnique(id) {
    var t = TECHNIQUE_MAP[id];
    if (!t) return;
    if (state.ownedTechniques.indexOf(id) !== -1) { showToast('已学会', t.name + ' 已在行囊中', '📖'); return; }
    var price = t.price || 200;
    if (state.stones < price) { showToast('灵石不足', t.name + ' 售价 ' + price + ' 灵石', '❌'); return; }
    state.stones -= price;
    state.ownedTechniques.push(id);
    state.totalTechniquePaidStones = Math.max(0, Math.floor(state.totalTechniquePaidStones || 0) + price);
    showToast('学会功法', t.name + '！神识占用 ' + (t.shenliCost || 0), '📖');
    addLog('购入功法：' + t.name + '（' + price + ' 灵石 · 神识占用 ' + (t.shenliCost || 0) + '）', 'good');
    save(); render();
  }
  function washAllTechniques() {
    if (state.ownedTechniques.length === 0) { showToast('无需洗点', '尚未学会任何功法', '📖'); return; }
    // 返还 60% 的灵石（以历史总花费算）
    var refund = Math.floor((state.totalTechniquePaidStones || 0) * 0.6);
    if (refund > 0) state.stones = round1(state.stones + refund);
    state.ownedTechniques = [];
    state.techniqueId = 'none';
    state.totalTechniquePaidStones = 0;
    showToast('洗点完成', '返还灵石 +' + refund, '♻️');
    addLog('功法洗点 · 已学全部遗忘 · 返还灵石 ' + refund, 'neutral');
    save(); render();
  }
  function buyPill(pillId) {
    var pill = PILL_MAP[pillId]; if (!pill) return;
    if (state.stones < pill.price) return;
    state.stones = round1(state.stones - pill.price);
    state.flags.pillPurchased = true;
    if (pill.kind === 'cultivation') {
      var g = pill.effect && typeof pill.effect.cultivation === 'number' ? pill.effect.cultivation : 0;
      state.cultivation = round1(state.cultivation + g);
      addLog('服食' + pill.name + '，修为 +' + formatNumber(g), 'good');
    } else if (pill.kind === 'breakthrough_rate') {
      var b = pill.effect && typeof pill.effect.rateBonus === 'number' ? pill.effect.rateBonus : 0;
      state.pillBreakthroughRateBonus = Math.min(1, state.pillBreakthroughRateBonus + b);
      addLog('服食' + pill.name + '，下次突破成功率 +' + Math.round(b * 100) + '%', 'good');
    } else if (pill.kind === 'breakthrough_guard') {
      state.pillBreakthroughGuard = true;
      addLog('服食' + pill.name + '，下次突破失败可免扣修为', 'good');
    }
    render(); checkAllAchievements(); save();
  }

  // ====== 天劫小游戏 ======
  var tribulationActive = false;
  var tribulation = {
    shield: 100, maxShield: 100,
    endsAt: 0,
    tickTimerId: null, hitTimerId: null,
    clickCooldownUntil: 0,
    hasConsumedGuard: false,
    targetRealmName: '',
    resultSuccess: false,
    callback: null,   // function(success)
    guardPillAvailable: false,
    usedGuardPill: false,
    ended: false
  };

  function tribRealmParams(realmName) {
    var dm = (TRIBULATION_CONFIG.hitDamageByRealm || {})[realmName] || { min: 6, max: 10, spawnMsMin: 700, spawnMsMax: 1200 };
    return dm;
  }

  function startTribulation(targetRealmName, guardPillAvailable, callback) {
    var cfg = TRIBULATION_CONFIG;
    var realm = tribRealmParams(targetRealmName);
    tribulation.shield = cfg.initialShield;
    tribulation.maxShield = cfg.initialShield;
    tribulation.endsAt = Date.now() + cfg.durationMs;
    tribulation.clickCooldownUntil = 0;
    tribulation.hasConsumedGuard = false;
    tribulation.targetRealmName = targetRealmName;
    tribulation.resultSuccess = false;
    tribulation.callback = callback;
    tribulation.guardPillAvailable = !!guardPillAvailable;
    tribulation.usedGuardPill = false;
    tribulation.ended = false;

    // UI 重置
    if (els.tribulationSky) els.tribulationSky.innerHTML = '';
    if (els.tribResult) { els.tribResult.hidden = true; els.tribResult.classList.remove('is-success', 'is-fail'); }
    if (els.tribGuardTag) els.tribGuardTag.hidden = !guardPillAvailable;
    if (els.tribChargeBtn) { els.tribChargeBtn.classList.remove('is-disabled'); els.tribChargeBtn.disabled = false; }
    if (els.tribHint) els.tribHint.textContent = '运转灵力以抵挡雷劫——点越快，护盾越厚！';
    if (els.tribTargetRealm) els.tribTargetRealm.textContent = targetRealmName;
    renderTribulationUI();

    tribulationActive = true;
    if (els.tribulationModal) {
      els.tribulationModal.classList.add('is-open');
      els.tribulationModal.setAttribute('aria-hidden', 'false');
    }

    // 倒计时 + 护盾刷新（每 100ms）
    tribulation.tickTimerId = setInterval(function () {
      if (!tribulationActive || tribulation.ended) return;
      var now = Date.now();
      var remain = Math.max(0, tribulation.endsAt - now);
      if (remain <= 0) { endTribulation(); return; }
      renderTribulationUI(remain);
    }, 100);

    // 雷劫掉落循环：用 setTimeout 递归，每次间隔随机
    scheduleNextLightning();
  }

  function scheduleNextLightning() {
    if (!tribulationActive || tribulation.ended) return;
    var r = tribRealmParams(tribulation.targetRealmName);
    var delay = r.spawnMsMin + Math.random() * (r.spawnMsMax - r.spawnMsMin);
    tribulation.hitTimerId = setTimeout(function () {
      spawnLightningHit();
      scheduleNextLightning();
    }, delay);
  }

  function spawnLightningHit() {
    if (!tribulationActive || tribulation.ended) return;
    var r = tribRealmParams(tribulation.targetRealmName);
    var dmg = Math.round(r.min + Math.random() * (r.max - r.min));
    // 护心丹吸收首次雷劫
    if (tribulation.guardPillAvailable && !tribulation.hasConsumedGuard) {
      tribulation.hasConsumedGuard = true;
      tribulation.usedGuardPill = true;
      dmg = 0;
      addLightningBolt(dmg, true);
    } else {
      tribulation.shield = Math.max(0, tribulation.shield - dmg);
      addLightningBolt(dmg, false);
      if (tribulation.shield <= 0) { endTribulation(); }
    }
    renderTribulationUI();
  }

  function addLightningBolt(dmg, absorbed) {
    if (!els.tribulationSky) return;
    var sky = els.tribulationSky;
    // 闪光
    var flash = document.createElement('div');
    flash.className = 'tribulation-flash';
    sky.appendChild(flash);
    setTimeout(function () { try { sky.removeChild(flash); } catch (e) {} }, 320);
    // 闪电 emoji
    var bolt = document.createElement('div');
    bolt.className = 'lightning-bolt';
    bolt.style.left = (Math.random() * 80 + 5) + '%';
    bolt.textContent = '⚡';
    sky.appendChild(bolt);
    setTimeout(function () { try { sky.removeChild(bolt); } catch (e) {} }, 800);
    // 击中圈
    var hit = document.createElement('div');
    hit.className = 'lightning-hit';
    var left = Math.random() * 70 + 15;
    var top = Math.random() * 60 + 20;
    hit.style.left = left + '%';
    hit.style.top = top + '%';
    sky.appendChild(hit);
    setTimeout(function () { try { sky.removeChild(hit); } catch (e) {} }, 360);

    // 护盾归零前扣血时，也可以显示伤害数值（optional）
    // 若 absorbed，额外显示"护心丹护体"
    if (absorbed && els.tribHint) {
      els.tribHint.textContent = '🌸 护心丹化去第一道雷劫！';
      setTimeout(function () { if (els.tribHint) els.tribHint.textContent = '运转灵力以抵挡雷劫——点越快，护盾越厚！'; }, 1200);
    } else if (dmg > 12 && els.tribHint) {
      els.tribHint.textContent = '⚠ 雷霆万钧！护盾 -' + dmg;
      setTimeout(function () { if (els.tribHint) els.tribHint.textContent = '运转灵力以抵挡雷劫——点越快，护盾越厚！'; }, 900);
    }
  }

  function renderTribulationUI(remainMs) {
    // 倒计时
    if (els.tribCountdown) {
      var sec = Math.ceil((remainMs !== undefined ? remainMs : Math.max(0, tribulation.endsAt - Date.now())) / 1000);
      els.tribCountdown.textContent = sec;
      if (sec <= 3) els.tribCountdown.classList.add('is-warn');
      else els.tribCountdown.classList.remove('is-warn');
    }
    // 护盾
    if (els.tribShieldFill) {
      var pct = Math.max(0, Math.min(100, Math.round(tribulation.shield / tribulation.maxShield * 100)));
      els.tribShieldFill.style.width = pct + '%';
      if (pct < 30) els.tribShieldFill.classList.add('is-low'); else els.tribShieldFill.classList.remove('is-low');
    }
    if (els.tribShieldText) els.tribShieldText.textContent = Math.round(tribulation.shield) + ' / ' + tribulation.maxShield;
  }

  function chargeTribulation() {
    if (!tribulationActive || tribulation.ended) return;
    var now = Date.now();
    if (now < tribulation.clickCooldownUntil) return;
    tribulation.clickCooldownUntil = now + TRIBULATION_CONFIG.clickCooldownMs;
    tribulation.shield = Math.min(tribulation.maxShield, tribulation.shield + TRIBULATION_CONFIG.shieldOnClick);
    renderTribulationUI();
  }

  function endTribulation() {
    if (!tribulationActive || tribulation.ended) return;
    tribulation.ended = true;
    // 清定时器
    if (tribulation.tickTimerId) { clearInterval(tribulation.tickTimerId); tribulation.tickTimerId = null; }
    if (tribulation.hitTimerId) { clearTimeout(tribulation.hitTimerId); tribulation.hitTimerId = null; }

    var success = tribulation.shield > 0;
    tribulation.resultSuccess = success;
    if (els.tribChargeBtn) { els.tribChargeBtn.classList.add('is-disabled'); els.tribChargeBtn.disabled = true; }

    // 显示结果
    if (els.tribResult) {
      els.tribResult.hidden = false;
      els.tribResult.classList.add(success ? 'is-success' : 'is-fail');
    }
    if (els.tribResultIcon) els.tribResultIcon.textContent = success ? '☀' : '💥';
    if (els.tribResultText) {
      if (success) {
        els.tribResultText.textContent = '你撑过了 ' + tribulation.targetRealmName + ' 之劫！\n' +
          '灵气充盈全身，道基愈发稳固。';
        // 金光特效
        try {
          document.body.classList.add('trib-win-glow');
          setTimeout(function () { document.body.classList.remove('trib-win-glow'); }, 600);
        } catch (e) {}
      } else {
        els.tribResultText.textContent = '天雷轰顶，道基破碎……\n' +
          (tribulation.usedGuardPill ? '护心丹已耗尽，再无退路。' : '护心丹亦未能救你。');
      }
    }

    // 关闭弹窗并回调
    setTimeout(function () {
      closeTribulationModal();
      var cb = tribulation.callback;
      tribulation.callback = null;
      if (cb) {
        // 天劫严重失败：护心丹也未救 → 重伤
        if (!success) {
          // 护心丹如果被 usedGuardPill=true 吸收了第一击但还是护盾耗尽——也判重伤
          setHeavyInjury('劫雷破体，道基破碎');
        }
        cb(success, tribulation.usedGuardPill);
      }
    }, 1200);
  }

  function closeTribulationModal() {
    tribulationActive = false;
    tribulation.ended = true;
    if (tribulation.tickTimerId) { clearInterval(tribulation.tickTimerId); tribulation.tickTimerId = null; }
    if (tribulation.hitTimerId) { clearTimeout(tribulation.hitTimerId); tribulation.hitTimerId = null; }
    if (els.tribulationSky) els.tribulationSky.innerHTML = '';
    if (els.tribulationModal) {
      els.tribulationModal.classList.remove('is-open');
      els.tribulationModal.setAttribute('aria-hidden', 'true');
    }
  }

  // ====== 宗门系统 ======

  function ensureSectState() {
    if (!state.sectTaskProgress || typeof state.sectTaskProgress !== 'object') state.sectTaskProgress = {};
    if (!state.sectTaskClaimed  || typeof state.sectTaskClaimed  !== 'object') state.sectTaskClaimed  = {};
    if (!state.boughtSectShopItemIds || typeof state.boughtSectShopItemIds !== 'object') state.boughtSectShopItemIds = {};
    if (!state.sectId) return;
    if (!state.sectTasksRefreshedAt || state.sectTasksRefreshedAt <= 0) state.sectTasksRefreshedAt = Date.now();
    CONFIG.SECT_TASKS.forEach(function (t) {
      if (state.sectTaskProgress[t.id] == null) state.sectTaskProgress[t.id] = 0;
      if (state.sectTaskClaimed[t.id] == null) state.sectTaskClaimed[t.id] = false;
    });
  }

  function checkDailyTaskRefresh() {
    if (!state.sectId) return;
    ensureSectState();
    var now = Date.now();
    var refreshMs = (CONFIG.SECT_CONFIG && CONFIG.SECT_CONFIG.dailyRefreshMs) || (24 * 3600 * 1000);
    if (!state.sectTasksRefreshedAt) state.sectTasksRefreshedAt = now;
    if (now - state.sectTasksRefreshedAt >= refreshMs) {
      // 刷新：所有任务 progress / claimed 清零
      state.sectTaskProgress = {};
      state.sectTaskClaimed = {};
      CONFIG.SECT_TASKS.forEach(function (t) {
        state.sectTaskProgress[t.id] = 0;
        state.sectTaskClaimed[t.id] = false;
      });
      state.sectTasksRefreshedAt = now;
      addLog('✦ 宗门日常已刷新，新一天的任务等道友完成', 'neutral');
      render();
      save();
    }
  }

  function addSectTaskProgress(kind, delta) {
    if (!state.sectId) return;
    ensureSectState();
    var task = null;
    for (var i = 0; i < CONFIG.SECT_TASKS.length; i++) {
      if (CONFIG.SECT_TASKS[i].kind === kind) { task = CONFIG.SECT_TASKS[i]; break; }
    }
    if (!task) return;
    if (state.sectTaskClaimed[task.id]) return; // 已领取，不再加
    state.sectTaskProgress[task.id] = Math.min(task.goal, (state.sectTaskProgress[task.id] || 0) + delta);
    if (state.sectTaskProgress[task.id] >= task.goal && !state.sectTaskClaimed[task.id]) {
      addLog('✦ 宗门日常完成：' + task.name + '，可前往宗门领取贡献', 'neutral');
    }
    // 轻量 render（只刷新宗门任务面板即可，但简单起见每次都 refresh 一下）
    // 避免每秒 render 太频繁——这里只改 state 里的数据，render() 在 tick 末尾会被调用
  }

  function joinSect(sectId) {
    if (state.sectId) return;
    var sect = CONFIG.SECTS.find(function (s) { return s.id === sectId; });
    if (!sect) return;
    state.sectId = sectId;
    // 道心加成
    if (sect.daoHeartBias) state.daoHeart = Math.max(-100, Math.min(100, state.daoHeart + sect.daoHeartBias));
    // 初始化日常任务
    state.sectTaskProgress = {};
    state.sectTaskClaimed = {};
    CONFIG.SECT_TASKS.forEach(function (t) {
      state.sectTaskProgress[t.id] = 0;
      state.sectTaskClaimed[t.id] = false;
    });
    state.sectTasksRefreshedAt = Date.now();
    addLog('✦ 拜入【' + sect.name + '】· ' + sect.tagline, 'good');
    showToast('✦ 宗门选择', '加入' + sect.name, sect.emoji);
    ensureSectState();
    render();
    save();
  }

  function currentSectRank() {
    var current = CONFIG.SECT_RANKS[0];
    for (var i = CONFIG.SECT_RANKS.length - 1; i >= 0; i--) {
      if (state.sectContrib >= CONFIG.SECT_RANKS[i].need) { current = CONFIG.SECT_RANKS[i]; break; }
    }
    return current;
  }

  function sectRankIndex() {
    var idx = 0;
    for (var i = 0; i < CONFIG.SECT_RANKS.length; i++) {
      if (state.sectContrib >= CONFIG.SECT_RANKS[i].need) idx = i;
    }
    return idx;
  }

  function claimSectTask(taskId) {
    if (!state.sectId) return;
    ensureSectState();
    var task = null;
    for (var i = 0; i < CONFIG.SECT_TASKS.length; i++) {
      if (CONFIG.SECT_TASKS[i].id === taskId) { task = CONFIG.SECT_TASKS[i]; break; }
    }
    if (!task) return;
    if (state.sectTaskClaimed[taskId]) return;
    if ((state.sectTaskProgress[taskId] || 0) < task.goal) return;
    state.sectContrib += task.contrib;
    state.sectTaskClaimed[taskId] = true;
    addLog('✦ 完成宗门日常【' + task.name + '】，贡献 +' + task.contrib + '，累计 ' + state.sectContrib, 'good');
    showToast('✦ 贡献+' + task.contrib, task.name + ' · 完成', task.emoji);
    render();
    save();
  }

  function buySectShopItem(itemId) {
    if (!state.sectId) return;
    var sect = CONFIG.SECTS.find(function (s) { return s.id === state.sectId; });
    if (!sect) return;
    var item = null;
    for (var i = 0; i < sect.shopItems.length; i++) {
      if (sect.shopItems[i].id === itemId) { item = sect.shopItems[i]; break; }
    }
    if (!item) return;
    if (state.boughtSectShopItemIds[itemId]) { showToast('已兑换过', item.name, item.emoji); return; }
    if ((state.sectContrib - state.sectContribSpent) < item.cost) { showToast('贡献不足', '需要 ' + item.cost, item.emoji); return; }

    // 扣费
    state.sectContribSpent += item.cost;

    // 应用效果
    switch (item.kind) {
      case 'stones':
        state.stones = round1(state.stones + 1000);
        addLog('✦ 宗门俸禄：灵石 +1000', 'good');
        break;
      case 'technique_virtuous':
        state.hasTechniqueVirtuous = true;
        addLog('✦ 习得【太虚心法·残页】：永久 +8% 修为 +5% 灵石', 'good');
        break;
      case 'technique_evil':
        state.hasTechniqueEvil = true;
        addLog('✦ 习得【血煞功·残页】：永久 +15% 打坐修为', 'good');
        break;
      case 'reset_talents':
        // 简化：给 1 个仙魂点（用户可在天赋面板再点）
        state.soulPoints = (state.soulPoints || 0) + 1;
        addLog('✦ 使用' + item.name + '：修为 + 仙魂 +1（可重新解锁天赋）', 'good');
        break;
      case 'craft_rate':
        state.craftBonusPct = Math.min(40, (state.craftBonusPct || 0) + 5);
        addLog('✦ 炼器加成提升：当前炼制成功率 +' + state.craftBonusPct + '%', 'good');
        break;
      default:
        break;
    }

    state.boughtSectShopItemIds[itemId] = true;
    showToast('✦ 兑换成功', item.name + ' · -' + item.cost + ' 贡献', item.emoji);
    render();
    save();
  }

  function renderSect() {
    ensureSectState();

    // 未加入宗门 → 显示两个选择
    if (!state.sectId) {
      if (els.sectJoinCard) els.sectJoinCard.hidden = false;
      if (els.sectJoinedCard) els.sectJoinedCard.hidden = true;
      if (els.sectTaskCard) els.sectTaskCard.hidden = true;
      if (els.sectShopCard) els.sectShopCard.hidden = true;
      if (els.sectJoinGrid) {
        els.sectJoinGrid.innerHTML = '';
        CONFIG.SECTS.forEach(function (s) {
          var card = document.createElement('div');
          card.className = 'sect-join-card' + (s.id === 'evil' ? ' is-evil' : '');
          card.innerHTML = '<div class="sect-join-emoji">' + s.emoji + '</div>' +
            '<div class="sect-join-name">' + s.name + '</div>' +
            '<div class="sect-join-tagline">' + s.tagline + '</div>' +
            '<div class="sect-join-choose">拜入此宗</div>';
          card.addEventListener('click', function () { joinSect(s.id); });
          els.sectJoinGrid.appendChild(card);
        });
      }
      return;
    }

    // 已加入宗门
    if (els.sectJoinCard) els.sectJoinCard.hidden = true;
    if (els.sectJoinedCard) els.sectJoinedCard.hidden = false;
    if (els.sectTaskCard) els.sectTaskCard.hidden = false;
    if (els.sectShopCard) els.sectShopCard.hidden = false;

    var sect = CONFIG.SECTS.find(function (s) { return s.id === state.sectId; });
    var rank = currentSectRank();
    var rankIdx = sectRankIndex();
    var nextRank = CONFIG.SECT_RANKS[rankIdx + 1];

    if (els.sectEmoji) els.sectEmoji.textContent = sect.emoji;
    if (els.sectName) els.sectName.textContent = sect.name;
    if (els.sectTagline) els.sectTagline.textContent = sect.tagline;

    if (els.sectRankBadge) {
      els.sectRankBadge.textContent = rank.name + ' · 修为 ×' + rank.cultMul.toFixed(2);
      els.sectRankBadge.classList.remove('is-inner', 'is-core');
      if (rank.id === 'inner') els.sectRankBadge.classList.add('is-inner');
      if (rank.id === 'core') els.sectRankBadge.classList.add('is-core');
    }

    if (els.sectContribTotal) els.sectContribTotal.textContent = state.sectContrib;
    if (els.sectContribAvail) els.sectContribAvail.textContent = Math.max(0, state.sectContrib - state.sectContribSpent);

    if (els.sectRankFill && els.sectRankText) {
      if (nextRank) {
        var prevNeed = rank.need;
        var span = Math.max(1, nextRank.need - prevNeed);
        var pct = Math.round(Math.min(100, Math.max(0, (state.sectContrib - prevNeed) / span * 100)));
        els.sectRankFill.style.width = pct + '%';
        els.sectRankText.textContent = rank.name + ' · ' + state.sectContrib + ' / ' + nextRank.need;
      } else {
        els.sectRankFill.style.width = '100%';
        els.sectRankText.textContent = rank.name + ' · 已满级';
      }
    }

    // 每日刷新倒计时提示
    if (els.sectDailyRefreshHint) {
      var refreshMs = (CONFIG.SECT_CONFIG && CONFIG.SECT_CONFIG.dailyRefreshMs) || (24 * 3600 * 1000);
      var remain = Math.max(0, refreshMs - (Date.now() - (state.sectTasksRefreshedAt || Date.now())));
      var h = Math.floor(remain / 3600000);
      var m = Math.floor((remain % 3600000) / 60000);
      els.sectDailyRefreshHint.textContent = '下次刷新 ' + h + 'h ' + m + 'm 后';
    }

    // 任务列表
    if (els.sectTaskList) {
      els.sectTaskList.innerHTML = '';
      CONFIG.SECT_TASKS.forEach(function (t) {
        var progress = state.sectTaskProgress[t.id] || 0;
        var claimed = !!state.sectTaskClaimed[t.id];
        var done = progress >= t.goal;

        var item = document.createElement('div');
        item.className = 'sect-task-item' + (done ? ' is-done' : '') + (claimed ? ' is-claimed' : '');

        var pct = Math.min(100, Math.round(progress / t.goal * 100));
        var claimBtn;
        if (claimed) {
          claimBtn = '<button class="sect-task-claim is-claimed" disabled>已领取</button>';
        } else if (done) {
          claimBtn = '<button class="sect-task-claim" data-task="' + t.id + '">领取</button>';
        } else {
          claimBtn = '<button class="sect-task-claim" disabled>未完成</button>';
        }

        item.innerHTML =
          '<div class="sect-task-emoji">' + t.emoji + '</div>' +
          '<div class="sect-task-body">' +
            '<div class="sect-task-name">' + t.name + '</div>' +
            '<div class="sect-task-desc">' + t.desc + '</div>' +
            '<div class="sect-task-prog"><div class="sect-task-prog-fill" style="width:' + pct + '%"></div></div>' +
          '</div>' +
          '<div class="sect-task-reward"><b>✦ ' + t.contrib + '</b><br><span>贡献</span></div>' +
          claimBtn;

        if (!claimed && done) {
          var btn = item.querySelector('button.sect-task-claim');
          if (btn) btn.addEventListener('click', function () { claimSectTask(t.id); });
        }
        els.sectTaskList.appendChild(item);
      });
    }

    // 宗门商店
    if (els.sectShopGrid && sect) {
      els.sectShopGrid.innerHTML = '';
      var availContrib = Math.max(0, state.sectContrib - state.sectContribSpent);
      sect.shopItems.forEach(function (it) {
        var owned = !!state.boughtSectShopItemIds[it.id];
        var canBuy = !owned && availContrib >= it.cost;

        var div = document.createElement('div');
        div.className = 'sect-shop-item' + (owned ? ' is-owned' : '') + (canBuy ? '' : ' is-disabled');

        div.innerHTML =
          '<div class="sect-shop-emoji">' + it.emoji + '</div>' +
          '<div class="sect-shop-name">' + it.name + '</div>' +
          '<div class="sect-shop-desc">' + it.desc + '</div>' +
          '<div class="sect-shop-cost">✦ ' + it.cost + '</div>';

        if (!owned && canBuy) {
          div.addEventListener('click', function () { buySectShopItem(it.id); });
        }
        els.sectShopGrid.appendChild(div);
      });
    }
  }

  // ====== 镇妖塔 ======

  function towerMonsterPower(floor) {
    var t = CONFIG.TOWER || {};
    var power = Math.round((t.basePower || 280) * Math.pow(floor, t.powerExponent || 1.65));
    // 首领层额外 +30%
    if (floor === (t.bossFloorId || 100)) power = Math.round(power * 1.30);
    return power;
  }

  function towerMonsterName(floor) {
    var t = CONFIG.TOWER || {};
    var names = t.monsterNames || ['妖兽'];
    var idx = Math.min(names.length - 1, Math.floor((floor - 1) / 10));
    var base = names[idx];
    var suffix = (floor % (t.eliteEvery || 10) === 0) ? t.monsterEliteSuffix : '';
    if (floor === (t.bossFloorId || 100)) suffix = t.monsterBossSuffix;
    return base + suffix;
  }

  function towerMonsterEmoji(floor) {
    var list = ['🦊','🐺','🐍','🐲','🐻','🦅','👻','🦏','😈','👑'];
    var idx = Math.min(list.length - 1, Math.floor((floor - 1) / 10));
    return list[idx];
  }

  function towerNextFloor() { return Math.min((CONFIG.TOWER && CONFIG.TOWER.totalFloors) || 100, state.towerCleared + 1); }

  function openTowerModal() {
    renderTowerModal();
    if (els.towerModal) {
      els.towerModal.classList.add('is-open');
      els.towerModal.setAttribute('aria-hidden', 'false');
    }
  }
  function closeTowerModal() {
    if (els.towerModal) {
      els.towerModal.classList.remove('is-open');
      els.towerModal.setAttribute('aria-hidden', 'true');
    }
  }

  function renderTowerModal() {
    var myPower = computeCombatPower();
    var next = towerNextFloor();
    var t = CONFIG.TOWER || {};
    var total = t.totalFloors || 100;

    if (els.towerMyPower) els.towerMyPower.textContent = formatNumber(myPower);
    if (els.towerClearedCount) els.towerClearedCount.textContent = state.towerCleared + ' / ' + total;
    if (els.towerNextFloor) els.towerNextFloor.textContent = (next > total) ? '已至塔顶 · ' + t.monsterBossSuffix : '第 ' + next + ' 层';
    if (els.towerMonsterName) els.towerMonsterName.textContent = towerMonsterName(next);
    if (els.towerMonsterPower) els.towerMonsterPower.textContent = formatNumber(towerMonsterPower(next));
    if (els.towerMonsterEmoji) els.towerMonsterEmoji.textContent = towerMonsterEmoji(next);

    // 扫荡按钮：每日一次，有已通关层
    if (els.towerSweepBtn) {
      var sweepMs = t.sweepDailyMs || (24 * 3600 * 1000);
      var canSweep = state.towerCleared >= 1 && (Date.now() - state.towerLastSweepAt) >= sweepMs;
      if (state.towerCleared < 1) {
        els.towerSweepBtn.disabled = true;
        els.towerSweepBtn.textContent = '（无已通关层）';
      } else if (canSweep) {
        els.towerSweepBtn.disabled = false;
        els.towerSweepBtn.textContent = '一键扫荡已通关层';
      } else {
        var remain = sweepMs - (Date.now() - state.towerLastSweepAt);
        var h = Math.floor(remain / 3600000);
        var m = Math.floor((remain % 3600000) / 60000);
        els.towerSweepBtn.disabled = true;
        els.towerSweepBtn.textContent = '扫荡冷却 ' + h + 'h ' + m + 'm';
      }
    }

    // 挑战按钮
    if (els.towerChallengeBtn) {
      if (next > total) {
        els.towerChallengeBtn.disabled = true;
        els.towerChallengeBtn.textContent = '✦ 塔顶已破，前无来者';
      } else {
        var monPower = towerMonsterPower(next);
        els.towerChallengeBtn.disabled = false;
        els.towerChallengeBtn.textContent = '⚔ 挑战第 ' + next + ' 层';
        if (myPower < monPower) els.towerChallengeBtn.textContent += '（战力不足）';
      }
    }

    // 楼层 grid
    if (els.towerFloorGrid) {
      els.towerFloorGrid.innerHTML = '';
      var startFloor = Math.max(1, state.towerCleared - 14);
      var endFloor = Math.min(total, startFloor + 19);
      // 保证最后一层也显示
      if (endFloor === total - 1) endFloor = total;
      for (var f = startFloor; f <= endFloor; f++) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tower-floor-btn';
        btn.textContent = f;
        if (f <= state.towerCleared) btn.classList.add('is-cleared');
        else if (f === next) btn.classList.add('is-current');
        else btn.classList.add('is-locked');
        if (f === (t.bossFloorId || 100)) btn.textContent = '👑';
        btn.title = '第 ' + f + ' 层 · ' + towerMonsterName(f) + ' · 战力 ' + towerMonsterPower(f);
        els.towerFloorGrid.appendChild(btn);
      }
      // 首尾补省略号提示
      if (startFloor > 1) {
        var first = document.createElement('div');
        first.style.gridColumn = '1 / -1';
        first.style.textAlign = 'center';
        first.style.fontSize = '9px';
        first.style.color = '#A67B4F';
        first.textContent = '…前 ' + (startFloor - 1) + ' 层已通关…';
        els.towerFloorGrid.insertBefore(first, els.towerFloorGrid.firstChild);
      }
    }

    // 结果区默认隐藏
    if (els.towerResult) els.towerResult.hidden = true;
  }

  function challengeTower() {
    var next = towerNextFloor();
    var t = CONFIG.TOWER || {};
    var total = t.totalFloors || 100;
    if (next > total) { showToast('已到塔顶', '恭喜道友！', '👑'); return; }

    var myPower = computeCombatPower();
    var monPower = towerMonsterPower(next);

    // 经验：必须先领奖再下一层（防失败后丢失奖励）— 这里是"一层一层推"，不涉及跳过
    // 直接战力对比（爬塔核心逻辑）
    var win = myPower >= monPower;

    if (els.towerResult) { els.towerResult.hidden = false; els.towerResult.classList.remove('is-win', 'is-fail'); }

    if (!win) {
      // 镇妖塔严重失败：妖兽战力 ≥ 玩家 2 倍 → 重伤
      var critFailMul = (HEAVY_INJURY_CONFIG.critFailThresholdMul != null) ? HEAVY_INJURY_CONFIG.critFailThresholdMul : 0.50;
      var isCrit = myPower * critFailMul <= monPower;  // myPower <= monPower/2
      addLog('✦ 镇妖塔第 ' + next + ' 层失败 · ' + towerMonsterName(next) + ' 战力 ' + formatNumber(monPower) + ' ，道友当前 ' + formatNumber(myPower) + '，请继续修炼', 'bad');
      if (isCrit) {
        setHeavyInjury('妖兽反噬，道基受创');
      }
      showToast('⚔ 战力不足', '第 ' + next + ' 层 败北', '💥');
      if (els.towerResult) {
        els.towerResult.classList.add('is-fail');
        els.towerResult.innerHTML = '第 ' + next + ' 层 · ' + towerMonsterEmoji(next) + ' ' + towerMonsterName(next) + '<br>' +
          '妖兽战力 <b>' + formatNumber(monPower) + '</b> · 道友当前 <b>' + formatNumber(myPower) + '</b><br>' +
          '<span style="color:#6B0F0F">战力不足，请继续修炼！</span>';
      }
      renderTowerModal();
      return;
    }

    // 胜利！
    var reward = t.reward || {};
    var stones = reward.stonesFirst ? reward.stonesFirst(next) : 0;
    var cult = reward.cultFirst ? reward.cultFirst(next) : 0;
    state.stones = round1(state.stones + stones);
    state.cultivation = round1(state.cultivation + cult);
    state.towerCleared = next;  // 直接通关一层
    state.totalBattleKills = Math.max(0, Math.floor(state.totalBattleKills || 0) + 1);

    // 精英层：必掉强化石（简化：直接给炼器 +5%）
    if (t.eliteEvery && next % t.eliteEvery === 0 && next !== (t.bossFloorId || 100)) {
      state.craftBonusPct = Math.min(40, (state.craftBonusPct || 0) + 5);
      addLog('✦ 镇妖塔精英层：获得法宝强化石 · 炼器成功率 +5%（当前 +' + state.craftBonusPct + '%）', 'good');
    }
    // 每 10 层：悟道茶 → 永久 +5 神识上限
    if (next % 10 === 0) {
      state.shenliMax = Math.max(10, (state.shenliMax || 10) + 5);
      addMaterial('mat_shenli_tea', 1);
      addLog('🍵 镇妖塔第 ' + next + ' 层：悟道茶 · 永久神识上限 +5（当前 ' + state.shenliMax + '）', 'good');
      showToast('🍵 悟道茶', '第 ' + next + ' 层！神识上限 +5', '🍵');
    }
    // 100 层首领：必掉神器（注入 treasure system）
    if (next === (t.bossFloorId || 100)) {
      // 给一个神器 treasure
      var supreme = { id: 'tower_supreme_' + Date.now(), name: '镇塔神器', rarity: 'supreme', combat: 5000, emoji: '👑', source: '镇妖塔' };
      state.inventory.push(supreme);
      addLog('✦ 镇妖塔塔顶 · 【' + towerMonsterName(next) + '】败 · 获神器「镇塔神器」（战力 +5000）', 'good');
    }

    addLog('✦ 镇妖塔第 ' + next + ' 层 · ' + towerMonsterName(next) + ' 败 · 灵石 +' + formatNumber(stones) + ' · 修为 +' + formatNumber(cult), 'good');
    showToast('⚔ 首通成功', '第 ' + next + ' 层', towerMonsterEmoji(next));

    if (els.towerResult) {
      els.towerResult.classList.add('is-win');
      var lines = '第 ' + next + ' 层 · ' + towerMonsterEmoji(next) + ' ' + towerMonsterName(next) + '<br>';
      lines += '灵石 <b>+' + formatNumber(stones) + '</b> · 修为 <b>+' + formatNumber(cult) + '</b>';
      if (t.eliteEvery && next % t.eliteEvery === 0 && next !== (t.bossFloorId || 100)) lines += '<br>✦ 精英奖励：炼器成功率 +5%';
      if (next === (t.bossFloorId || 100)) lines += '<br>👑 神器入手！';
      els.towerResult.innerHTML = lines;
    }

    renderTowerModal();
    render();
    save();
  }

  function sweepTower() {
    if (state.towerCleared < 1) { showToast('无层可扫', '请先通关至少一层', '🏯'); return; }
    var t = CONFIG.TOWER || {};
    var sweepMs = t.sweepDailyMs || (24 * 3600 * 1000);
    if (Date.now() - state.towerLastSweepAt < sweepMs) {
      showToast('冷却中', '每天可扫荡一次', '🏯'); return;
    }

    var totalStones = 0;
    for (var f = 1; f <= state.towerCleared; f++) {
      totalStones += t.reward && t.reward.stonePerSweep ? t.reward.stonePerSweep(f) : 10;
    }
    state.stones = round1(state.stones + totalStones);
    state.towerLastSweepAt = Date.now();

    addLog('✦ 镇妖塔扫荡 · ' + state.towerCleared + ' 层 · 灵石 +' + formatNumber(totalStones), 'good');
    showToast('✦ 扫荡成功', '灵石 +' + formatNumber(totalStones), '💰');

    renderTowerModal();
    render();
    save();
  }

  function renderTower() {
    var t = CONFIG.TOWER || {};
    var total = t.totalFloors || 100;
    var sweepMs = t.sweepDailyMs || (24 * 3600 * 1000);
    var canSweep = state.towerCleared >= 1 && (Date.now() - state.towerLastSweepAt) >= sweepMs;
    var sub = '已通关 ' + state.towerCleared + ' / ' + total + ' 层';
    if (canSweep) sub += ' · 可扫荡';
    else if (state.towerCleared >= 1) sub += ' · 扫荡冷却';
    // 旧入口（已从秘境移除，保留容错）
    if (els.towerEntrySub) els.towerEntrySub.textContent = sub;
    // 新 page 入口
    if (els.towerPageSub) els.towerPageSub.textContent = sub;
  }

  // ====== 签到系统 ======
  function getTodayString() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  function parseDateOnly(str) {
    if (!str) return 0;
    var parts = str.split('-');
    if (parts.length !== 3) return 0;
    var y = Number(parts[0]), m = Number(parts[1]) - 1, day = Number(parts[2]);
    return new Date(y, m, day).getTime();
  }
  function checkDailySignin() {
    var today = getTodayString();
    // 从未签到 → 直接标为今日未领（弹签到）
    // 今日已领 → 不弹
    if (state.lastSigninDate === today) return;
    // 断签检查：上次签到距今 ≥ 2 天（容错：凌晨登录视为同一天）→ streak 归零
    if (state.lastSigninDate) {
      var lastTs = parseDateOnly(state.lastSigninDate);
      var nowMidnight = new Date(); nowMidnight.setHours(0, 0, 0, 0);
      var diffDays = Math.floor((nowMidnight.getTime() - lastTs) / 86400000);
      if (diffDays >= 2) {
        state.signinStreak = 0;
        addLog('仙途中断，连续签到已重置。', 'neutral');
      }
    }
    // 给玩家一个"今日待领"状态 → 启动时弹签到
    openSigninModal();
  }

  function openSigninModal() {
    if (!els.signinModal) return;
    renderSigninModal();
    els.signinModal.classList.add('is-open');
    els.signinModal.setAttribute('aria-hidden', 'false');
  }
  function closeSigninModal() {
    if (!els.signinModal) return;
    els.signinModal.classList.remove('is-open');
    els.signinModal.setAttribute('aria-hidden', 'true');
  }
  function computeSigninReward() {
    var cfg = CONFIG.SIGNIN_CONFIG || {};
    var week = cfg.weeklyBonus || [100, 200, 300, 400, 500, 600, 1000];
    var dayIdx = Math.max(0, (state.signinStreak) % 7);  // streak=0 时显示 D1
    var bonus = week[dayIdx] || 0;
    var stones = (cfg.dailyStones || 500) + bonus;
    var tickets = cfg.dailyLotteryTickets || 0;
    return { stones: stones, tickets: tickets, dayIdx: dayIdx };
  }
  function renderSigninModal() {
    var cfg = CONFIG.SIGNIN_CONFIG || {};
    var today = getTodayString();
    var alreadyClaimed = state.lastSigninDate === today;
    if (els.signinStreakVal) {
      var showDay = alreadyClaimed ? state.signinStreak : (state.signinStreak + 1);
      if (state.signinStreak === 0 && !alreadyClaimed) showDay = 1;
      els.signinStreakVal.textContent = '第 ' + showDay + ' 天';
    }
    var reward = computeSigninReward();
    if (alreadyClaimed) {
      if (els.signinStones) els.signinStones.textContent = '已领取';
      if (els.signinTickets) els.signinTickets.textContent = '已领取';
      if (els.signinClaimBtn) { els.signinClaimBtn.disabled = true; els.signinClaimBtn.textContent = '今日已领'; }
    } else {
      if (els.signinStones) els.signinStones.textContent = '+' + formatNumber(reward.stones);
      if (els.signinTickets) els.signinTickets.textContent = '+' + reward.tickets;
      if (els.signinClaimBtn) { els.signinClaimBtn.disabled = false; els.signinClaimBtn.textContent = '领取福利'; }
    }
    // 7 天网格
    if (els.signinWeekGrid) {
      els.signinWeekGrid.innerHTML = '';
      var week = cfg.weeklyBonus || [100, 200, 300, 400, 500, 600, 1000];
      var weekOffset = alreadyClaimed ? ((state.signinStreak - 1) % 7) : ((state.signinStreak) % 7);
      // 已领过的天数（streak 天）在前，标记 done
      var prevDone = alreadyClaimed ? state.signinStreak : state.signinStreak;
      for (var i = 0; i < 7; i++) {
        var cell = document.createElement('div');
        cell.className = 'signin-week-cell';
        var cellStreakDay = prevDone - weekOffset + i;  // 本单元中这一格对应第 streakDay 天
        if (alreadyClaimed && i <= weekOffset) cell.classList.add('is-done');
        else if (!alreadyClaimed && i < weekOffset) cell.classList.add('is-done');
        else if (!alreadyClaimed && i === weekOffset) cell.classList.add('is-today');
        else cell.classList.add('is-future');
        cell.innerHTML = '<span class="swc-day">D' + (i + 1) + '</span><span class="swc-bonus">+' + (week[i] || 0) + '</span>';
        els.signinWeekGrid.appendChild(cell);
      }
    }
  }
  function claimSigninReward() {
    var cfg = CONFIG.SIGNIN_CONFIG || {};
    var today = getTodayString();
    if (state.lastSigninDate === today) { closeSigninModal(); return; }  // 已领
    var reward = computeSigninReward();
    state.signinStreak = (state.signinStreak || 0) + 1;
    state.stones = round1(state.stones + reward.stones);
    if (reward.tickets > 0) addMaterial('lottery_ticket', reward.tickets);
    state.lastSigninDate = today;
    showToast('🎁 签到成功', '灵石 +' + formatNumber(reward.stones) + ' · 抽奖券 +' + reward.tickets, '🎁');
    addLog('每日签到 · 连续第 ' + state.signinStreak + ' 天 · 灵石 +' + formatNumber(reward.stones) + ' · 抽奖券 +' + reward.tickets, 'good');
    save();
    render();
    closeSigninModal();
  }

  // ====== 数据概览 ======
  function openOverviewModal() {
    if (!els.overviewModal) return;
    renderOverviewModal();
    els.overviewModal.classList.add('is-open');
    els.overviewModal.setAttribute('aria-hidden', 'false');
  }
  function closeOverviewModal() {
    if (!els.overviewModal) return;
    els.overviewModal.classList.remove('is-open');
    els.overviewModal.setAttribute('aria-hidden', 'true');
  }
  function renderOverviewModal() {
    if (els.overviewPower) els.overviewPower.textContent = formatNumber(computeCombatPower());
    if (els.overviewRealm) {
      var cur = currentRealm();
      els.overviewRealm.textContent = cur ? cur.name : '炼气';
    }
    if (els.overviewDao) {
      var d = state.daoHeart || 0;
      var tag = d > 30 ? '正道' : (d < -30 ? '魔道' : '中立');
      els.overviewDao.textContent = d + ' · ' + tag;
    }
    if (els.overviewPlaytime) {
      var totalSec = Math.floor((state.playTimeMs || 0) / 1000);
      var hrs = Math.floor(totalSec / 3600);
      var mins = Math.floor((totalSec % 3600) / 60);
      els.overviewPlaytime.textContent = hrs + ' 小时 ' + mins + ' 分';
    }
    if (els.overviewKills) els.overviewKills.textContent = formatNumber(state.totalBattleKills || 0);
    if (els.overviewAscensions) els.overviewAscensions.textContent = String(state.ascensionCount || 0);
    if (els.overviewTower) els.overviewTower.textContent = String(state.towerCleared || 0);
    if (els.overviewFragments) {
      var frag = state.fragments || {};
      var total = 0;
      for (var k in frag) total += (frag[k] || 0);
      els.overviewFragments.textContent = String(total);
    }
  }

  // ====== 突破 ======
  function attemptBreakthrough() {
    var realm = currentRealm();
    var next = nextRealm();
    if (!next || state.cultivation < realm.required) return;

    var effectiveRate = getEffectiveBreakthroughRate();
    var usedRatePill = state.pillBreakthroughRateBonus > 0;
    var usingGuardPill = !!state.pillBreakthroughGuard;  // 本轮是否用护心丹（天劫吸收首次 / 非天劫免扣修为）
    var tribMin = TRIBULATION_CONFIG.triggerMinRealm || '金丹';
    var needTribulation = false;
    // 逻辑：目标境界的 name 是 tribMin 或排在 tribMin 之后 → 天劫
    var tribMinIdx = -1;
    for (var ri = 0; ri < REALMS.length; ri++) {
      if (REALMS[ri].name === tribMin) { tribMinIdx = ri; break; }
    }
    if (tribMinIdx >= 0) {
      var nextIdx = -1;
      for (var ni = 0; ni < REALMS.length; ni++) {
        if (REALMS[ni] === next) { nextIdx = ni; break; }
      }
      if (nextIdx >= tribMinIdx) needTribulation = true;
    }
    // 逆命者突破必定成功（同时也走天劫流程 = 稳定护盾）
    if (needTribulation) {
      // 开天劫
      startTribulation(next.name, usingGuardPill, function (success, guardUsed) {
        // 天劫 callback；逆命者即使护盾耗尽也算成功（无限护盾被"必成"兜底）
        if (state.rebelMode || state.hasRebelOvercomer) success = true;
        if (success) {
          state.realmIndex += 1;
          state.shenliMax = Math.max(10, (state.shenliMax || 10) + 1);  // 突破 +1 神识上限
          try { state._cachedCombatPower = computeCombatPower(); if (XIUXIAN_ONLINE && XIUXIAN_ONLINE.isEnabled()) XIUXIAN_ONLINE.forceUpload(state); } catch (e) {}
          var entered = currentRealm();
          // 全服播报：突破大境界
          try {
            if (XIUXIAN_ONLINE && XIUXIAN_ONLINE.isEnabled()) {
              XIUXIAN_ONLINE.publishWorldEvent(state, entered.name, 'breakthrough').then(function () { try { refreshWorldTicker(); } catch (e2) {} });
            }
          } catch (e) {}
          state.flags.firstBreakthroughDone = true;
          var breakText = '道友撑过天劫，踏入' + entered.name + '境，挂机收益 ×' + entered.multiplier + '。';
          var breakCallback = function () { openBreakthroughModal(true, '突破成功 · 天劫渡劫', breakText); };
          var storyForRealm = null;
          var branchRoot = BREAKTHROUGH_BRANCHES[entered.name];
          if (branchRoot) {
            if (state.daoHeart >= DAO_HEART_CONFIG.unlockRighteousMin && branchRoot.righteous) storyForRealm = branchRoot.righteous;
            else if (state.daoHeart <= DAO_HEART_CONFIG.unlockEvilMax && branchRoot.evil) storyForRealm = branchRoot.evil;
          }
          if (!storyForRealm && STORY && STORY.breakthrough && STORY.breakthrough[entered.name]) {
            storyForRealm = STORY.breakthrough[entered.name];
          }
          if (storyForRealm) openStoryModal(storyForRealm.title || ('突破·' + entered.name), storyForRealm.text, breakCallback, true);
          else breakCallback();
          addLog('天劫渡劫成功！步入' + entered.name + '境，收益 ×' + entered.multiplier, 'good');
          // 残卷：天劫突破也掉碎片
          var dropVid = dropFragmentFromSource('breakthrough');
          if (dropVid) addLog('✦ 突破余波中飘来一片上古残卷碎片……', 'neutral');
          if (state.rebelMode) addRebelPower((ENDGAME_CONFIG.rebel && ENDGAME_CONFIG.rebel.rebelPowerGainOnBreakthrough) || 20);
        } else {
          var before = state.cultivation;
          if (guardUsed || state.pillBreakthroughGuard) {
            openBreakthroughModal(false, '天劫渡劫失败', '护心丹化去致命一击，修为未损，但道基震荡，道友速速整顿后再来。');
            addLog('天劫渡劫失败，幸有护心丹护道，修为未损', 'bad');
          } else {
            var lossPct = TRIBULATION_CONFIG.failCultivationPct || 0.30;
            state.cultivation = round1(before * (1 - lossPct));
            openBreakthroughModal(false, '天劫渡劫失败', '天雷轰顶，道基破碎！修为损失 ' + formatNumber(before - state.cultivation) +
              '，当前剩余 ' + formatNumber(state.cultivation) + '。');
            addLog('天劫渡劫失败，修为损失 ' + formatNumber(before - state.cultivation), 'bad');
          }
        }
        if (usingGuardPill) state.pillBreakthroughGuard = false;
        if (usedRatePill) state.pillBreakthroughRateBonus = 0;
        render(); checkAllAchievements(); save();
      });
      return;
    }

    // 非天劫突破（炼气→筑基）：原有概率流，叠加 effectiveRate
    if (Math.random() < effectiveRate) {
      state.realmIndex += 1;
      state.shenliMax = Math.max(10, (state.shenliMax || 10) + 1);  // 突破 +1 神识上限
      try { state._cachedCombatPower = computeCombatPower(); if (XIUXIAN_ONLINE && XIUXIAN_ONLINE.isEnabled()) XIUXIAN_ONLINE.forceUpload(state); } catch (e) {}
      var entered = currentRealm();
      // 全服播报：突破大境界
      try {
        if (XIUXIAN_ONLINE && XIUXIAN_ONLINE.isEnabled()) {
          XIUXIAN_ONLINE.publishWorldEvent(state, entered.name, 'breakthrough').then(function () { try { refreshWorldTicker(); } catch (e2) {} });
        }
      } catch (e) {}
      state.flags.firstBreakthroughDone = true;

      var breakText = '道友已踏入' + entered.name + '境，挂机收益 ×' + entered.multiplier + '。';
      var breakCallback = function () {
        openBreakthroughModal(true, '突破成功', breakText);
      };
      var storyForRealm = null;
      var branchRoot = BREAKTHROUGH_BRANCHES[entered.name];
      if (branchRoot) {
        if (state.daoHeart >= DAO_HEART_CONFIG.unlockRighteousMin && branchRoot.righteous) storyForRealm = branchRoot.righteous;
        else if (state.daoHeart <= DAO_HEART_CONFIG.unlockEvilMax && branchRoot.evil) storyForRealm = branchRoot.evil;
      }
      if (!storyForRealm && STORY && STORY.breakthrough && STORY.breakthrough[entered.name]) {
        storyForRealm = STORY.breakthrough[entered.name];
      }
      if (storyForRealm) {
        openStoryModal(storyForRealm.title || ('突破·' + entered.name), storyForRealm.text, breakCallback, true);
      } else {
        breakCallback();
      }
      addLog('突破成功，步入' + entered.name + '境，收益 ×' + entered.multiplier, 'good');
      var dropVid = dropFragmentFromSource('breakthrough');
      if (dropVid) addLog('✦ 突破余波中飘来一片上古残卷碎片……', 'neutral');
      if (state.rebelMode) addRebelPower((ENDGAME_CONFIG.rebel && ENDGAME_CONFIG.rebel.rebelPowerGainOnBreakthrough) || 20);
    } else {
      var before = state.cultivation;
      if (state.pillBreakthroughGuard) {
        openBreakthroughModal(false, '突破失败', '道基震荡，护心丹效发，修为未损，道友速速整顿后再来。');
        addLog('突破失败，幸有护心丹护道，修为未损', 'bad');
      } else {
        state.cultivation = round1(before * 0.7);
        openBreakthroughModal(false, '突破失败', '道基震荡，修为损失 ' + formatNumber(before - state.cultivation) +
          '，当前剩余 ' + formatNumber(state.cultivation) + '。');
        addLog('突破失败，修为损失 ' + formatNumber(before - state.cultivation), 'bad');
      }
    }

    if (usedRatePill) state.pillBreakthroughRateBonus = 0;
    if (usingGuardPill) state.pillBreakthroughGuard = false;

    render();
    checkAllAchievements();
    save();
  }

  function openBreakthroughModal(success, title, text) {
    els.modal.setAttribute('data-result', success ? 'success' : 'fail');
    els.modalIcon.textContent = success ? '成' : '败';
    els.modalTitle.textContent = title;
    els.modalText.textContent = text;
    els.modal.classList.add('is-open');
    els.modal.setAttribute('aria-hidden', 'false');
    els.modalClose.focus();
  }
  function closeBreakthroughModal() {
    if (!els.modal.classList.contains('is-open')) return;
    els.modal.classList.remove('is-open');
    els.modal.setAttribute('aria-hidden', 'true');
    els.breakthroughBtn.focus();
  }

  // ====== 剧情弹窗（打字机效果） ======
  function openStoryModal(title, text, onClose, mandatory) {
    stopTyping();
    typingOnClose = typeof onClose === 'function' ? onClose : null;
    typingMandatory = !!mandatory;
    els.storyTitle.textContent = title || '仙途';
    els.storyBody.textContent = '';
    els.storyBody.classList.remove('is-typing');
    els.storyContinue.disabled = true;
    els.storyContinue.textContent = '……';
    els.storyModal.classList.add('is-open');
    els.storyModal.setAttribute('aria-hidden', 'false');
    // 非强制剧情 → 显示 X 关闭按钮；强制（开场/突破）→ 隐藏 X
    if (els.storyCloseX) els.storyCloseX.hidden = typingMandatory;
    els.storyContinue.focus();
    startTyping(text || '');
  }
  function closeStoryModal() {
    stopTyping();
    if (!els.storyModal.classList.contains('is-open')) return;
    els.storyModal.classList.remove('is-open');
    els.storyModal.setAttribute('aria-hidden', 'true');
    els.storyBody.classList.remove('is-typing');
    if (els.storyCloseX) els.storyCloseX.hidden = true;
    var cb = typingOnClose; typingOnClose = null;
    typingMandatory = false;
    if (cb) cb();
  }

  function startTyping(text) {
    typingText = text;
    typingIndex = 0;
    els.storyBody.textContent = '';
    els.storyBody.classList.add('is-typing');
    if (!typingText) {
      finishTyping();
      return;
    }
    var TYPING_MS = 28;   // 每字 28ms
    typingTimerId = setInterval(function () {
      if (typingIndex >= typingText.length) { finishTyping(); return; }
      typingIndex += 1;
      els.storyBody.textContent = typingText.slice(0, typingIndex);
      playTypingTick();
    }, TYPING_MS);
  }
  function stopTyping() {
    if (typingTimerId) { clearInterval(typingTimerId); typingTimerId = null; }
  }
  function finishTyping() {
    stopTyping();
    if (!els.storyBody) return;
    els.storyBody.textContent = typingText;
    els.storyBody.classList.remove('is-typing');
    els.storyContinue.disabled = false;
    els.storyContinue.textContent = '继续';
    // 把光标移到末尾
    els.storyBody.scrollTop = els.storyBody.scrollHeight;
  }
  function skipTyping() {
    stopTyping();
    if (!els.storyBody) return;
    els.storyBody.textContent = typingText;
    els.storyBody.classList.remove('is-typing');
    els.storyBody.scrollTop = els.storyBody.scrollHeight;
    els.storyContinue.disabled = false;
    els.storyContinue.textContent = '继续';
  }

  // ====== 事件绑定 ======
  els.actionGrid.addEventListener('click', function (e) {
    var btn = e.target.closest('.action-btn'); if (!btn) return;
    selectAction(btn.getAttribute('data-action'));
  });
  els.techniqueGrid.addEventListener('click', function (e) {
    var btn = e.target.closest('.technique-btn'); if (!btn) return;
    var tech = btn.getAttribute('data-tech');
    var act = btn.getAttribute('data-action');
    if (act === 'buy') buyTechnique(tech);
    else selectTechnique(tech);
  });
  if (els.washTechniquesBtn) {
    els.washTechniquesBtn.addEventListener('click', function () { washAllTechniques(); });
  }
  els.shopGrid.addEventListener('click', function (e) {
    var btn = e.target.closest('.pill-btn'); if (!btn || btn.disabled) return;
    buyPill(btn.getAttribute('data-pill'));
  });
  els.beastList && els.beastList.addEventListener('click', function (e) {
    var buyBtn = e.target.closest('[data-buy]');
    if (buyBtn && !buyBtn.disabled) { buyBeast(buyBtn.getAttribute('data-buy')); return; }
    var feedBtn = e.target.closest('[data-feed]');
    if (feedBtn && !feedBtn.disabled) { feedBeast(feedBtn.getAttribute('data-feed')); return; }
  });

  els.breakthroughBtn.addEventListener('click', attemptBreakthrough);
  els.modalClose.addEventListener('click', closeBreakthroughModal);
  els.modal.addEventListener('click', function (e) {
    if (e.target.getAttribute('data-close') === 'true') closeBreakthroughModal();
  });
  els.offlineClaim.addEventListener('click', claimOfflineReward);
  els.offlineModal.addEventListener('click', function (e) {
    if (e.target.getAttribute('data-close') === 'true') closeOfflineModal();
  });

  // 飞升
  if (els.ascensionBtn) els.ascensionBtn.addEventListener('click', tryAscension);
  if (els.ascensionConfirm) els.ascensionConfirm.addEventListener('click', function () { confirmAscension(null); });
  if (els.ascensionClose) els.ascensionClose.addEventListener('click', closeAscensionModal);
  if (els.ascensionClose2) els.ascensionClose2.addEventListener('click', closeAscensionModal);
  if (els.ascensionSubmit) els.ascensionSubmit.addEventListener('click', function () { confirmAscension('submit'); });
  if (els.ascensionRebel) els.ascensionRebel.addEventListener('click', function () { confirmAscension('enter_rebel'); });
  if (els.ascensionRebelFinal) els.ascensionRebelFinal.addEventListener('click', function () { confirmAscension('rebel_final'); });

  // ====== 剧情弹窗事件 ======
  if (els.storyContinue) {
    els.storyContinue.addEventListener('click', function () {
      if (!els.storyContinue.disabled) closeStoryModal();
      else skipTyping();   // 打字过程中点击 = 跳过动画直接读完
    });
    els.storyContinue.addEventListener('touchstart', function () {}, { passive: true });   // 消除 mobile 300ms 延迟
  }
  // 点击遮罩或 X 关闭：强制剧情（开场/突破）→ 遮罩打字时可跳过但不可直接关闭；非强制剧情 → 遮罩/X 均可关闭
  if (els.storyModal) {
    els.storyModal.addEventListener('click', function (e) {
      if (!e.target || !e.target.getAttribute) return;
      var isMask = e.target.getAttribute('data-close') === 'true';
      var isX = e.target === els.storyCloseX;
      if (!isMask && !isX) return;
      if (typingMandatory) {
        // 强制剧情：遮罩/X 只能跳过打字动画，不能直接关闭
        if (els.storyContinue.disabled) { skipTyping(); els.storyContinue.textContent = '继续'; }
        return;
      }
      // 非强制：若正在打字，先跳过；读完后可直接关
      if (els.storyContinue.disabled) { skipTyping(); closeStoryModal(); }
      else closeStoryModal();
    });
    // 打字中点击正文也能跳过动画
    els.storyModal.addEventListener('touchend', function (e) {
      if (typingMandatory) return;
      if (els.storyContinue.disabled) skipTyping();
    });
  }
  if (els.ascensionModal) {
    els.ascensionModal.addEventListener('click', function (e) {
      if (e.target.getAttribute('data-close') === 'true') closeAscensionModal();
    });
  }

  if (els.secretBtn) els.secretBtn.addEventListener('click', startSecretExploration);

  // ====== 福地 / 灵田事件 ======
  if (els.gardenGrid) {
    els.gardenGrid.addEventListener('click', function (e) {
      var tile = e.target.closest('.garden-tile');
      if (!tile) return;
      var idxAttr = tile.getAttribute('data-slot');
      if (idxAttr === null) return;
      var idx = parseInt(idxAttr, 10);
      if (isNaN(idx)) return;
      pickGardenTile(idx);
    });
  }
  if (els.gardenHerbList) {
    els.gardenHerbList.addEventListener('click', function (e) {
      var item = e.target.closest('.garden-herb-item');
      if (!item || item.classList.contains('is-disabled')) return;
      var hid = item.getAttribute('data-herb');
      if (!hid) return;
      var herb = HERB_MAP[hid];
      if (!herb) return;
      // 当前 modalOpen 槽位
      if (typeof gardenModalOpenSlot !== 'number') return;
      closeGardenModal();
      plantHerb(gardenModalOpenSlot, hid);
    });
  }
  if (els.gardenCancel) els.gardenCancel.addEventListener('click', closeGardenModal);
  if (els.gardenModal) {
    els.gardenModal.addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeGardenModal();
    });
  }
  // 种植弹窗关闭不阻止剧情/战斗遮罩

  // 丹炉 / 炼器 · 配方点击
  if (els.recipeList) {
    els.recipeList.addEventListener('click', function (e) {
      var card = e.target.closest('.recipe-item');
      if (!card || card.classList.contains('is-disabled') || card.classList.contains('is-active')) return;
      var rid = card.getAttribute('data-recipe');
      if (!rid) return;
      startCraft(rid);
    });
  }

  // 仙缘 · NPC 卡片点击 + 对话弹窗
  if (els.npcList) {
    els.npcList.addEventListener('click', function (e) {
      var card = e.target.closest('.npc-card');
      if (!card) return;
      var nid = card.getAttribute('data-npc');
      if (!nid) return;
      visitNpc(nid);
    });
  }
  if (els.npcModal) {
    els.npcModal.addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeNpcModal();
    });
  }

  // 战斗弹窗关闭
  if (els.battleClose) els.battleClose.addEventListener('click', closeBattleModal);
  if (els.battleModal) {
    els.battleModal.addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeBattleModal();
    });
  }

  // 残卷故事弹窗
  if (els.volStoryClose) els.volStoryClose.addEventListener('click', closeVolumeModal);
  if (els.volumeModal) {
    els.volumeModal.addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeVolumeModal();
    });
  }

  // 天劫 modal 事件
  if (els.tribChargeBtn) {
    els.tribChargeBtn.addEventListener('click', chargeTribulation);
    // 允许空格键连续触发（更快）
    els.tribChargeBtn.addEventListener('keydown', function (e) {
      if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); chargeTribulation(); }
    });
  }
  if (els.tribulationModal) {
    els.tribulationModal.addEventListener('click', function (e) {
      // 天劫进行中不允许遮罩关闭；结束后可以
      if (tribulationActive && !tribulation.ended) return;
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeTribulationModal();
    });
  }

  // ====== 镇妖塔事件 ======
  if (els.towerEntry) {
    els.towerEntry.addEventListener('click', function () { openTowerModal(); });
  }
  if (els.towerPageEnter) {
    els.towerPageEnter.addEventListener('click', function () { openTowerModal(); });
  }
  if (els.towerClose) els.towerClose.addEventListener('click', function () { closeTowerModal(); });
  if (els.towerChallengeBtn) els.towerChallengeBtn.addEventListener('click', function () { challengeTower(); });
  if (els.towerSweepBtn) els.towerSweepBtn.addEventListener('click', function () { sweepTower(); });
  if (els.towerModal) {
    els.towerModal.addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeTowerModal();
    });
  }

  // ====== 宗门 → 机缘入口 ======
  if (els.sectFateEntry) {
    els.sectFateEntry.addEventListener('click', function () {
      switchPage('fate');
    });
  }

  // ====== 数据概览事件 ======
  if (els.overviewBtn) {
    els.overviewBtn.addEventListener('click', function () { openOverviewModal(); });
  }
  if (els.overviewClose) els.overviewClose.addEventListener('click', function () { closeOverviewModal(); });
  if (els.overviewModal) {
    els.overviewModal.addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeOverviewModal();
    });
  }

  // ====== 全服排行 / 播报 事件 ======
  var leaderboardTab = 'rank';   // 'rank' | 'world'

  if (els.leaderboardBtn) els.leaderboardBtn.addEventListener('click', function () { openLeaderboardModal(); });
  if (els.leaderboardClose) els.leaderboardClose.addEventListener('click', function () { closeLeaderboardModal(); });
  if (els.leaderboardRefresh) els.leaderboardRefresh.addEventListener('click', function () { refreshLeaderboard(); });
  if (els.leaderboardSaveNick) els.leaderboardSaveNick.addEventListener('click', function () { saveLeaderboardNickname(); });
  if (els.leaderboardSwitch) els.leaderboardSwitch.addEventListener('click', function () {
    try { localStorage.removeItem('xiuxian_account_name_v1'); } catch (e) {}
    location.reload();
  });
  if (els.leaderboardTabs) {
    els.leaderboardTabs.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.lb-tab') : null;
      if (!btn) return;
      switchLeaderboardTab(btn.getAttribute('data-lbtab'));
    });
  }
  if (els.leaderboardModal) {
    els.leaderboardModal.addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeLeaderboardModal();
    });
  }

  // ====== 全服排行 / 播报 函数 ======
  function openLeaderboardModal() {
    if (els.leaderboardModal) {
      els.leaderboardModal.classList.add('is-open');
      els.leaderboardModal.setAttribute('aria-hidden', 'false');
    }
    var status = (typeof XIUXIAN_ONLINE !== 'undefined') ? XIUXIAN_ONLINE.getStatus() : { enabled: false };
    if (els.leaderboardStatus) {
      if (status.enabled) {
        els.leaderboardStatus.innerHTML = '🔗 CloudBase 已连接 · 本机 <code>' + (status.playerId || '').slice(0, 8) +
          '</code>… · 上次上传 ' + (status.lastUploadAgoSec >= 0 ? status.lastUploadAgoSec + 's 前' : '尚未上传') +
          (status.authMode === 'open' ? '<br>⚠️ 匿名登录未开启，当前经云函数 gameServer 中转访问（建议开启匿名登录更稳定）' : '');
      } else {
        els.leaderboardStatus.innerHTML = '⚠️ 未启用联网 · 打开 <b>cloudbase-config.js</b>，填入【环境 ID】并把 <code>CLOUDBASE_ENABLED</code> 改为 <code>true</code>（还需在控制台开启匿名登录）';
      }
    }
    if (els.leaderboardNickInput && typeof XIUXIAN_ONLINE !== 'undefined') {
      els.leaderboardNickInput.value = XIUXIAN_ONLINE.getNickname();
      // 登录后昵称固定为道号，不允许自定义
      els.leaderboardNickInput.readOnly = true;
      els.leaderboardNickInput.title = '昵称即道号，不可更改';
      if (els.leaderboardSaveNick) els.leaderboardSaveNick.style.display = 'none';
    }
    switchLeaderboardTab(leaderboardTab || 'rank');
  }
  function closeLeaderboardModal() {
    if (els.leaderboardModal) {
      els.leaderboardModal.classList.remove('is-open');
      els.leaderboardModal.setAttribute('aria-hidden', 'true');
    }
  }
  function switchLeaderboardTab(tab) {
    leaderboardTab = (tab === 'world') ? 'world' : 'rank';
    if (els.leaderboardTabs) {
      var tabs = els.leaderboardTabs.querySelectorAll('.lb-tab');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].classList.toggle('is-active', tabs[i].getAttribute('data-lbtab') === leaderboardTab);
      }
    }
    var isRank = leaderboardTab === 'rank';
    if (els.leaderboardRankBar) els.leaderboardRankBar.style.display = isRank ? '' : 'none';
    if (els.leaderboardList) els.leaderboardList.style.display = isRank ? '' : 'none';
    if (els.leaderboardMine) els.leaderboardMine.style.display = (isRank && els.leaderboardMine.hidden === false) ? '' : 'none';
    if (els.leaderboardWorldList) els.leaderboardWorldList.hidden = isRank;
    refreshLeaderboard();
  }
  function saveLeaderboardNickname() {
    if (!els.leaderboardNickInput) return;
    showToast('昵称即道号', '注册后不可更改，如需换号请点「切换道号」', '🔒');
  }
  function refreshLeaderboard() {
    var isRank = leaderboardTab === 'rank';
    var box = isRank ? els.leaderboardList : els.leaderboardWorldList;
    if (!box) return;
    box.innerHTML = '<div class="leaderboard-loading">⏳ 拉取中……</div>';
    if (typeof XIUXIAN_ONLINE === 'undefined' || !XIUXIAN_ONLINE.isEnabled()) {
      box.innerHTML = '<div class="leaderboard-empty">联网未启用。请在 <b>cloudbase-config.js</b> 中填入 CloudBase 环境 ID 并开启 <code>CLOUDBASE_ENABLED</code>（控制台需开通匿名登录）。</div>';
      if (els.leaderboardMine) { els.leaderboardMine.hidden = true; els.leaderboardMine.style.display = 'none'; }
      return;
    }
    if (isRank) {
      XIUXIAN_ONLINE.forceUpload(state);   // 刷新时顺便推最新自身数据
      XIUXIAN_ONLINE.fetchTop(100).then(function (data) {
        if (!data) {
          box.innerHTML = '<div class="leaderboard-empty">拉取失败，请检查 CloudBase 环境配置或网络。</div>';
          if (els.leaderboardMine) els.leaderboardMine.style.display = 'none';
          return;
        }
        if (!data.list.length) {
          box.innerHTML = '<div class="leaderboard-empty">榜单暂无数据，快成为第一位上榜的道友吧！</div>';
        } else {
          var html = '<div class="leaderboard-rows">' +
            '<div class="leaderboard-row leaderboard-row--head">' +
              '<div class="lb-rank">名次</div><div class="lb-nick">道友</div>' +
              '<div class="lb-realm">境界</div><div class="lb-cult">修为</div><div class="lb-power">战力</div>' +
            '</div>';
          data.list.forEach(function (row) {
            var isMe = (row.playerId === XIUXIAN_ONLINE.getPlayerId());
            var cls = 'leaderboard-row' + (isMe ? ' is-me' : '') + (row.rank <= 3 ? ' is-top' : '');
            html += '<div class="' + cls + '">' +
              '<div class="lb-rank">' + (row.rank <= 3 ? ['🥇','🥈','🥉'][row.rank-1] : '#' + row.rank) + '</div>' +
              '<div class="lb-nick">' + escapeHtml(row.nickname || '无名散修') + '</div>' +
              '<div class="lb-realm">' + escapeHtml(row.realmName || '炼气') + '</div>' +
              '<div class="lb-cult">' + formatNumber(row.cultivation || 0) + '</div>' +
              '<div class="lb-power">' + formatNumber(row.combatPower || 0) + '</div>' +
            '</div>';
          });
          html += '</div>';
          box.innerHTML = html;
        }
        if (els.leaderboardMine) {
          if (data.me) {
            els.leaderboardMine.hidden = false;
            els.leaderboardMine.style.display = '';
            els.leaderboardMine.innerHTML = '🎯 我的排名：<b>第 ' + data.me.rank + ' 名</b> · ' +
              (data.me.realmName || '炼气') + ' · 修为 ' + formatNumber(data.me.cultivation || 0) +
              ' · 战力 ' + formatNumber(data.me.combatPower || 0);
          } else {
            els.leaderboardMine.hidden = true;
            els.leaderboardMine.style.display = 'none';
          }
        }
      });
    } else {
      XIUXIAN_ONLINE.fetchWorldEvents(30).then(function (list) {
        if (!list) { box.innerHTML = '<div class="leaderboard-empty">拉取全服动态失败。</div>'; return; }
        if (!list.length) { box.innerHTML = '<div class="leaderboard-empty">暂时没有道友的动静，快去突破境界发一条吧！</div>'; return; }
        var html = '';
        list.forEach(function (ev) {
          var isMe = (ev.nickname === XIUXIAN_ONLINE.getNickname());
          html += '<div class="world-event-row' + (isMe ? ' is-me' : '') + '">' +
            '<span class="we-ico">' + (ev.eventType === 'ascension' ? '✨' : '⚡') + '</span>' +
            '<span class="we-content">' + escapeHtml(ev.content || '') + '</span>' +
            '<span class="we-time">' + timeAgo(ev.createdAt) + '</span>' +
          '</div>';
        });
        box.innerHTML = html;
      });
    }
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function timeAgo(ts) {
    if (!ts) return '';
    var d = Math.floor((Date.now() - ts) / 1000);
    if (d < 60) return '刚刚';
    if (d < 3600) return Math.floor(d / 60) + '分钟前';
    if (d < 86400) return Math.floor(d / 3600) + '小时前';
    return Math.floor(d / 86400) + '天前';
  }

  // ====== 全服播报滚动条 ======
  var worldTickerEvents = [], worldTickerIdx = 0;
  var worldTickerRotateTimer = null, worldTickerFetchTimer = null;

  function startWorldTicker() {
    if (typeof XIUXIAN_ONLINE === 'undefined' || !XIUXIAN_ONLINE.isEnabled()) {
      if (els.worldTicker) els.worldTicker.hidden = true;
      return;
    }
    if (els.worldTicker) els.worldTicker.hidden = false;
    refreshWorldTicker();
    if (worldTickerFetchTimer) clearInterval(worldTickerFetchTimer);
    worldTickerFetchTimer = setInterval(refreshWorldTicker, 60 * 1000);   // 每分钟拉一次
    if (worldTickerRotateTimer) clearInterval(worldTickerRotateTimer);
    worldTickerRotateTimer = setInterval(rotateWorldTicker, 5000);        // 每 5s 换一条
  }
  function refreshWorldTicker() {
    if (typeof XIUXIAN_ONLINE === 'undefined' || !XIUXIAN_ONLINE.isEnabled()) return;
    XIUXIAN_ONLINE.fetchWorldEvents(20).then(function (list) {
      if (!list) return;
      worldTickerEvents = list;
      worldTickerIdx = 0;
      rotateWorldTicker();
    });
  }
  function rotateWorldTicker() {
    if (!els.worldTickerText) return;
    var text;
    if (!worldTickerEvents.length) {
      text = '📢 全服暂无动态，突破大境界即可登上播报！';
    } else {
      var ev = worldTickerEvents[worldTickerIdx % worldTickerEvents.length];
      worldTickerIdx++;
      text = ev.content || '全服动态';
    }
    els.worldTickerText.textContent = text;
    els.worldTickerText.classList.remove('is-swap');
    void els.worldTickerText.offsetWidth;   // 强制重排，重放动画
    els.worldTickerText.classList.add('is-swap');
  }

  // ====== 签到事件 ======
  if (els.signinClaimBtn) els.signinClaimBtn.addEventListener('click', function () { claimSigninReward(); });
  if (els.signinCloseBtn) els.signinCloseBtn.addEventListener('click', function () { closeSigninModal(); });
  if (els.signinModal) {
    els.signinModal.addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeSigninModal();
    });
  }

  // ====== 法宝淬炼事件 ======
  if (els.refineOpenBtn) els.refineOpenBtn.addEventListener('click', function () { openRefineModal(); });
  if (els.refineClose) els.refineClose.addEventListener('click', function () { closeRefineModal(); });
  if (els.refineBtn) els.refineBtn.addEventListener('click', function () { doRefine(); });
  if (els.washBtn) els.washBtn.addEventListener('click', function () { doWash(); });
  if (els.refineModal) {
    els.refineModal.addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-close') === 'true') closeRefineModal();
    });
  }

  // ====== 因果轮回事件 ======
  if (els.endingContinue) els.endingContinue.addEventListener('click', function () {
    closeEndingModal();
    // 弹转生开局（用 pastDaoHeart 决定身份）
    if (state.pastDaoHeart != null && state.pastDaoHeart !== 0) {
      var tone = pickRebirthTone(state.pastDaoHeart);
      openRebirthModal(tone);
    } else {
      render(); checkAllAchievements(); save();
    }
  });
  if (els.rebirthContinue) els.rebirthContinue.addEventListener('click', function () {
    closeRebirthModal();
    render(); checkAllAchievements(); save();
  });

  // 全局底部导航栏（唯一组件，5 个 page 容器切换）
  var currentPageKey = 'idle';
  function switchPage(key) {
    currentPageKey = key;
    // 更新 bottom-nav 按钮激活态
    if (els.bottomNav) {
      var btns = els.bottomNav.querySelectorAll('.bn-btn');
      for (var i = 0; i < btns.length; i++) {
        var active = btns[i].getAttribute('data-page') === key;
        btns[i].classList.toggle('is-active', active);
        btns[i].setAttribute('aria-selected', active ? 'true' : 'false');
      }
    }
    // 切换 page 容器显隐
    var pages = document.querySelectorAll('.page');
    for (var j = 0; j < pages.length; j++) {
      var p = pages[j];
      var match = p.getAttribute('data-page') === key;
      p.classList.toggle('is-active', match);
      p.hidden = !match;
      p.setAttribute('aria-hidden', match ? 'false' : 'true');
    }
    // 镇妖塔 tab → 自动弹出塔 modal
    if (key === 'tower') {
      openTowerModal();
    } else {
      // 离开塔 tab → 自动关闭塔 modal（避免残留）
      if (els.towerModal && els.towerModal.classList.contains('is-open')) closeTowerModal();
    }
    // 切页面时顺手 render 一次（保证懒加载面板数据新）
    render();
  }
  if (els.bottomNav) {
    els.bottomNav.addEventListener('click', function (e) {
      var btn = e.target.closest('.bn-btn'); if (!btn) return;
      var key = btn.getAttribute('data-page');
      if (key) switchPage(key);
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (els.storyModal && els.storyModal.classList.contains('is-open')) { e.preventDefault(); return; }   // 剧情时屏蔽 ESC
      if (els.eventModal.classList.contains('is-open')) { e.preventDefault(); return; }
      if (tribulationActive && !tribulation.ended) { e.preventDefault(); return; }   // 天劫进行中屏蔽 ESC
      if (els.signinModal && els.signinModal.classList.contains('is-open')) { e.preventDefault(); closeSigninModal(); return; }
      if (els.overviewModal && els.overviewModal.classList.contains('is-open')) { e.preventDefault(); closeOverviewModal(); return; }
      if (els.leaderboardModal && els.leaderboardModal.classList.contains('is-open')) { e.preventDefault(); closeLeaderboardModal(); return; }
      if (els.npcModal && els.npcModal.classList.contains('is-open')) { e.preventDefault(); closeNpcModal(); return; }
      if (els.volumeModal && els.volumeModal.classList.contains('is-open')) { e.preventDefault(); closeVolumeModal(); return; }
      if (ascensionModalOpen) { e.preventDefault(); closeAscensionModal(); return; }
      if (els.modal.classList.contains('is-open')) closeBreakthroughModal();
      if (els.offlineModal.classList.contains('is-open')) closeOfflineModal();
    }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') save();
  });
  window.addEventListener('pagehide', save);

  // ====== 启动（必须登录后才执行）======
  var gameBooted = false;

  function bootGame(account, mode) {
    if (gameBooted) return;
    gameBooted = true;
    currentAccount = account || '';

    var hasLocalSave = false;
    if (currentAccount) {
      try { hasLocalSave = !!localStorage.getItem(saveKeyForAccount(currentAccount)); } catch (e) {}
    }

    var start = function () {
      load();
      rebuildConfigMaps();
      ensureGarden();          // 灵田初始化（含旧档 gardens=null）
      ensureAffectionArray();  // NPC 好感度初始化（跨轮回永久）
      ensureFragments();       // 残卷初始化（跨轮回永久）
      ensureSectState();       // 宗门任务 / 兑换记录初始化
      render();

      // 联网初始化（CloudBase 匿名登录异步；登录用户已初始化过则直接复用）
      if (typeof XIUXIAN_ONLINE !== 'undefined') {
        try { state._cachedCombatPower = computeCombatPower(); } catch (e) {}
        var _onlineReady = function () {
          try { if (XIUXIAN_ONLINE.isEnabled()) XIUXIAN_ONLINE.forceUpload(state); } catch (e) {}
          try { startWorldTicker(); } catch (e) {}
        };
        var _initRet = XIUXIAN_ONLINE.init();
        if (_initRet && typeof _initRet.then === 'function') _initRet.then(_onlineReady).catch(_onlineReady);
        else _onlineReady();
      }

      // 因果轮回：如果上一世道心非零（即飞升过），弹转生开局
      if (state.pastDaoHeart != null && state.pastDaoHeart !== 0) {
        setTimeout(function () {
          var tone = pickRebirthTone(state.pastDaoHeart);
          openRebirthModal(tone);
        }, 800);
      }

      // 首次打开游戏显示开场剧情（剧情弹窗优先级最高，盖过离线奖励）
      if (!state.flags.storyOpened && STORY && STORY.opening) {
        state.flags.storyOpened = true;
        var onOpeningClose = function () {
          save();
          checkAllAchievements();
          var oReward = computeOfflineReward(state.lastSaveTs || 0, Date.now());
          if (oReward) openOfflineModal(oReward);
          startBackgroundScheduling(oReward);
          setTimeout(function () { checkDailySignin(); }, 1200);
        };
        openStoryModal('仙途·序', STORY.opening, onOpeningClose, true);
      } else {
        var offlineReward = computeOfflineReward(state.lastSaveTs, Date.now());
        if (offlineReward) openOfflineModal(offlineReward);
        save();
        checkAllAchievements();
        startBackgroundScheduling(offlineReward);
        setTimeout(function () { checkDailySignin(); }, 1200);
      }

      setInterval(tick, TICK_INTERVAL);
      setInterval(save, SAVE_INTERVAL);
    };

    // 新设备 / 清缓存后：本机没有该道号存档 → 尝试从云端恢复
    if (!hasLocalSave && currentAccount && mode !== 'guest' &&
        typeof XIUXIAN_ONLINE !== 'undefined' && XIUXIAN_ONLINE.isEnabled()) {
      XIUXIAN_ONLINE.cloudLoad(currentAccount).then(function (cloud) {
        if (cloud && cloud.saveData) {
          try { localStorage.setItem(saveKeyForAccount(currentAccount), cloud.saveData); } catch (e) {}
        }
        start();
      }).catch(start);
    } else {
      start();
    }
  }

  // 交给登录门禁：登录成功后才启动游戏
  if (typeof window !== 'undefined' && window.XIUXIAN_AUTH) {
    window.XIUXIAN_AUTH.init(bootGame);
  } else {
    bootGame('游客本机', 'guest');   // 极端兜底：auth.js 未加载时直接进游戏
  }

  // ====== 洞天福地 / 灵田种植核心函数 ======
  var gardenModalOpenSlot = -1;   // 当前播种弹窗指向的槽位（-1=无）

  function ensureGarden() {
    var cfgGarden = CONFIG.GARDEN || { slots: 4 };
    var slots = cfgGarden.slots || 4;
    if (!Array.isArray(state.gardens) || state.gardens.length !== slots) {
      state.gardens = [];
      for (var i = 0; i < slots; i++) {
        state.gardens.push({ herbId: null, plantedAt: 0, harvestAt: 0, issue: { type: null, startedAt: 0 } });
      }
    }
    // 补丁：旧档 issue 为 null 时补齐
    for (var j = 0; j < state.gardens.length; j++) {
      if (!state.gardens[j].issue) state.gardens[j].issue = { type: null, startedAt: 0 };
    }
  }

  function pickGardenTile(slotIdx) {
    ensureGarden();
    var slot = state.gardens[slotIdx];
    if (!slot) return;
    var now = Date.now();
    // 有虫害/干旱 → 优先处理（除虫/浇水）
    if (slot.issue && slot.issue.type) {
      relieveGardenIssue(slotIdx);
      return;
    }
    // 成熟 → 收获
    if (slot.herbId && slot.harvestAt > 0 && now >= slot.harvestAt) {
      harvestHerb(slotIdx);
      return;
    }
    // 空田 → 打开播种弹窗
    if (!slot.herbId) {
      openGardenModal(slotIdx);
      return;
    }
    // 成长中 → 提示剩余时间
    var remain = Math.ceil((slot.harvestAt - now) / 1000);
    var herb = HERB_MAP[slot.herbId];
    var name = herb ? herb.name : '灵草';
    showToast('灵草生长中', name + ' · 还需约 ' + formatSeconds(remain), '🌱');
  }

  function plantHerb(slotIdx, herbId) {
    ensureGarden();
    var slot = state.gardens[slotIdx];
    if (!slot) return;
    if (slot.herbId) { showToast('灵田已占用', '该灵田已有灵草', '🌿'); return; }
    var herb = HERB_MAP[herbId];
    if (!herb) return;
    var seedId = herb.needSeed;
    // 优先从储物袋消耗种子
    if (seedId && (state.materials[seedId] || 0) > 0) {
      removeMaterial(seedId, 1);
      addLog('播种 ' + herb.emoji + herb.name + '（消耗储物袋种子）', 'neutral');
    } else if (state.stones >= herb.seedPrice) {
      // 灵石买种子（等价：直接花灵石）
      state.stones -= herb.seedPrice;
      addLog('播种 ' + herb.emoji + herb.name + '，灵石 -' + herb.seedPrice + '（未持有种子，直接购种）', 'neutral');
    } else {
      showToast('无法播种', '需要持有 ' + herb.name + ' 种子或灵石购买（' + herb.seedPrice + ' 灵石）', '❌');
      return;
    }
    var now = Date.now();
    slot.herbId = herbId;
    slot.plantedAt = now;
    slot.harvestAt = now + herb.growMs;
    slot.issue = { type: null, startedAt: 0 };  // 新播种重置事件
    showToast('播种成功', herb.name + ' · 预计 ' + Math.round(herb.growMs / 60000) + ' 分钟', herb.emoji);
    render(); save();
  }

  function harvestHerb(slotIdx) {
    ensureGarden();
    var slot = state.gardens[slotIdx];
    if (!slot || !slot.herbId) return;
    var herb = HERB_MAP[slot.herbId];
    if (!herb) return;
    var now = Date.now();
    if (slot.harvestAt > 0 && now < slot.harvestAt) {
      var r = Math.ceil((slot.harvestAt - now) / 1000);
      showToast('灵草未熟', '还需约 ' + formatSeconds(r), '⏳');
      return;
    }

    // 产量：基础 harvestAmount（现在 2），有未处理 issue → 减半
    var cfg = CONFIG.GARDEN || {};
    var isCrit = Math.random() < (cfg.critChance != null ? cfg.critChance : 0.20);
    var isReduced = slot.issue && slot.issue.type && slot.issue.type !== null;
    var baseAmt = herb.harvestAmount || 2;
    var mul = (isCrit ? 2 : 1) * (isReduced ? (cfg.reducedMul || 0.5) : 1);
    var finalAmt = Math.max(0, Math.floor(baseAmt * mul));

    var materialId = herb.giveMaterial || herb.id;
    if (finalAmt > 0) addMaterial(materialId, finalAmt);

    // 日志
    var mdef = MATERIAL_MAP[materialId];
    var logText = herb.emoji + herb.name + ' 收获 · 获 ' + (mdef ? mdef.emoji : '') + (mdef ? mdef.name : materialId) + ' ×' + finalAmt;
    if (isReduced) logText += ' 【' + (slot.issue.type === 'pest' ? '虫害' : '干旱') + '未处理 · 产量减半】';
    if (isCrit) logText += ' 【暴击双倍】';
    addLog(logText, (isCrit || !isReduced) ? 'good' : 'neutral');
    addSectTaskProgress('garden_harvest', 1);

    showToast(isReduced ? '⚠️ 减产收获' : (isCrit ? '✦ 暴击收获 ✦' : '收获成功'),
      herb.name + ' · ' + finalAmt + ' 份' + (isReduced ? '（未处理减产）' : '') + (isCrit ? ' · 双倍！' : ''), herb.emoji);

    // 暴击闪光
    var tile = els.gardenGrid ? els.gardenGrid.querySelector('.garden-tile[data-slot="' + slotIdx + '"]') : null;
    if (tile && isCrit) {
      tile.classList.add('is-crit');
      (function (t, ms) { setTimeout(function () { t.classList.remove('is-crit'); }, ms); })(tile, (cfg.harvestStrikeFlashes || 260));
    }

    // 重置田块
    slot.herbId = null;
    slot.plantedAt = 0;
    slot.harvestAt = 0;
    slot.issue = { type: null, startedAt: 0 };

    render(); save();
  }

  // ====== 虫害 / 干旱 ======
  var gardenIssueTickCounter = 0;
  function tickGardenIssues() {
    gardenIssueTickCounter++;
    var cfg = CONFIG.GARDEN || {};
    var chance = cfg.pestChancePer10s != null ? cfg.pestChancePer10s : 0.18;
    var maxMs = cfg.issueMaxMs || (2 * 60 * 1000);
    var now = Date.now();
    for (var i = 0; i < state.gardens.length; i++) {
      var slot = state.gardens[i];
      if (!slot || !slot.herbId) continue;
      if (now >= slot.harvestAt) continue;  // 成熟不再触发
      // 已经有 issue → 到时自动清理（不影响，收获时会减半）
      if (slot.issue && slot.issue.type) continue;
      // 每 10s 判定
      if (gardenIssueTickCounter % 10 === 0) {
        if (Math.random() < chance) {
          var rtype = Math.random() < 0.5 ? 'pest' : 'drought';
          slot.issue = { type: rtype, startedAt: now };
          var herb = HERB_MAP[slot.herbId];
          var name = herb ? herb.name : '灵草';
          var tag = rtype === 'pest' ? '🐛 虫害' : '☀️ 干旱';
          addLog(tag + '：' + name + '（第 ' + (i + 1) + ' 块灵田），点击田块可除虫/浇水，否则收获减半', 'bad');
          showToast(tag, name + ' · 点击处理！', rtype === 'pest' ? '🐛' : '☀️');
        }
      }
      // issue 超时自动解除（2 分钟）
      if (slot.issue && slot.issue.type && (now - slot.issue.startedAt) > maxMs) {
        slot.issue = { type: null, startedAt: 0 };
      }
    }
  }
  function relieveGardenIssue(slotIdx) {
    ensureGarden();
    var slot = state.gardens[slotIdx];
    if (!slot || !slot.issue || !slot.issue.type) return;
    var herb = HERB_MAP[slot.herbId];
    var name = herb ? herb.name : '灵草';
    var tag = slot.issue.type === 'pest' ? '除虫' : '浇水';
    showToast(tag + '成功', name + ' 产量恢复正常', slot.issue.type === 'pest' ? '🐛' : '💧');
    addLog((slot.issue.type === 'pest' ? '🐛 除虫' : '💧 浇水') + '：' + name + '（第 ' + (slotIdx + 1) + ' 块灵田）', 'good');
    slot.issue = { type: null, startedAt: 0 };
    render(); save();
  }

  function openGardenModal(slotIdx) {
    ensureGarden();
    gardenModalOpenSlot = slotIdx;
    if (els.gardenModalTitle) els.gardenModalTitle.textContent = '选择灵草 · 第 ' + (slotIdx + 1) + ' 块灵田';
    if (els.gardenHerbList) {
      els.gardenHerbList.innerHTML = '';
      var frag = document.createDocumentFragment();
      var herbs = CONFIG.HERBS || [];
      for (var i = 0; i < herbs.length; i++) {
        var h = herbs[i];
        var seedHave = (state.materials[h.needSeed] || 0);
        var seedPrice = h.seedPrice || 30;
        var hasSeed = seedHave > 0;
        var canAfford = hasSeed || state.stones >= seedPrice;
        var mdef = MATERIAL_MAP[h.giveMaterial] || {};
        var item = document.createElement('div');
        item.className = 'garden-herb-item' + (canAfford ? '' : ' is-disabled');
        item.setAttribute('data-herb', h.id);
        var seedTag = hasSeed ? ('🌱 种子持有 ×' + seedHave) : ('💰 灵石购种 ' + seedPrice);
        item.innerHTML =
          '<div class="garden-herb-emoji">' + h.emoji + '</div>' +
          '<div class="garden-herb-info">' +
            '<div class="garden-herb-name">' + h.name + '</div>' +
            '<div class="garden-herb-meta">⏱ ' + Math.round(h.growMs / 60000) + ' 分钟 · ' + seedTag + '</div>' +
            '<div class="garden-herb-out">产出：' + (mdef.emoji || '') + (mdef.name || h.giveMaterial) + ' ×' + (h.harvestAmount || 2) + '</div>' +
          '</div>' +
          '<div class="garden-herb-cost">' + (canAfford ? '播种' : '无法种植') + '</div>';
        frag.appendChild(item);
      }
      els.gardenHerbList.appendChild(frag);
    }
    if (els.gardenModal) {
      els.gardenModal.classList.add('is-open');
      els.gardenModal.setAttribute('aria-hidden', 'false');
    }
  }

  function closeGardenModal() {
    gardenModalOpenSlot = -1;
    if (els.gardenModal) {
      els.gardenModal.classList.remove('is-open');
      els.gardenModal.setAttribute('aria-hidden', 'true');
    }
  }

  function renderGarden() {
    ensureGarden();
    if (!els.gardenGrid) return;
    var now = Date.now();
    var cfg = CONFIG.GARDEN || {};
    var slots = cfg.slots || state.gardens.length || 4;
    // 如果 children 数量与 slots 不符（启动 / 飞升），重建
    if (els.gardenGrid.childElementCount !== slots) {
      els.gardenGrid.innerHTML = '';
      for (var i = 0; i < slots; i++) {
        var tile = document.createElement('div');
        tile.className = 'garden-tile is-empty';
        tile.setAttribute('data-slot', String(i));
        tile.innerHTML = '<div class="garden-tile-inner">' +
            '<div class="garden-tile-empty">➕</div>' +
            '<div class="garden-tile-herb" hidden></div>' +
            '<div class="garden-tile-issue" hidden></div>' +
            '<div class="garden-tile-name" hidden></div>' +
            '<div class="garden-tile-bar-bg"><div class="garden-tile-bar-fill"></div></div>' +
            '<div class="garden-tile-time"></div>' +
          '</div>';
        els.gardenGrid.appendChild(tile);
      }
    }

    for (var i = 0; i < slots; i++) {
      var slot = state.gardens[i];
      var tile = els.gardenGrid.children[i];
      if (!slot || !tile) continue;

      var herbEl = tile.querySelector('.garden-tile-herb');
      var issueEl = tile.querySelector('.garden-tile-issue');
      var nameEl = tile.querySelector('.garden-tile-name');
      var barFill = tile.querySelector('.garden-tile-bar-fill');
      var timeEl = tile.querySelector('.garden-tile-time');
      var emptyEl = tile.querySelector('.garden-tile-empty');

      tile.classList.remove('is-empty', 'is-growing', 'is-ready', 'is-issue');

      // 默认隐藏 issue 标记
      if (issueEl) { issueEl.textContent = ''; issueEl.hidden = true; }

      if (!slot.herbId) {
        tile.classList.add('is-empty');
        if (emptyEl) emptyEl.hidden = false;
        if (herbEl) { herbEl.textContent = ''; herbEl.hidden = true; }
        if (nameEl) { nameEl.textContent = ''; nameEl.hidden = true; }
        if (barFill) barFill.style.width = '0%';
        if (timeEl) timeEl.textContent = '➕ 点击播种';
        continue;
      }

      // 有灵草
      var herb = HERB_MAP[slot.herbId];
      if (!herb) {
        // 配置里不存在的 herbId：当作空田处理（安全回退）
        tile.classList.add('is-empty');
        slot.herbId = null; slot.plantedAt = 0; slot.harvestAt = 0;
        if (emptyEl) emptyEl.hidden = false;
        if (timeEl) timeEl.textContent = '➕ 点击播种';
        continue;
      }

      if (emptyEl) emptyEl.hidden = true;
      if (herbEl) { herbEl.textContent = herb.emoji; herbEl.hidden = false; }
      if (nameEl) { nameEl.textContent = herb.name; nameEl.hidden = false; }

      var grown = 0, total = herb.growMs;
      if (slot.harvestAt > 0 && slot.plantedAt > 0) {
        grown = Math.max(0, Math.min(total, now - slot.plantedAt));
      }
      var pct = total > 0 ? (grown / total * 100) : 0;
      if (barFill) barFill.style.width = pct.toFixed(1) + '%';

      var ready = slot.harvestAt > 0 && now >= slot.harvestAt;
      if (ready) {
        tile.classList.add('is-ready');
        if (timeEl) timeEl.textContent = '✨ 点击收获';
      } else {
        tile.classList.add('is-growing');
        // issue 标记
        if (slot.issue && slot.issue.type) {
          tile.classList.add('is-issue');
          var issueEmoji = slot.issue.type === 'pest' ? '🐛' : '☀️';
          if (issueEl) { issueEl.textContent = issueEmoji; issueEl.hidden = false; }
        }
        var remainMs = Math.max(0, slot.harvestAt - now);
        var remainSec = Math.ceil(remainMs / 1000);
        if (timeEl) timeEl.textContent = formatSeconds(remainSec) + ' 后熟' + (slot.issue && slot.issue.type ? ' · 点我处理' : '');
      }
    }
  }

  // ====== 丹炉 / 炼器 · 材料辅助 ======
  function addMaterial(id, count) {
    if (!id) return;
    if (typeof state.materials !== 'object' || state.materials === null) state.materials = {};
    state.materials[id] = (state.materials[id] || 0) + count;
  }
  function removeMaterial(id, count) {
    if (!id) return false;
    if (!state.materials || (state.materials[id] || 0) < count) return false;
    state.materials[id] -= count;
    if (state.materials[id] <= 0) delete state.materials[id];
    return true;
  }
  function hasAllMaterials(recipe) {
    if (!recipe || !recipe.materials) return true;
    for (var mid in recipe.materials) {
      if ((state.materials[mid] || 0) < recipe.materials[mid]) return false;
    }
    return true;
  }

  function dropInnerCoresForTier(tier) {
    var rules = CONFIG.CORE_DROP_RULES || {};
    var rule = rules[tier];
    if (!rule) return [];
    var drops = [];
    for (var mid in rule) {
      var chance = rule[mid];
      if (Math.random() < chance) drops.push(mid);
    }
    return drops;
  }

  // ====== 丹炉 / 炼器 · 核心 ======
  function getCraftRate(recipe) {
    if (!recipe) return 0;
    var cc = CONFIG.CRAFT_CONFIG || {};
    var base = recipe.baseRate != null ? recipe.baseRate : 0.5;
    var bonus = (state.craftProficiency || 0) * (cc.ratePerProficiency || 0.002);
    bonus += (state.craftBonusPct || 0) / 100;
    return Math.min(cc.maxRate || 0.95, base + bonus);
  }

  function canCraftRecipe(recipe) {
    if (!recipe) return false;
    if (state.crafting) return false;
    if (!hasAllMaterials(recipe)) return false;
    if (recipe.stonesCost && state.stones < recipe.stonesCost) return false;
    return true;
  }

  function startCraft(recipeId) {
    var recipe = RECIPE_MAP[recipeId];
    if (!recipe) return;
    if (!canCraftRecipe(recipe)) {
      if (state.crafting) showToast('丹炉忙碌中', '当前有炼制任务进行中', '🔥');
      else showToast('材料不足', '无法炼制 ' + recipe.name, '❌');
      return;
    }
    // 扣材料
    for (var mid in recipe.materials) removeMaterial(mid, recipe.materials[mid]);
    if (recipe.stonesCost) state.stones -= recipe.stonesCost;
    var now = Date.now();
    state.crafting = {
      recipeId: recipeId,
      startedAt: now,
      endsAt: now + recipe.craftMs
    };
    addLog('🔥 开始炼制：' + recipe.emoji + recipe.name + '，耗时 ' + Math.round(recipe.craftMs / 60000) + ' 分钟', 'neutral');
    showToast('🔥 丹炉燃起', recipe.name + ' · ' + Math.round(recipe.craftMs / 60000) + ' 分钟', '🔥');
    render(); save();
  }

  function updateCraft() {
    // 每秒 tick 刷新炼制进度；离线到期自动完成
    if (!state.crafting) return;
    var now = Date.now();
    if (now >= state.crafting.endsAt) {
      finishCraft(state.crafting.recipeId);
    }
  }

  function finishCraft(recipeId) {
    var recipe = RECIPE_MAP[recipeId];
    if (!recipe) { state.crafting = null; return; }
    var cc = CONFIG.CRAFT_CONFIG || {};
    var rate = getCraftRate(recipe);
    var success = Math.random() < rate;

    if (success) {
      // 熟练度少量增长
      state.craftProficiency = (state.craftProficiency || 0) + (cc.proficiencyPerSuccess || 2);

      var names = [];
      if (recipe.kind === 'pill' && recipe.effect) {
        if (recipe.effect.cultivation) state.cultivation = round1(state.cultivation + recipe.effect.cultivation);
        if (recipe.effect.stones) state.stones += recipe.effect.stones;
        var pillText = '炼制成功：' + recipe.emoji + recipe.name;
        if (recipe.effect.cultivation) pillText += ' · 修为 +' + formatNumber(recipe.effect.cultivation);
        if (recipe.effect.stones) pillText += ' · 灵石 +' + recipe.effect.stones;
        addLog(pillText, 'good');
        showToast('✨ 丹药炼成', recipe.emoji + recipe.name + '！', recipe.emoji);
      } else if (recipe.kind === 'treasure' && recipe.output) {
        var tid = recipe.output;
        var inst = createTreasureInstance(tid);
        var def = TREASURE_MAP[tid];
        if (inst) {
          state.inventory.push(inst);
          state.flags.treasureOwned = true;
          names.push(def ? (def.emoji + def.name) : tid);
          addLog('炼制成功：' + recipe.emoji + recipe.name + ' → 获得法宝 ' + names.join('、'), 'good');
          showToast('✨ 法宝炼成', recipe.emoji + recipe.name + '！', recipe.emoji);
        } else {
          addLog('炼制成功但背包已满，' + recipe.emoji + recipe.name + ' 未获法宝', 'neutral');
          showToast('背包已满', '法宝未能收入囊中', '⚠');
        }
      }
    } else {
      // 失败：材料已扣，熟练度增长更多
      state.craftProficiency = (state.craftProficiency || 0) + (cc.proficiencyPerFail || 5);
      addLog('🔥 炼制失败：' + recipe.emoji + recipe.name + ' · 材料尽毁 · 熟练度 +' + (cc.proficiencyPerFail || 5), 'bad');
      showToast('💨 丹炉炸了', recipe.name + ' · 材料损失，但熟练度上升！', '💥');
    }

    state.crafting = null;
    render(); checkAllAchievements(); save();
  }

  function renderCraft() {
    // 熟练度条
    var cc = CONFIG.CRAFT_CONFIG || {};
    var prof = state.craftProficiency || 0;
    if (els.craftProfVal) els.craftProfVal.textContent = String(prof);
    // 熟练度条：每 50 熟练度 +10% 进度，封顶 500 点显示满
    var profPct = Math.min(100, prof * 0.2);
    if (els.craftProfFill) els.craftProfFill.style.width = profPct.toFixed(1) + '%';
    var maxRate = Math.min(cc.maxRate || 0.95, 0.35 + prof * (cc.ratePerProficiency || 0.002));
    if (els.craftMaxRate) els.craftMaxRate.textContent = Math.round(maxRate * 100) + '%';

    // 当前炼制
    if (state.crafting) {
      var recipe = RECIPE_MAP[state.crafting.recipeId];
      if (recipe) {
        if (els.craftActive) { els.craftActive.hidden = false; }
        if (els.craftActiveName) els.craftActiveName.textContent = '🔥 炼制中：' + recipe.emoji + recipe.name;
        var remain = Math.max(0, state.crafting.endsAt - Date.now());
        var remainSec = Math.ceil(remain / 1000);
        if (els.craftActiveRemain) els.craftActiveRemain.textContent = formatSeconds(remainSec) + ' 后熟';
        var total = recipe.craftMs;
        var pct = total > 0 ? (1 - remain / total) * 100 : 0;
        if (els.craftProgressFill) els.craftProgressFill.style.width = pct.toFixed(1) + '%';
      } else {
        if (els.craftActive) els.craftActive.hidden = true;
      }
    } else {
      if (els.craftActive) els.craftActive.hidden = true;
    }

    // 材料库存
    if (els.materialGrid) {
      els.materialGrid.innerHTML = '';
      var materials = CONFIG.MATERIALS || [];
      var frag = document.createDocumentFragment();
      for (var i = 0; i < materials.length; i++) {
        var m = materials[i];
        var count = state.materials[m.id] || 0;
        var item = document.createElement('div');
        item.className = 'material-item';
        item.innerHTML =
          '<span class="m-emoji">' + m.emoji + '</span>' +
          '<div class="m-body"><div class="m-name">' + m.name + '</div></div>' +
          '<span class="m-count">×' + count + '</span>';
        frag.appendChild(item);
      }
      els.materialGrid.appendChild(frag);
    }

    // 配方列表
    if (els.recipeList) {
      els.recipeList.innerHTML = '';
      var recipes = CONFIG.RECIPES || [];
      var rfrag = document.createDocumentFragment();
      var busy = !!state.crafting;

      for (var ri = 0; ri < recipes.length; ri++) {
        var r = recipes[ri];
        var ok = canCraftRecipe(r);
        var missing = [];
        for (var mid2 in r.materials) {
          var need = r.materials[mid2];
          var have = state.materials[mid2] || 0;
          if (have < need) missing.push({ id: mid2, need: need, have: have });
        }
        var isBusyWithThis = busy && state.crafting && state.crafting.recipeId === r.id;

        var card = document.createElement('div');
        card.className = 'recipe-item' + (isBusyWithThis ? ' is-active' : '') + (!ok && !isBusyWithThis ? ' is-disabled' : '');
        card.setAttribute('data-recipe', r.id);

        var kindClass = r.kind === 'treasure' ? 'r-kind is-treasure' : 'r-kind';
        var kindLabel = r.kind === 'treasure' ? '炼器' : '炼丹';
        var effText = '';
        if (r.kind === 'pill' && r.effect) {
          var ep = [];
          if (r.effect.cultivation) ep.push('修为+' + formatNumber(r.effect.cultivation));
          if (r.effect.stones) ep.push('灵石+' + r.effect.stones);
          if (ep.length) effText = '<span class="r-eff">→ ' + ep.join(' · ') + '</span>';
        } else if (r.kind === 'treasure' && r.output) {
          var tdef = TREASURE_MAP[r.output];
          if (tdef) effText = '<span class="r-eff">→ ' + tdef.emoji + tdef.name + (tdef.tier === 3 ? ' (仙品)' : tdef.tier === 2 ? ' (灵品)' : ' (凡品)') + '</span>';
        }

        var matHtml = '';
        var allMatOk = !missing.length && state.stones >= (r.stonesCost || 0);
        for (var mid3 in r.materials) {
          var need3 = r.materials[mid3];
          var have3 = state.materials[mid3] || 0;
          var mdef3 = MATERIAL_MAP[mid3];
          var cls3 = have3 >= need3 ? 'r-mat' : 'r-mat is-missing';
          matHtml += '<span class="' + cls3 + '">' + (mdef3 ? mdef3.emoji : '') + (mdef3 ? mdef3.name : mid3) + ' ' + have3 + '/' + need3 + '</span>';
        }
        if (r.stonesCost) {
          var stoneOk = state.stones >= r.stonesCost;
          matHtml += '<span class="' + (stoneOk ? 'r-mat' : 'r-mat is-missing') + '">💰 ' + state.stones + '/' + r.stonesCost + '</span>';
        }

        var rate = getCraftRate(r);
        card.innerHTML =
          '<div class="recipe-top">' +
            '<span class="r-emoji">' + r.emoji + '</span>' +
            '<span class="r-name">' + r.name + '</span>' +
            '<span class="' + kindClass + '">' + kindLabel + '</span>' +
          '</div>' +
          '<div class="recipe-desc">' + r.desc + '</div>' +
          '<div class="recipe-bottom">' +
            matHtml +
            '<span class="r-rate">成功率 ' + Math.round(rate * 100) + '%</span>' +
            '<span class="r-time">⏱ ' + Math.round(r.craftMs / 60000) + ' 分钟</span>' +
            effText +
          '</div>';

        rfrag.appendChild(card);
      }
      els.recipeList.appendChild(rfrag);
    }
  }

  // ====== 仙缘 / NPC 好感度 ======
  function ensureAffectionArray() {
    if (!Array.isArray(state.npcs)) state.npcs = [];
    var allIds = Object.keys(NPC_MAP);
    // 补齐缺失 id
    for (var i = 0; i < allIds.length; i++) {
      var id = allIds[i];
      var hit = null;
      for (var j = 0; j < state.npcs.length; j++) if (state.npcs[j] && state.npcs[j].id === id) { hit = state.npcs[j]; break; }
      if (!hit) state.npcs.push({ id: id, affection: 0, storyDone50: false, storyDone100: false, married: false });
    }
    // 裁剪多余
    state.npcs = state.npcs.filter(function (n) { return n && NPC_MAP[n.id]; });
    // 若 marriedNpc 没同步 married 位，补同步
    if (state.marriedNpc) {
      var ok = false;
      for (var k = 0; k < state.npcs.length; k++) {
        if (state.npcs[k].id === state.marriedNpc) { state.npcs[k].married = true; ok = true; }
        else state.npcs[k].married = false;   // 只允许一位
      }
      if (!ok) state.marriedNpc = null;
    } else {
      for (var m = 0; m < state.npcs.length; m++) state.npcs[m].married = false;
    }
  }

  function getAffectionObj(npcId) {
    ensureAffectionArray();
    for (var i = 0; i < state.npcs.length; i++) if (state.npcs[i].id === npcId) return state.npcs[i];
    return null;
  }

  function giveAffection(npcId, delta) {
    var a = getAffectionObj(npcId);
    if (!a) return 0;
    var cap = (CONFIG.NPC_AFFECTION && CONFIG.NPC_AFFECTION.cap) || 100;
    var prev = a.affection;
    a.affection = Math.max(0, Math.min(cap, a.affection + delta));
    return a.affection - prev;
  }

  function pickNpcDialog(npcId, affection) {
    var def = NPC_MAP[npcId];
    if (!def) return '……';
    var list = (CONFIG.NPC_DIALOGS && CONFIG.NPC_DIALOGS[npcId]) || [];
    var pool = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i].affectionRange;
      if (affection >= r[0] && affection < r[1]) pool.push(list[i]);
    }
    if (pool.length === 0) pool = list;  // 兜底
    if (pool.length === 0) return '……';
    return pool[Math.floor(Math.random() * pool.length)].text;
  }

  function pickWeightedNpcForEncounter() {
    var list = CONFIG.NPCS || [];
    if (list.length === 0) return null;
    var totalW = 0;
    for (var i = 0; i < list.length; i++) totalW += (list[i].encounterWeight || 1);
    var r = Math.random() * totalW;
    var acc = 0;
    for (var j = 0; j < list.length; j++) {
      acc += list[j].encounterWeight || 1;
      if (r <= acc) return list[j];
    }
    return list[list.length - 1];
  }

  // 返回剧情事件（如果刚触发）
  function checkAndFireNpcStories(npcId) {
    var obj = getAffectionObj(npcId);
    if (!obj) return null;
    var fired = null;

    // 按阈值 50 / 100 顺序检查
    if (!obj.storyDone50 && obj.affection >= 50) {
      obj.storyDone50 = true;
      fired = NPC_STORY_MAP[npcId + '_at50'];
    }
    if (!obj.storyDone100 && obj.affection >= 100) {
      obj.storyDone100 = true;
      // 如果上一段是 at50，让本次为 at100 替换（先 at50 之后立即 at100 太挤，按优先级）
      fired = NPC_STORY_MAP[npcId + '_at100'] || fired;
    }
    return fired;
  }

  // 尝试结道侣：仅未结婚、好感度 = 100 时可
  function tryMarryNpc(npcId) {
    var obj = getAffectionObj(npcId);
    var def = NPC_MAP[npcId];
    if (!obj || !def) return false;
    if (state.marriedNpc) {
      showToast('心有所属', '已有道侣，不可再娶', '💔');
      return false;
    }
    if (obj.affection < 100) {
      showToast('情分未满', '好感度尚未圆满，再等等吧', '⏳');
      return false;
    }
    state.marriedNpc = npcId;
    obj.married = true;
    // 剧情弹窗（at100 若已触发则不再触发，否则触发）
    var story = NPC_STORY_MAP[npcId + '_at100'];
    if (story) {
      openStoryModal(story.title, story.text, null, true);
    }
    addLog('✨ 与 ' + def.emoji + def.name + ' 结为道侣！' + (def.buff && def.buff.label ? '（永久：' + def.buff.label + '）' : ''), 'good');
    showToast('🌸 结为道侣', def.emoji + def.name + ' · ' + (def.buff ? def.buff.label : ''), '💐');
    render(); save();
    return true;
  }

  // 历练/随机事件 → NPC 偶遇对话弹窗
  function triggerNpcEncounter() {
    if (hasAnyModalOpen()) return false;
    var def = pickWeightedNpcForEncounter();
    if (!def) return false;
    // 先加好感度（3~5）
    var gainMin = (CONFIG.NPC_AFFECTION && CONFIG.NPC_AFFECTION.perEncounterMin) || 3;
    var gainMax = (CONFIG.NPC_AFFECTION && CONFIG.NPC_AFFECTION.perEncounterMax) || 5;
    var delta = Math.floor(gainMin + Math.random() * (gainMax - gainMin + 1));
    var prevObj = getAffectionObj(def.id);
    var prevAff = prevObj ? prevObj.affection : 0;
    var actualDelta = giveAffection(def.id, delta);
    var nowAff = prevAff + actualDelta;

    var dialog = pickNpcDialog(def.id, nowAff);
    addLog('🌸 偶遇 ' + def.emoji + def.name + ' · 好感度 +' + actualDelta, 'neutral');

    // 检查阈值剧情
    var firedStory = checkAndFireNpcStories(def.id);

    // 打开 NPC 对话弹窗
    openNpcModal({
      npcId: def.id,
      text: dialog + '\n\n（好感度 +' + actualDelta + ' → ' + nowAff + '）',
      affectionGain: actualDelta,
      fromEncounter: true
    });

    if (firedStory) {
      // 奖励结算
      if (firedStory.reward) {
        if (firedStory.reward.cultivation) {
          state.cultivation = round1(state.cultivation + firedStory.reward.cultivation);
          addLog('剧情奖励：修为 +' + formatNumber(firedStory.reward.cultivation), 'good');
        }
        if (firedStory.reward.stones) {
          state.stones += firedStory.reward.stones;
          addLog('剧情奖励：灵石 +' + firedStory.reward.stones, 'good');
        }
        if (firedStory.reward.breakthroughBonus) {
          // 一次性提示，永久 buff 已在结婚时处理（非结婚剧情给个 toast）
          // at50 的 breakthroughBonus 只在 at100 结婚时才真正接入；这里记录到日志
          addLog('剧情暗示：突破成功率或有增益（需达到 100 好感度结道侣时生效）', 'neutral');
        }
      }
      // 之后弹窗关闭时直接弹剧情故事（玩家先看完对话）— 此处先不弹，让触发由手动 visit 时发生
      // 实际上已在 check 里标记 fired；后续 visit 时显示剧情按钮
    }

    render(); checkAllAchievements(); save();
    return true;
  }

  // 缘分面板 → 点击 NPC 卡片 → 打开对话（不加好感度）
  function visitNpc(npcId) {
    var def = NPC_MAP[npcId];
    if (!def) return;
    var obj = getAffectionObj(npcId);
    if (!obj) return;

    // 优先展示阈值剧情的选项（若有 at50 未弹完）
    var pendingStory = null;
    if (obj.affection >= 50 && !obj.storyDone50) pendingStory = NPC_STORY_MAP[npcId + '_at50'];
    else if (obj.affection >= 100 && !obj.storyDone100) pendingStory = NPC_STORY_MAP[npcId + '_at100'];

    openNpcModal({
      npcId: npcId,
      text: pickNpcDialog(npcId, obj.affection) +
        (pendingStory ? '\n\n（你似乎有一段未了的缘分……）' : ''),
      affectionGain: 0,
      fromEncounter: false,
      pendingStory: pendingStory
    });
  }

  function openNpcModal(opts) {
    ensureAffectionArray();
    var def = NPC_MAP[opts.npcId];
    if (!def) return;
    if (!els.npcModal) return;
    els.npcModalHead.innerHTML =
      '<div class="nm-avatar">' + def.emoji + '</div>' +
      '<div><div class="nm-name">' + def.name + '</div><div class="nm-title">' + def.title + '</div></div>';
    els.npcModalText.textContent = opts.text;
    var obj = getAffectionObj(def.id);
    els.npcModalAffection.textContent = '好感度：' + obj.affection + ' / 100';

    // 按钮：关闭 / 触发剧情 / 结成道侣
    els.npcModalActions.innerHTML = '';
    if (opts.pendingStory) {
      var storyBtn = document.createElement('button');
      storyBtn.className = 'modal-btn';
      storyBtn.type = 'button';
      storyBtn.textContent = '倾听故事';
      storyBtn.addEventListener('click', function () { closeNpcModal(); openStoryModal(opts.pendingStory.title, opts.pendingStory.text, null, true); });
      els.npcModalActions.appendChild(storyBtn);
      // 标记已触发
      if (opts.pendingStory.threshold === 50) obj.storyDone50 = true;
      if (opts.pendingStory.threshold === 100) obj.storyDone100 = true;
    }
    if (obj.affection >= 100 && !state.marriedNpc) {
      var marryBtn = document.createElement('button');
      marryBtn.className = 'modal-btn';
      marryBtn.type = 'button';
      marryBtn.textContent = '结为道侣 💐';
      marryBtn.addEventListener('click', function () { closeNpcModal(); tryMarryNpc(def.id); });
      els.npcModalActions.appendChild(marryBtn);
    }
    var closeBtn = document.createElement('button');
    closeBtn.className = 'modal-btn is-ghost';
    closeBtn.type = 'button';
    closeBtn.textContent = '告别';
    closeBtn.addEventListener('click', closeNpcModal);
    els.npcModalActions.appendChild(closeBtn);

    els.npcModal.classList.add('is-open');
    els.npcModal.setAttribute('aria-hidden', 'false');
  }

  function closeNpcModal() {
    if (!els.npcModal) return;
    els.npcModal.classList.remove('is-open');
    els.npcModal.setAttribute('aria-hidden', 'true');
    render(); save();
  }

  function renderAffection() {
    ensureAffectionArray();
    // 道侣横幅
    if (els.spouseBanner) {
      if (state.marriedNpc) {
        var mdef = NPC_MAP[state.marriedNpc];
        var mbuff = spouseBonuses();
        els.spouseBanner.hidden = false;
        els.spouseBanner.innerHTML =
          '<div class="spouse-emoji">' + (mdef ? mdef.emoji : '') + '</div>' +
          '<div class="spouse-body">' +
            '<div class="spouse-title">当前道侣：' + (mdef ? mdef.name : state.marriedNpc) + '</div>' +
            '<div class="spouse-buff">' + (mdef && mdef.buff ? mdef.buff.label : '—') + '</div>' +
          '</div>';
      } else {
        els.spouseBanner.hidden = true;
        els.spouseBanner.innerHTML = '';
      }
    }

    // NPC 卡片列表
    if (els.npcList) {
      els.npcList.innerHTML = '';
      var frag = document.createDocumentFragment();
      var list = CONFIG.NPCS || [];
      for (var i = 0; i < list.length; i++) {
        var def = list[i];
        var obj = getAffectionObj(def.id) || { affection: 0, storyDone50: false, storyDone100: false, married: false };
        var pct = Math.min(100, obj.affection);
        var at50 = obj.affection >= 50;
        var at100 = obj.affection >= 100;
        var married = !!obj.married;

        var card = document.createElement('div');
        card.className = 'npc-card' + (married ? ' is-married' : '');
        card.setAttribute('data-npc', def.id);

        var statusTag = married
          ? '<span class="npc-status-tag is-married">道侣</span>'
          : (obj.affection >= 100
              ? '<span class="npc-status-tag">情分圆满</span>'
              : (obj.affection >= 50
                  ? '<span class="npc-status-tag">知心</span>'
                  : '<span class="npc-status-tag">初见</span>'));

        var fillCls = '';
        if (at100) fillCls = 'is-at100';
        else if (at50) fillCls = 'is-at50';

        card.innerHTML =
          '<div class="npc-card-head">' +
            '<div class="npc-avatar" style="border-color:' + def.color + '">' + def.emoji + '</div>' +
            '<div class="npc-info">' +
              '<div class="npc-name">' + def.name + '</div>' +
              '<div class="npc-title">' + def.title + '</div>' +
            '</div>' +
            statusTag +
          '</div>' +
          '<div class="npc-affection">' +
            '<div class="npc-affection-row">' +
              '<span>好感度</span>' +
              '<span class="v">' + obj.affection + ' / 100</span>' +
            '</div>' +
            '<div class="npc-affection-bg"><div class="npc-affection-fill ' + fillCls + '" style="width:' + pct + '%"></div></div>' +
            '<div class="npc-thresholds">' +
              '<span class="' + (obj.storyDone50 ? 'done' : '') + '">50 · 专属剧情' + (obj.storyDone50 ? ' ✓' : '') + '</span>' +
              '<span class="' + (obj.storyDone100 ? 'done-mar' : '') + '">100 · 可结道侣' + (obj.storyDone100 ? ' ✓' : '') + '</span>' +
            '</div>' +
          '</div>';
        frag.appendChild(card);
      }
      els.npcList.appendChild(frag);
    }
  }

  function startBackgroundScheduling(hasOfflineReward) {
    if (hasOfflineReward) {
      var trySchedule = setInterval(function () {
        if (!els.offlineModal.classList.contains('is-open')) {
          clearInterval(trySchedule);
          scheduleNextEvent();
        }
      }, 400);
    } else {
      scheduleNextEvent();
    }
  }
})();
