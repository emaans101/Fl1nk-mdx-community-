# FL1NK: a social network for MDX students

FL1NK helps students find classmates, join communities and ask questions.

**[Open the live demo](https://emaans101.github.io/Fl1nk-mdx-community-/)**

The demo runs on GitHub Pages, which cannot run a server or a database. It uses invented students, keeps everything in your browser, and leaves out the AI features. The full application is in this repository.

![FL1NK home page](design/screenshots/home.png)

| Feed in the dark theme | Classmates on a phone |
| --- | --- |
| ![Feed in the dark theme](design/screenshots/feed-dark.png) | ![Classmates page on a phone](design/screenshots/classmates-phone.png) |

## Project information

- Module: CST2120 Web Applications and Databases
- Coursework: Coursework 2
- Full name: Emaan Fatima
- MISIS: M01041173

## Features

- **Accounts:** registration in two steps, login, profile editing and password changes
- **Classmates:** search, filters, and suggestions based on programme and shared interests
- **Following:** follow requests that can be accepted, declined or cancelled
- **Posts:** photos and videos, editing, deleting, likes, comments, saved posts and search
- **Communities:** join or leave, and hold discussions in each one
- **Campus resources:** Dubai weather and a study book search
- **AI:** grammar correction and book topic suggestions
- **Display:** light and dark themes, phone and desktop layouts, and keyboard support

## Run it on your computer

You need [Node.js](https://nodejs.org) 24 or newer and a MongoDB database, either local or on [MongoDB Atlas](https://www.mongodb.com/atlas).

1. Install the packages:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in the values:

   | Setting | Needed | Purpose |
   | --- | --- | --- |
   | `MONGODB_URI` | Yes | MongoDB connection string |
   | `MONGODB_DATABASE` | Yes | Database name |
   | `SESSION_SECRET` | Yes | Long random text that signs the session cookies |
   | `GROQ_API_KEY` | No | Turns on the AI features |
   | `PORT` | No | Port number, 8080 by default |
   | `UPLOAD_DIR` | No | Folder for uploaded files, `uploads` by default |

3. Start the server:

   ```bash
   node --env-file=.env server.mjs
   ```

4. Open http://localhost:8080/M01041173/

The communities are created automatically the first time the server starts.

### Upgrading from the first version

The first version stored passwords as plain text. Back up the database, then hash them all by running this once:

```bash
npm run migrate:passwords
```

## Security

- Passwords are hashed with scrypt and a random salt.
- Sessions are stored in MongoDB. Their cookies cannot be read by JavaScript, and the session id changes at login.
- Posts, likes, comments and saves are limited to the author and accepted followers.
- All input is validated on the server, and database ids and text types are checked before every query.
- Uploaded files are identified by their content, renamed, and only served to logged in students.
- Login, registration and AI requests are rate limited.
- Helmet sets a content security policy, and changes sent from other websites are refused.

## Tests

```bash
npm test
```

The tests start the server with a temporary MongoDB, so they never touch your real data. The first run downloads MongoDB (about 900 MB). They also run on GitHub for each pull request and each push to `main`.

## Project structure

```text
server.mjs          starts the server
src/app.mjs         routes, sessions and security
src/database.mjs    all MongoDB queries
src/validation.mjs  checks for forms and uploads
src/passwords.mjs   password hashing
src/config.mjs      settings from .env
public/             the website
demo/               browser-only version of the server for GitHub Pages
scripts/            password migration and demo build
tests/              automated tests
design/             original artwork and screenshots
```

## Put the full version online

Use a host that runs Node.js, with a MongoDB Atlas database. Set the values from `.env.example`, plus:

- `NODE_ENV=production`, which requires HTTPS for the session cookie
- `TRUST_PROXY=1` if the host puts one proxy in front of the app
- `UPLOAD_DIR` pointing to a persistent disk, otherwise uploads are lost when the host restarts

The start command is `npm start`, and `/health` reports whether the server and database are working.

## Update the demo

`npm run build:demo` builds the demo into `dist`. Publish the contents of that folder to the `gh-pages` branch.

## Notes

FL1NK is a student project and not an official Middlesex University service. Weather data comes from [Open-Meteo](https://open-meteo.com) and book data from [Open Library](https://openlibrary.org).
