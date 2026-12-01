(function (global) {
  'use strict';

  /**
   * 修仙游戏总配置
   *
   * 功法 TECHNIQUES：{ id, name, desc, cultivationMul, stonesMul }
   * 丹药 PILLS：{ id, name, price, kind, desc, effect }
   * 灵兽 BEASTS：
   *   {
   *     id, name, emoji, price,        // emoji 做视觉标识
   *     feedStones,                     // 每升一级消耗的灵石
   *     maxLevel,
   *     effect: {
   *       // 灵兽每升一级，对某类行动某属性的百分比加成
   *       // base = 1；每级叠加 0.05 即 effect = 0.05 意味着 Lv3 = 1 + 0.05*3 = 1.15
   *       perLevel: 0.05,
   *       // 作用到哪些行动
   *       applyTo: [ { action: 'train', stat: 'stones' },
   *                  { action: 'meditate', stat: 'cultivation' } ]
   *     },
   *     desc
   *   }
   * 成就 ACHIEVEMENTS：
   *   { id, name, desc, checkId, reward: { stones?, title? } }
   *   checkId 在 main.js 中对应 CHECKS 表，不在 config 里写函数以保证可存档
   *   checkId 的结果可以是 boolean 或 number（达到 threshold 触发）
   */
  global.XIANXIA_CONFIG = {
    eventInterval: { min: 2 * 60 * 1000, max: 5 * 60 * 1000 },

    // ====== 音频预留（Web Audio API，零外部依赖） ======
    AUDIO: {
      enableTyping: true,
      volume: 0.07,
      typingFreq: 520,
      typingMs: 18
    },

    // ===== 飞升 / 转生 配置 =====
    ASCENSION: {
      unlockRealm: '金丹',              // 达到此境界后解锁飞升入口
      cultivationRequired: 5000,        // 飞升需要的修为阈值
      soulPointsPerAscension: 20,       // 每次飞升获得的仙魂点（基础）
      soulPointsPerTierBonus: 5          // 每多飞升一次，多给 N 点（tier = ascensionCount）
    },

    // ===== 天赋（仙魂点购买，永久生效）=====
    // effect.key/value 在 main.js 中匹配消费点（perSecondRates / 突破 / 初始态）
    // effect 字段：
    //   initialCult: 新轮回起始修为 +N
    //   initialStones: 新轮回起始灵石 +N
    //   initialRealm: 新轮回起始境界 index（0=炼气, 1=筑基...）
    //   yieldCult: 所有修为收益 ×(1+v)
    //   yieldStones: 所有灵石收益 ×(1+v)
    //   meditateBoost: 打坐修为 ×(1+v)
    //   gatherBoost: 采药灵石 ×(1+v)
    //   trainBoostCult: 历练修为 ×(1+v)
    //   trainBoostStones: 历练灵石 ×(1+v)
    //   breakthroughBonus: 基础突破成功率 +v
    //   offlineEffBoost: 离线效率 ×(1+v)
    TALENTS: [
      { id: 'tal_init_cult',     name: '仙骨',     price: 1,  desc: '每次新轮回起始修为 +50',          effect: { initialCult: 50 } },
      { id: 'tal_init_stones',   name: '仙缘',     price: 1,  desc: '每次新轮回起始灵石 +50',          effect: { initialStones: 50 } },
      { id: 'tal_yield_all',     name: '法相',     price: 3,  desc: '所有挂机修为收益 ×1.10',          effect: { yieldCult: 0.10 } },
      { id: 'tal_yield_stones',  name: '钱通神',   price: 3,  desc: '所有挂机灵石收益 ×1.10',          effect: { yieldStones: 0.10 } },
      { id: 'tal_meditate_boost', name: '枯坐功',   price: 2,  desc: '打坐修为额外 ×1.20',              effect: { meditateBoost: 0.20 } },
      { id: 'tal_gather_boost',  name: '妙手',     price: 2,  desc: '采药灵石额外 ×1.20',              effect: { gatherBoost: 0.20 } },
      { id: 'tal_breakthrough',  name: '破妄',     price: 4,  desc: '所有境界突破基础成功率 +5%',      effect: { breakthroughBonus: 0.05 } },
      { id: 'tal_offline_boost', name: '神游',     price: 2,  desc: '离线效率 ×1.10',                  effect: { offlineEffBoost: 0.10 } },
      { id: 'tal_realm_jump',    name: '转世筑基', price: 15, desc: '新轮回起始境界直接为筑基',        effect: { initialRealm: 1 } }
    ],

    TECHNIQUES: [
      { id: 'tech_xuanjian', name: '玄鉴心法', desc: '凝神静气，提升修为效率', cultivationMul: 1.2, stonesMul: 1.0, price: 200, shenliCost: 2 },
      { id: 'tech_bingxin',  name: '冰心诀',   desc: '心如止水，灵石采集更丰',   cultivationMul: 1.0, stonesMul: 1.25, price: 250, shenliCost: 3 },
      { id: 'tech_tongxuan', name: '通玄要略', desc: '双管齐下，略有小成',       cultivationMul: 1.1, stonesMul: 1.1,  price: 180, shenliCost: 2 },
      { id: 'tech_taiji',    name: '太极真元功', desc: '道家至高心法，双效显著', cultivationMul: 1.3, stonesMul: 1.15, price: 600, shenliCost: 5 },
      { id: 'tech_liuyun',   name: '流云步', desc: '身法灵动，灵石产出+', cultivationMul: 1.0, stonesMul: 1.40, price: 550, shenliCost: 4 }
    ],

    PILLS: [
      { id: 'pill_juqi',   name: '聚气丹', price: 100, kind: 'cultivation',        desc: '立即提升修为 +200', effect: { cultivation: 200 } },
      { id: 'pill_pojing', name: '破境丹', price: 300, kind: 'breakthrough_rate', desc: '下次突破成功率 +20%', effect: { rateBonus: 0.2 } },
      { id: 'pill_huxin',  name: '护心丹', price: 500, kind: 'breakthrough_guard', desc: '下次突破失败不扣修为', effect: {} }
    ],

    BEASTS: [
      {
        id: 'beast_xunbao', name: '寻宝鼠', emoji: '🐀', price: 300, feedStones: 60, maxLevel: 5,
        effect: { perLevel: 0.05, applyTo: [ { action: 'train', stat: 'stones' } ] },
        desc: '历练时额外获得灵石'
      },
      {
        id: 'beast_huoling', name: '火灵狐', emoji: '🦊', price: 500, feedStones: 100, maxLevel: 5,
        effect: { perLevel: 0.06, applyTo: [ { action: 'meditate', stat: 'cultivation' } ] },
        desc: '打坐时额外凝聚修为'
      },
      {
        id: 'beast_bingyu', name: '冰魄玉兔', emoji: '🐇', price: 800, feedStones: 140, maxLevel: 5,
        effect: { perLevel: 0.05, applyTo: [ { action: 'gather', stat: 'stones' }, { action: 'train', stat: 'cultivation' } ] },
        desc: '采药多采灵石，历练亦增修为'
      }
    ],

    // 成就 checkId 在 main.js CHECKS 表中定义
    ACHIEVEMENTS: [
      { id: 'ach_first_breakthrough', name: '初窥门径', desc: '首次突破成功', checkId: 'firstBreakthrough',
        reward: { stones: 200, title: '初窥门径' } },
      { id: 'ach_cult_1000', name: '千修之始', desc: '修为达到 1000', checkId: 'cultivation>=1000',
        reward: { stones: 150 } },
      { id: 'ach_realm_jindan', name: '金丹大道', desc: '晋升金丹', checkId: 'reachRealm:金丹',
        reward: { stones: 500, title: '金丹修士' } },
      { id: 'ach_own_beast', name: '灵兽相伴', desc: '拥有第一头灵兽', checkId: 'ownAtLeastOneBeast',
        reward: { stones: 100 } },
      { id: 'ach_beast_max', name: '灵兽大成', desc: '一头灵兽升至满级', checkId: 'anyBeastFullLevel',
        reward: { stones: 300, title: '驯兽大师' } },
      { id: 'ach_stones_1000', name: '小富即安', desc: '累计持有过 1000 灵石', checkId: 'maxStones>=1000',
        reward: { stones: 50 } },
      { id: 'ach_technique', name: '法有所成', desc: '选择一门非基础功法', checkId: 'techniqueSelected',
        reward: { stones: 80 } },
      { id: 'ach_pill_buy', name: '药石相济', desc: '在丹药坊购买任意丹药', checkId: 'pillPurchased',
        reward: { stones: 50 } },
      { id: 'ach_play_10min', name: '坐忘一时', desc: '累计游玩 10 分钟', checkId: 'playMinutes>=10',
        reward: { stones: 120 } },
      { id: 'ach_fifteen_logs', name: '修行札记', desc: '积累 15 条修行日志', checkId: 'logs>=15',
        reward: { stones: 60 } },
      { id: 'ach_first_ascension', name: '飞升之始', desc: '首次飞升，踏入仙途', checkId: 'ascension>=1',
        reward: { stones: 500, title: '仙途初启' } },
      { id: 'ach_ascension_x3', name: '三转轮回', desc: '累计飞升 3 次', checkId: 'ascension>=3',
        reward: { stones: 800, title: '三生修士' } },
      { id: 'ach_ascension_x10', name: '十世为仙', desc: '累计飞升 10 次', checkId: 'ascension>=10',
        reward: { stones: 2000, title: '十世仙缘' } },
      { id: 'ach_talent_owned', name: '仙魂觉醒', desc: '解锁第一项天赋', checkId: 'talentOwned',
        reward: { stones: 100 } },
      { id: 'ach_first_treasure', name: '初得法宝', desc: '行囊中出现第一件法宝', checkId: 'treasureOwned',
        reward: { stones: 80 } },
      { id: 'ach_equip_3', name: '宝光满袖', desc: '三件法宝齐肩', checkId: 'treasureEquipped>=3',
        reward: { stones: 200, title: '三宝修士' } },
      { id: 'ach_combat_300', name: '威震一方', desc: '战力达到 300', checkId: 'combatPower>=300',
        reward: { stones: 300 } },
      { id: 'ach_secret_x3', name: '秘境常客', desc: '探索秘境 3 次', checkId: 'secretVisits>=3',
        reward: { stones: 150 } },
      { id: 'ach_treasure_inventory_5', name: '琳琅满目', desc: '行囊中存宝 5 件以上', checkId: 'inventory>=5',
        reward: { stones: 120 } }
    ],

    // ===== 主线剧情 =====
    // opening: 第一次打开游戏时显示的开场
    // breakthrough[realmName]: 每次突破成功步入此境界时显示的剧情
    STORY: {
      opening: '你本是凡间一介书生，偶于古洞中拾得一枚泛黄残卷。\n残卷墨迹斑驳，却是上古修真功法《通玄要略》的残缺篇章。\n从此红尘里少了个灯下苦读的举子，多了个踏破山门的求道人。\n\n山风萧瑟，前路漫漫。道友，你的仙途始于足下。',

      breakthrough: {
        '筑基': {
          title: '炼气圆满·筑基之始',
          text: '岁月悠悠，丹田里的灵气从点滴聚成细流，终于化作一滴温热灵液。\n凡躯在灵气冲刷下微微震颤，筋骨舒展，凡胎蜕去。\n你睁开眼，山间草木似近在咫尺，一呼一吸间皆是清灵之气。\n\n筑基已成，仙路初启。'
        },
        '金丹': {
          title: '灵液凝珠·金丹大道',
          text: '无穷日月在指缝间流过。灵液翻涌丹田，终在一刻凝聚成珠。\n一粒温润灵珠在你小腹处缓缓旋转，映出窗外淡淡天光。\n刹那间天地似有感应，远处群山共鸣，灵雾翻腾。\n\n金丹成就，自此可称真人。'
        },
        '元婴': {
          title: '珠上孕婴·元婴可期',
          text: '金丹温养日久，灵珠裂开一丝缝隙。\n一道极小极小的你，从丹田里探出半个脑袋，好奇地打量着这个世界。\n\n元婴初显，道基已成。\n\n道友，前方那片云海之下，便是无尽仙途……'
        }
      }
    },

    EVENTS: [
      // ===== 既有事件（补齐道心 effect.daoHeart）=====
      { id: 'mysterious_old', text: '山中有一白须老者向你招手，似要传你秘法，又似另有所图。', options: [
          { label: '上前求教', effect: { cultivation: 30, daoHeart: 2 } }, { label: '小心退避', effect: { stones: 5, daoHeart: 0 } } ] },
      { id: 'torn_text', text: '你在古洞拾得半页残破功法，灵气斑驳，气息不稳。', options: [
          { label: '强行参悟', effect: { cultivation: 18, stones: -4, daoHeart: -5 } }, { label: '焚毁以免走火', effect: { stones: 8, daoHeart: 3 } } ] },
      { id: 'spirit_mine', text: '探路时撞见一处浅脉灵矿，矿脉上结着一层薄冰，似有异样。', options: [
          { label: '破冰开采', effect: { stones: 20, daoHeart: -3 } }, { label: '绕道而行', effect: { cultivation: 6, daoHeart: 2 } } ] },
      { id: 'fierce_beast', text: '林间窜出一头低阶妖兽，双目赤红，扑向你的药篓。', options: [
          { label: '出手镇压', effect: { cultivation: 22, daoHeart: 5 } }, { label: '弃篓逃命', effect: { stones: -8, daoHeart: -2 } } ] },
      { id: 'rainy_night', text: '夜降灵雨，山间灵气翻涌。你打坐窗前，似有所悟。', options: [
          { label: '静心观雨', effect: { cultivation: 15, daoHeart: 4 } }, { label: '趁夜采药', effect: { stones: 14, daoHeart: -2 } } ] },
      { id: 'travelling_merchant', text: '云游道人向你兜售一枚"聚气丹"，要价不低。', options: [
          { label: '买下服食', effect: { stones: -15, cultivation: 35, daoHeart: 0 } }, { label: '婉言谢绝', effect: { stones: 2, daoHeart: 2 } } ] },
      { id: 'junior_disciple', text: '一名新入门的小弟子迷路于谷中，泪眼汪汪地望着你。', options: [
          { label: '送她回山门', effect: { cultivation: 10, stones: 4, daoHeart: 8 } }, { label: '指点她自行寻路', effect: { cultivation: 4, daoHeart: 2 } } ] },
      { id: 'secret_letter', text: '你在石台上发现一封无名信笺，墨迹未干，似是写给你的。', options: [
          { label: '照信中所示赴约', effect: { cultivation: 26, stones: -6, daoHeart: 0 } }, { label: '焚毁信笺不予理会', effect: { cultivation: -4, daoHeart: 3 } } ] },
      { id: 'autumn_festival', text: '山下村中正办秋祭，村民盛邀道友入席同饮。', options: [
          { label: '欣然赴宴', effect: { stones: 12, cultivation: 5, daoHeart: 3 } }, { label: '辞谢回山', effect: { cultivation: 9, daoHeart: 1 } } ] },
      { id: 'flying_sword', text: '一柄无主飞剑破空而来，剑意凌厉，绕你三圈方才停下。', options: [
          { label: '以神识驯服', effect: { cultivation: 40, stones: -10, daoHeart: 0 } }, { label: '礼送它去', effect: { stones: 6, cultivation: -2, daoHeart: 4 } } ] },
      { id: 'ancient_forge', text: '山中一座古炉燃起，炉盖微开，似有宝光浮动。', options: [
          { label: '上前祭炼', effect: { stones: -30, cultivation: 20, daoHeart: -4 } }, { label: '远观离去', effect: { stones: 3, daoHeart: 2 } } ] },
      { id: 'silver_bamboo', text: '一片银竹摇曳间，叶上凝着晶莹甘露。', options: [
          { label: '一饮甘露', effect: { cultivation: 35, stones: -5, daoHeart: 3 } }, { label: '折枝入药', effect: { stones: 25, cultivation: -15, daoHeart: -6 } } ] },

      // ===== 正道事件（3 个）=====
      { id: 'wounded_cultivator', text: '你撞见一位身受重伤的散修匍匐于血泊之中，气息奄奄。', options: [
          { label: '以灵气渡他', effect: { cultivation: -20, daoHeart: 12 } },
          { label: '任其自生', effect: { daoHeart: -8 } } ] },
      { id: 'evil_scheming', text: '你潜入魔道密会，得知他们要屠灭山下一村凡人，血祭丹炉。', options: [
          { label: '暗中报信', effect: { stones: -10, cultivation: 5, daoHeart: 15 } },
          { label: '趁乱夺其丹炉', effect: { stones: 40, daoHeart: -10 } } ] },
      { id: 'beggar_master', text: '道旁一位破衣老者向你讨水，身后竟隐约有真龙之气流转。', options: [
          { label: '奉上清泉', effect: { stones: -5, cultivation: 50, daoHeart: 10 } },
          { label: '冷眼离去', effect: { daoHeart: -3 } } ] },

      // ===== 魔道事件（3 个）=====
      { id: 'fellow_cultivator_treasure', text: '一位同路人正欲渡化一缕古怨，他怀中似有你梦寐以求的宝物。', options: [
          { label: '出手抢夺', effect: { stones: 35, daoHeart: -15 } },
          { label: '静观其变', effect: { cultivation: 3, daoHeart: 0 } } ] },
      { id: 'blood_sacrifice', text: '古修洞府中残留着血祭阵法，仍能感受到那股嗜血之力。', options: [
          { label: '以血续阵', effect: { cultivation: -10, stones: 60, daoHeart: -20 } },
          { label: '破阵焚之', effect: { cultivation: 5, daoHeart: 8 } } ] },
      { id: 'corpse_ghost', text: '新死的村夫怨气不散，已成一具半成气候的怨鬼。', options: [
          { label: '吞噬鬼灵', effect: { cultivation: 35, daoHeart: -12 } },
          { label: '超度亡魂', effect: { stones: 10, daoHeart: 10 } } ] },

      // ===== 中立事件（3 个）=====
      { id: 'two_cults_fight', text: '两派弟子正为一件古物大打出手，你旁观良久，觉得时机已至。', options: [
          { label: '出手搅局坐收渔利', effect: { stones: 25, cultivation: -5, daoHeart: -3 } },
          { label: '一言不发，转身离去', effect: { cultivation: 2, daoHeart: 0 } } ] },
      { id: 'dream_puzzle', text: '你打坐入定，梦中竟成了一位帝王。梦醒后若有所悟，又不知是喜是忧。', options: [
          { label: '记下感悟', effect: { cultivation: 20, daoHeart: 0 } },
          { label: '将梦忘却', effect: { stones: 8, daoHeart: 0 } } ] },
      { id: 'old_archway', text: '村头一座荒废的古牌坊上刻着"善恶自有天定"，似有深意。', options: [
          { label: '驻足思索', effect: { cultivation: 12, daoHeart: 4 } },
          { label: '匆匆而过', effect: { stones: 3, daoHeart: -2 } } ] }
    ]
  };

  // ====== 法宝 ======
  // type: 'yield' 挂机收益加成 | 'combat' 战力加成
  // slot 上限 3，uid 由游戏内生成
  // tier: 1 凡品 / 2 灵品 / 3 仙品
  var TREASURES = [
    // Tier 1 (凡品, combat=10, yield=5%)
    { id: 'ts_flying_sword',  name: '青锋剑', emoji: '🗡️', tier: 1, type: 'combat', effect: { combat: 10 },       desc: '一柄青锋短剑，锋锐凌厉。' },
    { id: 'ts_jade_pendant',  name: '碧玉坠', emoji: '🔵', tier: 1, type: 'yield',  effect: { yieldStones: 0.06 },  desc: '通体温润，灵石收益+6%。' },
    { id: 'ts_silk_sash',     name: '流云带', emoji: '🟤', tier: 1, type: 'yield',  effect: { yieldCultivation: 0.06 }, desc: '贴身佩戴，修为收益+6%。' },

    // Tier 2 (灵品, combat=30, yield=12%)
    { id: 'ts_bagua_mirror',  name: '八卦镜', emoji: '🪞', tier: 2, type: 'combat', effect: { combat: 30, yieldCultivation: 0.04 }, desc: '能照妖邪，战力+30、修为+4%。' },
    { id: 'ts_lingzhu',       name: '灵珠',  emoji: '🔴', tier: 2, type: 'yield',  effect: { yieldStones: 0.12 },  desc: '汇聚天地灵能，灵石收益+12%。' },
    { id: 'ts_tiger_tally',   name: '伏虎符', emoji: '🐅', tier: 2, type: 'combat', effect: { combat: 35 },       desc: '符有虎纹，战力+35。' },

    // Tier 3 (仙品, combat=80, yield=25%)
    { id: 'ts_shenting',      name: '定海神珠', emoji: '⚪', tier: 3, type: 'yield',  effect: { yieldStones: 0.18, yieldCultivation: 0.10 }, desc: '能镇四海，灵石+18%、修为+10%。' },
    { id: 'ts_fenghuang',     name: '玄火凤翎', emoji: '🪶', tier: 3, type: 'combat', effect: { combat: 80, yieldCultivation: 0.06 },   desc: '凤羽成精，战力+80、修为+6%。' },
    { id: 'ts_xuantian',      name: '玄天令',  emoji: '🟡', tier: 3, type: 'combat', effect: { combat: 100 },      desc: '上古真仙之物，战力+100。' }
  ];

  // 掉落权重（按 tier 划分）
  var TREASURE_DROP_RATES = {
    tier1: 0.70,
    tier2: 0.26,
    tier3: 0.04
  };

  // ====== 秘境探索 ======
  // 每次探索消耗灵石、等待 durationMs、完成后保证掉落
  // reward: { treasureChance 保底法宝概率, minCult, maxCult, minStones, maxStones }
  var SECRET_REALM = {
    name: '青云秘境',
    costStones: 50,
    durationMs: 8000,
    equipmentSlots: 3,
    maxInventorySize: 24,
    battleChance: 0.50,             // 50% 概率触发妖兽遭遇战
    reward: {
      tier1Cultivation: 300,
      tier2Cultivation: 1200,
      tier3Cultivation: 3000,
      treasureGuarantee: 1.0  // 100% 掉落至少 1 件法宝
    }
  };

  // ====== 妖兽图鉴（秘境战斗）======
  // tier: normal(普通) | elite(精英) | boss(首领)
  // power 为玩家战力基准（按境界浮动生成，±15% 随机）
  // rewards.win = { cultivation, stones, treasureDropChance }
  // rewards.lose = { cultivationPercentLost }
  var MONSTERS = [
    // 普通（境界 × 1~1.5）
    { id: 'mon_ghost_wolf',  emoji: '🐺', name: '幽冥狼',   tier: 'normal', realmMul: [0.9, 1.5], baseStones: 30, baseCult: 180, treasureDrop: 0.25, loseCultPct: 0.12 },
    { id: 'mon_moss_toad',   emoji: '🐸', name: '苔藓巨蟾', tier: 'normal', realmMul: [0.8, 1.4], baseStones: 25, baseCult: 150, treasureDrop: 0.20, loseCultPct: 0.10 },
    { id: 'mon_iron_bat',   emoji: '🦇', name: '铁翼血蝠', tier: 'normal', realmMul: [1.0, 1.6], baseStones: 35, baseCult: 200, treasureDrop: 0.28, loseCultPct: 0.14 },

    // 精英（境界 × 2~3）
    { id: 'mon_bony_python', emoji: '🐍', name: '白骨巨蟒', tier: 'elite', realmMul: [1.8, 2.6], baseStones: 120, baseCult: 600, treasureDrop: 0.55, loseCultPct: 0.25 },
    { id: 'mon_fire_ape',   emoji: '🐒', name: '烈焰火猿', tier: 'elite', realmMul: [2.0, 3.0], baseStones: 160, baseCult: 800, treasureDrop: 0.60, loseCultPct: 0.30 },
    { id: 'mon_dark_eagle', emoji: '🦅', name: '暗冥苍鹰', tier: 'elite', realmMul: [1.9, 2.8], baseStones: 140, baseCult: 700, treasureDrop: 0.58, loseCultPct: 0.28 },

    // 首领（境界 × 4~5.5）
    { id: 'mon_demon_tiger',  emoji: '🐯', name: '九幽魔虎',   tier: 'boss', realmMul: [3.8, 5.0], baseStones: 400, baseCult: 2500, treasureDrop: 0.90, loseCultPct: 0.50 },
    { id: 'mon_frost_serpent',emoji: '🐉', name: '寒冰蛟龙',   tier: 'boss', realmMul: [4.2, 5.5], baseStones: 500, baseCult: 3200, treasureDrop: 0.95, loseCultPct: 0.55 },
    { id: 'mon_void_ghoul',   emoji: '👹', name: '虚空噬魂怪', tier: 'boss', realmMul: [4.0, 5.2], baseStones: 450, baseCult: 2800, treasureDrop: 1.00, loseCultPct: 0.60 }
  ];

  // 妖兽选择概率（按 tier）
  var MONSTER_TIER_WEIGHTS = { normal: 0.65, elite: 0.28, boss: 0.07 };

  // 历练每 15 秒概率掉落法宝
  var TRAIN_TREASURE_DROP_INTERVAL_MS = 15000;
  var TRAIN_TREASURE_DROP_CHANCE = 0.04;   // 每次 4%
  // 秘境事件选项也可直接掉落法宝
  var EVENT_TREASURE_DROP_CHANCE = 0.15;   // 随机事件每次选择 15% 概率

  // ====== 洞天福地 / 灵田种植 ======
  var GARDEN = {
    slots: 4,                  // 初始 4 块灵田
    critChance: 0.20,          // 20% 暴击双倍产出
    harvestStrikeFlashes: 260, // 暴击闪光持续 (ms)

    // 虫害 / 干旱系统
    pestChancePer10s: 0.18,    // 每块田每 10s 有 18% 概率触发事件
    issueMaxMs: 2 * 60 * 1000, // 事件持续 2 分钟；玩家手动除虫/浇水可立即解除
    reducedMul: 0.5            // 不处理 → 产量减半
  };
  var HERBS = [
    {
      id: 'herb_juling',        // 聚灵草
      name: '聚灵草',
      emoji: '🌿',
      desc: '汲天地灵气而生，花为聚气花，破境丹之引。',
      growMs: 10 * 60 * 1000,   // 10 分钟
      needSeed: 'seed_juling',  // 要先有种子
      seedPrice: 30,            // 灵石买种子价（秘境也能掉）
      giveMaterial: 'mat_juqi_flower',
      harvestAmount: 2          // 基础产 2 朵
    },
    {
      id: 'herb_tieguteng',     // 铁骨藤
      name: '铁骨藤',
      emoji: '🪴',
      desc: '根茎如铁，产铁骨木，强化法宝必备。',
      growMs: 30 * 60 * 1000,   // 30 分钟
      needSeed: 'seed_tiegu',
      seedPrice: 60,
      giveMaterial: 'mat_tiegu_wood',
      harvestAmount: 2
    },
    {
      id: 'herb_xisuiguo',      // 洗髓果
      name: '洗髓果',
      emoji: '🍎',
      desc: '食之可洗练筋骨，洗练法宝词条之材。',
      growMs: 2 * 60 * 60 * 1000,  // 2 小时
      needSeed: 'seed_xisui',
      seedPrice: 150,
      giveMaterial: 'mat_xisui_fruit',
      harvestAmount: 2
    }
  ];

  // ====== 炼丹/炼器 · 材料清单 ======
  var MATERIALS = [
    // —— 灵草产出 ——
    { id: 'mat_juqi_flower', name: '聚气花', emoji: '🌸', source: '福地·聚灵草' },
    { id: 'mat_tiegu_wood',  name: '铁骨木', emoji: '🪵', source: '福地·铁骨藤' },
    { id: 'mat_xisui_fruit', name: '洗髓果', emoji: '🍎', source: '福地·洗髓果' },
    // —— 妖兽内丹 ——
    { id: 'core_t1', name: '凡品内丹', emoji: '💎', source: '秘境·普通/精英妖兽' },
    { id: 'core_t2', name: '灵品内丹', emoji: '🔮', source: '秘境·精英/首领妖兽' },
    { id: 'core_t3', name: '仙品内丹', emoji: '✨', source: '秘境·首领妖兽' },
    // —— 种子（储物袋显示，可灵石购买）——
    { id: 'seed_juling', name: '聚灵草种子', emoji: '🌱', source: '秘境掉落 / 灵石购买' },
    { id: 'seed_tiegu',  name: '铁骨藤种子', emoji: '🌱', source: '秘境掉落 / 灵石购买' },
    { id: 'seed_xisui',  name: '洗髓果种子', emoji: '🌱', source: '秘境掉落 / 灵石购买' },
    // —— 其它道具 ——
    { id: 'mat_shenli_tea', name: '悟道茶', emoji: '🍵', source: '镇妖塔·每 10 层 · 永久 +5 神识' },
    { id: 'lottery_ticket', name: '秘境抽奖券', emoji: '🎟', source: '每日签到 / 宗门任务' }
  ];

  // ====== 炼丹/炼器 · 配方 ======
  // kind: 'pill' 丹药（效果即时生效）| 'treasure' 炼器（产出装备法宝）
  // materials: { materialId: count }
  // baseRate: 基础成功率 0~1
  // craftMs: 炼制耗时
  // effect(pill): { cultivation?, stones? }
  // output(treasure): treasureId
  var RECIPES = [
    // ====== 丹药类（吃了立即生效）======
    {
      id: 'recipe_pojing',
      name: '破境丹',
      kind: 'pill',
      emoji: '💜',
      desc: '突破成功率 +20%，单次使用。',
      materials: { mat_juqi_flower: 2, core_t1: 1 },
      stonesCost: 80,
      craftMs: 60 * 1000,
      baseRate: 0.85,
      effect: { rateBonus: 0.2 }
    },
    {
      id: 'recipe_jugi',
      name: '聚气丹',
      kind: 'pill',
      emoji: '💚',
      desc: '立即提升修为 +600。',
      materials: { mat_juqi_flower: 3 },
      stonesCost: 30,
      craftMs: 30 * 1000,
      baseRate: 0.92,
      effect: { cultivation: 600 }
    },
    {
      id: 'recipe_jiuzhuan_jindan',
      name: '九转金丹',
      kind: 'pill',
      emoji: '🟠',
      desc: '洗髓果与灵品内丹调和，修为 +30000。',
      materials: { mat_xisui_fruit: 1, mat_tiegu_wood: 3, core_t2: 1 },
      stonesCost: 250,
      craftMs: 3 * 60 * 1000,
      baseRate: 0.55,
      effect: { cultivation: 30000 }
    },

    // ====== 炼器类（产出法宝实例）======
    {
      id: 'recipe_sword_forge',
      name: '青锋剑·打造',
      kind: 'treasure',
      emoji: '🗡️',
      desc: '铁骨木淬炼而成的凡品飞剑。',
      materials: { mat_tiegu_wood: 3, mat_juqi_flower: 2 },
      stonesCost: 60,
      craftMs: 45 * 1000,
      baseRate: 0.85,
      output: 'ts_flying_sword'
    },
    {
      id: 'recipe_sash_forge',
      name: '流云带·打造',
      kind: 'treasure',
      emoji: '🟤',
      desc: '洗髓果与凡品内丹织就的灵腰带。',
      materials: { mat_xisui_fruit: 1, core_t1: 2 },
      stonesCost: 150,
      craftMs: 2 * 60 * 1000,
      baseRate: 0.70,
      output: 'ts_silk_sash'
    },
    {
      id: 'recipe_tiger_forge',
      name: '伏虎符·打造',
      kind: 'treasure',
      emoji: '🐅',
      desc: '铁骨木与凡品内丹炼就的灵品符箓。',
      materials: { mat_tiegu_wood: 4, core_t1: 2 },
      stonesCost: 220,
      craftMs: 3 * 60 * 1000,
      baseRate: 0.60,
      output: 'ts_tiger_tally'
    },
    {
      id: 'recipe_bagua_forge',
      name: '八卦镜·打造',
      kind: 'treasure',
      emoji: '🪞',
      desc: '洗髓果与灵品内丹炼就的灵品宝镜。',
      materials: { mat_xisui_fruit: 2, core_t2: 1 },
      stonesCost: 400,
      craftMs: 4 * 60 * 1000,
      baseRate: 0.50,
      output: 'ts_bagua_mirror'
    },
    {
      id: 'recipe_shenting_forge',
      name: '定海神珠·打造',
      kind: 'treasure',
      emoji: '⚪',
      desc: '洗髓果 × 仙品内丹 · 仙品之宝。',
      materials: { mat_xisui_fruit: 3, core_t2: 2, core_t3: 1 },
      stonesCost: 900,
      craftMs: 8 * 60 * 1000,
      baseRate: 0.35,
      output: 'ts_shenting'
    }
  ];

  var CRAFT_CONFIG = {
    proficiencyPerFail: 5,    // 失败一次 +5 熟练度
    proficiencyPerSuccess: 2, // 成功一次 +2 熟练度
    ratePerProficiency: 0.002, // 每点熟练度 +0.2% 成功率
    maxRate: 0.95,            // 成功率上限 95%
    offlineCraftAllowed: true // 离线继续炼制
  };

  // 妖兽内丹掉落（秘境战斗胜利时）
  var CORE_DROP_RULES = {
    normal: { core_t1: 0.50 },
    elite:  { core_t1: 1.00, core_t2: 0.40 },
    boss:   { core_t2: 1.00, core_t3: 0.30 }
  };

  // ====== 仙缘 · NPC 系统 ======
  // 三位核心 NPC：清冷师尊 / 魔教妖女 / 同门师妹
  // 好感度 0~100：每遇一次 +3~+5；50 解锁专属剧情；100 可结道侣
  // buff: 结为道侣后提供被动加成（kind 被 main.js 的 perSecondRates / 突破率消费）
  var NPCS = [
    {
      id: 'npc_master', name: '清冷师尊', emoji: '🧝', title: '云海峰主', color: '#8EAF9D',
      personality: '寡言少语，对后辈要求极严，却暗中留意你的修行。', encounterWeight: 1.0,
      buff: { kind: 'breakthroughBonus', value: 0.08, label: '突破成功率 +8%' }
    },
    {
      id: 'npc_demoness', name: '魔教妖女', emoji: '👺', title: '血煞令主', color: '#B0564A',
      personality: '狡黠妩媚，亦正亦邪。与你相见总是嬉笑嫣然。', encounterWeight: 1.0,
      buff: { kind: 'meditateMul', value: 0.25, label: '打坐修为 +25%' }
    },
    {
      id: 'npc_sister', name: '同门师妹', emoji: '🧚', title: '清风弟子', color: '#A67B4F',
      personality: '天真烂漫，总是缠着你问东问西，对你心生倾慕。', encounterWeight: 1.0,
      buff: { kind: 'trainMul', value: 0.20, label: '历练修为 +20% · 灵石 +15%' }
    }
  ];

  var NPC_AFFECTION = { perEncounterMin: 3, perEncounterMax: 5, cap: 100 };

  // 挂机历练触发 NPC 偶遇的参数（与历练掉宝并行运行）
  var NPC_ENCOUNTER = {
    trainIntervalMs: 20 * 1000,   // 历练累计 20s 触发一次判定
    trainChance: 0.18,           // 18% 概率遇到
    eventInsertChance: 0.20      // 20% 概率替换随机事件为 NPC 事件
  };

  // 对话库：按好感度区间选 1 条
  var NPC_DIALOGS = {
    npc_master: [
      { affectionRange: [0, 25], text: '……（沉默良久）好好修行。' },
      { affectionRange: [0, 25], text: '根基不稳，急什么突破。再去打坐三天。' },
      { affectionRange: [25, 50], text: '你……修为精进不少。不可骄躁。' },
      { affectionRange: [25, 50], text: '我这里有一门辅助突破的心法，你拿去看看。' },
      { affectionRange: [50, 80], text: '你的道心……让我想起了年轻时的自己。' },
      { affectionRange: [50, 80], text: '凡事三思而后行，尤其是那魔教妖女，少与她来往。' },
      { affectionRange: [80, 100], text: '（目光微柔）此番下山，是为师派你。路上小心。' },
      { affectionRange: [80, 100], text: '……为师只收过你一个弟子。不要让我失望。' },
      { affectionRange: [100, 101], text: '往后，便是我的道侣了。——云海峰主 亲启。' }
    ],
    npc_demoness: [
      { affectionRange: [0, 25], text: '哟~正道的小道士，又见面啦。' },
      { affectionRange: [0, 25], text: '要不要来喝一杯？我有上好的血酿。' },
      { affectionRange: [25, 50], text: '你修行的样子……还挺好看的。' },
      { affectionRange: [25, 50], text: '别那么紧张嘛，我又不吃人。……大概。' },
      { affectionRange: [50, 80], text: '喂，上次我说的那门魔道功法，你当真不要？' },
      { affectionRange: [50, 80], text: '跟你们正道的人讲道理，真是费劲。不如直接点——你到底帮不帮我？' },
      { affectionRange: [80, 100], text: '……其实我有时候也想，若不是生在魔道，或许能与你……' },
      { affectionRange: [80, 100], text: '我已经下令不让手下动你了。你欠我一条命哦~' },
      { affectionRange: [100, 101], text: '从今往后，你就是我的人了。谁敢碰你——我灭他满门。' }
    ],
    npc_sister: [
      { affectionRange: [0, 25], text: '师兄师兄！这道题我还是不会，你再教我一次好不好？' },
      { affectionRange: [0, 25], text: '师兄~ 我给你带了灵果！' },
      { affectionRange: [25, 50], text: '师兄你最近看起来好累，要不要我帮你采药？' },
      { affectionRange: [25, 50], text: '大家都在说师兄厉害，我也觉得！比任何人都厉害！' },
      { affectionRange: [50, 80], text: '师兄……你有没有觉得，我最近变得不一样了？' },
      { affectionRange: [50, 80], text: '我、我只是想变得更强，这样就能一直跟着师兄了……' },
      { affectionRange: [80, 100], text: '师兄……山门前的桃花开了。你陪我去看好不好？' },
      { affectionRange: [80, 100], text: '我、我发誓！此生此世，都要跟在师兄身边！' },
      { affectionRange: [100, 101], text: '那、那我以后……就叫你夫君啦！嘻嘻~' }
    ]
  };

  // 50 / 100 阈值触发的专属剧情事件（触发一次）
  var NPC_STORY = {
    npc_master_at50: {
      id: 'npc_master_at50', npcId: 'npc_master', threshold: 50, title: '师尊之谕',
      text: '一日山中骤雨，你避入师尊洞府外的檐下。\n帘后传来淡淡的墨香，师尊翻书的声音清晰可闻。\n"……进来吧。"\n你走入时，她递来一册薄卷。\n"此乃我早年游历所得之辅助心法，专助弟子突破瓶颈。"\n\n你接过时，指尖不经意碰到她微凉的手。\n她轻顿一下，若无其事地收回。\n\n—— 师尊似乎在关心你。',
      reward: { breakthroughBonus: 0.05 }
    },
    npc_demoness_at50: {
      id: 'npc_demoness_at50', npcId: 'npc_demoness', threshold: 50, title: '妖女的赌约',
      text: '山路途中，妖女突然出现在你身侧。\n"正道的小笨蛋，要不要跟我打个赌？赌你下次突破能不能一次过。"\n"若你赢，我给你一件宝物。若你输——"她凑近你耳畔，"就陪我喝三天三夜的酒。"\n\n话音未落，她已跃入林间，只留下一串银铃般的笑声。\n\n—— 她似乎在给你某种提示？',
      reward: { cultivation: 1500 }
    },
    npc_sister_at50: {
      id: 'npc_sister_at50', npcId: 'npc_sister', threshold: 50, title: '师妹的秘密',
      text: '后山小径，师妹正蹲在地上画着什么。\n见你来了，她慌张地用袖子盖住。\n"师、师兄！你什么时候来的？"\n你探头一看——地上是两个歪歪扭扭的小人，手拉着手。\n\n她红着脸跑开，却没跑几步又回头看了你一眼。\n\n—— 你好像明白了什么。',
      reward: { stones: 500 }
    },
    npc_master_at100: {
      id: 'npc_master_at100', npcId: 'npc_master', threshold: 100, isMarriage: true,
      title: '云海之约 · 师尊',
      text: '月圆之夜，云海峰顶。\n师尊一袭白衣，长发如墨，与你并肩立在崖边。\n"我已问过太上长老——自今日起，你我结为道侣。"\n\n山风拂过，她第一次主动挽住你的衣袖。\n"往后，不必叫我师尊了。"\n\n—— 你与清冷师尊 结为道侣。\n—— 突破成功率额外 +8%（永久）。',
      reward: {}
    },
    npc_demoness_at100: {
      id: 'npc_demoness_at100', npcId: 'npc_demoness', threshold: 100, isMarriage: true,
      title: '血煞之约 · 妖女',
      text: '她将你带到一座古旧的血坛前。\n"正道之人若与我成亲，会被整个江湖唾弃哦。"\n"我知道。"\n"那还敢？"你点头。\n\n她沉默片刻，忽然笑了。\n"好——那就让全江湖的人都知道，你是我血煞令主的男人。"\n\n—— 你与魔教妖女 结为道侣。\n—— 打坐修为额外 +25%（永久）。',
      reward: {}
    },
    npc_sister_at100: {
      id: 'npc_sister_at100', npcId: 'npc_sister', threshold: 100, isMarriage: true,
      title: '桃花之约 · 师妹',
      text: '师兄~ 你看！山门前的桃花全开啦！\n她拉着你在桃树下坐下，头靠在你肩上。\n"其实……我从小就喜欢你。"\n\n漫天桃花飘落，她闭上眼，嘴唇轻轻印在你的额头上。\n\n—— 你与同门师妹 结为道侣。\n—— 历练修为 +20% · 灵石 +15%（永久）。',
      reward: {}
    }
  };

  // ====== 道心 / 正邪值 ======
  // 范围 -100 (魔道) 到 +100 (正道)
  var DAO_HEART_CONFIG = {
    // 特殊功法解锁阈值
    unlockRighteousMin: 80,    // daoHeart >= +80 解锁正道特殊功法
    unlockEvilMax: -80,        // daoHeart <= -80 解锁魔道特殊功法
    // 道心对挂机收益影响（每单位 daoHeart 的加成系数）
    // 正道(正 daoHeart): 历练灵石 +daoHeart_per_train 每点
    // 魔道(负 daoHeart): 打坐修为 +|daoHeart_per_meditate| 每点
    yieldBonusPerUnit: 0.004,  // 每 1 点 = +0.4%，+100 = +40%
    maxAbsDaoHeart: 100
  };

  var SPECIAL_TECHNIQUES = [
    { id: 'tech_righteous_taiji', name: '太极剑诀', kind: 'righteous',
      unlockMin: 80,   // daoHeart >= this
      cultivationMul: 1.22, stonesMul: 1.18,
      daoHeartBonus: 8,  // 选它会自动小幅调正道心
      desc: '至正至善·历练灵石大幅加成，正道之器。' },
    { id: 'tech_evil_blood', name: '血魔大法', kind: 'evil',
      unlockMax: -80,  // daoHeart <= this
      cultivationMul: 1.28, stonesMul: 1.05,
      daoHeartPenalty: -8,
      desc: '噬血修魔·打坐修为暴涨，魔道根基。' }
  ];

  // ====== 突破剧情分支（按道心善恶）======
  // 原有 STORY.breakthrough[realm].text 为中立分支
  // 当 daoHeart 极值时，main.js 会优先取 breakthrough[realm].righteous / evil
  var BREAKTHROUGH_BRANCHES = {
    '筑基': {
      righteous: {
        title: '炼气圆满·正道筑基',
        text: '岁月悠悠，丹田里的灵气在你一次次济世渡人后，愈发温润中正。\n终于，灵气凝聚成一滴温热灵液，凡躯在浩然正气中褪去凡胎。\n\n你睁开眼，山间草木愈发青葱，头顶似有淡淡金辉流转。\n\n筑基已成，你知此道非止为己。'
      },
      evil: {
        title: '炼气圆满·魔心筑基',
        text: '丹田里的灵气在无数杀伐中淬炼成锋锐刀刃。\n一滴漆黑灵液轰然成形，周身腥风刮过，草木瑟瑟。\n你睁开眼，瞳孔深处隐有血光流转。\n\n筑基已成，你踏上的，是另一条路。'
      }
    },
    '金丹': {
      righteous: {
        title: '灵液凝珠·正道金丹',
        text: '灵液翻涌丹田，每一缕灵气都在浩然正气中洗练。\n终有一刻，一颗温润灵珠凝结而出，映着山巅暖阳。\n远处群山似有回应，灵雾蒸腾间，隐约传来一阵钟鸣。\n\n金丹成就，世人称你为"真人"。'
      },
      evil: {
        title: '灵液凝珠·魔心金丹',
        text: '灵液在血光中翻涌，漆黑如墨的灵珠终于成形。\n它悬于你小腹，旋转间竟发出低低的嘶鸣。\n群山鸦飞，灵雾退散，似有万鬼远避。\n\n金丹成就，然非正道。'
      }
    },
    '元婴': {
      righteous: {
        title: '珠上孕婴·正道元婴',
        text: '金丹温养日久，珠裂一瞬，一道小小的你探出头来，面容清正。\n天地之间，似有浩然正气与之共鸣。\n\n元婴初显，道基已成，前路无量。'
      },
      evil: {
        title: '珠上孕婴·魔心元婴',
        text: '金丹开裂的刹那，一道面目模糊的黑影探出头来。\n它没有五官，只有一双赤红的眼，冷冷地打量着这个世界。\n\n元婴初显，道基已成——只是这道，已是魔道。'
      }
    }
  };

  // 将新增的法宝/秘境/掉落常量合并到总配置（总配置起始于 line 29）
  global.XIANXIA_CONFIG.TREASURES = TREASURES;
  global.XIANXIA_CONFIG.TREASURE_DROP_RATES = TREASURE_DROP_RATES;
  global.XIANXIA_CONFIG.SECRET_REALM = SECRET_REALM;
  global.XIANXIA_CONFIG.TRAIN_TREASURE_DROP_INTERVAL_MS = TRAIN_TREASURE_DROP_INTERVAL_MS;
  global.XIANXIA_CONFIG.TRAIN_TREASURE_DROP_CHANCE = TRAIN_TREASURE_DROP_CHANCE;
  global.XIANXIA_CONFIG.EVENT_TREASURE_DROP_CHANCE = EVENT_TREASURE_DROP_CHANCE;
  global.XIANXIA_CONFIG.GARDEN = GARDEN;
  global.XIANXIA_CONFIG.HERBS = HERBS;
  global.XIANXIA_CONFIG.DAO_HEART_CONFIG = DAO_HEART_CONFIG;
  global.XIANXIA_CONFIG.SPECIAL_TECHNIQUES = SPECIAL_TECHNIQUES;
  global.XIANXIA_CONFIG.BREAKTHROUGH_BRANCHES = BREAKTHROUGH_BRANCHES;
  global.XIANXIA_CONFIG.MONSTERS = MONSTERS;
  global.XIANXIA_CONFIG.MONSTER_TIER_WEIGHTS = MONSTER_TIER_WEIGHTS;
  global.XIANXIA_CONFIG.MATERIALS = MATERIALS;
  global.XIANXIA_CONFIG.RECIPES = RECIPES;
  global.XIANXIA_CONFIG.CRAFT_CONFIG = CRAFT_CONFIG;
  global.XIANXIA_CONFIG.CORE_DROP_RULES = CORE_DROP_RULES;
  global.XIANXIA_CONFIG.NPCS = NPCS;
  global.XIANXIA_CONFIG.NPC_AFFECTION = NPC_AFFECTION;
  global.XIANXIA_CONFIG.NPC_ENCOUNTER = NPC_ENCOUNTER;
  global.XIANXIA_CONFIG.NPC_DIALOGS = NPC_DIALOGS;
  global.XIANXIA_CONFIG.NPC_STORY = NPC_STORY;

  // ====== 残卷 / 真相 / 逆天终局 ======
  var FRAGMENTS = [
    {
      id: 'volume_tian', shortId: 'tian', name: '上古残卷·天', emoji: '📘', tier: '天',
      fragmentsNeeded: 5,
      buff: { kind: 'cultMul', value: 0.10, label: '修为累积 +10%' },
      story: '【卷一·创世】\n\n你将散落的碎片逐片拼合，一行行古老的文字在眼前浮现——\n\n原来这方天地并非凭空而生。\n\n十万八千年前，第一批"飞生者"的意识并未成仙，而是在飞升的那一刻被未知力量碾碎、重组，化作了如今笼罩整个修仙界的"天道"。\n\n从那之后，每一个进入飞升的修士，都将成为天道的一部分，维持着这台庞大机器的运转。\n\n你合上残卷，指尖冰凉。原来你毕生追求的终点，只是成为薪柴。\n\n★ 永久奖励：所有修为累积 +10%'
    },
    {
      id: 'volume_di', shortId: 'di', name: '上古残卷·地', emoji: '📗', tier: '地',
      fragmentsNeeded: 5,
      buff: { kind: 'meditateMul', value: 0.15, label: '打坐速率 +15%' },
      story: '【卷二·灵根】\n\n第二卷残卷记载了让你更震惊的真相——\n\n所谓"灵根"，并非生而有之的仙缘。\n\n它是天道植入每一个凡人的"导管"。\n\n你以为的"打坐参悟"、"吐纳天地灵气"，实则是在通过灵根，将体内修出的灵能，源源不断地输送给天道。\n\n修为越高，输送越多。\n\n你早已不是棋手。你是棋子。\n\n★ 永久奖励：打坐速率 +15%'
    },
    {
      id: 'volume_xuan', shortId: 'xuan', name: '上古残卷·玄', emoji: '📙', tier: '玄',
      fragmentsNeeded: 5,
      buff: { kind: 'breakthroughBonus', value: 0.10, label: '突破成功率 +10%' },
      story: '【卷三·雷劫】\n\n第三卷让你看清了每一次突破时的"雷劫"到底是什么——\n\n那并非天道的考验，而是天道的"筛选"。\n\n雷劫只杀一种人：意识中残留"反抗"、"怀疑"、"执念"的修士。\n\n每一层境界的"提纯"，都是将你心中的"杂念"震碎，留下更纯粹、更容易收割的"产物"。\n\n你已在不知不觉中被筛选了无数次。\n\n★ 永久奖励：突破成功率 +10%（看清了筛子的规则）'
    },
    {
      id: 'volume_huang', shortId: 'huang', name: '上古残卷·黄', emoji: '📕', tier: '黄',
      fragmentsNeeded: 5,
      buff: { kind: 'combatBonus', value: 0.15, label: '战力 +15%' },
      story: '【卷四·飞升】\n\n第四卷，也是最沉重的一卷。\n\n它只写了一行字，却胜过千言万语——\n\n"飞升不是成仙。飞升，是你终于做好了被吃的准备。"\n\n你以为飞升之后便是逍遥自在？\n\n不。飞升之后，你的意识将被天道彻底同化。没有记忆，没有自我，只剩纯粹的灵能，汇入那条亘古流转的长河。\n\n前世所有飞升者，早已消散。\n\n包括那些传说中的上古大能。\n\n你看着这行字，浑身冰凉。原来从踏上修仙路的第一天起，你就从未有过选择——\n\n直到现在。\n\n★ 永久奖励：战力 +15%'
    }
  ];

  // 掉落规则：不同来源有不同概率；高难来源概率更高
  var FRAGMENT_DROP = {
    // 秘境战斗胜利，按 tier 概率；但只有当当前卷未解锁时才优先掉该卷
    secretWin: { base: 0.35, eliteBonus: 0.15, bossBonus: 0.25 },
    // 突破成功时
    breakthrough: 0.55,
    // 随机事件
    eventTrigger: 0.15,
    // 手动配置：每轮飞升后解锁几率加成
    ascensionBonus: 0.10
  };

  // 终局选择相关配置
  var ENDGAME = {
    requiredVolumes: 4,
    // 逆天之路：飞升拒绝后可选择逆命模式
    rebel: {
      // 逆命 buff（叠加在正常轮回基础上）
      buffs: { meditateMul: 1.5, trainCultMul: 1.5, trainStoneMul: 1.5, breakthroughRateBonus: 1.0, combatBonus: 0.5 },
      // 逆命后，秘境每次必掉 1 个随机残卷碎片
      secretAlwaysDropFragment: true,
      // 逆天飞升需要再集齐一轮全部残卷（每卷多 5 片）+ 收集"逆命之力"
      rebelFragmentsNeededBonus: 5,
      rebelPowerNeeded: 100,
      // 逆命之力积累：每突破 +20，秘境胜 boss +15
      rebelPowerGainOnBreakthrough: 20,
      rebelPowerGainOnBossWin: 15,
      // 逆天飞升达成后的奖励
      finalSoulMult: 5,
      // 终极标记：逆命者下一次飞升后获得
      ultimateTalent: 'rebel_overcomer',
      ultimateTalentDesc: '"逆命者"：所有挂机速率 +25%，突破必定成功，仙魂获得 ×2'
    },
    // 顺从天道（已知晓真相）
    submit: {
      soulBonus: 0.25,  // +25% 仙魂（道心更坚定）
      talent: 'truth_seeker',
      talentDesc: '"天道之眼"：秘境/boss 战前可预览战力，仙魂获得 ×1.5'
    }
  };

  global.XIANXIA_CONFIG.FRAGMENTS = FRAGMENTS;
  global.XIANXIA_CONFIG.FRAGMENT_DROP = FRAGMENT_DROP;
  global.XIANXIA_CONFIG.ENDGAME = ENDGAME;

  // ====== 天劫交互小游戏（金丹及以上境界突破触发）======
  // 天劫参数：按 targetRealmName 调难度
  var TRIBULATION = {
    triggerMinRealm: '金丹',      // 突破目标 >= 此境界才触发天劫
    durationMs: 10000,           // 天劫时长 10 秒
    initialShield: 100,          // 初始护盾（灵气）
    shieldOnClick: 6,            // 每次点击"运转灵力"回复护盾
    // 每次雷击伤害（按目标境界）
    hitDamageByRealm: {
      '金丹': { min: 8,  max: 14, spawnMsMin: 650, spawnMsMax: 1100 },
      '元婴': { min: 12, max: 18, spawnMsMin: 400, spawnMsMax: 800 }
    },
    clickCooldownMs: 40,         // 点击冷却（防止无限狂点，但允许高速连点）
    failCultivationPct: 0.30,    // 失败损失修为 30%
    // 护盾归零后的"绝处逢生"概率（护心丹生效时额外加）
    lastChanceWithGuardPill: true
  };

  global.XIANXIA_CONFIG.TRIBULATION = TRIBULATION;

  // ====== 宗门系统 ======
  var SECT_CONFIG = {
    dailyRefreshMs: 24 * 3600 * 1000
  };

  var SECTS = [
    {
      id: 'virtuous',
      name: '太虚宗',
      emoji: '☯',
      tagline: '玄门正宗 · 正道魁首',
      daoHeartBias: 10,
      shopItems: [
        { id: 'virt_stele',  name: '太虚心法·残页', emoji:'📜', cost: 150, kind: 'technique_virtuous', desc:'解锁"太虚心法"（永久 +8% 修为 +5% 灵石）' },
        { id: 'virt_cleanse', name: '洗髓丹',         emoji:'💊', cost: 200, kind: 'reset_talents',     desc:'重置所有天赋点（保留已解锁）' },
        { id: 'virt_ingot',  name: '极品炼器玄铁',   emoji:'🪨', cost: 80,  kind: 'craft_rate',        desc:'永久 +5% 炼器成功率' },
        { id: 'virt_stones', name: '宗门俸禄·小',     emoji:'🪙', cost: 40,  kind: 'stones',            desc:'+1000 灵石（1次）' }
      ]
    },
    {
      id: 'evil',
      name: '血煞门',
      emoji: '🗡',
      tagline: '魔道至尊 · 血煞滔天',
      daoHeartBias: -10,
      shopItems: [
        { id: 'evil_cult',   name: '血煞功·残页',     emoji:'🩸', cost: 150, kind: 'technique_evil',    desc:'解锁"血煞功"（永久 +15% 打坐修为）' },
        { id: 'evil_marrow', name: '化髓丹',           emoji:'💀', cost: 200, kind: 'reset_talents',     desc:'重置所有天赋点（保留已解锁）' },
        { id: 'evil_ore',    name: '极品魔煞矿',       emoji:'🔮', cost: 80,  kind: 'craft_rate',        desc:'永久 +5% 炼器成功率' },
        { id: 'evil_stones', name: '血灵俸禄·小',       emoji:'🪙', cost: 40,  kind: 'stones',            desc:'+1000 灵石（1次）' }
      ]
    }
  ];

  var SECT_RANKS = [
    { id: 'outer', name: '外门弟子', need: 0,   cultMul: 1.00 },
    { id: 'inner', name: '内门弟子', need: 50,  cultMul: 1.10 },
    { id: 'core',  name: '核心弟子', need: 200, cultMul: 1.25 }
  ];

  var SECT_TASKS = [
    { id: 'sect_meditate_1h',  name: '打坐悟道', emoji:'🧘', goal: 3600, kind: 'meditate_sec',  contrib: 20, desc:'打坐累计 1 小时' },
    { id: 'sect_train_3kills', name: '历练伏妖', emoji:'⚔',  goal: 3,    kind: 'train_kill',    contrib: 25, desc:'秘境中击败 3 只妖兽' },
    { id: 'sect_harvest_5',    name: '福地收获', emoji:'🌿', goal: 5,    kind: 'garden_harvest',contrib: 15, desc:'福地灵田收获 5 次' }
  ];

  global.XIANXIA_CONFIG.SECT_CONFIG = SECT_CONFIG;
  global.XIANXIA_CONFIG.SECTS = SECTS;
  global.XIANXIA_CONFIG.SECT_RANKS = SECT_RANKS;
  global.XIANXIA_CONFIG.SECT_TASKS = SECT_TASKS;

  // ====== 镇妖塔 ======
  var TOWER = {
    totalFloors: 100,
    // 妖兽战力公式：floor ^ 1.65 * basePower，boss/首领层额外倍率
    basePower: 280,
    powerExponent: 1.65,
    eliteEvery: 10,          // 每 10 层精英层（含首领）
    sweepDailyMs: 24 * 3600 * 1000,
    reward: {
      stonesFirst:  function (floor) { return Math.round(50 * Math.pow(1.15, floor)); },
      stonesClear:  function (floor) { return Math.round(25 * Math.pow(1.13, floor)); },
      cultFirst:    function (floor) { return Math.round(200 * Math.pow(1.14, floor)); },
      stonePerSweep: function (floor) { return Math.round(15 * Math.pow(1.10, floor)); }
    },
    // 精英层必掉强化石；100 层必掉神器
    eliteBonus: 'tower_reinforce_stone',
    bossFloorId: 100,
    bossTreasureId: 'tower_supreme_artifact',  // 注入法宝系统
    // 妖兽名字（按楼层分段前缀）
    monsterNames: ['灵狐','黑狼','赤蛇','青蟒','铁背熊','巨鹰','风鬼','铁甲犀','冥将','魔神'],
    monsterEliteSuffix: '·精',
    monsterBossSuffix: '·王'
  };

  global.XIANXIA_CONFIG.TOWER = TOWER;


  // ====== 法宝强化 / 洗练 ======
  var REFINE_CONFIG = {
    maxLevel: 10,
    // 每级额外战力加成（相对法宝基础 combat 的比例）
    combatPctPerLevel: 0.08,       // +1 级 = 法宝战力 × 1.08
    // 强化成功率：+1 ~ +10
    successByLevel: [1.00, 0.90, 0.80, 0.70, 0.60, 0.50, 0.40, 0.30, 0.20, 0.10],
    // 灵石消耗（每级递增）
    stonesByLevel:  [500, 1000, 2000, 4000, 8000, 15000, 30000, 60000, 120000, 250000],
    // 强化石消耗
    reinforceStoneByLevel: [1, 2, 3, 4, 5, 7, 10, 14, 19, 25],
    // +7 及以上失败掉级阈值
    failDropLevelStart: 7,
    // 护心符使用：防止掉级（消耗护心符数量 = 当前强化等级）
    guardTalismanPerLevel: function (level) { return level; },
    // 洗练石消耗
    washStoneCost: 3
  };

  // 词条库（洗练随机池）
  var REFINE_ENTRIES = [
    { id: 'e_meditate_cult',    name: '打坐修为',   kind: 'yieldCultivation', value: 0.03, emoji: '🧘', quality: 'common' },
    { id: 'e_meditate_stones',  name: '打坐灵石',   kind: 'yieldStones',      value: 0.03, emoji: '💰', quality: 'common' },
    { id: 'e_train_cult',       name: '历练修为',   kind: 'trainCultMul',     value: 0.04, emoji: '⚔', quality: 'common' },
    { id: 'e_train_stones',     name: '历练灵石',   kind: 'trainStoneMul',    value: 0.04, emoji: '💰', quality: 'common' },
    { id: 'e_combat',           name: '战力',       kind: 'combatBonus',      value: 0.05, emoji: '🗡', quality: 'common' },
    { id: 'e_breakthrough',     name: '突破率',     kind: 'breakthroughBonus',value: 0.02, emoji: '⚡', quality: 'rare' },
    { id: 'e_meditate_cult_b',  name: '打坐修为·灵', kind: 'yieldCultivation', value: 0.06, emoji: '🧘', quality: 'rare' },
    { id: 'e_combat_b',         name: '战力·灵',    kind: 'combatBonus',      value: 0.10, emoji: '🗡', quality: 'rare' },
    { id: 'e_secret_stones',    name: '秘境灵石',   kind: 'secretStoneMul',   value: 0.15, emoji: '💎', quality: 'rare' },
    { id: 'e_meditate_cult_x',  name: '打坐修为·仙', kind: 'yieldCultivation', value: 0.10, emoji: '✨', quality: 'epic' },
    { id: 'e_combat_x',         name: '战力·仙',    kind: 'combatBonus',      value: 0.18, emoji: '✨', quality: 'epic' },
    { id: 'e_breakthrough_x',   name: '突破率·仙',  kind: 'breakthroughBonus',value: 0.05, emoji: '✨', quality: 'epic' },
    { id: 'e_all_yield',        name: '通脉·仙',    kind: 'allYield',         value: 0.06, emoji: '🌟', quality: 'epic' },
    { id: 'e_combat_s',         name: '战力·神',    kind: 'combatBonus',      value: 0.30, emoji: '👑', quality: 'legend' },
    { id: 'e_crit',             name: '暴击率·神',  kind: 'harvestCritBonus', value: 0.08, emoji: '👑', quality: 'legend' },
    { id: 'e_breakthrough_s',   name: '突破必成·神',kind: 'breakthroughBonus',value: 0.10, emoji: '👑', quality: 'legend' }
  ];

  // 品质分布权重（洗练时）
  var REFINE_QUALITY = {
    common:  { label: '凡', color: '#9A9077', bg: 'rgba(155,145,120,0.15)', weight: 55 },
    rare:    { label: '灵', color: '#3D7A4A', bg: 'rgba(61,122,74,0.18)',    weight: 28 },
    epic:    { label: '仙', color: '#2F5EA8', bg: 'rgba(47,94,168,0.18)',    weight: 13 },
    legend:  { label: '神', color: '#7A2EA8', bg: 'rgba(122,46,168,0.18)',   weight: 4  }
  };

  global.XIANXIA_CONFIG.REFINE_CONFIG = REFINE_CONFIG;
  global.XIANXIA_CONFIG.REFINE_ENTRIES = REFINE_ENTRIES;
  global.XIANXIA_CONFIG.REFINE_QUALITY = REFINE_QUALITY;


  // ====== 因果轮回：重伤 / 飞升结局 / 转生开局 ======
  var DOA_HEAVY_INJURY = {
    recoverMs: 5 * 60 * 1000,            // 5 分钟
    recoverPerSecMul: 3,                 // 打坐速率 ×3 加速恢复
    critFailThresholdMul: 0.50,          // 镇妖塔：妖兽战力 ≥ 玩家 2 倍才算严重失败
    log: '重伤：道基破碎，需闭关 5 分钟静养恢复'
  };

  // 道心阈值（对应三分支）
  var DAOHEART_THRESHOLDS = {
    daoRighteous:  50,   // > 50 飞升结局走正道
    daoEvil:      -50    // < -50 飞升结局走魔道
  };

  // 飞升结局文本（按道心三分支）
  var ASCENSION_ENDINGS = {
    righteous: {
      title: '✦ 正道飞升 · 白日飞升',
      story: [
        '雷电交加，金光破云。',
        '你盘坐渡劫，心念澄澈如水，道心通明，毫无杂念。',
        '那最后一击天雷轰在你身上——却化为点点金光，化作了你的羽裳。',
        '一声清啸，你扶摇直上九万里。仙乐飘飘，白鹤成群，万界俯首。',
        '"太虚宗弟子道友，因果圆满，白日飞升，受万界敬仰！"',
        '你低头望向凡间，微微一笑，留下一缕道韵，转身步入那浩瀚星海。'
      ],
      tone: 'righteous'
    },
    evil: {
      title: '🗡 魔道飞升 · 破开虚空',
      story: [
        '天地变色，乌云压顶。那最后一道天雷——却被你一把抓住，生生捏碎！',
        '"天道可笑！我修魔道，与你何干？"',
        '你血瞳中战意沸腾，一声咆哮，天地震颤，虚空被你以蛮力撕开一道裂缝。',
        '你踏出裂缝，化身天魔。血煞之气漫卷整个修仙界，万宗长老皆面色煞白。',
        '"血煞门弟子道友，因果圆满，天魔降世。修仙界将迎来百年浩劫……"',
        '你回头看了一眼脚下的修仙界，冷笑一声，消失在那无尽的虚空裂缝之中。'
      ],
      tone: 'evil'
    },
    neutral: {
      title: '⚔ 散修飞升 · 逆天而行',
      story: [
        '天雷轰顶，你一声怒喝："我既不顺天道，亦不堕魔道！"',
        '你以血肉之躯硬抗最后一道天雷，雷火入体，痛入骨髓——但你咬牙撑住！',
        '雷散之后，你并未走向仙界，也未化作天魔。你化作了散仙，逍遥天地间。',
        '"此人不受天道管辖，亦不入魔道，是为散仙——"',
        '你踏云而去，自此，天地之间多了一位不受任何约束的散修大能。',
        '因果自在心中，逍遥即是道。'
      ],
      tone: 'neutral'
    }
  };

  // 转生开局剧情（根据上一世道心决定起始身份）
  var REBIRTH_OPENINGS = {
    righteous: {
      title: '✦ 正道转生 · 名门之后',
      identity: '太虚宗外门弟子',
      story: [
        '你睁开眼，发现自己躺在一张古色古香的木床上。',
        '身旁一位须发皆白的老者和蔼地看着你："孩子，你醒了？这里是太虚宗，老夫便是你的师父。"',
        '你低头看自己——一位十五六岁的少年，身着青云白衫，气宇轩昂。',
        '"你前世因果圆满，转世名门正道，好生修炼，莫负道心。"',
        '窗外云雾缭绕，灵鹤长鸣。你深吸一口气——修仙之路，又开始了。'
      ],
      tone: 'righteous'
    },
    evil: {
      title: '🗡 魔道转生 · 凡间孤儿',
      identity: '凡间孤儿',
      story: [
        '你睁开眼，发现自己躺在一个破庙里。',
        '寒风呼啸，浑身冻得发抖。你是个孤儿，衣衫褴褛，无人照看。',
        '"……前世因果，皆落此身。若要逆天改命，唯有修那魔道一途……"',
        '你握紧了拳头，眼中闪过一丝冷冽。',
        '既然天道不公，那便以血煞之力踏破虚空——血煞门的人，很快就会找到你。'
      ],
      tone: 'evil'
    },
    neutral: {
      title: '⚔ 散修转生 · 江湖游侠',
      identity: '江湖游侠',
      story: [
        '你睁开眼，发现自己坐在一家客栈的角落里。',
        '店小二端来一碗热腾腾的面条："客官，您的面。"',
        '你摸了摸怀里——一块破旧的玉牌，刻着"散修"二字。',
        '"前尘往事如烟，因果自在心中。"',
        '你一笑，端起碗来。江湖路远，逍遥自在——这一世，继续逆天而行。'
      ],
      tone: 'neutral'
    }
  };

  global.XIANXIA_CONFIG.DOA_HEAVY_INJURY = DOA_HEAVY_INJURY;
  global.XIANXIA_CONFIG.DAOHEART_THRESHOLDS = DAOHEART_THRESHOLDS;
  global.XIANXIA_CONFIG.ASCENSION_ENDINGS = ASCENSION_ENDINGS;
  global.XIANXIA_CONFIG.REBIRTH_OPENINGS = REBIRTH_OPENINGS;

  // ====== 每日签到 / 每日福利 ======
  var SIGNIN_CONFIG = {
    dailyStones: 500,          // 每日基础灵石
    dailyLotteryTickets: 1,    // 每日基础秘境抽奖券
    // 连续签到 7 天循环，额外灵石奖励（第 1~7 天）
    weeklyBonus: [100, 200, 300, 400, 500, 600, 1000],
    // 连续签到 7 天后重置，当天再领 200 灵石作为"满勤奖励"
    fullWeekBonus: 200,
    // 断签不追溯，恢复为第 1 天
    maxGapHours: 26            // 超过 26 小时未登录视为断签（容忍时差/凌晨误登录）
  };
  global.XIANXIA_CONFIG.SIGNIN_CONFIG = SIGNIN_CONFIG;
})(typeof window !== 'undefined' ? window : this);

