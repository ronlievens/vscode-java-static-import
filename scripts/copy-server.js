const fs = require('node:fs');
const path = require('node:path');

const repositoryRoot = path.resolve(__dirname, '..');
const targetDirectory = path.join(repositoryRoot, 'jdtls-plugin', 'target');
const destinationDirectory = path.join(repositoryRoot, 'server');
const destination = path.join(destinationDirectory, 'jdtls-plugin.jar');
const bundles = fs.readdirSync(targetDirectory)
    .filter((file) => file.endsWith('.jar'))
    .map((file) => path.join(targetDirectory, file));

if (bundles.length !== 1) {
    throw new Error(`Expected exactly one JDT.LS plugin bundle in ${targetDirectory}, found ${bundles.length}.`);
}

fs.mkdirSync(destinationDirectory, { recursive: true });
fs.copyFileSync(bundles[0], destination);
console.log(`Copied JDT.LS plugin bundle to ${destination}`);
