"use strict";

/////////////////////////////////////////////////
// Shared helpers
/////////////////////////////////////////////////

const get = id => document.getElementById(id);

const home_view = get("home-view");
const auth_page = get("auth-page");
const pages = document.querySelectorAll(".page");

// information kept while the page is open
let signed_in_student = null;
let communities = [];
let active_community = null;
let joined_only = false;
let feed_view = "following";
let editing_post = null;
let reload_posts = null;

// number of posts the server sends at a time
const PAGE_SIZE = 20;

// community names from the dropdown
const community_names = {};
for (const option of get("post-community").options) {
    community_names[option.value] = option.text;
}

// send a request to the server and return its answer
async function api(path, method = "GET", data) {

    const options = { method };

    if (data instanceof FormData) {
        options.body = data;
    }
    else if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
    }

    let response;
    try {
        response = await fetch("/M01041173" + path, options);
    } catch {
        throw new Error("Could not reach the server. Check your connection and try again.");
    }

    if (response.status === 413) {
        throw new Error("Choose a file smaller than 20 MB.");
    }

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        // the session has ended, so go back to the login page
        if (response.status === 401 && signed_in_student) {
            show_login();
            show_toast("Your session has ended. Log in again.");
        }
        throw new Error(result.error || "Something went wrong. Please try again.");
    }
    return result;
}

// show a short message at the bottom of the page
let toast_timer;
function show_toast(message) {
    const toast = get("toast");
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toast_timer);
    toast_timer = setTimeout(() => toast.hidden = true, 4000);
}

// run an action once, and show any error in the form or as a message
async function run(button, action, form) {

    const error_text = form?.querySelector(".form-error");
    if (error_text) error_text.textContent = "";
    button.disabled = true;

    try {
        await action();
    } catch (error) {
        if (error_text) error_text.textContent = error.message;
        else show_toast(error.message);
    } finally {
        button.disabled = false;
    }
}

// wait until the user stops typing before searching
function debounce(action) {
    let timer;
    return () => {
        clearTimeout(timer);
        timer = setTimeout(action, 300);
    };
}

function empty_message(text) {
    const message = document.createElement("p");
    message.className = "empty";
    message.textContent = text;
    return message;
}

// highlight the selected button in a group of tabs
function select_tab(tabs, selected) {
    for (const button of tabs.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", button === selected);
    }
}

function confirm_delete(question) {
    const popup = get("confirm-popup");
    get("confirm-text").textContent = question;
    popup.returnValue = "no";
    popup.showModal();
    return new Promise(resolve => {
        popup.onclose = () => resolve(popup.returnValue === "yes");
    });
}

/////////////////////////////////////////////////
// Page navigation
/////////////////////////////////////////////////

// the address decides the page, for example #feed or #student/<id>
async function open_page() {

    if (!signed_in_student) return;

    const [name, value] = location.hash.slice(1).split("/");
    const page_id = name === "profile" ? "student" : name;
    const page = [...pages].find(page => page.id === page_id) || get("home");

    for (const item of pages) {
        item.hidden = item !== page;
    }

    // highlight the matching link
    const section = { community: "communities", student: "classmates" }[name] || page.id;
    for (const link of document.querySelectorAll(".nav-links a")) {
        if (link.hash === "#" + section && name !== "profile") link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    }

    close_menus();
    window.scrollTo(0, 0);

    try {
        if (page.id === "home") await load_suggestions();
        if (page.id === "feed") await Promise.all([load_feed(), load_my_communities()]);
        if (page.id === "communities") await load_communities();
        if (page.id === "community") await open_community(value);
        if (page.id === "classmates") await search_users();
        if (page.id === "student") await open_student(name === "profile" ? signed_in_student._id : value);
        if (page.id === "resources") await load_weather();
        if (page.id === "settings") fill_settings();
    } catch (error) {
        show_toast(error.message);
    }
}

window.addEventListener("hashchange", () => {
    // the skip link also changes the hash
    if (location.hash !== "#main") open_page();
});

document.querySelector(".skip-link").onclick = event => {
    event.preventDefault();
    const main = home_view.hidden ? auth_page : get("main");
    main.tabIndex = -1;
    main.focus();
};

// close the header menus when clicking elsewhere or pressing Escape
const menus = document.querySelectorAll(".menu");

function close_menus(except) {
    for (const menu of menus) {
        if (menu !== except) menu.open = false;
    }
}

