// ============================================================
// Sub-Store / Mihomo 覆写两用脚本 —— 中转节点生成（v2.0 重写版）
// ============================================================
//
// 【v2.0 重写要点】
//   1. 干净结构：配置区 → 工具函数 → processProxies 核心逻辑 → 环境适配入口，
//      全部函数定义在顶层，无裸代码、无顶层 return（v1 在 Mihomo 覆写环境
//      会因 Illegal return statement 加载失败，导致整份订阅损坏 → 全部超时）
//   2. 双环境入口：operator(proxies) 适配 Sub-Store 脚本操作器；
//      main(config) 适配 Mihomo Party / Clash Verge Rev 覆写
//   3. 默认保留原落地节点（KEEP_ORIGINAL_NODES）：
//      - proxy-groups 的名字引用永远有效，不会出现悬空引用导致的加载失败
//      - 原节点本身实测可达，客户端可直接回退，不再"全靠中转"
//   4. 自检日志：运行时输出统计（入口机采集/兜底/生成数量/重名），
//      Mihomo Party 的覆写日志里可直接看到，出问题一眼定位
//   5. 重名防御：生成的中转节点名若与已有节点重复，自动追加序号
//
// 【中转机制说明】
//   入口机是独立的 VLESS/Reality 服务，只接受自己的 pbk/sid。
//   客户端用落地节点的 pbk/sid 连入口机 → 入口机不认识 → 握手回落真实网站 → 超时。
//   因此中转节点 = 入口机的完整参数（server/port/uuid/pbk/sid/sni 全复制），仅改名字。
//   功能上等同直接连入口机，名字里标注"落地节点 - 入口点"方便选择。
//
// 【使用方式】
//   Mihomo 覆写：在 Mihomo Party / Clash Verge Rev 里引用本文件即可
//   Sub-Store：脚本操作 → 引用本文件（自动走 operator 入口）
// ============================================================


// ════════════════════════════════════════════════════════════
// 配置区（与 v1 语义一致，可自由修改，不用动后面的逻辑）
// ════════════════════════════════════════════════════════════

// ── 1. 节点 → 当前接入点映射表 ──
// 左边是订阅里实际存在的落地节点名（区域+编号），右边是官网"接入点切换"页面
// 该节点当前选中的入口点名。
// 用途：① 用该节点的 server 收集"入口机地址" ② 所有落地节点可从这些入口点进
// 接入点是"仅支持原始线路"的不要写进来。
const ENTRY_NODE_TEXT = `
香港 01:香港优化
香港 02:香港Sakura
香港 03:香港Sakura

日本 01:日本优化
日本 02:日本AWS 1
日本 03:日本AWS 2

台湾 01:台湾优化
台湾 02:韩国AWS
台湾 03:台湾HiNet

新加坡 01:新加坡优化
新加坡 02:新加坡优化
新加坡 03:新加坡优化

美国 01:美国优化
美国 02:日本软银
美国 03:美国优化

意大利 01:日本优化
印度 01:(IPv6)日本AWS 1
泰国 01:(IPv6)日本AWS 2
马来 01:(IPv6)韩国AWS
澳洲 01:日本优化
墨西哥 01:(IPv6)新加坡AWS
巴西 01:日本优化
`;

// ── 2/3/6 合并：各区域可切换接入点清单（对照官网"接入点切换"下拉，默认入口第一位）──
// 说明：
//   · 每个节点 × 本区域清单内全部入口 交叉生成，清单第一位是官网默认项；
//   · IPv6 入口按官网提供保留（(IPv6)日本优化 / (IPv6)日本AWS / (IPv6)新加坡AWS）；
//   · 香港/台湾/新加坡组可互相切换（HK_TW_SG 组），日本/美国/其它地区共用日本系入口（ZJ 组）。
const REGION_DEFAULT_ENTRY = {
  "香港":    "香港优化",
  "台湾":    "台湾优化",
  "新加坡":  "新加坡优化",
  "日本":    "日本优化",
  "美国":    "美国优化",
  "意大利":  "日本优化",
  "印度":    "日本优化",
  "泰国":    "日本优化",
  "澳洲":    "日本优化",
  "马来":    "日本优化",
  "墨西哥":  "日本优化",
  "巴西":    "日本优化"
};

