// read and check the settings from the environment variables
export function load_config(env = process.env) {

    const production = env.NODE_ENV === "production";

    // these settings are always needed
    for (const name of ["MONGODB_URI", "MONGODB_DATABASE", "SESSION_SECRET"]) {
        if (!env[name]) {
            throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
        }
    }

    if (production && env.SESSION_SECRET.length < 32) {
        throw new Error("SESSION_SECRET must be at least 32 characters in production.");
    }

    return {
        production,
        port: Number(env.PORT) || 8080,
        mongodbUri: env.MONGODB_URI,
        databaseName: env.MONGODB_DATABASE,
        sessionSecret: env.SESSION_SECRET,
        groqKey: env.GROQ_API_KEY || "",
        uploadDir: env.UPLOAD_DIR || "uploads",

        // number of proxies in front of the server (1 on most hosting services)
        trustProxy: Number(env.TRUST_PROXY) || 0
    };
}
