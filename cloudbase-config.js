/* ============================================================
 * 修仙放置游戏 · 腾讯云 CloudBase 联网配置（HTTP 网关版）
 * ------------------------------------------------------------
 * 方案：前端 fetch → HTTP 网关（免鉴权）→ 云函数 gameServer → 数据库
 *  · 不加载任何 CloudBase SDK，不再匿名登录，不再 app.callFunction
 *  · 请求：POST apiUrl，body = { action, collection, data, condition, limit }
 *
 * 【腾讯云控制台需要确认】
 *  1. 云函数 gameServer 已部署，且已配置 HTTP 访问服务（HTTP 网关）
 *  2. 网关路径为 /api，鉴权方式：免鉴权，跨域：已开启
 *  3. 云函数代码需按「HTTP 格式」返回（见 cloudfunctions/gameServer/index.js）
 *
 * 若换了网关地址，只改下面的 apiUrl 即可
 * ============================================================ */

// 关闭 = 纯本地单机；打开 = 联网排行榜 + 全服播报
var CLOUDBASE_ENABLED = true;

var CLOUDBASE_CONFIG = {
  // HTTP 网关完整地址（云开发 → 云函数 → HTTP 访问服务）
  apiUrl: "https://xiuxian-d3gppf99af518eec5-1547253934.ap-shanghai.app.tcloudbase.com/api",
  // 单次请求超时（毫秒）
  timeout: 12000,

  // 以下仅作备注，前端已不再使用 SDK，无需填写
  envId: "xiuxian-d3gppf99af518eec5"
};
