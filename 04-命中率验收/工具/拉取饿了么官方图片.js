const fs = require("fs");
const path = require("path");

const apiHost = process.env.RAPID_API_HOST || "rapid.ycyygl.top";
const username = process.env.RAPID_ADMIN_USER;
const password = process.env.RAPID_ADMIN_PASSWORD;

if (!username || !password) {
  throw new Error("请通过 RAPID_ADMIN_USER 和 RAPID_ADMIN_PASSWORD 环境变量提供后台账号，不要把账号密码写入脚本。");
}

const apiRoot = `https://${apiHost}/api/v1`;
const outputPath = path.resolve(__dirname, "..", "原材料", "饿了么官方图片_正式服_20261203.json");
const normalize = value => String(value || "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

async function request(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${url}`);
  const payload = await response.json();
  if (payload.code !== 0) throw new Error(payload.msg || `接口返回 code=${payload.code}`);
  return payload.data;
}

async function main() {
  const login = await request(`${apiRoot}/auth/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password })
  });
  const auth = { Authorization: `${login.token_type} ${login.access_token}` };
  const pageSize = 100;
  let page = 1;
  let total = Infinity;
  const orders = [];

  while (orders.length < total) {
    const data = await request(`${apiRoot}/admin/points/orders?page=${page}&page_size=${pageSize}&platform=1`, { headers: auth });
    const items = Array.isArray(data.items) ? data.items : [];
    total = Number(data.total || 0);
    orders.push(...items);
    if (!items.length || orders.length >= total) break;
    page += 1;
  }

  const byTitle = new Map();
  let ordersWithImage = 0;
  for (const order of orders) {
    const productName = String(order.goods_title || "").trim();
    const normalizedName = normalize(productName);
    const imageUrl = String(order.pic_url || "").trim();
    if (!productName || !normalizedName || !/^https?:\/\//i.test(imageUrl)) continue;
    ordersWithImage += 1;
    const previous = byTitle.get(normalizedName);
    const candidate = {
      product_name: productName,
      normalized_name: normalizedName,
      image_url: imageUrl,
      ordered_at: order.ordered_at || order.created_at || ""
    };
    if (!previous || String(candidate.ordered_at) > String(previous.ordered_at)) byTitle.set(normalizedName, candidate);
  }

  const snapshot = {
    source: `${apiHost}/api/v1/admin/points/orders`,
    platform: "eleme",
    fetched_at: new Date().toISOString(),
    api_total_orders: total,
    fetched_orders: orders.length,
    orders_with_image: ordersWithImage,
    unique_products_with_image: byTitle.size,
    matching_note: "商品名称 NFKC 规范化、去首尾空格、连续空白合并、小写化；同名商品保留最新一条有效图片。",
    images: [...byTitle.values()].sort((a, b) => a.normalized_name.localeCompare(b.normalized_name, "zh-CN"))
  };

  fs.writeFileSync(outputPath, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
  console.log(JSON.stringify({ outputPath, ...Object.fromEntries(Object.entries(snapshot).filter(([key]) => key !== "images")) }, null, 2));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