document.addEventListener("click", event => close_menus(event.target.closest(".menu")));
document.addEventListener("keydown", event => {
    if (event.key === "Escape") close_menus();
});

// light and dark theme
for (const button of document.querySelectorAll(".theme-button")) {
    button.onclick = () => {
        const root = document.documentElement;
        root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
        localStorage.setItem("fl1nk-theme", root.dataset.theme);
    };
}

/////////////////////////////////////////////////
// Login and registration
/////////////////////////////////////////////////

const login_form = get("login-form");
const register_form = get("register-form");
const register_steps = [get("register-step-1"), get("register-step-2")];

// the same profile questions are used for registration and settings
for (const place of document.querySelectorAll(".profile-fields")) {
    place.append(get("profile-fields-template").content.cloneNode(true));
}

function read_profile(form) {
    const fields = new FormData(form);
    return {
        programme: fields.get("programme"),
        year: fields.get("year"),
        campus: fields.get("campus"),
        interests: fields.getAll("interests"),
        about: fields.get("about")
    };
}

// hidden steps are disabled so the browser does not validate them
function show_step(index) {
    register_steps.forEach((step, i) => {
        step.hidden = i !== index;
        for (const field of step.querySelectorAll("input, select, textarea")) {
            field.disabled = i !== index;
        }
    });
}
show_step(0);

function show_form(id) {
    login_form.hidden = id !== "login-form";
    register_form.hidden = id !== "register-form";
    select_tab(get("auth-tabs"), document.querySelector(`[data-form="${id}"]`));
}

for (const button of document.querySelectorAll("[data-form]")) {
    button.onclick = () => show_form(button.dataset.form);
}

// show or hide a password
for (const button of document.querySelectorAll(".eye-icon")) {
    button.onclick = () => {
        const field = button.previousElementSibling;
        const show = field.type === "password";
        field.type = show ? "text" : "password";
        button.classList.toggle("visible", show);
        button.setAttribute("aria-label", show ? "Hide password" : "Show password");
    };
}

function show_login() {
    signed_in_student = null;
    communities = [];
    close_menus();
    for (const popup of document.querySelectorAll("dialog[open]")) popup.close();

    // remove the previous student's information from the page
    for (const id of ["feed-posts", "community-posts", "student-posts", "student-list", "suggested-students", "request-list", "my-card", "my-communities"]) {
        get(id).replaceChildren();
    }
    get("settings-form").reset();
    get("password-form").reset();

    login_form.reset();
    show_form("login-form");
    home_view.hidden = true;
    auth_page.hidden = false;
}

async function show_home() {
    signed_in_student = await api("/profile");
    show_account();
    auth_page.hidden = true;
    home_view.hidden = false;
    load_requests().catch(error => show_toast(error.message));
    await open_page();
}

function show_account() {
    get("profile-username").textContent = signed_in_student.username;
    get("user-picture").src = signed_in_student.profile_image;
    get("composer-photo").src = signed_in_student.profile_image;
    get("create-post-button").textContent = `What do you want to ask, ${signed_in_student.name.split(" ")[0]}?`;

    // show the student's own ID card beside the feed
    const card = create_student_card(signed_in_student);
    const link = document.createElement("a");
    link.className = "button";
    link.href = "#settings";
    link.textContent = "Edit profile";
    card.querySelector(".student-name").href = "#profile";
    card.querySelector(".follow-student").replaceWith(link);
    get("my-card").replaceChildren(card);
}

login_form.onsubmit = event => {
    event.preventDefault();
    run(event.submitter, async () => {
        await api("/login", "POST", Object.fromEntries(new FormData(login_form)));
        await show_home();
    }, login_form);
};

get("logout-button").onclick = event => run(event.target, async () => {
    await api("/login", "DELETE");
    show_login();
    history.replaceState(null, "", "#home");
});

// check the first step before showing the second
function check_first_step() {

    const { password, confirm, phone, dob } = register_form.elements;

    confirm.setCustomValidity(password.value === confirm.value ? "" : "The passwords do not match.");
    phone.setCustomValidity(/^\+9715\d{8}$/.test(phone.value.replace(/\s/g, "")) ? "" : "Enter a UAE mobile number, for example +971501234567.");

    const youngest = new Date();
    youngest.setFullYear(youngest.getFullYear() - 16);
    dob.setCustomValidity(new Date(dob.value) > youngest ? "You must be at least 16 to register." : "");

    if (register_form.reportValidity()) show_step(1);
}