// 共享入口组：同一组内的入口可在该组各区域间交叉切换（含官网提供的 IPv6 入口）
const SHARED_ENTRY_GROUPS = {
  HK_TW_SG: [
    "香港优化", "香港Sakura", "韩国AWS", "日本AWS 1", "日本AWS 2", "日本软银",
    "(IPv6)日本AWS 1", "(IPv6)日本AWS 2", "(IPv6)新加坡AWS", "(IPv6)韩国AWS",
    "台湾HiNet"
  ],
  ZJ: [
    "日本优化", "香港Sakura", "韩国AWS", "日本AWS 1", "日本AWS 2", "日本软银",
    "(IPv6)日本AWS 1", "(IPv6)日本AWS 2", "(IPv6)新加坡AWS", "(IPv6)韩国AWS",
    "台湾HiNet"
  ]
};

// 区域 → 所属共享入口组
const REGION_ACCESS_GROUP = {
  "香港":   "HK_TW_SG",
  "台湾":   "HK_TW_SG",
  "新加坡": "HK_TW_SG",
  "意大利": "HK_TW_SG",
  "日本":   "ZJ",
  "美国":   "ZJ",
  "印度":   "ZJ",
  "泰国":   "ZJ",
  "澳洲":   "ZJ",
  "马来":   "ZJ",
  "墨西哥": "ZJ",
  "巴西":   "ZJ"
};

// 兼容派生：每个区域的完整可切换入口清单 = [默认项, ...共享组其余项]
const REGION_ALLOWED_ENTRIES = Object.fromEntries(
  Object.entries(REGION_DEFAULT_ENTRY).map(([region, def]) => {
    const group = SHARED_ENTRY_GROUPS[REGION_ACCESS_GROUP[region]] || [];
    return [region, [def, ...group.filter(ap => ap !== def)]];
  })
);

// ── 4. 区域别名表 ──
const REGION_ALIASES = {
  "香港":   ["香港"],
  "日本":   ["日本"],
  "台湾":   ["台湾", "臺灣"],
  "新加坡": ["新加坡", "狮城"],
  "美国":   ["美国"],
  "意大利": ["意大利"],
  "印度":   ["印度"],
  "泰国":   ["泰国"],
  "澳洲":   ["澳洲", "澳大利亚"],
  "马来":   ["马来", "马来西亚"],
  "墨西哥": ["墨西哥"],
  "巴西":   ["巴西"]
};

// ── 5. 区域排列顺序（决定输出顺序，与官网分组一致）──
const REGION_ORDER = [
  "香港", "日本", "台湾", "新加坡", "美国",
  "意大利", "印度", "泰国", "澳洲", "马来", "墨西哥", "巴西"
];

// ── 6. 区域 → 共享入口组映射 ──（已并入上方 REGION_ACCESS_GROUP）

// ── 7. 排序模式 ──
// 1 = 按节点优先（香港 01 的所有入口 → 香港 02 的所有入口…）
// 2 = 按入口点优先（香港优化的所有节点 → 新加坡GCP 的所有节点…）
const SORT_MODE = 1;

// ── 8. 是否跳过 Cloudflare 节点（server 含 "cf" 不参与入口收集与中转）──
const SKIP_CF = true;

// ── 9. "跳过"标记：接入点为这些值表示没有中转入口 ──
const SKIP_MARKERS = new Set([
  "仅原始线路",
  "仅支持原始线路",
  "暂无可选接入点"
]);

// ── 10. "不参与中转"的节点名标记（原样保留）──
const UNTOUCHED_NAME_MARKERS = ["基础", "Smell", "测试"];

