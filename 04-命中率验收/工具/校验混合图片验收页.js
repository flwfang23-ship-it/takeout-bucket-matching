const fs = require("fs");

const htmlPath = process.argv[2];
if (!htmlPath) throw new Error("请传入 HTML 文件路径");

const html = fs.readFileSync(htmlPath, "utf8");
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error("未找到页面脚本");

const source = scriptMatch[1];
new Function(source);

const rawMatch = source.match(/const RAW_ROWS = (.*?);\r?\n/s);
const imageMatch = source.match(
  /const ELEME_OFFICIAL_IMAGE_SNAPSHOT = (.*?);\r?\n/s,
);
if (!rawMatch || !imageMatch) throw new Error("未找到页面内嵌数据");

const rows = JSON.parse(rawMatch[1]);
const snapshot = JSON.parse(imageMatch[1]);
const normalize = (value) =>
  String(value ?? "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const elemeRows = rows.filter((row) => {
  const platform = String(row.platform).trim().toLowerCase();
  return platform === "1" || platform === "eleme" || platform.includes("饿了么");
});
const covered = elemeRows.filter((row) => {
  const name = row.productName || row.product_name || row.name || row.goods_name;
  return Boolean(snapshot.images[normalize(name)]);
}).length;

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];

console.log(
  JSON.stringify(
    {
      syntax: "ok",
      htmlBytes: fs.statSync(htmlPath).size,
      totalRows: rows.length,
      elemeRows: elemeRows.length,
      officialImageMap: Object.keys(snapshot.images).length,
      covered,
      coverage: `${((covered / elemeRows.length) * 100).toFixed(1)}%`,
      duplicateIds,
    },
    null,
    2,
  ),
);
