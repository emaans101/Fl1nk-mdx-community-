"use strict";

// Only used by the GitHub Pages demo, which has no server or database.
// It answers the same requests as the real server and keeps the data in this browser.
(() => {

    const KEY = "fl1nk-demo";
    const real_fetch = window.fetch.bind(window);
    const PAGE_SIZE = 20;

    let counter = Date.now();
    const new_id = () => (++counter).toString(16).padStart(24, "0");
    const hours_ago = hours => new Date(Date.now() - hours * 3600000).toISOString();

    // a coloured picture with the student's initials
    function avatar(name, colour) {
        const initials = name.split(" ").map(word => word[0]).join("").slice(0, 2);
        return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${colour}"/><text x="50" y="64" font-family="Arial" font-weight="bold" font-size="38" text-anchor="middle" fill="#11143e">${initials}</text></svg>`);
    }

    // invented students and posts
    function first_data() {

        const person = (_id, name, username, colour, programme, year, campus, interests, about, following = []) => ({
            _id, name, username, email: username + "@example.com", profile_image: avatar(name, colour),
            profile: { programme, year, campus, interests, about }, following, requested: [], saved: []
        });
        const id = number => String(number).padStart(24, "0");
        const post = (number, userId, community, hours, question, description, likes = [], comments = []) => ({
            _id: id(100 + number), userId: id(userId), community, question, description, createdAt: hours_ago(hours),
            likes: likes.map(id), comments: comments.map(([user, text], i) => ({ _id: id(number * 1000 + i), userId: id(user), text, createdAt: hours_ago(hours - 1) }))
        });

        const users = [
            person(id(1), "Demo Student", "demo", "#bfeaff", "AI and Data Science", "Year 2", "Dubai Campus", ["Web Development", "Book Reading"], "Trying out FL1NK.", [id(2), id(3)]),
            person(id(2), "Layla Haddad", "layla_h", "#ffd52e", "AI and Data Science", "Year 2", "Dubai Campus", ["Robotics", "Web Development"], "Building a line-following robot. Ask me about sensors."),
            person(id(3), "Tom Okafor", "tom_ok", "#ffd0de", "Business Management", "Year 3", "Dubai Campus", ["Sport", "Events"], "Five-a-side every Tuesday evening."),
            person(id(4), "Priya Nair", "priya_n", "#dccdfb", "AI and Data Science", "Year 3", "UK Campus", ["Book Reading", "Web Development"], "Final year project: reading recommendations."),
            person(id(5), "Omar Aziz", "omar_az", "#b8f0cf", "IFP in Computer Science", "IFP", "Dubai Campus", ["Design", "Content Writing"], "New here and learning JavaScript."),
            person(id(6), "Chloe Martin", "chloe_m", "#ffcf9e", "Business Management", "Year 1", "Mauritius Campus", ["Events", "Design"], "Looking for people to plan a start-up night with.")
        ];
        users[4].requested = [id(1)];

        return {
            session: null,
            users,
            communities: { ai: [id(1), id(2), id(4)], cs: [id(2), id(5)], mcs: [id(4), id(6)], sports: [id(3)] },
            posts: [
                post(1, 2, "ai", 3, "How do you pick a learning rate?", "Mine either learns nothing or jumps around. Is there a sensible place to start?", [1, 3], [[1, "I start at 0.001 and adjust from there."]]),
                post(2, 3, "sports", 9, "Anyone free for football on Tuesday?", "We need two more players. All levels welcome.", [2]),
                post(3, 1, "cs", 26, "What helped you understand promises?", "I can use async and await, but I would like to know what happens underneath.", [2], [[2, "Writing a tiny version of Promise myself made it click."]]),
                post(4, 2, "cs", 50, "Which Git habits saved you in group work?", "We keep getting merge conflicts the night before a deadline.", [1, 3])
            ]
        };
    }

    let data;
    try { data = JSON.parse(localStorage.getItem(KEY)); } catch { /* start again below */ }
    data ||= first_data();

    let uploaded = {};

    function save() {
        try {
            localStorage.setItem(KEY, JSON.stringify(data));
        } catch {
            throw [507, "This browser's demo storage is full. Use Reset demo to start again."];
        }
    }

    const read_file = file => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject([400, "This file could not be read."]);
        reader.readAsDataURL(file);
    });

    // returns the answer, or throws [status, message]
    async function answer(method, path, query, body) {

        const [name, id, action, comment_id] = path.split("/").slice(1);
        const me = data.users.find(user => user._id === data.session);
        const add = method === "POST";
        const toggle = (list, value) => [...list.filter(item => item !== value), ...(add ? [value] : [])];
        const public_user = ({ _id, name, username, profile_image, profile }) => ({ _id, name, username, profile_image, profile });
        const student_info = user => ({ ...public_user(user), following: me.following.includes(user._id), requested: me.requested.includes(user._id) });

        if (name === "login") {
            if (method === "POST") {
                const user = data.users.find(user => user.email === body.email.trim().toLowerCase());
                if (!user) throw [401, "No demo account uses this email. Try demo@example.com, or register."];
                data.session = user._id;
            }
            if (method === "DELETE") data.session = null;
            return { login: Boolean(data.session) };
        }
        if (name === "register-session") return {};
        if (name === "upload" || name === "profile-upload") {
            const file = body.get("media");
            if (!/^(image\/(png|jpeg|webp)|video\/(mp4|webm))$/.test(file.type)) throw [415, "Use a JPG, PNG or WebP image, or an MP4 or WebM video."];
            if (file.size > 1024 * 1024) throw [400, "The demo keeps files in this browser, so choose one smaller than 1 MB."];
            const url = await read_file(file);
            uploaded = { url, kind: file.type.split("/")[0] };
            return { url };
        }
        if (name === "users" && add) {
            const email = body.email.trim().toLowerCase();
            if (data.users.some(user => user.email === email || user.username === body.username)) throw [409, "Email or username already exists."];
            // the password, phone number and date of birth are not kept in the demo
            data.users.push({ _id: new_id(), name: body.name, username: body.username, email, profile_image: body.profileImageUrl, profile: body.profile, following: [], requested: [], saved: [] });
            return { registration: true };
        }

        if (!me) throw [401, "Please login before continuing."];

        if (name === "profile") {
            if (method === "PUT") Object.assign(me, { name: body.name, profile: body.profile });
            return public_user(me);
        }
        if (name === "password") throw [400, "The demo has no passwords to change."];
        if (name === "communities") {
            if (action) data.communities[id] = toggle(data.communities[id], me._id);
            return Object.entries(data.communities).map(([code, members]) => ({ code, memberCount: members.length, joined: members.includes(me._id) }));
        }
        if (name === "users") {
            if (id) {
                const user = data.users.find(user => user._id === id);
                if (!user) throw [404, "Student not found."];
                return student_info(user);
            }
            const search = (query.get("q") || "").toLowerCase().trim().replace(/^@/, "");
            const years = query.getAll("year");
            const programme = query.get("programme");
            return data.users.filter(user => user !== me &&
                (user.name + "\n" + user.username).toLowerCase().includes(search) &&
                (!years.length || years.includes(user.profile.year)) &&
                (!programme || user.profile.programme === programme)
            ).sort((a, b) => a.name.localeCompare(b.name)).map(student_info);
        }
        if (name === "follow") {
            if (!add) me.following = me.following.filter(item => item !== id);
            me.requested = toggle(me.requested, id);
            return {};
        }
        if (name === "requests") {
            if (!id) return data.users.filter(user => user.requested.includes(me._id)).map(public_user);
            const user = data.users.find(user => user._id === id);
            user.requested = user.requested.filter(item => item !== me._id);
            if (add) user.following.push(me._id);
            return {};
        }
        if (name === "feed" || (name === "contents" && method === "GET")) return list_posts(me, name === "feed" ? "following" : query.get("view"), query);

        if (name === "contents") {
            if (!id) {
                const post = { _id: new_id(), userId: me._id, community: body.community, question: body.question.trim(), description: body.description.trim(), createdAt: hours_ago(0), likes: [], comments: [] };
                if (body.mediaUrl) post.media = uploaded;
                data.posts.push(post);
                return post;
            }
            const post = data.posts.find(post => post._id === id);
            if (!post) throw [404, "Not found."];

            if (action === "likes") post.likes = toggle(post.likes, me._id);
            else if (action === "saved") me.saved = toggle(me.saved, id);
            else if (action === "comments" && add) {
                const comment = { _id: new_id(), userId: me._id, text: body.text.trim(), createdAt: hours_ago(0) };
                post.comments.push(comment);
                return comment;
            }
            else if (action === "comments") post.comments = post.comments.filter(comment => comment._id !== comment_id);
            else if (method === "PUT") Object.assign(post, { community: body.community, question: body.question.trim(), description: body.description.trim(), editedAt: hours_ago(0) });
            else if (method === "DELETE") data.posts = data.posts.filter(other => other !== post);
            return {};
        }
        if (name === "grammar" || name === "recommend-books") throw [503, "AI features need the full version of FL1NK, which has a server."];
        throw [404, "Not found."];
    }

    function list_posts(me, view, query) {

        const visible = view === "following" ? me.following : view === "mine" ? [me._id] : [me._id, ...me.following];
        const search = (query.get("q") || "").toLowerCase();
        const community = query.get("community");
        const before = query.get("before");
        const find_user = id => data.users.find(user => user._id === id);

        const posts = data.posts.filter(post => visible.includes(post.userId) &&
            (view !== "student" || post.userId === query.get("studentId")) &&
            (view !== "saved" || me.saved.includes(post._id)) &&
            (!community || post.community === community) &&
            (post.question + "\n" + post.description).toLowerCase().includes(search)
        ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const start = before ? posts.findIndex(post => post._id === before) + 1 : 0;

        return posts.slice(start, start + PAGE_SIZE).map(({ likes, comments, ...post }) => ({
            ...post,
            author: find_user(post.userId),
            mine: post.userId === me._id,
            likeCount: likes.length,
            liked: likes.includes(me._id),
            saved: me.saved.includes(post._id),
            comments: comments.map(comment => ({ ...comment, name: find_user(comment.userId).name, mine: comment.userId === me._id }))
        }));
    }

    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

    window.fetch = async (url, options = {}) => {

        const address = new URL(url, location.href);
        if (!address.pathname.startsWith("/M01041173")) return real_fetch(url, options);
        const path = address.pathname.replace("/M01041173", "");

        try {
            // these two services are public, so the demo can use them directly
            if (path === "/weather") {
                const result = await (await real_fetch("https://api.open-meteo.com/v1/forecast?latitude=25.2048&longitude=55.2708&current=temperature_2m,weather_code")).json();
                return reply(200, { temperature: result.current.temperature_2m, code: result.current.weather_code });
            }
            if (path === "/books") {
                const result = await (await real_fetch("https://openlibrary.org/search.json?q=" + encodeURIComponent(address.searchParams.get("q")) + "&fields=title,author_name&limit=5")).json();
                return reply(200, result.docs);
            }

            const body = typeof options.body === "string" ? JSON.parse(options.body) : options.body;
            const result = await answer(options.method || "GET", path, address.searchParams, body);
            const text = JSON.stringify(result);
            save();
            return reply(200, JSON.parse(text));
        } catch (error) {
            if (Array.isArray(error)) return reply(error[0], { error: error[1] });
            console.error(error);
            return reply(502, { error: "This service is not available right now. Please try again later." });
        }
    };

    // make it clear that this is a demo, and fill in the demo login
    document.addEventListener("DOMContentLoaded", () => {
        document.getElementById("demo-reset").onclick = () => {
            localStorage.removeItem(KEY);
            // replaceState does not open a page, which would save the old data again
            history.replaceState(null, "", location.pathname);
            location.reload();
        };
        const fill = () => {
            const { email, password } = document.getElementById("login-form").elements;
            email.value ||= "demo@example.com";
            password.value ||= "demo";
        };
        fill();
        document.getElementById("login-form").addEventListener("reset", () => setTimeout(fill));
    });
})();