// ── 11. 手动指定入口机地址（优先级最高）──
// ── 原订阅与组合库 ─────────────────────────────────────────────
// 机制定论：reality 参数(pbk/sid)与端口均为"入口机×落地"组合级独立分配；
//   入口机域名按入口区分（aws-sg-apccd=默认系/cdn-jp-hr5k=日本优化/fgfw.jichang.best=日本GCP/
//   aws-hk-cpdd=香港AWS/152.175.13.8=香港Sakura/217.217.34.216=老用户专享/34.124.151.167=新加坡GCP/
//   216.23.108.187=日本软银/aws-jp-v6-081k=(IPv6)日本/aws-sg-v6-qo9g=(IPv6)新加坡），
//   同入口机上端口区分落地。真交叉组合只能在机场面板保存后从订阅获取，客户端不可凭空构造。
// 基线组合快照: nowhere_combos_baseline.json（工作区存档，2026-12 定稿版 19 组合）
// ── 真交叉端口表（可选，逐步积累）────────────────────────────────
// 机场机制：入口机域名按入口区分，端口按"入口×落地"组合分配（uuid 全订阅相同，落地由端口路由）。
// 在机场面板把某节点入口改为 X 并保存后重新拉订阅，该节点 server/port 即为"X×该落地"的真实组合。
// 把观察到的组合填进此表，脚本即可生成出口正确的真交叉中转；未收录的组合回退为入口机参数（出口=入口地区）。
// 格式：'落地节点名:入口名': { server: 'xxx.private.nowhere-backend.xyz', port: 12345 }
const ENTRY_PORT_MAP = {
  // 示例: '香港 01:新加坡GCP': { server: 'sg-gcp.private.nowhere-backend.xyz', port: 8850 },
};
const MANUAL_ENTRY_SERVERS = {
  // "新加坡优化": "sg-opt.example.com",
};

// ── 12. 入口机缺失时的兜底规则 ──
// "XX优化"入口采集不到地址时，借用"XX 01"节点的完整参数兜底
const ENABLE_ENTRY_SERVER_FALLBACK = true;

// ── 13. ★ v2.0 新增：是否保留原落地节点 ──
// true  = 输出 [中转节点..., 全部原节点]。proxy-groups 引用永远有效，
//         原节点可直接回退，绝不会因为脚本导致整份订阅不可用（推荐）
// false = 输出 [中转节点..., 未参与中转的节点]，脚本会自动重建
//         proxy-groups 里的悬空引用（按区域替换成该区域第一个中转节点）
const KEEP_ORIGINAL_NODES = true;


// ════════════════════════════════════════════════════════════
// 工具函数区（全部定义在顶层，任何环境入口都能用）
// ════════════════════════════════════════════════════════════

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// 解析 ENTRY_NODE_TEXT → { "香港 01": "香港优化", ... }
function parseEntryNodes(text) {
  const map = {};
  String(text).split("\n")
    .map(l => l.trim())
    .filter(Boolean)
    .forEach(line => {
      const idx = line.indexOf(":");
      if (idx === -1) return;
      const name = line.slice(0, idx).trim();
      const ap = line.slice(idx + 1).trim();
      if (name && ap) map[name] = ap;
    });
  return map;
}

// 预编译区域匹配正则（别名可能含正则特殊字符，如括号）
const REGION_PATTERNS = REGION_ORDER.map(region => {
  const alt = (REGION_ALIASES[region] || []).map(escapeRegExp).join("|");
  return {
    region,
    testRe: new RegExp(`(${alt})\\s*\\d+(?=\\s|$)`),
    numRe:  new RegExp(`(${alt})\\s*(\\d+)(?=\\s|$)`)
  };
});

// "【高级】香港 01" → "香港"
function getRegionFromName(name) {
  if (!name) return null;
  const text = String(name);
  for (const p of REGION_PATTERNS) {
    if (p.testRe.test(text)) return p.region;
  }
  return null;
}

// "日本 02" → 2
function getNodeNumber(name) {
  if (!name) return null;
  const text = String(name);
  for (const p of REGION_PATTERNS) {
    const m = text.match(p.numRe);
    if (m) return parseInt(m[2], 10);
  }
  return null;
}

// "【高级】香港 01" → "香港 01"
function getNodeKey(name) {
  const region = getRegionFromName(name);
  if (!region) return null;
  const number = getNodeNumber(name);
  if (number === null) return null;
  return `${region} ${String(number).padStart(2, "0")}`;
}

function getRegionIndex(region) {
  const i = REGION_ORDER.indexOf(region);
  return i === -1 ? REGION_ORDER.length : i;
}

