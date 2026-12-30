// password hashing using scrypt, which is built into Node
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt_async = promisify(scrypt);
const options = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

// stored as scrypt$salt$hash
export async function hash_password(password) {

    const salt = randomBytes(16);
    const hash = await scrypt_async(password, salt, 64, options);
    return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function is_hashed(stored) {
    return /^scrypt\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/.test(stored);
}

export async function check_password(password, stored) {

    // accounts made before hashing was added still have a plain password
    if (!is_hashed(stored)) {
        const given = Buffer.from(password);
        const saved = Buffer.from(String(stored));
        return given.length === saved.length && timingSafeEqual(given, saved);
    }

    const [, salt, hash] = stored.split("$");
    const expected = Buffer.from(hash, "base64");
    const actual = await scrypt_async(password, Buffer.from(salt, "base64"), 64, options);
    return timingSafeEqual(actual, expected);
}
