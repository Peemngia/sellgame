// ใช้: node scripts/reset-admin.js [ชื่อผู้ใช้] [รหัสผ่านใหม่]
// รีเซ็ตรหัสผ่านแอดมิน (หรือสร้างใหม่ถ้ายังไม่มี) กรณีลืมรหัสผ่าน
const crypto = require("node:crypto");
const { q, init } = require("../lib/db");
const A = require("../lib/auth");
init();
const username = process.argv[2] || process.env.ADMIN_USERNAME || "admin";
const password = process.argv[3] || crypto.randomBytes(9).toString("base64url");
if (password.length < 8) { console.error("รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร"); process.exit(1); }
const u = q.get("SELECT id FROM users WHERE username=?", username);
if (u) q.run("UPDATE users SET password_hash=?, role='admin', banned=0, token_ver=token_ver+1, totp_enabled=0, totp_secret=NULL, must_change_pw=1 WHERE id=?", A.hashPassword(password), u.id);
else q.run("INSERT INTO users(username,password_hash,role,referral_code,must_change_pw) VALUES(?,?,?,?,1)", username, A.hashPassword(password), "admin", "R" + crypto.randomBytes(4).toString("hex").toUpperCase());
console.log(`\nตั้งรหัสผ่านแอดมินแล้ว\n  ชื่อผู้ใช้: ${username}\n  รหัสผ่าน : ${password}\n(ระบบจะให้เปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบ)\n`);
