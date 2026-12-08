const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "gh-sys-"));
process.env.ADMIN_PASSWORD = "AdminPass123"; process.env.PORT = "0";
const { server, ensureAdmin } = require("../server"); ensureAdmin();
let base, tok;
const call = async (m, u, b, t = tok) => { const r = await fetch(base + u, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); let d; try { d = await r.json(); } catch {} return { status: r.status, data: d }; };
test.before(async () => { await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = "http://127.0.0.1:" + server.address().port; tok = (await call("POST", "/api/auth/login", { username: "admin", password: "AdminPass123" }, null)).data.token; });
test.after(() => { server.closeAllConnections?.(); server.close(); });

test("categories: parent/child, product filter includes children, bad parents rejected", async () => {
  const a = (await call("POST", "/api/admin/categories", { name: "เกมมือถือ" })).data.id;
  const b = (await call("POST", "/api/admin/categories", { name: "ROV", parent_id: a })).data.id;
  assert.equal((await call("POST", "/api/admin/categories", { name: "x", parent_id: b })).status, 400);       // only 1 level of sub-category
  assert.equal((await call("PUT", `/api/admin/categories/${a}`, { parent_id: b })).status, 400);            // cycle / parent that has children
  await call("POST", "/api/admin/products", { name: "ROV 100 คูปอง", price: 90, cost: 80, categoryId: b });
  const viaParent = (await call("GET", `/api/products?cat=${a}`, null, null)).data.products;
  assert.ok(viaParent.some((p) => p.name === "ROV 100 คูปอง"));
  const boot = (await call("GET", "/api/bootstrap", null, null)).data;
  assert.equal(boot.categories.find((c) => c.id === a).count >= 1, true);
  assert.equal(boot.categories.find((c) => c.id === b).parentId, a);
});
test("bulk edit + CSV import + reports + setup checklist + backups", async () => {
  const imp = (await call("POST", "/api/admin/products/import", { csv: 'name,price,cost,category,stock\nSteam 100,95,80,บัตรเติมเงิน,"a:1 | b:2"\nSteam 200,190,170,บัตรเติมเงิน,\n,5,1,x,\n' })).data;
  assert.equal(imp.created, 2); assert.equal(imp.stockAdded, 2); assert.equal(imp.errors.length, 1);
  const list = (await call("GET", "/api/admin/products?q=Steam")).data.products;
  const ids = list.map((p) => p.id);
  assert.equal((await call("POST", "/api/admin/products/bulk", { ids, action: "sale_percent", value: 10 })).data.changed, 2);
  assert.equal((await call("POST", "/api/admin/products/bulk", { ids, action: "price_percent", value: 5 })).data.changed, 2);
  assert.equal((await call("POST", "/api/admin/products/bulk", { ids, action: "deactivate" })).data.changed, 2);
  const rep = (await call("GET", "/api/admin/reports?days=30")).data;
  assert.ok(Array.isArray(rep.byCategory) && rep.hours.length === 24);
  const st = (await call("GET", "/api/admin/setup-status")).data;
  assert.ok(st.total >= 10 && st.items.find((i) => i.key === "product").done);
  const bk = (await call("POST", "/api/admin/backups", {})).data; assert.ok(bk.file.endsWith(".db"));
  assert.equal((await call("GET", "/api/admin/backups/..%2f..%2fetc%2fpasswd")).status >= 400, true);
  const sug = (await call("GET", "/api/suggest?q=ROV", null, null)).data.items; assert.ok(sug.length >= 1);
  assert.ok((await call("GET", "/api/leaderboard", null, null)).data.buyers);
});