get("register-next").onclick = check_first_step;
get("register-back").onclick = () => show_step(0);

const registration_photo = get("profile-image");
registration_photo.onchange = () => {
    const photo = registration_photo.files[0];
    get("profile-pic").src = photo ? URL.createObjectURL(photo) : "images/default_pic.webp";
};

async function upload_media(file, path) {
    const form_data = new FormData();
    form_data.append("media", file);
    return (await api(path, "POST", form_data)).url;
}

register_form.onsubmit = event => {
    event.preventDefault();

    // pressing Enter in the first step moves to the next one
    if (register_steps[1].hidden) return check_first_step();

    run(event.submitter, async () => {

        const photo = registration_photo.files[0];
        if (!photo) throw new Error("Please choose a profile picture.");

        // fields in the first step are disabled, so read them directly
        const data = { profile: read_profile(register_form) };
        for (const name of ["name", "username", "email", "password", "dob", "phone"]) {
            data[name] = register_form.elements[name].value;
        }

        await api("/register-session", "POST");
        data.profileImageUrl = await upload_media(photo, "/profile-upload");
        await api("/users", "POST", data);

        register_form.reset();
        registration_photo.onchange();
        show_step(0);
        show_form("login-form");
        login_form.elements.email.value = data.email;
        show_toast("Account created. Log in to continue.");
    }, register_form);
};

/////////////////////////////////////////////////
// Settings
/////////////////////////////////////////////////

const settings_form = get("settings-form");
const password_form = get("password-form");

function fill_settings() {
    const fields = settings_form.elements;
    const { profile } = signed_in_student;
    fields.name.value = signed_in_student.name;
    for (const name of ["programme", "year", "campus", "about"]) {
        fields[name].value = profile[name] || "";
    }
    for (const box of fields.interests) {
        box.checked = (profile.interests || []).includes(box.value);
    }
}

settings_form.onsubmit = event => {
    event.preventDefault();
    run(event.submitter, async () => {
        await api("/profile", "PUT", { name: settings_form.elements.name.value, profile: read_profile(settings_form) });
        signed_in_student = await api("/profile");
        show_account();
        show_toast("Profile saved.");
    });
};

password_form.onsubmit = event => {
    event.preventDefault();
    run(event.submitter, async () => {
        const { current, password, confirm } = Object.fromEntries(new FormData(password_form));
        if (password !== confirm) throw new Error("The new passwords do not match.");
        await api("/password", "PUT", { current, password });
        password_form.reset();
        show_toast("Password changed.");
    });
};

/////////////////////////////////////////////////
// Follow requests
/////////////////////////////////////////////////

async function load_requests() {

    const requests = await api("/requests");
    const list = get("request-list");

    list.replaceChildren();
    get("no-requests").hidden = requests.length > 0;
    get("request-count").hidden = requests.length === 0;
    get("request-count").textContent = requests.length;

    for (const student of requests) {

        const card = document.createElement("div");
        const name = document.createElement("a");
        const buttons = document.createElement("div");

        card.className = "request-card";
        buttons.className = "button-row";
        name.textContent = student.name;
        name.href = "#student/" + student._id;

        for (const [text, method] of [["Accept", "POST"], ["Decline", "DELETE"]]) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "button";
            button.textContent = text;
            button.onclick = () => run(button, async () => {
                await api("/requests/" + student._id, method);
                await load_requests();
            });
            buttons.append(button);
        }

        card.append(name, buttons);
        list.append(card);
    }
}

get("notifications").ontoggle = event => {
    if (event.target.open) load_requests().catch(error => show_toast(error.message));
};

/////////////////////////////////////////////////
// Communities
/////////////////////////////////////////////////

// add the member count and buttons to each community card
for (const card of document.querySelectorAll(".community-item")) {

    const bottom = document.createElement("div");
    const count = document.createElement("span");
    const view = document.createElement("a");
    const join = document.createElement("button");

    bottom.className = "community-bottom";
    view.className = "button";
    view.href = "#community/" + card.dataset.code;
    view.textContent = "View";
    join.className = "button join-community";
    join.type = "button";
    bottom.append(count, view, join);
    card.append(bottom);
}

const member_text = count => count + (count === 1 ? " member" : " members");

