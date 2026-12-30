import { MongoClient, ServerApiVersion, ObjectId } from 'mongodb';
import { COMMUNITIES } from './validation.mjs';
import { hash_password, is_hashed } from './passwords.mjs';

export const PAGE_SIZE = 20;

export class Database {

    // MongoDB database and client
    #database;
    #client;

    constructor(databaseName, connectionURI) {

        this.#client = new MongoClient(connectionURI, {
            serverApi: { version: ServerApiVersion.v1, strict: false, deprecationErrors: true }
        });
        this.#database = this.#client.db(databaseName);
    }

    get client() { return this.#client; }
    get users() { return this.#database.collection("users"); }
    get posts() { return this.#database.collection("posts"); }
    get communities() { return this.#database.collection("communities"); }

    async connect() {

        await this.#client.connect();

        // prevent duplicate accounts and keep the common searches fast
        await this.users.createIndex({ email: 1 }, { unique: true });
        await this.users.createIndex({ username: 1 }, { unique: true });
        await this.users.createIndex({ requested: 1 });
        await this.posts.createIndex({ userId: 1, _id: -1 });

        // create any missing communities so a new database works straight away
        for (const code of COMMUNITIES) {
            await this.communities.updateOne({ code }, { $setOnInsert: { code, members: [] } }, { upsert: true });
        }
    }

    async ping() { await this.#database.command({ ping: 1 }); }
    async close() { await this.#client.close(); }

    ///////////////////////////
    // Users
    ///////////////////////////

    async find_login_users(email) {
        return await this.users.findOne({ email });
    }

    async get_user(userId) {
        return await this.users.findOne({ _id: new ObjectId(userId) });
    }

    async add_user(new_user) {
        const result = await this.users.insertOne(new_user);
        return result.insertedId;
    }

    async set_password(userId, password) {
        await this.users.updateOne({ _id: new ObjectId(userId) }, { $set: { password: await hash_password(password) } });
    }

    // hash the passwords of accounts created before hashing was added
    async migrate_passwords() {

        let count = 0;
        for await (const user of this.users.find({}, { projection: { password: 1 } })) {
            if (typeof user.password === "string" && !is_hashed(user.password)) {
                await this.set_password(user._id, user.password);
                count++;
            }
        }
        return count;
    }

    async get_profile_info(userId) {
        const user = await this.get_user(userId);
        if (!user) return null;
        return {
            _id: user._id, name: user.name, username: user.username,
            profile_image: user.profile_image, profile: user.profile
        };
    }

    async update_profile(userId, name, profile) {
        await this.users.updateOne({ _id: new ObjectId(userId) }, { $set: { name, profile } });
    }

    // find classmates and only return the public fields
    async find_students(userId, query) {

        const user = await this.get_user(userId);
        if (!user) return [];

        const following = user.following || [];
        const requested = user.requested || [];
        const students = await this.users.find(query, {
            projection: { name: 1, username: 1, profile_image: 1, profile: 1 }
        }).sort({ name: 1 }).limit(100).toArray();

        return students.map(student => ({
            ...student,
            following: following.includes(student._id.toString()),
            requested: requested.includes(student._id.toString())
        }));
    }

    ///////////////////////////
    // Following
    ///////////////////////////

    async follow_user(userId, authorId, follow) {

        const student = await this.users.findOne({ _id: new ObjectId(authorId) }, { projection: { _id: 1 } });
        if (!student) return false;

        const query = { _id: new ObjectId(userId) };
        let update;

        // following sends a request, unfollowing also cancels a pending request
        if (follow) {
            query.following = { $ne: authorId };
            update = { $addToSet: { requested: authorId } };
        }
        else {
            update = { $pull: { following: authorId, requested: authorId } };
        }

        await this.users.updateOne(query, update);
        return true;
    }

    async get_requests(userId) {
        return await this.users.find({ requested: userId }, {
            projection: { name: 1, username: 1, profile_image: 1 }
        }).toArray();
    }

    // accept or decline a follow request
    async answer_request(userId, studentId, accept) {

        const update = { $pull: { requested: userId } };
        if (accept) update.$addToSet = { following: userId };

        return await this.users.updateOne({ _id: new ObjectId(studentId), requested: userId }, update);
    }

    ///////////////////////////
    // Communities
    ///////////////////////////

    async get_communities(userId) {
        const communities = await this.communities.find({}).toArray();
        return communities.map(community => ({
            code: community.code,
            memberCount: community.members.length,
            joined: community.members.includes(userId)
        }));
    }

    async set_membership(code, userId, join) {
        const update = join ? { $addToSet: { members: userId } } : { $pull: { members: userId } };
        return await this.communities.updateOne({ code }, update);
    }

    ///////////////////////////
    // Posts
    ///////////////////////////

    async add_post(post) {
        await this.posts.insertOne(post);
        return post;
    }

    // students can only see their own posts and posts from people they follow
    async can_see_post(id, userId) {
        const post = await this.posts.findOne({ _id: new ObjectId(id) }, { projection: { userId: 1 } });
        if (!post) return false;
        if (post.userId === userId) return true;
        const user = await this.get_user(userId);
        return (user?.following || []).includes(post.userId);
    }

    async get_posts(userId, { view = "all", community, studentId, search, before }) {

        const user = await this.get_user(userId);
        if (!user) return [];

        const following = user.following || [];
        const visible = [userId, ...following];
        const saved = user.saved || [];
        const query = { userId: { $in: visible } };

        if (view === "mine") query.userId = userId;
        else if (view === "following") query.userId = { $in: following };
        else if (view === "student") {
            if (!visible.includes(studentId)) return [];
            query.userId = studentId;
        }

        const id_filter = {};
        if (view === "saved") id_filter.$in = saved.map(id => new ObjectId(id));
        if (before) id_filter.$lt = new ObjectId(before);
        if (Object.keys(id_filter).length) query._id = id_filter;

        if (community) query.community = community;

        if (search) {
            const text = new RegExp(RegExp.escape(search), "i");
            query.$or = [{ question: text }, { description: text }];
        }

        const posts = await this.posts.find(query).sort({ _id: -1 }).limit(PAGE_SIZE).toArray();

        // look up every author and commenter in one request
        const ids = new Set();
        for (const post of posts) {
            ids.add(post.userId);
            for (const comment of post.comments) ids.add(comment.userId);
        }
        const people = await this.users.find({ _id: { $in: [...ids].map(id => new ObjectId(id)) } }, {
            projection: { name: 1, username: 1, profile_image: 1 }
        }).toArray();
        const authors = new Map(people.map(person => [person._id.toString(), person]));

        return posts.map(({ likes, comments, ...post }) => ({
            ...post,
            author: authors.get(post.userId) || null,
            mine: post.userId === userId,
            likeCount: likes.length,
            liked: likes.includes(userId),
            saved: saved.includes(post._id.toString()),
            comments: comments.map(comment => ({
                _id: comment._id,
                text: comment.text,
                createdAt: comment.createdAt,
                name: authors.get(comment.userId)?.name || "Former student",
                mine: comment.userId === userId
            }))
        }));
    }

    // only the owner can edit or delete a post
    async edit_post(id, userId, changes) {
        return await this.posts.updateOne({ _id: new ObjectId(id), userId }, { $set: { ...changes, editedAt: new Date() } });
    }

    async delete_post(id, userId) {
        const post = await this.posts.findOneAndDelete({ _id: new ObjectId(id), userId });
        if (post) await this.users.updateMany({ saved: id }, { $pull: { saved: id } });
        return post;
    }

    async set_like(id, userId, like) {
        const update = like ? { $addToSet: { likes: userId } } : { $pull: { likes: userId } };
        return await this.posts.updateOne({ _id: new ObjectId(id) }, update);
    }

    async set_saved(id, userId, save) {
        const update = save ? { $addToSet: { saved: id } } : { $pull: { saved: id } };
        return await this.users.updateOne({ _id: new ObjectId(userId) }, update);
    }

    async add_comment(id, userId, text) {
        const comment = { _id: new ObjectId(), userId, text, createdAt: new Date() };
        await this.posts.updateOne({ _id: new ObjectId(id) }, { $push: { comments: comment } });
        return { _id: comment._id, text, createdAt: comment.createdAt };
    }

    async delete_comment(id, commentId, userId) {
        const comment = { _id: new ObjectId(commentId), userId };
        return await this.posts.updateOne(
            { _id: new ObjectId(id), comments: { $elemMatch: comment } },
            { $pull: { comments: comment } }
        );
    }
}
