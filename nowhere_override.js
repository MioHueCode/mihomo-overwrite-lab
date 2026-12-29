// ============================================================
// Nowhere 专用 Mihomo 覆写 all-in-one（Smart 内核）v3.0
// 一个脚本全搞定：
//   ① 按 substore.js v2.0 同款逻辑生成交叉中转节点（37→206）
//   ② 分组/DNS 完全照抄原订阅，仅 select → smart（含 DIRECT/REJECT 的组除外）
//   ③ DNS 原样透传；URI 链路无 dns 时注入机场原版 DNS
// 覆写到原订阅配置上使用。
// ============================================================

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
const REGION_ALLOWED_ENTRIES = {};
for (var _rk in REGION_DEFAULT_ENTRY) {
  if (!REGION_DEFAULT_ENTRY.hasOwnProperty(_rk)) continue;
  var _def = REGION_DEFAULT_ENTRY[_rk];
  var _grp = SHARED_ENTRY_GROUPS[REGION_ACCESS_GROUP[_rk]] || [];
  var _arr = [_def];
  for (var _i = 0; _i < _grp.length; _i++) {
    if (_grp[_i] !== _def) _arr.push(_grp[_i]);
  }
  REGION_ALLOWED_ENTRIES[_rk] = _arr;
}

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
// TLS 分片开关：CF 原始线路被阻断时开启（fragment 绕过 SNI 阻断），默认开启
const ENABLE_TLS_FRAGMENT = false; // 基础节点关闭分片（用户要求）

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

var fragSuffixNodes = [];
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
      const tier = name.indexOf("[高级]") >= 0 ? "高级" : (name.indexOf("[基础]") >= 0 ? "基础" : "");
      targetNodes.push({ proxy, region, number: getNodeNumber(name) || 0, tier });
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

  // （默认入口提权已改为地区组内按节点局部提权，不再全局重排）

  stats.targets = targetNodes.length;
  stats.untouched = untouchedNodes.length;
  stats.generated = generatedNodes.length;

  // ── 第 5 步：输出 ──
  // KEEP_ORIGINAL_NODES=true  → 中转节点在前 + 全部原节点在后
  // KEEP_ORIGINAL_NODES=false → 中转节点在前 + 未参与中转的节点在后
  const originalOutput = KEEP_ORIGINAL_NODES ? proxies : untouchedNodes;
  // ── CF 分片双套节点：CF 原始线路生成两套——普通版（无分片）+ 分片版（fragment，抗 SNI 阻断）
  //    由「CF分片控制」组在两套之间切换（用户手动开关，不再用全局布尔）
  fragSuffixNodes = [];   // 分片版基础节点（- 原始分片 后缀）
  let fragCount = 0;
  for (let fi = 0; fi < originalOutput.length; fi++) {
    const p = originalOutput[fi];
    if (!p || typeof p.server !== "string") continue;
    if ((p.type === "vless" || p.type === "trojan") && p.tls && p.server.toLowerCase().includes("cf")) {
      fragSuffixNodes.push(Object.assign({}, p, {
        fragment: { start: "10-20", end: "50-100", interval: "10-20" }
      }));
      fragCount++;
    }
  }
  if (fragCount) console.log("[Nowhere] CF 分片双套已生成: " + fragCount + " 对（原始.分片开 / 原始.分片关）");
  // 未参与中转的节点统一加后缀：基础节点 "- 原始.分片关"（双套命名），高级节点 "- 原始"
  for (let oi = 0; oi < originalOutput.length; oi++) {
    const p = originalOutput[oi];
    if (!p || typeof p.name !== "string" || p.name.endsWith(" - 原始")) continue;
    const isBasic = p.name.includes("[基础]");
    const suffix = isBasic ? " - 原始.分片关" : " - 原始";
    let nn = p.name + suffix;
    let i = 2;
    while (usedNames.has(nn)) { nn = p.name + suffix + i; i++; }
    originalOutput[oi] = Object.assign({}, p, { name: nn });
    usedNames.add(nn);
  }
  // 分片副本命名：xxx - 原始分片（在 rename 之后生成，避免 usedNames 冲突）
  for (let fi = 0; fi < fragSuffixNodes.length; fi++) {
    const p = fragSuffixNodes[fi];
    let nn = p.name + " - 原始.分片开";
    let i = 2;
    while (usedNames.has(nn)) { nn = p.name + " - 原始.分片开" + i; i++; }
    fragSuffixNodes[fi] = Object.assign({}, p, { name: nn });
    usedNames.add(nn);
  }
  const out = [...generatedNodes, ...originalOutput, ...fragSuffixNodes];

  // 组引用同步：所有  - 原始 改名映射，替换各组里的旧成员名（防止悬空引用）
  renameMapGlobal = {};
  for (let oi = 0; oi < originalOutput.length; oi++) {
    const p = originalOutput[oi];
    if (p && typeof p.name === "string" && p.name.endsWith(" - 原始")) {
      const orig = p.name.slice(0, -" - 原始".length).replace(/\ - 原始\d+$/, "");
      renameMapGlobal[orig] = p.name;
    }
  }

  // 自检日志
  console.log(`[substore.js v2.0] 输入 ${stats.total} | 参与中转 ${stats.targets} | 保留 ${stats.untouched} | ` +
    `入口机 ${stats.entryMachines}（兜底 ${stats.fallback}）| 生成中转 ${stats.generated} | 输出 ${out.length}` +
    (stats.renamed ? ` | 重名改写 ${stats.renamed}` : ""));
  logs.forEach(l => console.log(`[substore.js v2.0] ${l}`));
  return out;
}