async function get_communities() {

    const result = await api("/communities");
    communities = [];

    for (const item of result) {

        // match the server's community to its card on the page
        const card = document.querySelector(`.community-item[data-code="${CSS.escape(item.code)}"]`);
        if (!card) continue;

        communities.push({
            ...item,
            card,
            name: card.querySelector("h2").textContent,
            description: card.querySelector("p").textContent,
            category: card.querySelector(".tag").textContent,
            image: card.querySelector("img").src
        });
    }
}

async function load_communities() {

    await get_communities();

    for (const item of communities) {
        item.card.querySelector(".community-bottom span").textContent = member_text(item.memberCount);
        membership_button(item.card.querySelector(".join-community"), item, load_communities);
    }
    display_communities();
}

function membership_button(button, item, refresh) {
    button.textContent = item.joined ? "Leave" : "Join";
    button.setAttribute("aria-label", `${button.textContent} ${item.name}`);
    button.onclick = () => run(button, async () => {
        await api(`/communities/${item.code}/members`, item.joined ? "DELETE" : "POST");
        show_toast(item.joined ? `You left ${item.name}.` : `You joined ${item.name}.`);
        await refresh();
    });
}

// list the joined communities beside the feed
async function load_my_communities() {

    await get_communities();
    const joined = communities.filter(item => item.joined);

    get("my-communities").replaceChildren(...joined.map(item => {
        const link = document.createElement("a");
        const image = document.createElement("img");
        image.src = item.image;
        image.alt = "";
        link.href = "#community/" + item.code;
        link.append(image, item.name);
        return link;
    }));

    if (!joined.length) {
        const link = document.createElement("a");
        link.href = "#communities";
        link.textContent = "Find a community to join";
        get("my-communities").append(link);
    }
}

// show the communities that match the tab and filters
function display_communities() {

    const search = get("community-search").value.toLowerCase().trim();
    const category = get("category-filter").value;
    let shown = 0;

    for (const item of communities) {
        const matches = item.joined === joined_only &&
            (!category || item.category === category) &&
            (item.name + " " + item.description).toLowerCase().includes(search);
        item.card.hidden = !matches;
        if (matches) shown++;
    }

    const message = get("no-communities");
    message.hidden = shown > 0;
    message.textContent = search || category ? "No communities match your search."
        : joined_only ? "You have not joined a community yet. Pick one in Discover."
        : "You have joined every community.";
}

for (const button of get("community-tabs").children) {
    button.onclick = () => {
        joined_only = Boolean(button.dataset.joined);
        select_tab(get("community-tabs"), button);
        display_communities();
    };
}
get("community-search").oninput = display_communities;
get("category-filter").onchange = display_communities;
get("community-form").onsubmit = event => event.preventDefault();

// open the page of one community
async function open_community(code) {

    await get_communities();
    active_community = communities.find(item => item.code === code);

    if (!active_community) {
        location.hash = "communities";
        return;
    }

    get("community-title").textContent = active_community.name;
    get("community-image").src = active_community.image;
    get("community-category").textContent = active_community.category;
    get("community-members").textContent = member_text(active_community.memberCount);
    membership_button(get("membership-button"), active_community, () => open_community(code));

    await load_posts(get("community-posts"), { community: code },
        "No discussions here yet. Start one, or follow classmates to see theirs.");
}

/////////////////////////////////////////////////
// Showing posts
/////////////////////////////////////////////////

let latest_request = 0;

// load posts into a list, with a button for older ones
async function load_posts(list, filters, empty_text) {

    const request = ++latest_request;
    const path = filters.view === "following" && !filters.q ? "/feed?" : "/contents?";
    const refresh = () => load_posts(list, filters, empty_text);

    async function load_page(before) {

        const query = new URLSearchParams();
        for (const [name, value] of Object.entries({ ...filters, before })) {
            if (value) query.set(name, value);
        }

        const posts = await api(path + query);

        // ignore old answers when a newer search has started
        if (request !== latest_request) return;

        if (!before) list.replaceChildren();
        for (const post of posts) list.append(create_post_card(post, refresh));
        if (!before && !posts.length) list.append(empty_message(empty_text));

        if (posts.length === PAGE_SIZE) {
            const more = document.createElement("button");
            more.type = "button";
            more.className = "button load-more";
            more.textContent = "Load older posts";
            more.onclick = () => run(more, async () => {
                await load_page(posts.at(-1)._id);
                more.remove();
            });
            list.append(more);
        }
    }

    reload_posts = refresh;
    await load_page();
}

