// run once after upgrading: npm run migrate:passwords
import { load_config } from '../src/config.mjs';
import { Database } from '../src/database.mjs';

const config = load_config();
const db = new Database(config.databaseName, config.mongodbUri);
await db.connect();
console.log(`Hashed ${await db.migrate_passwords()} plain text password(s).`);
await db.close();
