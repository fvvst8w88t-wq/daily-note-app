#!/usr/bin/env node
/**
 * Ensures root index.html stays synced as a clean redirect to ./www/index.html
 * so www/ remains the single source of truth for both web and Capacitor.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const rootIndex = path.join(rootDir, "index.html");
const wwwIndex = path.join(rootDir, "www", "index.html");

if (!fs.existsSync(wwwIndex)) {
  console.error("Missing www/index.html");
  process.exit(1);
}

const redirectHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="refresh" content="0; url=./www/index.html">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Daily Notes</title>
  <script>window.location.replace("./www/index.html");</script>
</head>
<body>
  <p>Redirecting to <a href="./www/index.html">Daily Notes</a>…</p>
</body>
</html>
`;

fs.writeFileSync(rootIndex, redirectHtml, "utf8");
console.log("Synced root index.html -> ./www/index.html");