function load_feed() {
    const empty = {
        following: "Nothing here yet. Follow classmates to see their posts.",
        mine: "You have not posted yet. Create a post to start a discussion.",
        saved: "No saved posts. Use Save on a post to keep it here."
    };
    const search = get("post-search").value.trim();
    const community = get("feed-community").value;

    return load_posts(get("feed-posts"), { view: feed_view, q: search, community },
        search || community ? "No posts match your search." : empty[feed_view]);
}

const update_feed = () => load_feed().catch(error => show_toast(error.message));

function show_feed_tab(button) {
    feed_view = button.dataset.view;
    select_tab(get("feed-tabs"), button);
    update_feed();
}

for (const button of get("feed-tabs").children) {
    button.onclick = () => show_feed_tab(button);
}
get("post-search").oninput = debounce(update_feed);
get("feed-community").onchange = update_feed;

function create_post_card(post, refresh) {

    const card = get("post-template").content.cloneNode(true).firstElementChild;
    const find = selector => card.querySelector(selector);
    const url = "/contents/" + post._id;

    // author, date and community
    const date = new Date(post.createdAt);
    find(".author-name").textContent = post.author?.name || "Former student";
    if (post.author) {
        find(".author-name").href = post.mine ? "#profile" : "#student/" + post.author._id;
        find(".author-handle").textContent = "@" + post.author.username;
        find(".author-photo").src = post.author.profile_image;
    }
    find("time").dateTime = date.toISOString();
    find("time").textContent = date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) + (post.editedAt ? " (edited)" : "");
    find(".tag").textContent = community_names[post.community] || "Community";
    find(".tag").dataset.community = post.community;

    // the question and any photo or video
    find(".post-question").textContent = post.question;
    find(".post-description").textContent = post.description;
    if (post.media) {
        const media = find(post.media.kind === "video" ? ".post-video" : ".post-image");
        media.src = post.media.url;
        media.hidden = false;
    }

    show_like(card, post, url);
    show_save(card, post, url);
    show_comments(card, post, url);

    // the owner can edit or delete the post
    if (post.mine) {
        find(".edit-post").hidden = false;
        find(".delete-post").hidden = false;
        find(".edit-post").onclick = () => open_post_form(post.community, post);
        find(".delete-post").onclick = async event => {
            if (!await confirm_delete("Delete this post and its comments? This cannot be undone.")) return;
            run(event.target, async () => {
                await api(url, "DELETE");
                show_toast("Post deleted.");
                await refresh();
            });
        };
    }
    return card;
}

function show_like(card, post, url) {

    const button = card.querySelector(".like-post");

    function display() {
        button.classList.toggle("active", post.liked);
        button.setAttribute("aria-pressed", post.liked);
        button.querySelector("span").textContent = post.likeCount + (post.likeCount === 1 ? " like" : " likes");
    }

    button.onclick = () => run(button, async () => {
        await api(url + "/likes", post.liked ? "DELETE" : "POST");
        post.likeCount += post.liked ? -1 : 1;
        post.liked = !post.liked;
        display();
    });
    display();
}

function show_save(card, post, url) {

    const button = card.querySelector(".save-post");

    function display() {
        button.classList.toggle("active", post.saved);
        button.querySelector("span").textContent = post.saved ? "Saved" : "Save";
    }

    button.onclick = () => run(button, async () => {
        await api(url + "/saved", post.saved ? "DELETE" : "POST");
        post.saved = !post.saved;
        display();
    });
    display();
}

function show_comments(card, post, url) {

    const box = card.querySelector(".post-comments");
    const toggle = card.querySelector(".show-comments");
    const form = box.querySelector("form");

    function display() {

        const count = post.comments.length;
        const list = box.querySelector("ul");
        toggle.querySelector("span").textContent = count + (count === 1 ? " comment" : " comments");
        list.replaceChildren();

        for (const comment of post.comments) {

            const item = document.createElement("li");
            const text = document.createElement("span");
            const name = document.createElement("strong");
            name.textContent = comment.name + " ";
            text.append(name, comment.text);
            item.append(text);

            if (comment.mine && comment._id) {
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = "Delete";
                button.onclick = () => run(button, async () => {
                    await api(`${url}/comments/${comment._id}`, "DELETE");
                    post.comments = post.comments.filter(other => other !== comment);
                    display();
                });
                item.append(button);
            }
            list.append(item);
        }
    }

    toggle.onclick = () => {
        box.hidden = !box.hidden;
        toggle.setAttribute("aria-expanded", !box.hidden);
    };

    form.onsubmit = event => {
        event.preventDefault();
        run(event.submitter, async () => {
            const comment = await api(url + "/comments", "POST", { text: form.elements.text.value });
            post.comments.push({ ...comment, name: signed_in_student.name, mine: true });
            form.reset();
            display();
        });
    };
    display();
}

