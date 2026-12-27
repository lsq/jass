'use strict';
/**
 * Verify the compiled coc extension and (optionally) the packed tarball.
 * Usage: node scripts/verify-package.js [path/to/coc-jass-x.y.z.tgz]
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const cocRoot = path.resolve(__dirname, '..');
const requiredFiles = [
    'package.json',
    'lib/provider/index.js',
    'static/ydwe-compiler.exe',
    'static/ydwe-compiler',
    'static/common.j',
    'static/blizzard.j',
    'static/common.ai',
    'vim/ftdetect/jass.vim',
    'vim/syntax/jass.vim',
    'vim/syntax/zinc.vim',
    'vim/syntax/jass-zinc.vim'
];

for (const file of requiredFiles) {
    const full = path.join(cocRoot, file);
    if (!fs.existsSync(full)) {
        console.error(`Missing required file: ${full}`);
        process.exit(1);
    }
}

const pkg = JSON.parse(fs.readFileSync(path.join(cocRoot, 'package.json'), 'utf8'));
if (!pkg.engines || !pkg.engines.coc) {
    console.error('coc/package.json is missing engines.coc');
    process.exit(1);
}
if (pkg.main !== './lib/provider/index.js') {
    console.error(`Unexpected main entry: ${pkg.main}`);
    process.exit(1);
}

const bundle = fs.readFileSync(path.join(cocRoot, 'lib/provider/index.js'), 'utf8');
if (!bundle.includes('coc.nvim')) {
    console.error('Bundle does not reference coc.nvim');
    process.exit(1);
}
const leftoverRequires = bundle.match(/require\(["']\.{1,2}\/[^"']+["']\)/g);
if (leftoverRequires) {
    console.error(`Bundle still contains relative require() calls: ${leftoverRequires.join(', ')}`);
    process.exit(1);
}

const tarball = process.argv[2];
if (tarball) {
    const resolved = path.resolve(process.cwd(), tarball);
    const listing = execFileSync('tar', ['-tzf', resolved], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
    for (const name of requiredFiles) {
        const expected = `package/${name}`;
        if (!listing.includes(expected)) {
            console.error(`Tarball is missing ${expected}`);
            process.exit(1);
        }
    }
    console.log(`Tarball verified: ${tarball} (${listing.length} entries)`);
}

console.log('coc extension verification passed');
