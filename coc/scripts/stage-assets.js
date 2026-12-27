'use strict';
/**
 * Copy runtime assets from the repository root into coc/static.
 * The coc package has its own version and is not required to match the
 * VS Code extension version.
 */
const fs = require('fs');
const path = require('path');

const cocRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(cocRoot, '..');
const cocPkgPath = path.join(cocRoot, 'package.json');
const cocPkg = JSON.parse(fs.readFileSync(cocPkgPath, 'utf8'));

const sourceStatic = path.join(repoRoot, 'static');
const targetStatic = path.join(cocRoot, 'static');

fs.rmSync(targetStatic, { recursive: true, force: true });
fs.mkdirSync(targetStatic, { recursive: true });

function copyDir(src, dest) {
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const srcPath = path.join(src, entry.name);
        const destPath = path.join(dest, entry.name);
        if (entry.isDirectory()) {
            fs.mkdirSync(destPath, { recursive: true });
            copyDir(srcPath, destPath);
        } else if (entry.isFile()) {
            fs.copyFileSync(srcPath, destPath);
        }
    }
}

copyDir(sourceStatic, targetStatic);

const required = [
    'ydwe-compiler.exe',
    'ydwe-compiler',
    'common.j',
    'blizzard.j',
    'common.ai',
    'DzAPI.j',
    'war3map.j',
    'AIScripts.ai',
    'Cheats.j',
    'InitCheats.j',
    'numbers.jass',
    'presets.jass',
    'strings.jass'
];
for (const file of required) {
    const full = path.join(targetStatic, file);
    if (!fs.existsSync(full)) {
        console.error(`Missing required static asset: ${full}`);
        process.exit(1);
    }
}

console.log(`Staged static assets into ${path.relative(repoRoot, targetStatic)} (version ${cocPkg.version})`);