// server 含 "cf" 视为 Cloudflare 节点
function isCF(proxy) {
  return String(proxy && proxy.server || "").toLowerCase().includes("cf");
}

// 名字带"不参与中转"标记
function isUntouchedByName(name) {
  const text = String(name || "");
  return UNTOUCHED_NAME_MARKERS.some(m => text.includes(m));
}

// 剥离节点名末尾的入口点后缀（可能多层）："香港 01 - 香港优化 - 日本AWS" → "香港 01"
function stripEntrySuffixes(name) {
  let result = String(name || "");
  let changed = true;
  while (changed) {
    changed = false;
    for (const ap of ALL_ACCESS_POINTS) {
      const suffix = ` - ${ap}`;
      if (result.endsWith(suffix)) {
        result = result.slice(0, -suffix.length).trim();
        changed = true;
      }
    }
  }
  return result;
}

// ── 由配置派生的入口点结构 ──
// ALL_ACCESS_POINTS：所有出现的入口点名（各区域清单去重保序 + 手动指定）
const ALL_ACCESS_POINTS = (() => {
  const seen = new Set();
  const list = [];
  const push = ap => { if (ap && !SKIP_MARKERS.has(ap) && !seen.has(ap)) { seen.add(ap); list.push(ap); } };
  for (const region of REGION_ORDER) {
    for (const ap of (REGION_ALLOWED_ENTRIES[region] || [])) push(ap);
  }
  for (const ap of Object.keys(MANUAL_ENTRY_SERVERS)) push(ap);
  return list;
})();

// 每个区域的入口列表：直接取显式清单（默认项已在清单第一位），过滤跳过标记
const REGION_ENTRY_LISTS = (() => {
  const lists = {};
  for (const region of REGION_ORDER) {
    lists[region] = (REGION_ALLOWED_ENTRIES[region] || [])
      .filter(ap => ap && !SKIP_MARKERS.has(ap));
  }
  return lists;
})();

function regionSupportsAccessPoint(region, ap) {
  return (REGION_ENTRY_LISTS[region] || []).includes(ap);
}


// ════════════════════════════════════════════════════════════
// 核心逻辑：输入原节点数组 → 输出 [中转节点..., 保留节点...]
// ════════════════════════════════════════════════════════════

