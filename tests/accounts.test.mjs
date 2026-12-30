import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start_server, student } from './helpers.mjs';

let server;
before(async () => { server = await start_server(); });
after(() => server.stop());

test("passwords are hashed and never returned", async () => {
    const client = server.client();
    await client.join("hashed");
    const saved = await server.db.find_login_users("hashed@example.com");
    assert.match(saved.password, /^scrypt\$/);
    for (const path of ["/profile", "/users"]) {
        assert.doesNotMatch(JSON.stringify((await client.get(path)).body), /scrypt|password|phone|user_dob/);
    }
});

test("an old plain text password still works and is then hashed", async () => {
    await server.db.add_user({ ...student("oldone"), profile_image: "" });
    const login = await server.client().post("/login", { email: "oldone@example.com", password: "Passw0rdOk" });
    assert.equal(login.status, 200);
    assert.match((await server.db.find_login_users("oldone@example.com")).password, /^scrypt\$/);
});

test("the migration hashes every plain text password once", async () => {
    await server.db.add_user({ ...student("oldtwo"), profile_image: "" });
    assert.equal(await server.db.migrate_passwords(), 1);
    assert.equal(await server.db.migrate_passwords(), 0);
    assert.equal((await server.client().post("/login", { email: "oldtwo@example.com", password: "Passw0rdOk" })).status, 200);
});

test("wrong details are refused", async () => {
    const client = server.client();
    await client.join("wrongpass");
    const other = server.client();
    assert.equal((await other.post("/login", { email: "wrongpass@example.com", password: "nope" })).status, 401);
    assert.equal((await other.post("/login", { email: "nobody@example.com", password: "nope" })).status, 401);
    assert.equal((await other.post("/login", { email: { $ne: null }, password: { $ne: null } })).status, 400);
    assert.equal((await other.get("/profile")).status, 401);
});

test("logging in changes the session id, and logging out ends it", async () => {
    const client = server.client();
    await client.post("/register-session");
    const old_cookie = client.cookie;
    await client.join("sessions");
    assert.notEqual(client.cookie, old_cookie);
    const cookie = client.cookie;
    await client.delete("/login");
    client.cookie = cookie;
    assert.equal((await client.get("/profile")).status, 401);
});

test("registration is validated on the server", async () => {
    const bad = {
        email: "not-an-email", password: "short", phone: "123", dob: "2004-02-31", username: "a b", name: "<b>",
        profile: { programme: "Magic" }
    };
    for (const [field, value] of Object.entries(bad)) {
        const result = await server.client().register(student("invalid", { [field]: value }));
        assert.equal(result.status, 400, field);
    }
    assert.equal((await server.client().post("/users", student("nophoto"))).status, 400);
});

test("duplicate accounts are refused", async () => {
    assert.equal((await server.client().register(student("twice"))).status, 201);
    assert.equal((await server.client().register(student("twice"))).status, 409);
});

test("a student can edit their profile and change their password", async () => {
    const client = server.client();
    await client.join("editor");
    const { profile } = student("editor");
    assert.equal((await client.put("/profile", { name: "New Name", profile: { ...profile, about: "Updated" } })).status, 200);
    const saved = (await client.get("/profile")).body;
    assert.equal(saved.name, "New Name");
    assert.equal(saved.profile.about, "Updated");

    assert.equal((await client.put("/password", { current: "wrong", password: "NewPassw0rd" })).status, 403);
    assert.equal((await client.put("/password", { current: "Passw0rdOk", password: "NewPassw0rd" })).status, 200);
    assert.equal((await server.client().post("/login", { email: "editor@example.com", password: "NewPassw0rd" })).status, 200);
});

test("requests from other websites are refused", async () => {
    const result = await server.client().request("POST", "/login", { email: "a@b.co", password: "x" }, { "Sec-Fetch-Site": "cross-site" });
    assert.equal(result.status, 403);
});

test("repeated failed logins are blocked", async () => {
    const limited = await start_server({ login: 3 });
    try {
        const client = limited.client();
        const codes = [];
        for (let i = 0; i < 4; i++) codes.push((await client.post("/login", { email: "x@example.com", password: "x" })).status);
        assert.deepEqual(codes, [401, 401, 401, 429]);
    } finally {
        await limited.stop();
    }
});

test("security headers are set", async () => {
    const { headers } = await server.client().get("/");
    assert.match(headers.get("content-security-policy"), /script-src 'self'/);
    assert.equal(headers.get("x-powered-by"), null);
});
