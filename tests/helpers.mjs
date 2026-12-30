import { MemoryStore } from 'express-session';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { create_app } from '../src/app.mjs';
import { Database } from '../src/database.mjs';

// smallest valid PNG header is enough for the file type check
export const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

export async function start_server(limits = { login: 1000, register: 1000, ai: 1000, general: 100000 }) {

    const mongo = await MongoMemoryServer.create();
    const db = new Database("fl1nk_test", mongo.getUri());
    await db.connect();

    const uploadDir = await mkdtemp(path.join(tmpdir(), "fl1nk-"));
    const config = { production: false, sessionSecret: "test secret", groqKey: "", uploadDir, trustProxy: 0 };
    const app = await create_app({ db, config, store: new MemoryStore(), limits });
    const server = app.listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    const url = `http://localhost:${server.address().port}`;

    return {
        db, url,
        client: () => new Client(url),
        async stop() {
            server.closeAllConnections();
            await new Promise(resolve => server.close(resolve));
            await db.close();
            await mongo.stop();
            await rm(uploadDir, { recursive: true, force: true });
        }
    };
}

export function student(username, changes = {}) {
    return {
        name: "Test Student", username, email: `${username}@example.com`, password: "Passw0rdOk",
        dob: "2004-05-06", phone: "+971501234567",
        profile: { programme: "AI and Data Science", year: "Year 2", campus: "Dubai Campus", interests: ["Sport"], about: "Hi" },
        ...changes
    };
}

// a small browser that remembers its session cookie
class Client {

    constructor(url) {
        this.url = url;
        this.cookie = "";
    }

    async request(method, path, data, headers = {}) {
        const form = data instanceof FormData;
        const response = await fetch(this.url + "/M01041173" + path, {
            method,
            headers: { cookie: this.cookie, ...(data && !form ? { "Content-Type": "application/json" } : {}), ...headers },
            body: form ? data : data && JSON.stringify(data)
        });
        const cookie = response.headers.get("set-cookie");
        if (cookie) this.cookie = cookie.split(";")[0];
        const text = await response.text();
        let body = text;
        try { body = JSON.parse(text); } catch { /* not JSON */ }
        return { status: response.status, body, headers: response.headers };
    }

    get(path) { return this.request("GET", path); }
    post(path, data) { return this.request("POST", path, data); }
    put(path, data) { return this.request("PUT", path, data); }
    delete(path) { return this.request("DELETE", path); }

    upload(path, bytes = PNG, type = "image/png") {
        const form = new FormData();
        form.append("media", new Blob([bytes], { type }), "file");
        return this.post(path, form);
    }

    async register(details) {
        await this.post("/register-session");
        const { body } = await this.upload("/profile-upload");
        return await this.post("/users", { ...details, profileImageUrl: body.url });
    }

    // register, log in and return the student's id
    async join(username) {
        const details = student(username);
        await this.register(details);
        await this.post("/login", { email: details.email, password: details.password });
        this.id = (await this.get("/profile")).body._id;
        return this.id;
    }
}