function processProxies(proxies) {
  const stats = { total: proxies.length, targets: 0, untouched: 0, entryMachines: 0, fallback: 0, generated: 0, renamed: 0 };
  const logs = [];

  // ── 第 1 步：单轮遍历，收集入口机 + 节点分类 ──
  const ENTRY_SERVERS = {};        // 入口点名 → { server, port, proxy }
  const targetNodes = [];          // 参与中转的落地节点
  const untouchedNodes = [];       // 原样保留的节点

  for (const proxy of proxies) {
    if (!proxy || !proxy.server) { untouchedNodes.push(proxy); continue; }
    const name = String(proxy.name || "");
    const nodeKey = getNodeKey(name);           // "香港 01"
    const ap = nodeKey ? ENTRY_NODE_MAP[nodeKey] : null;

    // 收集入口机（该节点在映射表里有对应入口点，且不是跳过项）
    if (ap && !SKIP_MARKERS.has(ap) && !(SKIP_CF && isCF(proxy))) {
      if (!ENTRY_SERVERS[ap]) {
        ENTRY_SERVERS[ap] = { server: proxy.server, port: proxy.port, proxy: proxy };
      }
    }

    // 分类
    const region = getRegionFromName(name);
    if (!region || !REGION_ENTRY_LISTS[region] || !REGION_ENTRY_LISTS[region].length
        || (SKIP_CF && isCF(proxy)) || isUntouchedByName(name)) {
      untouchedNodes.push(proxy);
    } else {
      targetNodes.push({ proxy, region, number: getNodeNumber(name) || 0 });
    }
  }

  // ── 第 2 步：解析每个入口点的入口机（手动 > 采集 > 兜底）──
  const nodeKeyProxy = new Map();   // "香港 01" → 完整 proxy（兜底用）
  for (const item of targetNodes) {
    const key = getNodeKey(item.proxy.name);
    if (key && !nodeKeyProxy.has(key)) nodeKeyProxy.set(key, item.proxy);
  }

  function resolveEntryServer(ap) {
    const manual = MANUAL_ENTRY_SERVERS[ap];
    if (manual) {
      return typeof manual === "string"
        ? { server: manual, port: null, proxy: { server: manual } }
        : manual;
    }
    if (ENTRY_SERVERS[ap]) return ENTRY_SERVERS[ap];
    if (ENABLE_ENTRY_SERVER_FALLBACK) {
      const m = /^(.+?)优化$/.exec(ap);
      if (m) {
        const fb = nodeKeyProxy.get(`${m[1]} 01`);
        if (fb) { stats.fallback++; return { server: fb.server, port: fb.port, proxy: fb }; }
      }
    }
    return null;
  }

  const RESOLVED = {};
  for (const ap of ALL_ACCESS_POINTS) {
    const ep = resolveEntryServer(ap);
    if (ep && ep.server) RESOLVED[ap] = ep;
  }
  stats.entryMachines = Object.keys(RESOLVED).length;
  for (const ap of ALL_ACCESS_POINTS) {
    if (!RESOLVED[ap]) logs.push(`⚠ 入口机缺失: ${ap}（该列不会生成中转节点）`);
  }

  // ── 第 3 步：目标节点排序（区域顺序 → 编号）──
  targetNodes.sort((a, b) =>
    getRegionIndex(a.region) - getRegionIndex(b.region) || a.number - b.number
  );

  // ── 第 4 步：交叉组合生成中转节点 ──
  const generatedNodes = [];
  const usedNames = new Set(untouchedNodes.map(p => p && p.name));
  const uniqueName = name => {
    if (!usedNames.has(name)) { usedNames.add(name); return name; }
    for (let i = 2; ; i++) {
      const n = `${name} #${i}`;
      if (!usedNames.has(n)) { usedNames.add(n); stats.renamed++; return n; }
    }
  };


      function pushRelay(entry, name, baseProxy) {
    // 真交叉机制（实测验证）：端口=落地绑定（跨入口机有效），server=入口任选。
    // 生成 = 落地节点全部参数（含 port）+ 仅替换 server 为入口机地址。
    const np = Object.assign({}, baseProxy, { name: uniqueName(name), server: entry.server });
    generatedNodes.push(np);
  }

  if (SORT_MODE === 1) {
    for (const item of targetNodes) {
      const baseName = stripEntrySuffixes(item.proxy.name);
      for (const ap of REGION_ENTRY_LISTS[item.region]) {
        const entry = RESOLVED[ap];
        if (entry) pushRelay(entry, `${baseName} - ${ap}`, item.proxy);
      }
    }
  } else if (SORT_MODE === 2) {
    for (const ap of ALL_ACCESS_POINTS) {
      const entry = RESOLVED[ap];
      if (!entry) continue;
      for (const item of targetNodes) {
        if (regionSupportsAccessPoint(item.region, ap)) {
          pushRelay(entry, `${stripEntrySuffixes(item.proxy.name)} - ${ap}`, item.proxy);
        }
      }
    }
  } else {
    throw new Error(`SORT_MODE 必须是 1 或 2，当前值：${SORT_MODE}`);
  }
  stats.targets = targetNodes.length;
  stats.untouched = untouchedNodes.length;
  stats.generated = generatedNodes.length;

  // ── 第 4.5 步：基础节点 CF 分片双套（对齐 nowhere_override 命名）──
  // CF 原始线路（server 含 cf）的基础保留节点：原节点加后缀 "- 原始.分片关"，并生成
  // fragment 副本 "- 原始.分片开"（抗 SNI 阻断）。高级节点不加后缀。
  const originalOutput = KEEP_ORIGINAL_NODES ? proxies : untouchedNodes;
  const fragCopies = [];
  let fragCount = 0;
  for (let fi = 0; fi < originalOutput.length; fi++) {
    const p = originalOutput[fi];
    if (!p || typeof p.name !== "string") continue;
    if (p.name.includes("[基础]") && (p.type === "vless" || p.type === "trojan") && p.tls &&
        typeof p.server === "string" && p.server.toLowerCase().includes("cf")) {
      // 原节点改名 "- 原始.分片关"
      let nOff = p.name + " - 原始.分片关";
      let k = 2;
      while (usedNames.has(nOff)) { nOff = p.name + " - 原始.分片关" + k; k++; }
      originalOutput[fi] = Object.assign({}, p, { name: nOff });
      usedNames.add(nOff);
      // 分片副本 "- 原始.分片开"
      let nFk = p.name + " - 原始.分片开";
      k = 2;
      while (usedNames.has(nFk)) { nFk = p.name + " - 原始.分片开" + k; k++; }
      fragCopies.push(Object.assign({}, p, { name: nFk, fragment: { start: "10-20", end: "50-100", interval: "10-20" } }));
      usedNames.add(nFk);
      fragCount++;
    }
  }
  if (fragCount) console.log("[substore.js v2.0] 基础分片双套已生成: " + fragCount + " 对（原始.分片开 / 原始.分片关）");

  // ── 第 5 步：输出 ──
  // 中转节点在前 + 分片开副本 + 保留节点（含分片关改名）
  const out = [...generatedNodes, ...fragCopies, ...originalOutput];

  // 自检日志
  console.log(`[substore.js v2.0] 输入 ${stats.total} | 参与中转 ${stats.targets} | 保留 ${stats.untouched} | ` +
    `入口机 ${stats.entryMachines}（兜底 ${stats.fallback}）| 生成中转 ${stats.generated} | 输出 ${out.length}` +
    (stats.renamed ? ` | 重名改写 ${stats.renamed}` : ""));
  logs.forEach(l => console.log(`[substore.js v2.0] ${l}`));
  return out;
}