/////////////////////////////////////////////////
// Creating and editing posts
/////////////////////////////////////////////////

const post_popup = get("post-popup");
const post_form = get("post-form");
const post_media = get("post-media");

function open_post_form(community, post = null) {

    editing_post = post;
    post_form.reset();
    show_preview();
    post_form.querySelector(".form-error").textContent = "";

    get("form-title").textContent = post ? "Edit your post" : "Create a post";
    get("save-post").textContent = post ? "Save changes" : "Publish";
    get("post-media-field").hidden = Boolean(post);

    post_form.elements.community.value = community || "all";
    if (post) {
        post_form.elements.question.value = post.question;
        post_form.elements.description.value = post.description;
    }
    post_popup.showModal();
}

get("create-post-button").onclick = () => open_post_form(get("feed-community").value);
get("discussion-button").onclick = () => open_post_form(active_community.code);
get("cancel-post").onclick = () => post_popup.close();

// preview the chosen photo or video
function show_preview() {
    const file = post_media.files[0];
    const image = get("post-preview");
    const video = get("video-preview");
    video.pause();
    image.hidden = !file?.type.startsWith("image/");
    video.hidden = !file?.type.startsWith("video/");
    if (!image.hidden) image.src = URL.createObjectURL(file);
    if (!video.hidden) video.src = URL.createObjectURL(file);
}
post_media.onchange = show_preview;

post_form.onsubmit = event => {
    event.preventDefault();
    run(event.submitter, async () => {

        const { community, question, description } = post_form.elements;
        const data = { community: community.value, question: question.value, description: description.value };

        if (editing_post) {
            await api("/contents/" + editing_post._id, "PUT", data);
            show_toast("Changes saved.");
        }
        else {
            const file = post_media.files[0];
            if (file) data.mediaUrl = await upload_media(file, "/upload");
            await api("/contents", "POST", data);
            show_toast("Post published.");
        }
        post_popup.close();

        // show a new feed post under Your posts
        if (!editing_post && !get("feed").hidden) {
            show_feed_tab(document.querySelector('[data-view="mine"]'));
        }
        else {
            await reload_posts();
        }
    }, post_form);
};

get("improve-grammar").onclick = event => run(event.target, async () => {
    const field = post_form.elements.description;
    if (!field.value.trim()) throw new Error("Write a description first.");
    field.value = (await api("/grammar", "POST", { description: field.value })).grammar;
}, post_form);

/////////////////////////////////////////////////
// Classmates and profiles
/////////////////////////////////////////////////

const classmate_filters = get("classmate-filters");
let latest_search = 0;

async function search_users() {

    const search = ++latest_search;
    const students = await api("/users?" + new URLSearchParams(new FormData(classmate_filters)));
    if (search !== latest_search) return;

    get("students-count").textContent = students.length + (students.length === 1 ? " student" : " students");
    show_students(get("student-list"), students, "No classmates match these filters.");
}

const update_students = () => search_users().catch(error => show_toast(error.message));
classmate_filters.oninput = debounce(update_students);
classmate_filters.onsubmit = event => event.preventDefault();
classmate_filters.onreset = () => setTimeout(update_students);

// suggest classmates, starting with the same programme and shared interests
async function load_suggestions() {

    const mine = signed_in_student.profile;
    const score = ({ profile }) => (profile.programme === mine.programme ? 3 : 0) +
        (profile.interests || []).filter(interest => (mine.interests || []).includes(interest)).length;

    const students = (await api("/users"))
        .filter(student => !student.following && !student.requested)
        .sort((a, b) => score(b) - score(a))
        .slice(0, 3);

    show_students(get("suggested-students"), students, "You are connected with everyone here. New students will show up as they join.");
}

function show_students(list, students, empty_text) {
    list.replaceChildren(...students.map(create_student_card));
    if (!students.length) list.append(empty_message(empty_text));
}

const course_text = profile => `${profile.programme}, ${profile.year}, ${profile.campus}`;

