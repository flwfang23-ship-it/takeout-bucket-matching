const fs = require("fs");
const path = require("path");

const validationDir = path.resolve(__dirname, "..");
const snapshotPath = path.join(validationDir, "原材料", "饿了么官方图片_正式服_20261203.json");
const htmlPath = path.join(validationDir, "外卖商品命中率验收.html");
const snapshot = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));

const imageMap = Object.fromEntries(snapshot.images.map(item => [item.normalized_name, item.image_url]));
const payload = {
  source: snapshot.source,
  fetched_at: snapshot.fetched_at,
  api_total_orders: snapshot.api_total_orders,
  orders_with_image: snapshot.orders_with_image,
  unique_products_with_image: snapshot.unique_products_with_image,
  images: imageMap
};

let html = fs.readFileSync(htmlPath, "utf8");
const declaration = `    const ELEME_OFFICIAL_IMAGE_SNAPSHOT = ${JSON.stringify(payload)};`;
const existingPattern = /    const ELEME_OFFICIAL_IMAGE_SNAPSHOT = .*?;\r?\n/;

if (existingPattern.test(html)) {
  html = html.replace(existingPattern, declaration + "\n");
} else {
  const marker = "    const IMAGE_ROOT = ";
  const index = html.indexOf(marker);
  if (index < 0) throw new Error("验收页中未找到 IMAGE_ROOT 插入点");
  html = html.slice(0, index) + declaration + "\n\n" + html.slice(index);
}

fs.writeFileSync(htmlPath, html, "utf8");
console.log(JSON.stringify({ htmlPath, embeddedImages: Object.keys(imageMap).length, source: payload.source }, null, 2));