// ════════════════════════════════════════════════════════════
// 环境适配入口
// ════════════════════════════════════════════════════════════

// Sub-Store 脚本操作器：官方约定 operator(proxies, targetPlatform, context)
function operator(proxies, targetPlatform, context) {
  return processProxies(proxies || []);
}

// Mihomo 覆写：约定 main(config)，返回修改后的 config
// KEEP_ORIGINAL_NODES=true 时原节点全保留，groups/rules 引用不受影响；
// false 时自动重建 proxy-groups 里的悬空节点引用（按区域替换为该区域第一个中转节点）
function main(config) {
  const original = Array.isArray(config.proxies) ? config.proxies : [];
  const out = processProxies(original);
  config.proxies = out;

  if (!KEEP_ORIGINAL_NODES && Array.isArray(config["proxy-groups"])) {
    const outNames = new Set(out.map(p => p && p.name));
    const builtin = new Set(["DIRECT", "REJECT", "REJECT-DROP", "PASS", "COMPATIBLE"]);
    const groupNames = new Set(config["proxy-groups"].map(g => g && g.name));
    const relayNames = out.filter(p => String(p.name).includes(" - ")).map(p => p.name);
    // 区域词 = 节点名去掉入口后缀、去掉末尾编号后的最后一个词
    const regionWordOf = n => {
      const base = stripEntrySuffixes(String(n).replace(/\s*#\d+$/, ""));
      const m = /^(.*\D)\s*\d+$/.exec(base);
      return (m ? m[1] : base).trim().split(/\s+/).pop();
    };
    const relayByRegionWord = {};
    for (const n of relayNames) {
      const w = regionWordOf(n);
      if (w && !relayByRegionWord[w]) relayByRegionWord[w] = n;
    }
    for (const g of config["proxy-groups"]) {
      if (!Array.isArray(g.proxies)) continue;
      g.proxies = g.proxies.map(ref => {
        if (typeof ref !== "string" || outNames.has(ref) || builtin.has(ref) || groupNames.has(ref)) return ref;
        const rep = relayByRegionWord[regionWordOf(ref)];
        if (rep) { console.log(`[substore.js v2.0] 组 "${g.name}" 悬空引用 "${ref}" → "${rep}"`); return rep; }
        console.log(`[substore.js v2.0] 组 "${g.name}" 引用 "${ref}" 无法替换，保留原样`);
        return ref;
      });
    }
  }
  return config;
}

const ENTRY_NODE_MAP = parseEntryNodes(ENTRY_NODE_TEXT);
