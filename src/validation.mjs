// the options offered in the forms, checked again on the server
export const PROGRAMMES = ["AI and Data Science", "Business Management", "IFP in Computer Science"];
export const YEARS = ["IFP", "Year 1", "Year 2", "Year 3", "Alumni"];
export const CAMPUSES = ["Dubai Campus", "UK Campus", "Mauritius Campus"];
export const INTERESTS = ["Web Development", "Sport", "Robotics", "Design", "Events", "Book Reading", "Content Writing"];
export const COMMUNITIES = ["ai", "cs", "mcs", "sports"];

// an error whose message is safe to show to the user
export class RequestError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

// check a text field and return it without extra spaces
export function text(value, label, max, required = true) {

    if (value === undefined && !required) {
        return "";
    }
    if (typeof value !== "string") {
        throw new RequestError(400, `${label} is required.`);
    }

    const result = value.trim();

    if (required && !result) {
        throw new RequestError(400, `${label} is required.`);
    }
    if (result.length > max) {
        throw new RequestError(400, `${label} must be ${max} characters or fewer.`);
    }
    return result;
}

function choice(value, options, label) {
    if (!options.includes(value)) {
        throw new RequestError(400, `Choose a valid ${label}.`);
    }
    return value;
}

function pattern(value, regex, message) {
    if (!regex.test(value)) {
        throw new RequestError(400, message);
    }
    return value;
}

export function valid_password(value) {

    if (typeof value !== "string" || value.length > 128) {
        throw new RequestError(400, "Password must be 128 characters or fewer.");
    }
    return pattern(value, /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{8,}$/s,
        "Password must have at least 8 characters with uppercase, lowercase and a number.");
}

export function valid_name(value) {
    return pattern(text(value, "Full name", 60), /^[\p{L}\p{M}\s'.-]+$/u, "Full name can only contain letters.");
}

export function valid_profile(value) {

    if (!value || typeof value !== "object") {
        throw new RequestError(400, "Please complete your profile.");
    }

    const interests = value.interests ?? [];

    if (!Array.isArray(interests)) {
        throw new RequestError(400, "Choose valid interests.");
    }

    for (const interest of interests) {
        choice(interest, INTERESTS, "interest");
    }

    return {
        programme: choice(value.programme, PROGRAMMES, "programme"),
        year: choice(value.year, YEARS, "year of study"),
        campus: choice(value.campus, CAMPUSES, "campus"),
        interests: [...new Set(interests)],
        about: text(value.about, "About you", 200, false)
    };
}

export function valid_registration(data) {

    const dob = text(data.dob, "Date of birth", 10);
    const birth = new Date(dob + "T00:00:00Z");
    const youngest = new Date();
    youngest.setUTCFullYear(youngest.getUTCFullYear() - 16);

    // toISOString check rejects dates such as 31 February
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || isNaN(birth) || birth.toISOString().slice(0, 10) !== dob || birth.getUTCFullYear() < 1900) {
        throw new RequestError(400, "Enter a valid date of birth.");
    }
    if (birth > youngest) {
        throw new RequestError(400, "You must be at least 16 to register.");
    }

    return {
        name: valid_name(data.name),
        username: pattern(text(data.username, "Username", 20), /^[a-zA-Z0-9_]{3,20}$/,
            "Username must be 3 to 20 letters, numbers or underscores."),
        email: pattern(text(data.email, "Email", 254).toLowerCase(), /^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email."),
        password: valid_password(data.password),
        user_dob: dob,
        phone: pattern(text(data.phone, "Phone number", 20).replace(/\s/g, ""), /^\+9715\d{8}$/,
            "Enter a UAE mobile number, for example +971501234567."),
        profile: valid_profile(data.profile)
    };
}

export function valid_post(data) {
    return {
        community: choice(data.community, ["all", ...COMMUNITIES], "community"),
        question: text(data.question, "Question", 150),
        description: text(data.description, "Description", 3000, false)
    };
}

// work out the real type from the first bytes, as the browser's claim cannot be trusted
export function detect_file(bytes) {

    const ascii = (start, end) => bytes.subarray(start, end).toString("latin1");

    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { kind: "image", extension: "jpg" };
    if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return { kind: "image", extension: "png" };
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { kind: "image", extension: "webp" };
    if (ascii(4, 8) === "ftyp") return { kind: "video", extension: "mp4" };
    if (ascii(0, 4) === "\x1aE\xdf\xa3") return { kind: "video", extension: "webm" };
    return null;
}
