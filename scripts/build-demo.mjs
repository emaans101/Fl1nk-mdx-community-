// builds the static demo for GitHub Pages into the dist folder
import { cp, readFile, rm, writeFile } from 'node:fs/promises';

await rm("dist", { recursive: true, force: true });
await cp("public", "dist", { recursive: true });
await cp("demo/demo_api.js", "dist/js/demo_api.js");
await cp("demo/demo.css", "dist/css/demo.css");

let html = await readFile("dist/index.html", "utf8");

function replace(find, value) {
    if (!html.includes(find)) throw new Error("Not found in index.html: " + find);
    html = html.replace(find, value);
}

replace("<title>FL1NK</title>", "<title>FL1NK demo</title>");
replace('<script src="js/theme.js"></script>', '<link rel="stylesheet" href="css/demo.css">\n    <script src="js/theme.js"></script>\n    <script src="js/demo_api.js"></script>');
replace("<body>", `<body>
    <div class="demo-notice">Demo with invented students. Everything stays in this browser, and any password works, so do not enter real details.<button type="button" id="demo-reset">Reset demo</button></div>`);

await writeFile("dist/index.html", html);
await writeFile("dist/.nojekyll", "");
console.log("Demo built in dist/");
