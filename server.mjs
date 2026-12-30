// starts the FL1NK server
import MongoStore from 'connect-mongo';
import { load_config } from './src/config.mjs';
import { Database } from './src/database.mjs';
import { create_app } from './src/app.mjs';

const config = load_config();
const db = new Database(config.databaseName, config.mongodbUri);
await db.connect();

// keep the sessions in MongoDB so a restart does not log everyone out
const store = MongoStore.create({ client: db.client, dbName: config.databaseName });

const app = await create_app({ db, config, store });
const server = app.listen(config.port, error => {
    if (error) throw error;
    console.log(`FL1NK is running at http://localhost:${config.port}/M01041173/`);
});

// finish open requests before closing
for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
        server.close(async () => {
            await db.close();
            process.exit(0);
        });
        server.closeIdleConnections();
    });
}
