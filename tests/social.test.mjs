import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start_server } from './helpers.mjs';

let server;
let number = 0;
before(async () => { server = await start_server(); });
after(() => server.stop());

// create two logged in students
async function pair() {
    const [a, b] = [server.client(), server.client()];
    number++;
    await a.join("first" + number);
    await b.join("second" + number);
    return [a, b];
}

const post = (client, changes = {}) => client.post("/contents", { community: "ai", question: "Question?", description: "Text", ...changes });

test("posts stay private until a follow request is accepted", async () => {
    const [a, b] = await pair();
    const { _id } = (await post(b)).body;

    // none of the routes may reveal or change the post
    for (const path of ["/contents", "/feed", "/contents?view=student&studentId=" + b.id, "/contents?community=ai"]) {
        assert.deepEqual((await a.get(path)).body, [], path);
    }
    for (const action of ["likes", "saved"]) {
        assert.equal((await a.post(`/contents/${_id}/${action}`)).status, 404);
    }
    assert.equal((await a.post(`/contents/${_id}/comments`, { text: "Hi" })).status, 404);

    await a.post("/follow/" + b.id);
    assert.deepEqual((await a.get("/feed")).body, []);
    assert.equal((await b.get("/requests")).body[0]._id, a.id);
    assert.equal((await b.post("/requests/" + a.id)).status, 200);
    assert.equal((await a.get("/feed")).body[0]._id, _id);

    await a.delete("/follow/" + b.id);
    assert.deepEqual((await a.get("/feed")).body, []);
});

test("a declined request does not give access", async () => {
    const [a, b] = await pair();
    await post(b);
    await a.post("/follow/" + b.id);
    assert.equal((await b.delete("/requests/" + a.id)).status, 200);
    assert.deepEqual((await b.get("/requests")).body, []);
    assert.deepEqual((await a.get("/feed")).body, []);
    assert.equal((await b.post("/requests/" + a.id)).status, 404);
});

test("authors see their own discussion in the community", async () => {
    const [a] = await pair();
    await post(a, { community: "cs" });
    const posts = (await a.get("/contents?community=cs")).body;
    assert.equal(posts.length, 1);
    assert.equal(posts[0].mine, true);
});

test("likes, saved posts and comments", async () => {
    const [a, b] = await pair();
    const { _id } = (await post(a)).body;
    await a.post(`/contents/${_id}/likes`);
    await a.post(`/contents/${_id}/likes`);
    await a.post(`/contents/${_id}/saved`);
    const comment = (await a.post(`/contents/${_id}/comments`, { text: " Nice " })).body;

    let [saved] = (await a.get("/contents?view=saved")).body;
    assert.equal(saved.likeCount, 1);
    assert.equal(saved.liked, true);
    assert.equal(saved.comments[0].text, "Nice");
    assert.equal(saved.comments[0].name, "Test Student");

    assert.equal((await b.delete(`/contents/${_id}/comments/${comment._id}`)).status, 404);
    assert.equal((await a.delete(`/contents/${_id}/comments/${comment._id}`)).status, 200);
    await a.delete(`/contents/${_id}/saved`);
    assert.deepEqual((await a.get("/contents?view=saved")).body, []);
    [saved] = (await a.get("/contents")).body;
    assert.equal(saved.comments.length, 0);
});

test("only the owner can edit or delete a post", async () => {
    const [a, b] = await pair();
    const { _id } = (await post(a)).body;
    const changes = { community: "mcs", question: "Edited", description: "" };
    assert.equal((await b.put("/contents/" + _id, changes)).status, 404);
    assert.equal((await b.delete("/contents/" + _id)).status, 404);
    assert.equal((await a.put("/contents/" + _id, changes)).status, 200);
    assert.equal((await a.get("/contents")).body[0].question, "Edited");
    assert.equal((await a.delete("/contents/" + _id)).status, 200);
    assert.deepEqual((await a.get("/contents")).body, []);
});

test("long lists are split into pages, and search treats symbols as text", async () => {
    const [a] = await pair();
    for (let i = 0; i < 22; i++) await post(a, { question: "Item (" + i + ")" });
    const first = (await a.get("/contents")).body;
    assert.equal(first.length, 20);
    const second = (await a.get("/contents?before=" + first.at(-1)._id)).body;
    assert.equal(second.length, 2);
    assert.equal((await a.get("/contents?q=" + encodeURIComponent("(21)"))).body.length, 1);
    assert.equal((await a.get("/contents?q=.*")).body.length, 0);
});

test("uploads are checked, private and deleted with the post", async () => {
    const [a, b] = await pair();
    assert.equal((await a.upload("/upload", Buffer.from("<script>alert(1)</script>"), "image/png")).status, 415);

    const { url } = (await a.upload("/upload")).body;
    assert.equal((await post(b, { mediaUrl: url })).status, 400);
    const { _id } = (await post(a, { mediaUrl: url })).body;

    const path = url.replace("/M01041173", "");
    assert.equal((await a.get(path)).status, 200);
    assert.equal((await server.client().get(path)).status, 401);
    await a.delete("/contents/" + _id);
    assert.equal((await a.get(path)).status, 404);
});

test("a new database has communities to join", async () => {
    const [a] = await pair();
    assert.equal((await a.get("/communities")).body.length, 4);
    assert.equal((await a.post("/communities/ai/members")).status, 200);
    assert.equal((await a.get("/communities")).body.find(item => item.code === "ai").joined, true);
    assert.equal((await a.delete("/communities/ai/members")).status, 200);
    assert.equal((await a.post("/communities/nope/members")).status, 404);
});

test("bad input gives a clear 4xx error", async () => {
    const [a] = await pair();
    assert.equal((await a.get("/users/not-an-id")).status, 400);
    assert.equal((await a.post("/contents", { community: "ai", question: "No description" })).status, 201);
    assert.equal((await a.post("/contents", { community: "ai", question: " " })).status, 400);
    assert.equal((await a.post("/contents", { community: "nope", question: "Q" })).status, 400);
    assert.equal((await a.get("/contents?view=student")).status, 400);
    assert.equal((await a.post("/follow/" + a.id)).status, 400);
    assert.equal((await a.post("/grammar", { description: "helo" })).status, 503);
    assert.equal((await a.request("POST", "/contents", undefined, { "Content-Type": "application/json" })).status, 400);
    assert.equal((await a.get("/nothing-here")).status, 404);
});
