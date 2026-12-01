/* ============================================================
 * 修仙放置游戏 · 腾讯云 CloudBase 联网配置
 * ------------------------------------------------------------
 * 当前方案：CloudBase JS SDK v3 + 云函数 gameServer 中转
 *  · 前端不直连数据库（PostgreSQL 版环境无 Web 安全域名配置，跨域会被拦）
 *  · 所有读写都走 app.callFunction({ name:'gameServer' })
 *  · SDK 由 index.html 引入：
 *      https://static.cloudbase.net/cloudbase-js-sdk/3.11.2/cloudbase.full.js
 *
 * 【控制台需要确认的 3 件事】
 *  1. 环境 →「身份验证 / 登录授权」→ 开启「匿名登录」
 *     （v3 的调用方式：auth.signInAnonymously({})）
 *  2. 云函数 gameServer 已部署，且函数权限允许 Web 端调用
 *     （若用「安全规则」，至少允许未登录用户调用该函数）
 *  3. 云函数中使用的数据库集合（Users / Leaderboard / WorldEvents）已存在
 *
 * 【gameServer 入参约定】
 *  { action, collection, where?, orderBy?:{field,direction}, limit?, data? }
 *    get / add / update / delete / count
 *  返回：{ success: true, data } / { success: false, message }
 *
 * 【地域说明】
 *  上海环境填 "ap-shanghai"（云开发默认）；
 *  若是广州/北京环境，必须改成对应地域，否则 PG 版环境会鉴权失败。
 * ============================================================ */

// 关闭 = 纯本地单机；打开 = 联网排行榜 + 全服播报
var CLOUDBASE_ENABLED = true;

var CLOUDBASE_CONFIG = {
  envId: "xiuxian-d3gppf99af518eec5",
  region: "ap-shanghai",   // 上海；广州改 ap-guangzhou，北京改 ap-beijing
  timeout: 15000
};
