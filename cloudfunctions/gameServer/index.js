/**
 * gameServer 云函数（HTTP 访问服务 / API 网关触发）
 * ------------------------------------------------------------
 * 网关配置：路径 /api，免鉴权，已开启跨域
 * 前端调用：POST https://xxx.tcloudbase.com/api
 *   headers: { "Content-Type": "text/plain" }   (前端故意不用 application/json，避开 CORS 预检)
 *   body   : { action, collection, data?, condition?, orderBy?, limit? }
 *
 * 本文件做了两件事：
 *  1. HTTP 触发时参数在 event.body（字符串），先 JSON.parse 再处理
 *  2. 返回值必须是 HTTP 结构 { statusCode, headers, body }
 *
 * 数据库部分：默认用云开发文档型数据库（@cloudbase/node-sdk）。
 * 若你的环境是 PostgreSQL 且已有自己的 SQL 实现，
 * 只需把 runAction() 内部整体替换成你原来的增删改查逻辑，
 * 函数签名保持一致即可（入参 params，返回数据本体）。
 */

// 延迟初始化：若 @cloudbase/node-sdk 缺失或初始化失败，不会在模块加载阶段崩溃，
// 而是在 runAction 内抛出 → 被 main 的 try/catch 捕获 → 仍返回带 ACAO 的 respond。
// 【PostgreSQL 环境】请把 runAction 换成你自己的 SQL 实现，无需调用 getDb。
let _db = null;
function getDb() {
  if (_db) return _db;
  const tcb = require('@cloudbase/node-sdk');
  const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
  _db = app.database();
  return _db;
}

// 只允许前端访问这三张表，避免开放接口被用来读写任意集合
const ALLOWED_COLLECTIONS = ['Users', 'Leaderboard', 'WorldEvents'];
const ALLOWED_ACTIONS = ['get', 'add', 'update', 'delete', 'count'];

function respond(payload) {
  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS'
    },
    body: JSON.stringify(payload)
  };
}

// 从 HTTP 事件中取参数：兼容 body 为字符串 / 对象 / 直接调用
function parseParams(event) {
  let raw = event || {};
  if (raw.body !== undefined && raw.body !== null) {
    if (typeof raw.body === 'string') {
      raw = raw.body.trim() ? JSON.parse(raw.body) : {};
    } else if (typeof raw.body === 'object') {
      raw = raw.body;
    }
  }
  // 兼容网关把参数放进 queryStringParameters 的情况
  if ((!raw.action) && event && event.queryStringParameters) {
    raw = Object.assign({}, event.queryStringParameters, raw);
  }
  return raw;
}

// ---------------- 业务（默认实现，可整体替换） ----------------
async function runAction(params) {
  const { action, collection } = params;
  const condition = params.condition || params.where || null;
  const db = getDb();
  const col = db.collection(collection);

  if (action === 'get') {
    let query = condition ? col.where(condition) : col;
    if (params.orderBy && params.orderBy.field) {
      query = query.orderBy(params.orderBy.field, params.orderBy.direction === 'desc' ? 'desc' : 'asc');
    }
    if (params.limit) query = query.limit(params.limit);
    const res = await query.get();
    return res.data || [];
  }

  if (action === 'add') {
    const res = await col.add(params.data || {});
    return { _id: res.id, ...(params.data || {}) };
  }

  if (action === 'update') {
    if (!condition) throw new Error('update 需要 condition');
    const res = await col.where(condition).update(params.data || {});
    return { updated: res.updated || 0 };
  }

  if (action === 'delete') {
    if (!condition) throw new Error('delete 需要 condition');
    const res = await col.where(condition).remove();
    return { removed: res.deleted || 0 };
  }

  if (action === 'count') {
    const res = await (condition ? col.where(condition) : col).count();
    return { total: res.total || 0 };
  }

  throw new Error('未知 action：' + action);
}

exports.main = async function (event) {
  let params;
  try {
    params = parseParams(event);
  } catch (e) {
    return respond({ success: false, message: '请求体不是合法 JSON' });
  }

  const { action, collection } = params || {};
  if (!action || ALLOWED_ACTIONS.indexOf(action) < 0) {
    return respond({ success: false, message: '缺少或非法的 action' });
  }
  if (!collection || ALLOWED_COLLECTIONS.indexOf(collection) < 0) {
    return respond({ success: false, message: '缺少或非法的 collection' });
  }

  try {
    const data = await runAction(params);
    return respond({ success: true, data: data });
  } catch (err) {
    console.error('[gameServer]', action, collection, err && err.message);
    return respond({ success: false, message: (err && err.message) || '服务端异常' });
  }
};