function show_interests(place, interests) {
    place.replaceChildren(...(interests || []).map(interest => {
        const tag = document.createElement("span");
        tag.textContent = interest;
        return tag;
    }));
}

function create_student_card(student) {

    const card = get("student-template").content.cloneNode(true).firstElementChild;
    const find = selector => card.querySelector(selector);

    find("img").src = student.profile_image;
    find(".student-name").textContent = student.name;
    find(".student-name").href = "#student/" + student._id;
    find(".student-handle").textContent = "@" + student.username;
    find(".student-programme").textContent = student.profile.programme;
    find(".student-year").textContent = student.profile.year;
    find(".student-campus").textContent = student.profile.campus.replace(" Campus", "");
    card.dataset.programme = student.profile.programme;
    find(".student-bio").textContent = student.profile.about;
    show_interests(find(".interests"), student.profile.interests);
    follow_button(find(".follow-student"), student);
    return card;
}

function follow_button(button, student, refresh) {

    function display() {
        button.textContent = student.following ? "Unfollow" : student.requested ? "Cancel request" : "Follow";
        button.setAttribute("aria-label", `${button.textContent}: ${student.name}`);
        button.classList.toggle("followed", student.following || student.requested);
    }

    button.onclick = () => run(button, async () => {
        const connected = student.following || student.requested;
        await api("/follow/" + student._id, connected ? "DELETE" : "POST");
        show_toast(connected ? `You no longer follow ${student.name}.` : `Follow request sent to ${student.name}.`);
        student.following = false;
        student.requested = !connected;
        display();
        if (refresh) await refresh();
    });
    display();
}

async function open_student(id) {

    const mine = id === signed_in_student._id;
    const student = mine ? signed_in_student : await api("/users/" + encodeURIComponent(id));

    get("stu-profile-pic").src = student.profile_image;
    get("stu-profile-pic").parentElement.dataset.programme = student.profile.programme;
    get("stu-profile-name").textContent = student.name;
    get("stu-profile-username").textContent = "@" + student.username;
    get("stu-profile-course").textContent = course_text(student.profile);
    get("student-bio").textContent = student.profile.about;
    show_interests(get("student-interests"), student.profile.interests);

    get("edit-profile").hidden = !mine;
    get("follow-profile").hidden = mine;
    if (!mine) follow_button(get("follow-profile"), student, () => open_student(id));

    await load_posts(get("student-posts"), mine ? { view: "mine" } : { view: "student", studentId: id },
        mine ? "You have not posted yet."
            : student.following ? `${student.name} has not posted yet.`
            : `Follow ${student.name} to see their posts.`);
}

/////////////////////////////////////////////////
// Campus resources
/////////////////////////////////////////////////

// weather codes from Open-Meteo, with the highest code for each description
const weather_names = [[0, "Clear sky"], [3, "Cloudy"], [48, "Foggy"], [67, "Rainy"], [77, "Snow"], [82, "Rain showers"], [86, "Snow showers"], [99, "Thunderstorm"]];

async function load_weather() {
    try {
        const weather = await api("/weather");
        get("weather-temperature").textContent = Math.round(weather.temperature) + "°C";
        get("weather-status").textContent = weather_names.find(([code]) => weather.code <= code)?.[1] || "";
    } catch (error) {
        get("weather-temperature").textContent = "";
        get("weather-status").textContent = error.message;
    }
}

async function search_books() {

    const status = get("book-status");
    const results = get("book-results");
    status.textContent = "Searching…";
    results.replaceChildren();

    try {
        const books = await api("/books?q=" + encodeURIComponent(get("book-search").value.trim()));
        status.textContent = books.length ? "" : "No books found. Try a broader topic.";

        for (const book of books) {
            const item = document.createElement("li");
            const title = document.createElement("strong");
            title.textContent = book.title;
            item.append(title, (book.author_name || ["Unknown author"]).join(", "));
            results.append(item);
        }
    } catch (error) {
        status.textContent = error.message;
    }
}

get("book-form").onsubmit = event => {
    event.preventDefault();
    run(event.submitter, search_books);
};

get("recommend-books").onclick = event => run(event.target, async () => {
    get("book-search").value = (await api("/recommend-books")).topic;
    await search_books();
});

/////////////////////////////////////////////////
// Start: check if the student is already logged in
/////////////////////////////////////////////////

(async () => {
    try {
        if ((await api("/login")).login) return await show_home();
    } catch (error) {
        show_toast(error.message);
    }
    show_login();
})();
