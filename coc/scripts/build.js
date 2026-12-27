'use strict';
/**
 * Bundle the coc.nvim extension.
 *
 * The existing language providers import `vscode`; esbuild resolves that
 * specifier to ./src/vscode-shim.ts so the same provider sources run inside
 * coc.nvim without being modified.
 *
 * Output path: lib/provider/index.js
 * Keeping the bundle at the same depth as the VS Code extension's
 * `out/provider/index.js` makes the providers' `path.resolve(__dirname,
 * '../../static')` lookup resolve to `coc/static` in the packaged extension.
 */
const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');

const root = path.resolve(__dirname, '..');
const outfile = path.join(root, 'lib', 'provider', 'index.js');

async function main() {
    fs.mkdirSync(path.dirname(outfile), { recursive: true });
    await esbuild.build({
        entryPoints: [path.join(root, 'src', 'index.ts')],
        outfile,
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node14',
        sourcemap: false,
        external: ['coc.nvim'],
        logLevel: 'info',
        plugins: [{
            name: 'vscode-to-coc-shim',
            setup(build) {
                build.onResolve({ filter: /^vscode$/ }, () => ({
                    path: path.join(root, 'src', 'vscode-shim.ts')
                }));
            }
        }]
    });
    console.log(`Built ${path.relative(root, outfile)}`);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
