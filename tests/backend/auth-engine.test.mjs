import test from "node:test";
import assert from "node:assert/strict";
import { authorizeRoute, canManageNote, requireCurrentMutationAuth } from "../../access-policy.mjs";
import { createSessionService, MAX_SESSIONS_PER_USER } from "../../auth-sessions.mjs";
import { createLoginLimits, LOGIN_FAIL_LIMIT, ADDRESS_FAIL_LIMIT, LOGIN_FAIL_WINDOW_MS } from "../../login-limits.mjs";
import { createAccountService, hashPassword } from "../../account-auth.mjs";

test("五種路由模式在站台鎖定前後的匿名存取與查詢次數", async () => {
  for (const locked of [false, true]) {
    for (const mode of ["open", "none", "optional", "user", "admin"]) {
      let reads = 0;
      const decision = await authorizeRoute(mode, locked, () => {
        reads++;
        return { user: null, session: null };
      });
      assert.equal(reads, Number(mode !== "open" && (locked || mode !== "none")));
      const denied = mode !== "open" && (locked || ["user", "admin"].includes(mode));
      assert.equal(decision.status, denied ? 401 : undefined);
      assert.equal(decision.body?.requireLogin, denied && locked ? true : undefined);
    }
  }
  const member = { user: { id: "u", role: "user" } };
  assert.equal((await authorizeRoute("admin", true, () => member)).status, 403);
  assert.equal((await authorizeRoute("user", true, () => member)).auth, member);
  await assert.rejects(authorizeRoute("unknown", false, () => member), /Unknown route/);
});

test("排隊期間管理員降權、登出與備註所有權", () => {
  const auth = { user: { id: "u", role: "admin" }, session: { id: "s" } };
  const db = { users: [{ id: "u", role: "user" }],
    sessions: [{ id: "s", userId: "u", expiresAt: new Date(Date.now() + 60000).toISOString() }] };
  assert.throws(() => requireCurrentMutationAuth(db, auth, { admin: true }), { status: 403 });
  const { user } = requireCurrentMutationAuth(db, auth);
  assert.equal(canManageNote(user, "u"), true);
  assert.equal(canManageNote(user, "other"), false);
  assert.equal(canManageNote(auth.user, "other"), true);
  db.sessions = [];
  assert.throws(() => requireCurrentMutationAuth(db, auth), { status: 401 });
});

test("新裝置只淘汰同帳號最早的 Session，恰好到期就不能再用", async () => {
  let now = 0;
  const db = { users: [{ id: "u" }], sessions: [] };
  const service = createSessionService({ clock: () => now, loadDb: () => db, sessionMaxAgeMs: 1000 });
  const other = service.createSession(db, "other");
  const first = service.createSession(db, "u");
  let last;
  for (let i = 0; i < MAX_SESSIONS_PER_USER; i++) {
    now++;
    last = service.createSession(db, "u");
  }
  assert.ok(db.sessions.includes(other.session));
  assert.ok(!db.sessions.includes(first.session));
  assert.equal(db.sessions.length, MAX_SESSIONS_PER_USER + 1);
  const read = () => service.getAuthContext({ headers: { cookie: "sid=" + last.token } });
  now += 999;
  assert.equal((await read()).user.id, "u");
  now++;
  assert.equal((await read()).user, null);
});

test("清除帳號失敗計數仍保留來源限制，另一實例獨立計算", () => {
  const limits = createLoginLimits();
  for (let i = 0; i < LOGIN_FAIL_LIMIT; i++) limits.recordLoginFailure("u", 100);
  for (let i = 0; i < ADDRESS_FAIL_LIMIT; i++) limits.recordAddressFailure("local", 100);
  assert.equal(limits.isLoginBlocked("u", 101), true);
  limits.clearAccountFailures("u");
  assert.equal(limits.isLoginBlocked("u", 101), false);
  assert.equal(limits.isAddressBlocked("local", 101), true);
  assert.equal(createLoginLimits().isAddressBlocked("local", 101), false);
  assert.equal(limits.isAddressBlocked("local", 101 + LOGIN_FAIL_WINDOW_MS), false);
});

test("登入驗證後、輪到寫入前密碼已重設，拒絕建立 Session", async () => {
  const user = { id: "u", username: "demo", passwordHash: hashPassword("demo-test") };
  const accounts = createAccountService({
    limits: createLoginLimits(),
    loadDb: () => ({ users: [user] }),
    commitDbMutation: (apply) => apply({ users: [{ ...user, passwordHash: hashPassword("reset-test") }] }),
    createSession: () => assert.fail("不可建立 Session"),
  });
  await assert.rejects(accounts.login({ username: "Demo", password: "demo-test" }, "local"), { status: 401 });
});