const AIRPORT_DNS = {
  enable: true,
  ipv6: false,
  "enhanced-mode": "fake-ip",
  "fake-ip-range": "198.18.0.1/16",
  "use-hosts": true,
  "default-nameserver": ["223.5.5.5"],
  nameserver: ["https://223.5.5.5/dns-query"],
  "proxy-server-nameserver": [
    "https://domestic-dns.114514.nowhere-backend.xyz/dns-query/a9e09e225e08d7caa10001ac"
  ],
  fallback: ["https://223.5.5.5/dns-query"],
  "fallback-filter": {
    geoip: true,
    "geoip-code": "CN",
    ipcidr: [
      "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8",
      "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16",
      "224.0.0.0/4", "240.0.0.0/4"
    ],
    domain: [
      "+.google.com", "+.facebook.com", "+.youtube.com",
      "+.githubusercontent.com", "+.googlevideo.com", "+.googleapis.cn"
    ]
  }
};


// 入口表解析（顶层一次性执行）
const ENTRY_NODE_MAP = parseEntryNodes(ENTRY_NODE_TEXT);

// ── Mihomo 覆写入口 ──
var renameMapGlobal = {};
function main(config) {
  // 1) 节点生成（substore v2.0 同款逻辑，带幂等保护：
  //    输入若已是转换后订阅（节点名含 " - 接入点" 后缀占比>30%）则跳过生成，
  //    避免 206→1826 的重复交叉）
  const original = Array.isArray(config.proxies) ? config.proxies : [];
  const suffixed = original.filter(p => typeof p.name === "string" && / - [^ ]+/.test(p.name) && !/ - 原始$/.test(p.name)).length;
  const alreadyConverted = original.length > 0 && suffixed / original.length > 0.3;
  const out = alreadyConverted ? original : processProxies(original);
  console.log("[nowhere_override] 输入 " + original.length + (alreadyConverted ? "（已转换，跳过生成）" : "（原订阅，生成交叉中转）") + " → 输出 " + out.length);
  // 1b) 幂等补分片双套：已转换订阅（旧版 Sub-Store 产物）没有分片开副本时在此补齐
  if (alreadyConverted && !out.some(p => typeof p.name === "string" && p.name.endsWith(" - 原始.分片开"))) {
    const usedFrag = new Set(out.map(p => p.name));
    const fragAdds = [];
    for (let fi = 0; fi < out.length; fi++) {
      const p = out[fi];
      if (!p || typeof p.name !== "string") continue;
      if (p.name.indexOf("[基础]") < 0) continue;
      if (/ - 原始\.分片(开|关)$/.test(p.name)) continue;
      if (!(p.type === "vless" || p.type === "trojan") || !p.tls) continue;
      if (String(p.server || "").toLowerCase().indexOf("cf") < 0) continue;
      const baseName = p.name;
      let nOff = baseName + " - 原始.分片关", kk = 2;
      while (usedFrag.has(nOff)) { nOff = baseName + " - 原始.分片关" + kk; kk++; }
      out[fi] = Object.assign({}, p, { name: nOff });
      usedFrag.add(nOff);
      let nFk = baseName + " - 原始.分片开"; kk = 2;
      while (usedFrag.has(nFk)) { nFk = baseName + " - 原始.分片开" + kk; kk++; }
      fragAdds.push(Object.assign({}, p, { name: nFk, fragment: { start: "10-20", end: "50-100", interval: "10-20" } }));
      usedFrag.add(nFk);
    }
    if (fragAdds.length) {
      out.push(...fragAdds);
      console.log("[nowhere_override] 已转换订阅补分片双套: " + fragAdds.length + " 对（原始.分片开 / 原始.分片关）");
    }
  }
  config.proxies = out;

  // 2) DNS 完全照抄原订阅；无 dns 段（URI 链路）时注入机场原版
  if (!config.dns || !config.dns["proxy-server-nameserver"]) {
    config.dns = JSON.parse(JSON.stringify(AIRPORT_DNS));
  }

  // 3) 分组改造（参考 mihomo_smart_tier 分级组逻辑）：
  //    每个地区/入口组 = 隐藏 smart（该组节点智能优选，排最前）+ 可见 select（第一项是隐藏smart，其余节点）
  //    所有策略组第一项都是"智能选择"（全局 smart）或组内隐藏 smart；另有最低延迟组。
  //    组顺序：智能选择 → 最低延迟 → Proxies → 业务组 → 地区组(全部连排) → 入口组
  const ICON = n => "https://cdn.jsdelivr.net/gh/Orz-3/mini@master/Color/" + n + ".png";
  const FLAG = c => "https://raw.githubusercontent.com/HatScripts/circle-flags/gh-pages/flags/" + c + ".svg";
  const REGION_ABBR = {
    "香港": { abbr: "HK", icon: ICON("HK") },
    "日本": { abbr: "JP", icon: ICON("JP") },
    "台湾": { abbr: "TW", icon: ICON("TW") },
    "新加坡": { abbr: "SG", icon: ICON("SG") },
    "美国": { abbr: "US", icon: ICON("US") },
    "意大利": { abbr: "IT", icon: FLAG("it") },
    "印度": { abbr: "IN", icon: FLAG("in") },
    "泰国": { abbr: "TH", icon: ICON("TH") },
    "澳洲": { abbr: "AU", icon: ICON("AU") },
    "马来": { abbr: "MY", icon: FLAG("my") },
    "墨西哥": { abbr: "MX", icon: FLAG("mx") },
    "巴西": { abbr: "BR", icon: FLAG("br") }
  };
  var REGION_ABBR_LIST = [];
  for (var _rk in REGION_ABBR) if (REGION_ABBR.hasOwnProperty(_rk)) REGION_ABBR_LIST.push(REGION_ABBR[_rk]);
  const SERVICE_ICONS = {
    "Proxies": "Global", "最低延迟": "Speedtest", "智能选择": "Auto",
    "YouTube": "YouTube", "Disney": "DisneyPlus", "Hbomax": "HBO", "Netflix": "Netflix",
    "Bahamut": "Bahamut", "Bilibili": "bilibili", "Spotify": "Spotify", "Steam": "Steam",
    "Telegram": "Telegram", "Google": "Google", "Microsoft": "Microsoft",
    "OpenAI": "OpenAI", "PayPal": "Paypal", "Apple": "Apple", "Final": "Final", "TikTok": "TikTok"
  };
  // 隐藏 smart 组构造（smart_tier 同款参数）
  const anchorSmart = (name, proxies, icon) => ({
    name, type: "smart", strategy: "sticky-sessions", uselightgbm: true,
    collectdata: false, "sample-rate": "1", "prefer-asn": false,
    "policy-priority": "", "type-priority": "", "include-all-providers": false,
    "empty-fallback": "REJECT", hidden: true, proxies, icon
  });
  const regionWordOf = n => {
    const s = String(n);
    const body = s.includes(" - ") ? s.split(" - ")[0] : s;
    for (const w of REGION_ORDER) if (body.includes(w)) return w;
    return "";
  };
  const allNames = (config.proxies || []).map(p => p.name);
  const relayNames = allNames.filter(n => String(n).includes(" - ") && !String(n).endsWith(" - 原始") && !String(n).endsWith(" - 原始.分片开") && !String(n).endsWith(" - 原始.分片关"));
  const entryNames = [...new Set(relayNames.map(n => String(n).split(" - ").slice(1).join(" - ")))];
  const entryDisp = e => e + ".入口";           // 香港优化 → 香港优化.入口
  const tierDisp = t => t + ".线路";            // 高级 → 高级.线路 / 基础 → 基础.线路
  const regionWords = [...new Set(allNames.map(regionWordOf).filter(Boolean))];
  const byRegion = {}, byEntry = {}, byTier = { "高级": [], "基础": [] };
  for (const n of allNames) {
    if (String(n).indexOf("[基础]") >= 0) byTier["基础"].push(n);
  }
  for (const n of relayNames) {
    const w = regionWordOf(n);
    (byRegion[w] = byRegion[w] || []).push(n);
    const e = String(n).split(" - ").slice(1).join(" - ");
    (byEntry[e] = byEntry[e] || []).push(n);
    const t = String(n).indexOf("[高级]") >= 0 ? "高级" : "基础";
    byTier[t].push(n);
  }
  const newGroups = [];
  const seen = new Set();
  const pushG = g => { if (!seen.has(g.name)) { seen.add(g.name); newGroups.push(g); } };

  // 3a) 全局智能选择（所有节点）+ 最低延迟
  const smartAll = { name: "智能选择", type: "smart", strategy: "sticky-sessions",
    proxies: allNames.slice(), icon: ICON("Auto") };
  const fastAll = { name: "最低延迟", type: "url-test",
    url: "http://www.gstatic.com/generate_204", interval: 300, tolerance: 50,
    proxies: allNames.slice(), icon: ICON("Speedtest") };
  pushG(smartAll); pushG(fastAll);

  // 3b) 原订阅组：地区组(成员含区域词)追加中转 + select→smart + 前插智能选择/最低延迟
  //     业务组(select)保留结构但组内前插智能选择，type 改 select（用户要求 proxies 组改 select 由地区组承担智能）
  const groups = (config["proxy-groups"] || []).map(g => {
    const proxies = g.proxies || [];
    const hasBuiltin = proxies.some(
      p => p === "DIRECT" || p === "REJECT" || p === "PASS" || p === "COMPATIBLE"
    );
    let extra = [];
    const gAbbr = REGION_ABBR[g.name];
    for (const w of proxies.map(regionWordOf).filter(Boolean)) {
      if (byRegion[w]) for (const rn of byRegion[w]) if (!extra.includes(rn)) extra.push(rn);
    }
    if (!extra.length && byRegion[g.name]) extra = [...byRegion[g.name]];

        const newProxies = extra.length ? [...proxies, ...extra] : proxies.slice();
    const isRegion = g.name !== "Proxies" && g.name !== "Final" && g.name !== "Steam" && g.name !== "PayPal" && g.name !== "Spotify" && !!(gAbbr || byRegion[g.name] || extra.length);
    const out = Object.assign({}, g, { proxies: newProxies });
    // PayPal/Spotify：DIRECT 挪到末尾（不排第一），引用链在前
    if ((g.name === "PayPal" || g.name === "Spotify") && !isRegion) {
      const psBuiltins = proxies.filter(p => p === "DIRECT" || p === "REJECT" || p === "PASS" || p === "COMPATIBLE");
      out.proxies = ["Proxies", "智能选择", "最低延迟",
        ...regionWords.map(w => REGION_ABBR[w] && REGION_ABBR[w].abbr).filter(Boolean),
        ...["高级.线路", "基础.线路"].filter(t => byTier[t.replace(".线路","")] && byTier[t.replace(".线路","")].length),
        ...entryNames.map(e => entryDisp(e)), ...psBuiltins];
      out.__done = true;
    }
    // Final/Steam：策略组不含真实节点，Proxies 第一 + 统一链（有 DIRECT 则挪末尾）
    if ((g.name === "Final" || g.name === "Steam") && !isRegion) {
      const fsBuiltins = proxies.filter(p => p === "DIRECT" || p === "REJECT" || p === "PASS" || p === "COMPATIBLE");
      out.proxies = ["Proxies", "智能选择", "最低延迟",
        ...regionWords.map(w => REGION_ABBR[w] && REGION_ABBR[w].abbr).filter(Boolean),
        ...["高级.线路", "基础.线路"].filter(t => byTier[t.replace(".线路","")] && byTier[t.replace(".线路","")].length),
        ...entryNames.map(e => entryDisp(e)), ...fsBuiltins];
      out.__done = true;
    }
    // 含 DIRECT/REJECT 的业务组：DIRECT 保持在原订阅中的相对位置，其它引用按统一顺序重排
    if (hasBuiltin && !isRegion && !out.__done) {
      const builtins = proxies.filter(p => p === "DIRECT" || p === "REJECT" || p === "PASS" || p === "COMPATIBLE");
      const regionRefs = regionWords.map(w => REGION_ABBR[w] && REGION_ABBR[w].abbr).filter(Boolean);
      const tierRefs = ["高级.线路", "基础.线路"].filter(t => byTier[t.replace(".线路","")] && byTier[t.replace(".线路","")].length);
      const entryRefs = entryNames.map(e => entryDisp(e));
      const refs = ["Proxies", "智能选择", "最低延迟", ...regionRefs, ...entryRefs].filter(x => proxies.includes(x));
      // 其余（如 Bilibili）：DIRECT 保持原订阅第一位置
      out.proxies = [...builtins, "Proxies", "智能选择", "最低延迟",
        ...regionRefs, ...tierRefs, ...entryRefs];
      out.__done = true;
    }
    if (out.__done) { delete out.__done; }
    else if (isRegion) {
      // 地区组：select（可见），组内前插本组隐藏智能 + 全局智能选择
      // 组内中转排序 = 机场官网切换入口的顺序（按节点所在区域清单序，非默认提权）；
      // 节点之间相对顺序不变（不影响全局智能选择组顺序）。
      const reorderedLocal = [];
      const pending = new Map();   // base → 中转列表
      const orderedBases = [];
      for (const nm of newProxies) {
        const sep = nm.indexOf(" - ");
        const base = sep > 0 ? nm.slice(0, sep) : nm;
        if (!pending.has(base)) { pending.set(base, []); orderedBases.push(base); }
        pending.get(base).push(nm);
      }
      // 区域清单（官网切换顺序）：香港/台湾/新加坡=HK_TW_SG（默认项居首），日本/美国/其它=ZJ
      const regionWord = g.name === "HK" ? "香港" : g.name === "TW" ? "台湾" : g.name === "SG" ? "新加坡"
        : g.name === "JP" ? "日本" : g.name === "US" ? "美国" : (Object.keys(REGION_ABBR).find(k => REGION_ABBR[k] && REGION_ABBR[k].abbr === g.name) || "");
      const grpKey = regionWord && REGION_ACCESS_GROUP && REGION_ACCESS_GROUP[regionWord];
      const officialList = grpKey && SHARED_ENTRY_GROUPS[grpKey] ? SHARED_ENTRY_GROUPS[grpKey].slice() : [];
      // 官网清单第一位 = 区域默认项（如"(默认)香港 优化"）
      const regionDefAp = regionWord && REGION_DEFAULT_ENTRY[regionWord];
      if (regionDefAp) {
        const di = officialList.indexOf(regionDefAp);
        if (di >= 0) officialList.splice(di, 1);
        officialList.unshift(regionDefAp);
      }
      // 各区域默认项居官网清单首位（默认入口不是清单固有首位时补到最前）
      for (const base of orderedBases) {
        const relays = pending.get(base);
        const rank = (nm) => {
          const ap = nm.slice(nm.indexOf(" - ") + 3);
          const idx = officialList.indexOf(ap);
          return idx < 0 ? officialList.length + 100 : idx;  // 严格官网清单序；非清单项排最后
        };
        relays.sort((a, b) => rank(a) - rank(b));
        reorderedLocal.push(...relays);
      }
      // 地区组排序：高级各入口节点（交叉中转）→ 原始高级 → 原始基础
      const relayHigh = [], origHigh = [], origBase = [], others = [];
      for (const nm of reorderedLocal) {
        if (nm.includes(" - ") && !nm.endsWith(" - 原始") && nm.includes("[高级]")) relayHigh.push(nm);
        else if (nm.includes("[高级]")) origHigh.push(nm);
        else if (nm.includes("[基础]")) origBase.push(nm);
        else others.push(nm);
      }
      reorderedLocal.length = 0;
      reorderedLocal.push(...relayHigh, ...origHigh, ...origBase, ...others);
      // 地区组补分片开节点：原订阅地区组只有裸名（→分片关），分片开副本需从 allNames 补入
      // （对应该区域的 "- 原始.分片开" 节点，排在 origBase 之后）
      {
        const rwName = Object.keys(REGION_ABBR).find(w => REGION_ABBR[w] && REGION_ABBR[w].abbr === g.name);
        if (rwName) {
          const fkNodes = allNames.filter(n => String(n).includes("[基础]") && String(n).endsWith(" - 原始.分片开") && regionWordOf(n) === rwName && !reorderedLocal.includes(n));
          if (fkNodes.length) reorderedLocal.push(...fkNodes);
        }
      }
      const sub = anchorSmart(g.name + "·智能", reorderedLocal.slice(), gAbbr ? gAbbr.icon : (REGION_ABBR_LIST.find(a=>a.abbr===g.name)||{}).icon);
      pushG(sub);
      // 每节点专属智能组（HK01智能/JP01智能…，hidden 不占代理页顶层，组内引用可选）
      const gIcon = gAbbr ? gAbbr.icon : (REGION_ABBR_LIST.find(a=>a.abbr===g.name)||{}).icon;
      const nodeSmartRefsLocal = [];
      for (const base of orderedBases) {
        const nodeRelays = reorderedLocal.filter(x => x.startsWith(base + " - "));
        const num = (function(){ const m = /0*(\d+)\s*$/.exec(getNodeKey(base) || ""); return m ? String(parseInt(m[1],10)).padStart(2,"0") : ""; })();
        const nm = (gAbbr ? gAbbr.abbr : g.name) + num + "智能";
        if (nodeRelays.length >= 2 && num) {
          pushG(Object.assign(anchorSmart(nm, nodeRelays, gIcon), { hidden: true }));
          nodeSmartRefsLocal.push(nm);
        }
      }
      out.type = "select";
      out.proxies = [g.name + "·智能", ...nodeSmartRefsLocal, ...reorderedLocal];
    } else if (!hasBuiltin && g.name !== "Proxies") {
      // Final/Steam：原订阅成员放第一，再接统一引用链；其余业务组：Proxies 打头 → 智能选择 → 最低延迟 → 地区组 → 入口组
      const regionRefs = regionWords.map(w => REGION_ABBR[w] && REGION_ABBR[w].abbr).filter(Boolean);
      const tierRefs = ["高级.线路", "基础.线路"].filter(t => byTier[t.replace(".线路","")] && byTier[t.replace(".线路","")].length);
      const entryRefs = entryNames.map(e => entryDisp(e));
      out.proxies = ["Proxies", "智能选择", "最低延迟", ...regionRefs, ...tierRefs, ...entryRefs];
    } else if (g.name === "Proxies") {
      out.type = "select";
      const regionRefs = [];
      for (const w of regionWords) {
        const ab = REGION_ABBR[w];
        if (ab && !regionRefs.includes(ab.abbr)) regionRefs.push(ab.abbr);
      }
      const tierRefs = ["高级.线路", "基础.线路"].filter(t => byTier[t.replace(".线路","")] && byTier[t.replace(".线路","")].length);
      const entryRefs = entryNames.map(e => entryDisp(e));
      out.proxies = ["智能选择", "最低延迟", ...regionRefs, ...tierRefs, ...entryRefs];
    }
    if (!out.icon) {
      const byAbbr = REGION_ABBR_LIST.find(a => a.abbr === g.name);
      if (gAbbr) out.icon = gAbbr.icon;
      else if (byAbbr) out.icon = byAbbr.icon;
      else if (SERVICE_ICONS[g.name]) out.icon = ICON(SERVICE_ICONS[g.name]);
      else out.icon = ICON("Global");
    }
    return out;
  });
  for (const g of groups) pushG(g);

  // 3c) 地区组缺失补建（意大利/印度/泰国/澳洲/墨西哥/巴西 等，同样隐藏smart+select）
  for (const w of regionWords) {
    const ab = REGION_ABBR[w];
    if (!ab) continue;
    if (!seen.has(ab.abbr)) {
      const mem = byRegion[w] || [];
      // 组内中转排序 = 官网切换入口顺序（所属区域清单序，无默认提权）
      const reordered = [];
      const pending = new Map(), orderedBases = [];
      for (const nm of mem) {
        const sep = nm.indexOf(" - ");
        const base = sep > 0 ? nm.slice(0, sep) : nm;
        if (!pending.has(base)) { pending.set(base, []); orderedBases.push(base); }
        pending.get(base).push(nm);
      }
      const grpKey3c = REGION_ACCESS_GROUP[w];
      const officialList3c = grpKey3c && SHARED_ENTRY_GROUPS[grpKey3c] ? SHARED_ENTRY_GROUPS[grpKey3c].slice() : [];
      const regionDefAp3c = REGION_DEFAULT_ENTRY[w];
      if (regionDefAp3c) {
        const di = officialList3c.indexOf(regionDefAp3c);
        if (di >= 0) officialList3c.splice(di, 1);
        officialList3c.unshift(regionDefAp3c);
      }
      const rank3c = (nm) => {
        const ap = nm.slice(nm.indexOf(" - ") + 3);
        const idx = officialList3c.indexOf(ap);
        return idx < 0 ? officialList3c.length + 100 : idx;
      };
      for (const base of orderedBases) {
        const relays = pending.get(base);
        relays.sort((a, b) => rank3c(a) - rank3c(b));
        reordered.push(...relays);
      }
      pushG(anchorSmart(ab.abbr + "·智能", reordered, ab.icon));
      // 每节点专属智能组（如 IN01智能：该节点全部入口的智能选路），插入地区组供快速锁定单节点
      // 命名统一为缩写+编号（与引用链 nodeSmartOf 推导一致）；hidden:true 不占代理页顶层，组内引用仍可选
      const nodeSmartRefs = [];
      for (const base of orderedBases) {
        const nodeRelays = reordered.filter(x => x.startsWith(base + " - "));
        if (nodeRelays.length < 2) continue;
        const key = getNodeKey(base);
        if (!key) continue;
        const num = String(parseInt((key.match(/0*(\d+)\s*$/) || [,"0"])[1], 10)).padStart(2, "0");
        const nm = ab.abbr + num + "智能";
        pushG(Object.assign(anchorSmart(nm, nodeRelays, ab.icon), { hidden: true }));
        if (!nodeSmartRefs.includes(nm)) nodeSmartRefs.push(nm);
      }
      // 组成员：地区·智能 → 各节点专属智能（JP01智能等）→ 各节点中转 → 原始节点段（高级原始+基础双套）
      // 原始节点收集：本区域的高级原始（- 原始 结尾）+ 基础双套（- 原始.分片开/关）
      const origNodes = allNames.filter(n => {
        if (!n.startsWith("[") || !(n.includes(" - 原始") || n.includes(" - 原始.分片"))) return false;
        const rw = regionWordOf(n);
        return rw === w;
      });
      pushG({ name: ab.abbr, type: "select",
        proxies: [ab.abbr + "·智能", ...nodeSmartRefs, ...reordered, ...origNodes], icon: ab.icon });
    }
  }

  // 3d) 层级组（高级/基础，隐藏智能 + 可见 select）+ 入口组；命名：层级/入口做后缀
  for (const t of ["高级", "基础"]) {
    const mem = byTier[t] || [];
    if (!mem.length) continue;
    pushG(anchorSmart(tierDisp(t) + "·智能", mem.slice(), ICON("airport")));
    pushG({ name: tierDisp(t), type: "select",
      proxies: [tierDisp(t) + "·智能", ...mem], icon: ICON("airport") });
  }
  for (const e of entryNames) {
    const mem = byEntry[e] || [];
    // 恢复入口组·智能（hidden smart，用户要求保留）——
    // 注意：此前环引用 [JP US SG Proxies HK TW] 与入口组无关（环链不含入口组名），
    // 入口·智能成员为纯中转名，不参与组间引用
    pushG(anchorSmart(entryDisp(e) + "·智能", mem.slice(), ICON("airport")));
    pushG({ name: entryDisp(e), type: "select",
      proxies: [entryDisp(e) + "·智能", ...mem], icon: ICON("airport") });
  }

  // 3d+) TikTok / Niconico 组（原订阅无此组时新建，标准引用链）
  var stdChain = function() {
    return ["Proxies", "智能选择", "最低延迟",
      ...regionWords.map(w => REGION_ABBR[w] && REGION_ABBR[w].abbr).filter(Boolean),
      ...["高级.线路", "基础.线路"].filter(t => byTier[t.replace(".线路","")] && byTier[t.replace(".线路","")].length),
      ...entryNames.map(e => entryDisp(e))];
  };
  if (!newGroups.some(g => g.name === "TikTok")) {
    pushG({ name: "TikTok", type: "select", proxies: stdChain(), icon: ICON("TikTok") });
  }
  if (!newGroups.some(g => g.name === "Niconico")) {
    pushG({ name: "Niconico", type: "select", proxies: stdChain(),
      icon: "https://api.iconify.design/simple-icons/niconico.svg?color=%23fa9e00" });
  }
  if (!newGroups.some(g => g.name === "Meta")) {
    pushG({ name: "Meta", type: "select", proxies: stdChain(),
      icon: "https://api.iconify.design/simple-icons/meta.svg?color=%230866ff" });
  }
  if (!newGroups.some(g => g.name === "X")) {
    pushG({ name: "X", type: "select", proxies: stdChain(),
      icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/X.png" });
  }
  // 3e) 组顺序：智能选择/最低延迟 在最前，地区组连排，入口组殿后
  const ordered = [];
  const take = n => { const i = newGroups.findIndex(g => g.name === n); if (i >= 0) return newGroups.splice(i, 1)[0]; return null; };
  // Proxies 永远第一，随后智能选择/最低延迟；YouTube → TikTok → Niconico 固定顺序
  for (const n of ["Proxies", "智能选择", "最低延迟"]) { const g = take(n); if (g) ordered.push(g); }
  for (const n of ["YouTube", "TikTok", "Niconico", "Meta", "X"]) { const g = take(n); if (g) ordered.push(g); }
  const regionAbbrs = regionWords.map(w => REGION_ABBR[w] && REGION_ABBR[w].abbr).filter(Boolean);
  const regionTop = [];
  for (const ab of regionAbbrs) { const g = take(ab); if (g) regionTop.push(g); }
  // 业务组（原订阅组中非地区的）
  for (const g of newGroups.slice()) {
    if (g.hidden) continue;
    const isEntry = g.name.endsWith(".入口");
    const isTier = g.name === "高级.线路" || g.name === "基础.线路";
    const isRegion = regionAbbrs.includes(g.name);
    if (!isEntry && !isTier && !isRegion) ordered.push(g);
  }
  // （业务组已按原订阅顺序追加：Proxies 已在最前，其余业务组随后）
  for (const g of regionTop) { ordered.push(g); const sub = take(g.name + "·智能"); if (sub) ordered.push(sub); }
  for (const t of ["高级", "基础"]) { const g = take(tierDisp(t)); if (g) ordered.push(g); const sub = take(tierDisp(t) + "·智能"); if (sub) ordered.push(sub); }
  for (const e of entryNames) { const g = take(entryDisp(e)); if (g) ordered.push(g); const sub = take(entryDisp(e) + "·智能"); if (sub) ordered.push(sub); }
  for (const g of newGroups) { if (!ordered.some(x => x.name === g.name)) ordered.push(g); }
  // 应用  - 原始 改名到全部组引用
  const hasRename = Object.keys(renameMapGlobal).length > 0;
  for (const grp of ordered) {
    if (!hasRename || !Array.isArray(grp.proxies)) continue;
    grp.proxies = grp.proxies.map(n => (typeof n === "string" && renameMapGlobal[n]) ? renameMapGlobal[n] : n);
  }
  // ── 基础节点双套后缀：组引用统一为 "- 原始.分片关"（裸名/旧"- 原始"名都归一）
  //    分片副本（"- 原始.分片开"）已随 allNames 进组，两套自然齐全
  for (const grp of ordered) {
    if (!Array.isArray(grp.proxies)) continue;
    for (let mi = 0; mi < grp.proxies.length; mi++) {
      const nm = grp.proxies[mi];
      if (typeof nm !== "string" || !nm.includes("[基础]")) continue;
      if (nm.endsWith(" - 原始")) grp.proxies[mi] = nm.replace(/ - 原始$/, "") + " - 原始.分片关";
      else if (!nm.endsWith(" - 原始.分片关") && !nm.endsWith(" - 原始.分片开")) {
        grp.proxies[mi] = nm + " - 原始.分片关";
      }
    }
  }
  // ── 基础.线路 分片智能组：两套基础节点各自建智能选路组，插入基础.线路组（两套节点之前）
  const basicTierGrp = ordered.find(g => g.name === "基础.线路");
  if (basicTierGrp && Array.isArray(basicTierGrp.proxies)) {
    const guanNodes = basicTierGrp.proxies.filter(n => typeof n === "string" && n.endsWith(" - 原始.分片关"));
    const kaiNodes = basicTierGrp.proxies.filter(n => typeof n === "string" && n.endsWith(" - 原始.分片开"));
    const mkSmart = (nm, members) => ({
      name: nm, type: "smart", strategy: "sticky-sessions", uselightgbm: true,
      collectdata: false, "sample-rate": "1", "prefer-asn": false,
      "policy-priority": "", "type-priority": "", "include-all-providers": false,
      "empty-fallback": "REJECT", hidden: true, proxies: members.slice(),
      icon: ICON("airport")
    });
    if (guanNodes.length) ordered.push(mkSmart("基础.线路.分片关智能", guanNodes));
    if (kaiNodes.length) ordered.push(mkSmart("基础.线路.分片开智能", kaiNodes));
    // 插入基础.线路组成员（地区·智能后、两套节点前）
    const smartRefs = [];
    if (guanNodes.length) smartRefs.push("基础.线路.分片关智能");
    if (kaiNodes.length) smartRefs.push("基础.线路.分片开智能");
    if (smartRefs.length) {
      const firstNodeIdx = basicTierGrp.proxies.findIndex(n => typeof n === "string" && n.includes("[基础]"));
      const head = basicTierGrp.proxies.slice(0, firstNodeIdx >= 0 ? firstNodeIdx : basicTierGrp.proxies.length);
      const tail = basicTierGrp.proxies.slice(firstNodeIdx >= 0 ? firstNodeIdx : basicTierGrp.proxies.length);
      basicTierGrp.proxies = [...head, ...smartRefs, ...tail];
    }
  }
  // LightGBM 模型自动更新（smart 组 uselightgbm 依赖模型，与 mini/smart_tier 同款配置）
  config["lgbm-auto-update"] = !0;
  config["lgbm-update-interval"] = 72;
  config["lgbm-url"] = config["lgbm-url"] || "https://github.com/vernesong/mihomo/releases/download/LightGBM-Model/Model-large.bin";
  config["proxy-groups"] = ordered;

  // ── 8) 规则注入：Telegram IP 外部规则集 + 直连 + 进程规则 ──
  var rules = Array.isArray(config.rules) ? config.rules.slice() : ["MATCH,Proxies"];
  var injected = [];
  // 1. 进程规则（最前）：YouTube/Telegram 第三方客户端走代理
  // YouTube 官方 + Morphe（第三方 YouTube）
  injected.push("PROCESS-NAME,com.google.android.youtube,YouTube");
  injected.push("PROCESS-NAME,app.morphe.android.youtube,YouTube");
  // TikTok 官方 + 第三方插件
  injected.push("PROCESS-NAME,com.rezvorck.tiktokplugin,TikTok");
  injected.push("PROCESS-NAME,com.zhiliaoapp.musically,TikTok");
  injected.push("GEOSITE,tiktok,TikTok");
  injected.push("GEOSITE,niconico,Niconico");
  injected.push("DOMAIN-SUFFIX,nicovideo.jp,Niconico");
  injected.push("DOMAIN-SUFFIX,nimg.jp,Niconico");
  injected.push("DOMAIN-SUFFIX,dmc.nico,Niconico");
  // Meta 系（Facebook/Instagram/WhatsApp/Threads）
  injected.push("GEOSITE,meta,Meta");
  injected.push("GEOSITE,facebook,Meta");
  injected.push("GEOSITE,instagram,Meta");
  injected.push("GEOSITE,whatsapp,Meta");
  injected.push("DOMAIN-SUFFIX,fbcdn.net,Meta");
  injected.push("DOMAIN-SUFFIX,cdninstagram.com,Meta");
  // X (Twitter)
  injected.push("GEOSITE,twitter,X");
  injected.push("DOMAIN-SUFFIX,x.com,X");
  injected.push("DOMAIN-SUFFIX,twimg.com,X");
  injected.push("PROCESS-NAME,com.ss.android.ugc.trill,TikTok");
  // Niconico 安卓客户端
  injected.push("PROCESS-NAME,jp.nicovideo.android,Niconico");
  // Meta 系客户端（Facebook/Instagram/WhatsApp/Threads）
  injected.push("PROCESS-NAME,com.facebook.katana,Meta");
  injected.push("PROCESS-NAME,com.instagram.android,Meta");
  injected.push("PROCESS-NAME,com.whatsapp,Meta");
  injected.push("PROCESS-NAME,com.whatsapp.w4b,Meta");
  injected.push("PROCESS-NAME,com.facebook.orca,Meta");
  injected.push("PROCESS-NAME,com.instagram.barcelona,Meta");
  injected.push("PROCESS-NAME,barudev.Threadsv1,Meta");
  // X (Twitter) 官方 + 第三方
  injected.push("PROCESS-NAME,com.twitter.android,X");
  injected.push("PROCESS-NAME,com.twitter.android.lite,X");
  // Telegram 官方 + 第三方（AyuGram/exteraGram/Turrit/Group）
  injected.push("PROCESS-NAME,org.telegram.messenger,Telegram");
  injected.push("PROCESS-NAME,com.radolyn.ayugram,Telegram");
  injected.push("PROCESS-NAME,com.exteragram.messenger,Telegram");
  injected.push("PROCESS-NAME,org.telegram.group,Telegram");
  injected.push("PROCESS-NAME,turrit,Telegram");
  // 2. Telegram IP 段外部规则集（GEOIP telegram 经典网段 + RS 规则）
  injected.push("RULE-SET,telegramip,Proxies");
  injected.push("GEOIP,TELEGRAM,Proxies,no-resolve");
  // 3. GFW 外部规则集 → Final（被墙域名走代理兜底）
  injected.push("RULE-SET,gfw,Proxies");
  // 4. 直连兜底补充：国内域名与私有网段
  injected.push("GEOSITE,CN,DIRECT");
  injected.push("GEOIP,LAN,DIRECT,no-resolve");
  injected.push("GEOIP,PRIVATE,DIRECT,no-resolve");
  // 进程规则插到 rules 最前（最高优先级）：原订阅的域名规则会先于注入规则命中，
  // 导致 PROCESS-NAME 永远轮不到（如原订阅 GEOSITE,youtube 抢走 Morphe 流量）
  var procRules = injected.filter(function(r) { return r.indexOf("PROCESS-NAME,") === 0; });
  var otherRules = injected.filter(function(r) { return r.indexOf("PROCESS-NAME,") !== 0; });
  rules = procRules.concat(rules);
  // 其余（域名/IP/规则集）插到原 rules 末尾的 MATCH 之前
  var matchIdx = -1;
  for (var ri = 0; ri < rules.length; ri++) {
    if (typeof rules[ri] === "string" && rules[ri].indexOf("MATCH") === 0) { matchIdx = ri; break; }
  }
  if (matchIdx >= 0) rules.splice.apply(rules, [matchIdx, 0].concat(otherRules));
  else rules = otherRules.concat(rules);
  config.rules = rules;

  // 4) rule-providers（Telegram IP 段外部规则集）
  var providers = config["rule-providers"] = config["rule-providers"] || {};
  providers["gfw"] = {
    type: "http",
    behavior: "domain",
    format: "yaml",
    url: "https://raw.githubusercontent.com/Loyalsoldier/clash-rules/release/gfw.txt",
    path: "./ruleset/gfw.txt",
    interval: 86400
  };
  providers["telegramip"] = {
    type: "http",
    behavior: "ipcidr",
    format: "text",
    url: "https://core.telegram.org/resources/cidr.txt",
    path: "./ruleset/telegramip.txt",
    interval: 86400
  };
  return config;
}

// （占位：后续逻辑已被上移）

// （旧排序段已由 v3.4 新组逻辑取代）

// Sub-Store Script Operator 兼容入口
function operator(proxies) {
  return processProxies(proxies || []);
}
