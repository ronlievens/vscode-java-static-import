const { copyFileSync, mkdirSync } = require('node:fs');
const { basename, dirname, join } = require('node:path');
const [destination] = require('../package.json').contributes.javaExtensions;

mkdirSync(dirname(destination), { recursive: true });
copyFileSync(join('jdtls-plugin', 'target', basename(destination)), destination);
