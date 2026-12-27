'use strict';
/**
 * Minimal coc.nvim runtime mock smoke test.
 * Verifies that the bundle activates, registers providers, and can answer a
 * few representative requests against the existing provider implementations.
 */
const Module = require('module');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL, fileURLToPath } = require('url');

const repoRoot = path.resolve(__dirname, '..', '..');
const extensionDir = process.env.COC_EXTENSION_DIR ? path.resolve(process.env.COC_EXTENSION_DIR) : path.join(repoRoot, 'coc');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coc-jass-smoke-'));
const samplePath = path.join(tmpDir, 'sample.j');
const sampleText = [
    'function Test takes nothing returns nothing',
    '    local integer IF = 1',
    '    local integer If = 1',
    '    local integer OR = 1',
    '    local integer x = 1',
    '    call BJDebugMsg("hello")',
    'endfunction',
    ''
].join('\n');
fs.writeFileSync(samplePath, sampleText, 'utf8');

class MockUri {
    constructor(url) {
        this._url = url instanceof URL ? url : new URL(String(url));
    }
    static file(p) {
        return new MockUri(pathToFileURL(path.resolve(p)));
    }
    static parse(s) {
        return new MockUri(new URL(String(s)));
    }
    static from(c) {
        const scheme = c.scheme || 'file';
        if (scheme === 'file') {
            return MockUri.file(c.path || '/');
        }
        return new MockUri(`${scheme}://${c.authority || ''}${c.path || ''}`);
    }
    static joinPath(base, ...segments) {
        return MockUri.file(path.join(base.fsPath, ...segments));
    }
    get scheme() { return this._url.protocol.replace(/:$/, ''); }
    get path() { return this._url.pathname; }
    get authority() { return this._url.host; }
    get query() { return this._url.search.replace(/^\?/, ''); }
    get fragment() { return this._url.hash.replace(/^#/, ''); }
    get fsPath() {
        try {
            return fileURLToPath(this._url);
        } catch {
            return decodeURIComponent(this._url.pathname);
        }
    }
    with(change) {
        const next = new URL(this._url.toString());
        if (change.scheme) {
            const rest = next.toString().replace(/^[^:]+:/, change.scheme + ':');
            return new MockUri(rest);
        }
        if (change.path !== undefined) next.pathname = change.path;
        if (change.query !== undefined) next.search = change.query ? '?' + change.query : '';
        if (change.fragment !== undefined) next.hash = change.fragment ? '#' + change.fragment : '';
        return new MockUri(next);
    }
    toString() { return this._url.toString(); }
    toJSON() { return { scheme: this.scheme, authority: this.authority, path: this.path, query: this.query, fragment: this.fragment }; }
}

function makeEmitter() {
    const listeners = [];
    const event = (fn) => {
        listeners.push(fn);
        return { dispose() { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); } };
    };
    event.fire = (value) => { for (const fn of [...listeners]) fn(value); };
    return event;
}

function makeRange(line, start, endLine, endChar) {
    return { start: { line, character: start }, end: { line: endLine ?? line, character: endChar } };
}

function makeDocument(filePath, text) {
    const lines = text.split(/\r?\n/);
    const doc = {
        uri: MockUri.file(filePath).toString(),
        languageId: path.extname(filePath) === '.zn' ? 'jass-zinc' : 'jass',
        version: 1,
        lineCount: lines.length,
        getText(range) {
            if (!range) return text;
            const start = doc.offsetAt(range.start);
            const end = doc.offsetAt(range.end);
            return text.slice(start, end);
        },
        lineAt(lineOrPos) {
            const line = typeof lineOrPos === 'number' ? lineOrPos : lineOrPos.line;
            const value = lines[line] ?? '';
            return {
                lineNumber: line,
                text: value,
                range: makeRange(line, 0, line, value.length),
                rangeIncludingLineBreak: makeRange(line, 0, line, value.length),
                firstNonWhitespaceCharacterIndex: value.search(/\S|$/),
                isEmptyOrWhitespace: value.trim().length === 0
            };
        },
        positionAt(offset) {
            let remaining = offset;
            for (let i = 0; i < lines.length; i++) {
                const length = lines[i].length + 1;
                if (remaining <= length) {
                    return { line: i, character: remaining };
                }
                remaining -= length;
            }
            return { line: lines.length - 1, character: lines[lines.length - 1].length };
        },
        offsetAt(pos) {
            let offset = 0;
            for (let i = 0; i < pos.line; i++) {
                offset += (lines[i]?.length ?? 0) + 1;
            }
            return offset + (pos.character ?? 0);
        }
    };
    return doc;
}

const document = makeDocument(samplePath, sampleText);
const providers = { completion: [], hover: [], definition: [], documentSymbol: [], signature: [], references: [], workspaceSymbol: [], implementation: [], codeAction: [], formatting: [], rangeFormatting: [], color: [], link: [], inlayHints: [], typeDefinition: [] };
const diagnostics = [];
const vimCommands = [];
let lastLanguageClient = null;
const commands = new Map();
const configValues = {
    'jass.lsp': process.env.SMOKE_LSP === '1',
    'jass.hint': true,
    'jass.diagnostic': true,
    'jass.apiVersion': 'off'
};
const watcherEvents = {
    create: makeEmitter(), change: makeEmitter(), delete: makeEmitter(), rename: makeEmitter()
};

function mockConfig(section) {
    const prefix = section ? section + '.' : '';
    return {
        get(key, defaultValue) {
            return configValues[prefix + key] !== undefined ? configValues[prefix + key] : defaultValue;
        },
        has(key) { return configValues[prefix + key] !== undefined; },
        inspect(key) { return { key: prefix + key, defaultValue: undefined, globalValue: undefined, workspaceValue: undefined }; },
        update(key, value) { configValues[prefix + key] = value; return Promise.resolve(); }
    };
}

const mockCoc = {
    Uri: MockUri,
    Trace: { Off: 0, Messages: 1, Verbose: 2 },
    CompletionItemKind: { Text: 1, Method: 2, Function: 3, Constructor: 4, Field: 5, Variable: 6, Class: 7, Interface: 8, Module: 9, Property: 10, Unit: 11, Value: 12, Enum: 13, Keyword: 14, Snippet: 15, Color: 16, File: 17, Reference: 18, Folder: 19, EnumMember: 20, Constant: 21, Struct: 22, Event: 23, Operator: 24, TypeParameter: 25 },
    CompletionItemTag: { Deprecated: 1 },
    DiagnosticSeverity: { Error: 1, Warning: 2, Information: 3, Hint: 4 },
    DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
    SymbolKind: { File: 1, Module: 2, Namespace: 3, Package: 4, Class: 5, Method: 6, Property: 7, Field: 8, Constructor: 9, Enum: 10, Interface: 11, Function: 12, Variable: 13, Constant: 14, String: 15, Number: 16, Boolean: 17, Array: 18, Object: 19, Key: 20, Null: 21, EnumMember: 22, Struct: 23, Event: 24, Operator: 25, TypeParameter: 26 },
    InlayHintKind: { Type: 1, Parameter: 2 },
    FileType: { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 },
    Emitter: class {
        constructor() { this._event = makeEmitter(); }
        get event() { return this._event; }
        fire(v) { this._event.fire(v); }
        dispose() {}
    },
    RelativePattern: class {
        constructor(base, pattern) {
            this.baseUri = typeof base === 'string' ? new MockUri(pathToFileURL(base)) : base;
            this.pattern = pattern;
        }
    },
    LanguageClient: class {
        constructor(id, name, serverOptions, clientOptions) {
            this.id = id;
            this.name = name;
            this.serverOptions = serverOptions;
            this.clientOptions = clientOptions;
            this._running = false;
            lastLanguageClient = this;
        }
        setTrace() {}
        async start() { this._running = true; }
        async stop() { this._running = false; }
    },
    workspace: {
        root: tmpDir,
        nvim: {
            command(command) {
                vimCommands.push(command);
                return Promise.resolve();
            }
        },
        workspaceFolders: [{ uri: MockUri.file(tmpDir).toString(), name: 'tmp' }],
        textDocuments: [document],
        getConfiguration: mockConfig,
        asRelativePath(p) { return path.relative(tmpDir, typeof p === 'string' ? p : p.fsPath).replace(/\\/g, '/'); },
        getWorkspaceFolder() { return { uri: MockUri.file(tmpDir).toString(), name: 'tmp' }; },
        createFileSystemWatcher() {
            return {
                ignoreCreateEvents: false, ignoreChangeEvents: false, ignoreDeleteEvents: false,
                onDidCreate: watcherEvents.create,
                onDidChange: watcherEvents.change,
                onDidDelete: watcherEvents.delete,
                onDidRename: watcherEvents.rename,
                dispose() {}
            };
        },
        openTextDocument(uri) {
            const doc = makeDocument(MockUri.parse(String(uri)).fsPath, sampleText);
            return Promise.resolve({ textDocument: doc });
        },
        onDidOpenTextDocument: makeEmitter(),
        onDidCloseTextDocument: makeEmitter(),
        onDidChangeTextDocument: makeEmitter(),
        onDidSaveTextDocument: makeEmitter(),
        onDidChangeConfiguration: makeEmitter(),
        onDidDeleteFiles: makeEmitter(),
        onDidRenameFiles: makeEmitter(),
        onDidChangeWorkspaceFolders: makeEmitter()
    },
    window: {
        activeTextEditor: undefined,
        visibleTextEditors: [],
        onDidChangeActiveTextEditor: makeEmitter(),
        onDidChangeVisibleTextEditors: makeEmitter(),
        showInformationMessage: async () => undefined,
        showWarningMessage: async () => undefined,
        showErrorMessage: async () => undefined,
        createTextEditorDecorationType() { return { dispose() {} }; },
        createOutputChannel() { return { appendLine() {}, append() {}, show() {}, dispose() {}, clear() {}, hide() {}, name: 'mock' }; },
        createStatusBarItem() { return { show() {}, hide() {}, dispose() {}, text: '' }; }
    },
    commands: {
        registerCommand(id, cb) {
            commands.set(id, cb);
            return { dispose() { commands.delete(id); } };
        },
        executeCommand(id, ...args) {
            const cb = commands.get(id);
            return cb ? Promise.resolve(cb(...args)) : Promise.resolve(undefined);
        }
    },
    diagnosticManager: {
        getDiagnostics() { return {}; },
        onDidRefresh: makeEmitter()
    },
    languages: {
        createDiagnosticCollection(name) {
            const entries = new Map();
            const col = {
                name,
                set(uri, diags) { entries.set(typeof uri === 'string' ? uri : uri.toString(), diags); diagnostics.push({ uri: String(uri), diags }); },
                delete(uri) { entries.delete(typeof uri === 'string' ? uri : uri.toString()); },
                clear() { entries.clear(); },
                forEach(cb) { for (const [uri, diags] of entries) cb(uri, diags); },
                get(uri) { return entries.get(typeof uri === 'string' ? uri : uri.toString()); },
                has(uri) { return entries.has(typeof uri === 'string' ? uri : uri.toString()); },
                dispose() { entries.clear(); }
            };
            return col;
        },
        registerCompletionItemProvider(name, shortcut, selector, provider, triggerCharacters) { providers.completion.push({ name, shortcut, selector, provider, triggerCharacters }); return { dispose() {} }; },
        registerSignatureHelpProvider(selector, provider, triggerCharacters) { providers.signature.push({ selector, provider, triggerCharacters }); return { dispose() {} }; },
        registerDocumentSymbolProvider(selector, provider) { providers.documentSymbol.push({ selector, provider }); return { dispose() {} }; },
        registerHoverProvider(selector, provider) { providers.hover.push({ selector, provider }); return { dispose() {} }; },
        registerDefinitionProvider(selector, provider) { providers.definition.push({ selector, provider }); return { dispose() {} }; },
        registerTypeDefinitionProvider(selector, provider) { providers.typeDefinition.push({ selector, provider }); return { dispose() {} }; },
        registerImplementationProvider(selector, provider) { providers.implementation.push({ selector, provider }); return { dispose() {} }; },
        registerReferencesProvider(selector, provider) { providers.references.push({ selector, provider }); return { dispose() {} }; },
        registerWorkspaceSymbolProvider(provider) { providers.workspaceSymbol.push({ provider }); return { dispose() {} }; },
        registerCodeActionProvider(selector, provider, clientId, kinds) { providers.codeAction.push({ selector, provider, kinds }); return { dispose() {} }; },
        registerDocumentFormatProvider(selector, provider) { providers.formatting.push({ selector, provider }); return { dispose() {} }; },
        registerDocumentRangeFormatProvider(selector, provider) { providers.rangeFormatting.push({ selector, provider }); return { dispose() {} }; },
        registerDocumentColorProvider(selector, provider) { providers.color.push({ selector, provider }); return { dispose() {} }; },
        registerDocumentLinkProvider(selector, provider) { providers.link.push({ selector, provider }); return { dispose() {} }; },
        registerInlayHintsProvider(selector, provider) { providers.inlayHints.push({ selector, provider }); return { dispose() {} }; }
    }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (request === 'coc.nvim') {
        return mockCoc;
    }
    return originalLoad.call(this, request, parent, isMain);
};

async function main() {
    const extension = require(path.join(extensionDir, 'lib', 'provider', 'index.js'));
    const context = {
        subscriptions: [],
        extensionPath: extensionDir,
        storagePath: path.join(tmpDir, 'storage'),
        asAbsolutePath(p) { return path.join(this.extensionPath, p); }
    };

    await extension.activate(context);
    await new Promise(resolve => setTimeout(resolve, 300));

    const registered = Object.entries(providers).filter(([, list]) => list.length > 0).map(([k, l]) => `${k}=${l.length}`);
    console.log('Registered providers:', registered.join(', '));
    if (providers.completion.length !== 3) throw new Error('expected 3 completion providers');
    const expectHover = process.env.SMOKE_LSP === '1' ? 0 : 3;
    if (providers.hover.length !== expectHover) throw new Error('expected ' + expectHover + ' hover providers, got ' + providers.hover.length);
    if (providers.definition.length !== 3) throw new Error('expected 3 definition providers');
    if (providers.documentSymbol.length !== 2) throw new Error('expected 2 document symbol providers');
    if (providers.formatting.length !== 2) throw new Error('expected 2 formatting providers');
    if (!commands.has('jass.restartLspServer') || !commands.has('jass.showLspOutput')) {
        throw new Error('expected commands to be registered');
    }
    const vimIntegration = vimCommands.join('\n');
    if (vimCommands.length < 3 || !vimIntegration.includes('runtimepath') || !vimIntegration.includes('syntax/jass.vim')) {
        throw new Error('expected per-line Vim runtimepath/syntax integration commands');
    }

    if (process.env.SMOKE_LSP === '1') {
        if (!lastLanguageClient) throw new Error('LanguageClient was not created');
        if (JSON.stringify(lastLanguageClient.serverOptions.args) !== JSON.stringify(['--lsp'])) {
            throw new Error('unexpected server args: ' + JSON.stringify(lastLanguageClient.serverOptions.args));
        }
        const disabled = lastLanguageClient.clientOptions.disabledFeatures || [];
        for (const feature of ['completion', 'definition', 'documentSymbol', 'inlayHint', 'documentFormatting']) {
            if (!disabled.includes(feature)) throw new Error('expected disabled feature: ' + feature);
        }
        if (disabled.includes('hover') || disabled.includes('diagnostics')) {
            throw new Error('hover/diagnostics must stay enabled in LSP mode');
        }
        console.log('LSP mode: server args and disabledFeatures verified');
        for (const sub of context.subscriptions) {
            if (sub && typeof sub.dispose === 'function') sub.dispose();
        }
        fs.rmSync(tmpDir, { recursive: true, force: true });
        console.log('SMOKE TEST PASSED');
        return;
    }

    // Hover on BJDebugMsg
    const hoverProvider = providers.hover.find(p => p.provider.provideHover).provider;
    const hover = await hoverProvider.provideHover(document, { line: 5, character: 12 }, { isCancellationRequested: false });
    console.log('Hover result:', hover ? JSON.stringify(hover.contents).slice(0, 120) : '(none)');
    if (!hover) throw new Error('hover returned no result for BJDebugMsg');

    // Document symbols
    const symbolProvider = providers.documentSymbol[0].provider;
    const symbols = await symbolProvider.provideDocumentSymbols(document, { isCancellationRequested: false });
    console.log('Symbols:', (symbols || []).map(s => s.name).join(', '));
    if (!Array.isArray(symbols) || symbols.length === 0) throw new Error('documentSymbol returned no symbols');

    // Completion
    const completionProvider = providers.completion[0].provider;
    const completions = await completionProvider.provideCompletionItems(document, { line: 4, character: 21 }, { isCancellationRequested: false }, { triggerKind: 1 });
    const items = Array.isArray(completions) ? completions : (completions && completions.items) || [];
    console.log('Completion items:', items.length);
    if (items.length === 0) throw new Error('completion returned no items');

    // Signature help
    const sigProvider = providers.signature[0].provider;
    const signature = await sigProvider.provideSignatureHelp(document, { line: 5, character: 25 }, { isCancellationRequested: false }, { triggerKind: 1, activeSignatureHelp: null });
    console.log('Signature help:', signature ? signature.signatures.length + ' signature(s)' : '(none)');

    // Diagnostics should have been produced for the open file (at least empty set call)
    console.log('Diagnostic updates:', diagnostics.length);
    if (diagnostics.length === 0) throw new Error('no diagnostic collection updates observed');

    const sampleDiagnostics = diagnostics
        .filter(d => String(d.uri).toLowerCase() === document.uri.toLowerCase())
        .reduce((all, d) => all.concat(d.diags || []), []);
    const sampleErrors = sampleDiagnostics.filter(d => d.severity === 1);
    if (sampleErrors.length > 0) {
        throw new Error('unexpected sample diagnostics: ' + sampleErrors.map(e => e.message).join('; '));
    }

    // Formatting
    const formatProvider = providers.formatting[0].provider;
    const edits = await formatProvider.provideDocumentFormattingEdits(document, { tabSize: 4, insertSpaces: true }, { isCancellationRequested: false });
    console.log('Formatting edits:', Array.isArray(edits) ? edits.length : edits);

    // Definition
    const definitionProvider = providers.definition[0].provider;
    const definition = await definitionProvider.provideDefinition(document, { line: 5, character: 12 }, { isCancellationRequested: false });
    console.log('Definition:', JSON.stringify(definition).slice(0, 120));
    if (!definition) throw new Error('definition returned no result for BJDebugMsg');

    // References
    const referenceProvider = providers.references[0].provider;
    const references = await referenceProvider.provideReferences(document, { line: 4, character: 19 }, { includeDeclaration: true }, { isCancellationRequested: false });
    console.log('References:', Array.isArray(references) ? references.length : references);

    // Workspace symbols
    const workspaceSymbolProvider = providers.workspaceSymbol[0].provider;
    const wsSymbols = await workspaceSymbolProvider.provideWorkspaceSymbols('Test', { isCancellationRequested: false });
    console.log('Workspace symbols:', (wsSymbols || []).map(s => s.name).join(', '));
    if (!Array.isArray(wsSymbols) || !wsSymbols.some(s => s.name === 'Test')) {
        throw new Error('workspaceSymbol did not find Test');
    }

    // Implementation / typeDefinition / codeAction / links / colors / inlay hints (smoke: must not throw)
    const implementationProvider = providers.implementation[0].provider;
    await implementationProvider.provideImplementation(document, { line: 0, character: 10 }, { isCancellationRequested: false });
    const typeDefinitionProvider = providers.typeDefinition[0].provider;
    await typeDefinitionProvider.provideTypeDefinition(document, { line: 4, character: 19 }, { isCancellationRequested: false });
    const codeActionProvider = providers.codeAction[0].provider;
    await codeActionProvider.provideCodeActions(document, { start: { line: 4, character: 4 }, end: { line: 4, character: 20 } }, { diagnostics: [] }, { isCancellationRequested: false });
    const linkProvider = providers.link[0].provider;
    await linkProvider.provideDocumentLinks(document, { isCancellationRequested: false });
    const colorProvider = providers.color[0].provider;
    const colorInfos = await colorProvider.provideDocumentColors(document, { isCancellationRequested: false });
    const colorPresentations = await colorProvider.provideColorPresentations(
        { red: 0.5, green: 0.25, blue: 0.125, alpha: 1 },
        { document, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } } },
        { isCancellationRequested: false }
    );
    if (!Array.isArray(colorPresentations)) throw new Error('color presentations failed');
    if (providers.inlayHints.length !== 2) throw new Error('expected 2 inlay hint providers when jass.hint=true');
    const inlayProvider = providers.inlayHints[0].provider;
    const hints = await inlayProvider.provideInlayHints(document, { start: { line: 0, character: 0 }, end: { line: 7, character: 0 } }, { isCancellationRequested: false });
    console.log('Color info count:', colorInfos ? colorInfos.length : 0, '| inlay hints:', hints ? hints.length : 0);

    // Zinc document
    const zincPath = path.join(tmpDir, 'sample.zn');
    const zincText = ['library Demo {', '    function Foo() -> nothing {', '    }', '}', ''].join('\n');
    fs.writeFileSync(zincPath, zincText, 'utf8');
    const zincDocument = makeDocument(zincPath, zincText);
    const zincHoverProvider = providers.hover[2].provider;
    const zincHover = await zincHoverProvider.provideHover(zincDocument, { line: 1, character: 16 }, { isCancellationRequested: false });
    console.log('Zinc hover:', zincHover ? 'ok' : '(none)');
    const zincSymbolProvider = providers.documentSymbol[1].provider;
    const zincSymbols = await zincSymbolProvider.provideDocumentSymbols(zincDocument, { isCancellationRequested: false });
    console.log('Zinc symbols:', (zincSymbols || []).map(s => s.name).join(', '));
    if (!Array.isArray(zincSymbols)) throw new Error('zinc documentSymbol failed');
    const zincCompletionProvider = providers.completion[2].provider;
    const zincCompletions = await zincCompletionProvider.provideCompletionItems(zincDocument, { line: 1, character: 16 }, { isCancellationRequested: false }, { triggerKind: 1 });
    const zincItems = Array.isArray(zincCompletions) ? zincCompletions : (zincCompletions && zincCompletions.items) || [];
    console.log('Zinc completion items:', zincItems.length);
    if (zincItems.length === 0) throw new Error('zinc completion returned no items');

    // Cleanup
    for (const sub of context.subscriptions) {
        if (sub && typeof sub.dispose === 'function') {
            sub.dispose();
        }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.log('SMOKE TEST PASSED');
}

main().catch((error) => {
    console.error('SMOKE TEST FAILED:', error);
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    process.exit(1);
});
